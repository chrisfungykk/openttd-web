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

import { detectContainerVersion, readV1Sprites, v1SpriteHeader, type V1Sprite } from '../sim/newgrf';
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
  /** `size` field (mini-header + data). */
  size: number;
  /**
   * Decompressed byte length: read from the file for chunked sprites, computed
   * from `width × height × bpp` otherwise (spriteloader/grf.cpp:338-340).
   */
  decompSize: number;
}

/**
 * Bytes per pixel from a sprite's type byte — `SpriteComponent` bits, summed as
 * upstream does (spriteloader/grf.cpp:330-334): RGB = 3, alpha = 1, palette = 1.
 */
/**
 * Data-section id minus upstream `SpriteID`. Id 0 terminates the data section, so
 * OpenGFX's first real sprite is id 1 where upstream numbers it 0.
 */
export const SPRITE_ID_OFFSET = 1;

function bppOf(info: number): number {
  let bpp = 0;
  if (info & 0x01) bpp += 3; // RGB
  if (info & 0x02) bpp += 1; // alpha
  if (info & 0x04) bpp += 1; // palette
  return bpp;
}

export class GrfAssets {
  /** global TTD sprite number → data-section id. */
  private globalToId = new Map<number, number>();
  /** data-section id → entry (normal zoom preferred). */
  private idIndex = new Map<number, DataEntry>();
  private cache = new Map<number, DecodedSprite | null>();
  /** V4 climate overlay: global sprite number → data-section id in `overlay`. */
  private overlayIds = new Map<number, number>();
  private overlay: GrfAssets | null = null;

  /**
   * D10 (spec 74): a container-v1 file's inline real sprites, in file order.
   * Empty for a v2 file, which keeps its sprites in a data section instead.
   */
  private v1: V1Sprite[] = [];

  constructor(private buf: Uint8Array) {
    // D10: a v1 GRF has no data section — its sprites sit inline in the record
    // stream — so it takes a different index but serves the same API.
    if (detectContainerVersion(buf) === 1) {
      this.v1 = readV1Sprites(buf);
      return;
    }
    this.parse();
  }

  /** D10: is this a container-v1 file? */
  get isV1(): boolean {
    return this.v1.length > 0;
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
      // V1b fix: chunked sprites (type bit 0x08) store their decompressed size as
      // a u32 in the file right after the offsets — spriteloader/grf.cpp:338-340
      // ("For chunked encoding we store the decompressed size in the file,
      // otherwise we can calculate it from the image dimensions"). The compressed
      // stream therefore starts 4 bytes later, and `decompSize` is that field, not
      // `size - 10`. Getting this wrong made every chunked sprite fail to decode —
      // which is why V1a only ever found plain sprites (trees/houses) and all the
      // rail track art (1012, 1013, …) came back null.
      const chunked = (info & 0x08) !== 0;
      const decompSize = chunked ? this.u32(d + 18) : width * height * bppOf(info);
      const cs = d + 18 + (chunked ? 4 : 0);
      const entry: DataEntry = { info, zoom, width, height, xoff, yoff, cs, ce: d + 8 + size, size, decompSize };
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
    // data-section id tracks the classic TTD sprite number — but offset by one.
    // Data-section id 0 is the section terminator, so the first real sprite is
    // id 1 while upstream's `SpriteID` numbering starts that same sprite at 0.
    // Every id is therefore `SpriteID + 1` (V1c: confirmed against three
    // independent anchors — `SPR_FLAT_BARE_LAND` 3924, `SPR_FLAT_GRASS_TILE`
    // 3981 and `SPR_FLAT_WATER_TILE` 4061 each land on their expected art only
    // at id+1). Use the Action-0x0A map when present, else apply the offset.
    const found = this.entryFor(global);
    const spr = found ? this.decodeEntry(found.entry, found.buf) : null;
    this.cache.set(global, spr);
    return spr;
  }

  /**
   * Resolve a global sprite number to its data entry and the buffer holding it,
   * following the V4 climate overlay when one replaces this id.
   */
  private entryFor(global: number): { entry: DataEntry; buf: Uint8Array } | null {
    // P2: a NewGRF override wins over both the climate overlay and the base
    // set — it is the most recently loaded claim on this id.
    const grf = this.grfOverrides.get(global);
    if (grf) {
      const entry = grf.assets.entryByIndex(grf.index);
      if (entry) return { entry, buf: grf.assets.buf };
    }
    const ov = this.overlay;
    if (ov) {
      const oid = this.overlayIds.get(global);
      if (oid !== undefined) {
        const oe = ov.idIndex.get(oid);
        if (oe) return { entry: oe, buf: ov.buf };
      }
    }
    const id = this.globalToId.get(global) ?? global + SPRITE_ID_OFFSET;
    const entry = this.idIndex.get(id);
    return entry ? { entry, buf: this.buf } : null;
  }

  /**
   * D3 (spec 67 §4): a sprite's own draw offsets. `DecodedSprite` carries only
   * pixels, but a composited layer — a face part over a gradient — has to land
   * where the artist put it, and that lives on the data-section entry.
   */
  spriteOffset(global: number): { x: number; y: number } {
    if (this.v1.length > 0) return this.v1Offset(global) ?? { x: 0, y: 0 };
    const found = this.entryFor(global);
    return found ? { x: found.entry.xoff, y: found.entry.yoff } : { x: 0, y: 0 };
  }

  /** Is this an 8bpp palette sprite (needs DOS-palette resolution)? */
  isIndexed(global: number): boolean {
    const found = this.entryFor(global);
    return !!found && (found.entry.info & 0x07) === 0x04; // Palette only
  }

