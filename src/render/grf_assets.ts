/**
 * OpenGFX (container v2) base-set asset loader (G-P4 retro sprite mode).
 *
 * Parses a container-v2 .grf: the info section maps file sprites → global TTD
 * sprite numbers via Action 0x0A (ActivateOldSprites), and the data section
 * holds the real sprites `[u32 id][u32 size][info][zoom][h][w][xoff][yoff][data]`.
 * Sprites are indexed by global number and decoded lazily (reusing the P14
 * `decodeSprite`), then cached. Freely-licensed OpenGFX — see
 * public/assets/opengfx/license.txt.
 *
 * The container-v2 framing here was verified empirically against OpenGFX 8.0
 * (tools/grfprobe.ts): 10-byte inner mini-header, data ids sequential from 1.
 */

import { detectContainerVersion } from '../sim/newgrf';
import { decodeSprite, type DecodedSprite } from '../sim/newgrf_sprite';

interface DataEntry {
  info: number;
  zoom: number;
  width: number;
  height: number;
  xoff: number;
  yoff: number;
  /** [start,end) byte range of the compressed stream in the buffer. */
  cs: number;
  ce: number;
  /** `size` field (mini-header + data), for chunked decompSize. */
  size: number;
}

export class GrfAssets {
  /** global TTD sprite number → data-section id. */
  private globalToId = new Map<number, number>();
  /** data-section id → entry (normal zoom preferred). */
  private idIndex = new Map<number, DataEntry>();
  private cache = new Map<number, DecodedSprite | null>();

  constructor(private buf: Uint8Array) {
    this.parse();
  }

  private u16(o: number): number { return this.buf[o]! | (this.buf[o + 1]! << 8); }
  private u32(o: number): number {
    return (this.buf[o]! | (this.buf[o + 1]! << 8) | (this.buf[o + 2]! << 16) | (this.buf[o + 3]! << 24)) >>> 0;
  }

  private parse(): void {
    if (detectContainerVersion(this.buf) !== 2) throw new Error('OpenGFX loader expects container v2');
    const buf = this.buf;
    // Header: 2 zero + 8 sig + u32 offset + 1 compression byte → info section @15.
    let p = 15;
    const pending: number[] = []; // queue of global ids awaiting the next real sprites
    for (;;) {
      if (p + 5 > buf.length) break;
      const size = this.u32(p);
      if (size === 0) { p += 4; break; }
      const type = buf[p + 4]!;
      const dataOff = p + 5;
      p = dataOff + size;
      if (type === 0xff) {
        // Pseudo sprite. Action 0x0A = ActivateOldSprites → sprite-number mapping.
        if (buf[dataOff] === 0x0a) {
          let o = dataOff + 1;
          const numSets = buf[o++]!;
          for (let s = 0; s < numSets; s++) {
            const n = buf[o++]!;
            const first = buf[o]! | (buf[o + 1]! << 8);
            o += 2;
            for (let k = 0; k < n; k++) pending.push(first + k);
          }
        }
      } else {
        // Real-sprite reference: 4-byte data-section id.
        const dataId = this.u32(dataOff);
        const g = pending.shift();
        if (g !== undefined) this.globalToId.set(g, dataId);
      }
    }

    // Data section: [u32 id][u32 size][info][zoom][h u16][w u16][x i16][y i16][data].
    let d = p;
    while (d + 12 < buf.length) {
      const id = this.u32(d);
      if (id === 0) break;
      const size = this.u32(d + 4);
      const info = buf[d + 8]!;
      const zoom = buf[d + 9]!;
      const height = this.u16(d + 10);
      const width = this.u16(d + 12);
      const xoff = (this.u16(d + 14) << 16) >> 16;
      const yoff = (this.u16(d + 16) << 16) >> 16;
      const entry: DataEntry = { info, zoom, width, height, xoff, yoff, cs: d + 18, ce: d + 8 + size, size };
      // Prefer normal zoom (0); keep the first seen otherwise.
      const prev = this.idIndex.get(id);
      if (!prev || (prev.zoom !== 0 && zoom === 0)) this.idIndex.set(id, entry);
      d += 8 + size;
    }
  }

  /** Number of mapped global sprites (diagnostic). */
  get mappedCount(): number { return this.globalToId.size; }

  /** Decode + cache the sprite for a global TTD sprite number (null if absent). */
  getSprite(global: number): DecodedSprite | null {
    if (this.cache.has(global)) return this.cache.get(global)!;
    // OpenGFX is a base-set replacement: sprites load sequentially, so the
    // data-section id equals the classic TTD sprite number. Use the Action-0x0A
    // map when present, else fall back to a direct id lookup.
    const id = this.globalToId.get(global) ?? global;
    const entry = this.idIndex.get(id);
    let spr: DecodedSprite | null = null;
    if (entry) {
      try {
        const colourFmt = entry.info & 0x07;
        const comp = this.buf.subarray(entry.cs, entry.ce);
        const header = {
          width: entry.width, height: entry.height, type: entry.info, colourFmt,
          containerVersion: 2,
          ...((entry.info & 0x08) ? { decompSize: entry.size - 10 } : {}),
        };
        spr = decodeSprite(header, comp);
      } catch { spr = null; }
    }
    this.cache.set(global, spr);
    return spr;
  }

  /** Is this an 8bpp palette sprite (needs DOS-palette resolution)? */
  isIndexed(global: number): boolean {
    const id = this.globalToId.get(global) ?? global;
    const entry = this.idIndex.get(id);
    return !!entry && (entry.info & 0x07) === 0x04; // Palette only
  }

  /** Total sprites in the data section (diagnostic). */
  get spriteCount(): number { return this.idIndex.size; }
}

/** Fetch + parse an OpenGFX .grf from a URL (browser). */
export async function loadGrfAssets(url: string): Promise<GrfAssets> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`GRF fetch failed: ${res.status}`);
  return new GrfAssets(new Uint8Array(await res.arrayBuffer()));
}
