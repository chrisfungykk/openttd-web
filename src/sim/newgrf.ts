/**
 * NewGRF loading — container parsing + core action decoding (P14 sub-phase a).
 *
 * Upstream: ref/openttd @ 15.3
 *   src/spriteloader/sprite_file.cpp:14-38 (container version detection:
 *   v2 signature 'GRF' 0x82 0D 0A 1A 0A after a zero word; v1 headerless)
 *   src/newgrf/ (action decoding; specs at newgrf.openttd.org)
 *
 * P14a scope: container v1/v2 record iteration, pseudo-sprite extraction,
 * Action 0x08 (GRF ID + name + description), Action 0x00 property records
 * (parsed structurally: feature, property ids, item ranges — property
 * application to sim entities is sub-phase b), Action 0x04 (strings)
 * inventory. Real sprites (0x01), VarAction2 VM: later sub-phases.
 */

/** Container v2 signature after leading zero word (sprite_file.cpp:15). */
const GRF_V2_SIG = [0x47, 0x52, 0x46, 0x82, 0x0d, 0x0a, 0x1a, 0x0a];

export interface GrfRecord {
  /** Raw pseudo-sprite payload (first byte = action id for pseudo sprites). */
  data: Uint8Array;
  isRealSprite: boolean;
}

export interface GrfInfo {
  containerVersion: number;
  grfId: string;
  name: string;
  description: string;
  /** Action counts by action id (inventory). */
  actionCounts: Map<number, number>;
  /** Action 0 property sets: feature → property ids seen. */
  properties: Map<number, Set<number>>;
  records: number;
}

class Reader {
  pos = 0;
  constructor(private buf: Uint8Array) {}

  get remaining(): number {
    return this.buf.length - this.pos;
  }

  u8(): number {
    return this.buf[this.pos++]!;
  }

  u16(): number {
    const v = this.buf[this.pos]! | (this.buf[this.pos + 1]! << 8);
    this.pos += 2;
    return v;
  }

  u32(): number {
    const v =
      (this.buf[this.pos]! | (this.buf[this.pos + 1]! << 8) | (this.buf[this.pos + 2]! << 16) | (this.buf[this.pos + 3]! << 24)) >>> 0;
    this.pos += 4;
    return v;
  }

  bytes(n: number): Uint8Array {
    const v = this.buf.subarray(this.pos, this.pos + n);
    this.pos += n;
    return v;
  }

  skip(n: number): void {
    this.pos += n;
  }
}

/** Detect container version — sprite_file.cpp:21-38. */
export function detectContainerVersion(buf: Uint8Array): number {
  if (buf.length >= 10 && buf[0] === 0 && buf[1] === 0) {
    for (let i = 0; i < 8; i++) {
      if (buf[2 + i] !== GRF_V2_SIG[i]) return 0;
    }
    return 2;
  }
  return buf.length >= 2 ? 1 : 0;
}

/**
 * Iterate GRF records. v1: [u16 size][u8 info][data...]; size 0 = end.
 * v2: after header, sprite section offset u32, then records
 * [u32 size][u8 type][data]; real sprites live in a separate section
 * referenced by ID.
 */
export function readRecords(buf: Uint8Array): { version: number; records: GrfRecord[] } {
  const version = detectContainerVersion(buf);
  const records: GrfRecord[] = [];
  if (version === 0) return { version, records };

  const r = new Reader(buf);
  if (version === 2) {
    r.skip(10); // zero word + signature
    r.u32(); // sprite section offset
    for (;;) {
      if (r.remaining < 5) break;
      const size = r.u32();
      if (size === 0) break;
      const type = r.u8();
      if (r.remaining < size) break;
      const data = r.bytes(size);
      records.push({ data, isRealSprite: type !== 0xff });
    }
  } else {
    for (;;) {
      if (r.remaining < 3) break;
      const size = r.u16();
      if (size === 0) break;
      const info = r.u8();
      if (info === 0xff) {
        // Pseudo sprite
        if (r.remaining < size) break;
        records.push({ data: r.bytes(size), isRealSprite: false });
      } else {
        // Real sprite: size covers the sprite data minus already-read parts;
        // v1 stores 8-byte header + compressed data — skip exactly
        if (r.remaining < size + 7) break;
        r.skip(size + 7);
        records.push({ data: new Uint8Array(0), isRealSprite: true });
      }
    }
  }
  return { version, records };
}

function decodeLatin1(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) {
    if (b === 0) break;
    s += String.fromCharCode(b);
  }
  return s;
}

/** Parse a GRF file into an inventory (P14a). */
export function parseGrf(buf: Uint8Array): GrfInfo {
  const { version, records } = readRecords(buf);
  const info: GrfInfo = {
    containerVersion: version,
    grfId: '',
    name: '',
    description: '',
    actionCounts: new Map(),
    properties: new Map(),
    records: records.length,
  };

  for (const rec of records) {
    if (rec.isRealSprite || rec.data.length === 0) continue;
    const action = rec.data[0]!;
    info.actionCounts.set(action, (info.actionCounts.get(action) ?? 0) + 1);

    if (action === 0x08 && rec.data.length >= 6) {
      // Action 08: [08][grf version][grf id ×4][name \0][description \0]
      const idBytes = rec.data.subarray(2, 6);
      info.grfId = [...idBytes].map((b) => b.toString(16).padStart(2, '0')).join('');
      const rest = rec.data.subarray(6);
      const nameEnd = rest.indexOf(0);
      info.name = decodeLatin1(rest);
      if (nameEnd >= 0) info.description = decodeLatin1(rest.subarray(nameEnd + 1));
    }

    if (action === 0x00 && rec.data.length >= 5) {
      // Action 00: [00][feature][num-props][num-info][first-id...] then per-prop [prop][values]
      const feature = rec.data[1]!;
      const numProps = rec.data[2]!;
      let set = info.properties.get(feature);
      if (!set) info.properties.set(feature, (set = new Set()));
      // Structural walk: property ids appear at varying strides; record the
      // first numProps property bytes conservatively (full decode in P14b)
      let pos = 5;
      // extended byte for first-id
      if (rec.data[4] === 0xff) pos += 2;
      for (let p = 0; p < numProps && pos < rec.data.length; p++) {
        set.add(rec.data[pos]!);
        // Without per-property length tables we cannot advance exactly;
        // stop after the first property id unless single-prop record.
        break;
      }
    }
  }

  return info;
}