  /** Total sprites in the data section (diagnostic). */
  get spriteCount(): number { return this.idIndex.size; }

  /**
   * V4: overlay a per-climate GRF on top of this base set.
   *
   * Upstream loads exactly one of `ogfxc_arctic` / `ogfxh_tropical` /
   * `ogfxt_toyland` for any landscape other than temperate, reading its sprites
   * sequentially and writing them over specific base sprite ids
   * (`LoadGrfFileIndexed`, gfxinit.cpp:82-105, ranges in
   * `table/landscape_sprite.h`). That is what makes desert tiles sand rather
   * than snow: both climates index the same `_clear_land_sprites_snow_desert`
   * ids, and the *art behind those ids* is what changes.
   *
   * We keep the overlay's own parsed GRF alive and redirect reads for the
   * replaced ids into it, which matches the upstream result without rebuilding
   * the base index.
   */
  applyLandscapeOverlay(overlay: GrfAssets, ranges: readonly (readonly [number, number])[]): void {
    // The overlay GRF's sprites in file order — the same sequence upstream's
    // `LoadNextSprite` walks. Data-section ids are 1-based (SPRITE_ID_OFFSET).
    const ids = [...overlay.idIndex.keys()].sort((a, b) => a - b);
    let n = 0;
    for (const [first, last] of ranges) {
      for (let target = first; target <= last; target++) {
        const srcId = ids[n++];
        if (srcId === undefined) break;
        this.overlayIds.set(target, srcId);
      }
    }
    this.overlay = overlay;
    this.cache.clear(); // previously decoded sprites may now be stale
  }

  /* ------------------------------------------------- P2: NewGRF overrides */

  /**
   * P2 (spec 62 §5): sprites a loaded NewGRF replaces, by global id.
   *
   * A NewGRF's Action 5 blocks claim built-in sprite ids; `scanSpriteBlocks`
   * works out which, and this serves those ids out of the GRF's own data
   * instead of the base set. Everything else falls through unchanged.
   */
  private grfOverrides = new Map<number, { assets: GrfAssets; index: number }>();

  /**
   * Register a GRF's overrides. `index` is the sprite's position among that
   * GRF's *real* sprites, which is how the walk numbers them; the entry is
   * resolved against the GRF's own data section in the same order.
   */
  setGrfOverrides(
    entries: readonly { global: number; assets: GrfAssets; index: number }[],
  ): void {
    this.grfOverrides.clear();
    for (const e of entries) this.grfOverrides.set(e.global, { assets: e.assets, index: e.index });
    this.cache.clear();
  }

  /** How many ids a NewGRF currently replaces (diagnostic + the inspector). */
  get overrideCount(): number { return this.grfOverrides.size; }

  /** Is this global id served by a NewGRF rather than the base set? */
  hasGrfOverride(global: number): boolean { return this.grfOverrides.has(global); }

  /** The data-section ids of this GRF's real sprites, in file order. */
  realSpriteIds(): number[] {
    return [...this.idIndex.keys()].sort((a, b) => a - b);
  }

  /** The entry for a real sprite by its file-order index. */
  entryByIndex(index: number): DataEntry | null {
    const ids = this.realSpriteIds();
    const id = ids[index];
    return id === undefined ? null : this.idIndex.get(id) ?? null;
  }

  /**
   * D1 (spec 65 §8): decode one of this GRF's *own* real sprites by file-order
   * index, rather than by the global id it replaces. Action 1 sprite sets are
   * addressed this way — they override nothing, so they have no global id.
   */
  getSpriteByIndex(index: number): DecodedSprite | null {
    const key = -1 - index; // negative keys can never collide with a global id
    if (this.cache.has(key)) return this.cache.get(key)!;
    let spr: DecodedSprite | null = null;
    const v1 = this.v1[index];
    if (v1) {
      // D10: same decoder, told it is reading v1 — which is what selects the
      // u16 transparency row-offset table (spec 74 §3).
      try {
        spr = decodeSprite(v1SpriteHeader(v1), this.buf.subarray(v1.start, v1.end));
      } catch {
        spr = null;
      }
    } else {
      const entry = this.entryByIndex(index);
      if (entry) spr = this.decodeEntry(entry, this.buf);
    }
    this.cache.set(key, spr);
    return spr;
  }

  /** Is this own-index sprite an 8bpp palette sprite (DOS-palette resolution)? */
  isIndexedByIndex(index: number): boolean {
    // D10: container v1 is 8bpp palette throughout — there is no format byte.
    if (this.v1.length > 0) return index < this.v1.length;
    const entry = this.entryByIndex(index);
    return !!entry && (entry.info & 0x07) === 0x04;
  }

  /** D10: a v1 sprite's own draw offsets, for composited layers. */
  v1Offset(index: number): { x: number; y: number } | null {
    const s = this.v1[index];
    return s ? { x: s.xoff, y: s.yoff } : null;
  }

  /** Decode one data entry out of the buffer holding it. */
  private decodeEntry(entry: DataEntry, buf: Uint8Array): DecodedSprite | null {
    try {
      return decodeSprite({
        width: entry.width, height: entry.height, type: entry.info,
        colourFmt: entry.info & 0x07, containerVersion: 2, decompSize: entry.decompSize,
      }, buf.subarray(entry.cs, entry.ce));
    } catch {
      return null;
    }
  }
}

/** Fetch + parse an OpenGFX .grf from a URL (browser). */
export async function loadGrfAssets(url: string): Promise<GrfAssets> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`GRF fetch failed: ${res.status}`);
  return new GrfAssets(new Uint8Array(await res.arrayBuffer()));
}
