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
 *
 * P14b adds exact Action 0x00 property decoding + application to the train roster
 * (feature 0x00) — spec docs/spec/11-newgrf-act0.md.
 */

import { EngineClass, RAIL_ENGINES, RailVehType, type RailEngineSpec } from './data/rail_engines';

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
  /** Feature 0x00 (trains) overrides: engine id → full overridden spec. */
  trainOverrides: Map<number, RailEngineSpec>;
  /** True if an unknown property disabled the GRF (CIR_UNKNOWN, act0.cpp:112-139). */
  disabled: boolean;
  records: number;
}

export class Reader {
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

  /** ExtendedByte — newgrf_bytereader.h:56-60. Byte, or word if that byte is 0xFF. */
  extByte(): number {
    const b = this.u8();
    return b === 0xff ? this.u16() : b;
  }

  /** ReadVarSize — read a 1/2/4-byte little-endian value. */
  varSize(n: 1 | 2 | 4): number {
    return n === 1 ? this.u8() : n === 2 ? this.u16() : this.u32();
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
    // P2 fix: a v2 container carries a compression byte after the offset, and
    // then a 4-byte sentinel "first sprite" that upstream skips outright
    // (newgrf.cpp:1317-1335). Missing either desynchronises every record — which
    // is why the v2 path had never produced any (the existing P14a tests all use
    // v1 containers, so nothing caught it until P2 needed real v2 records).
    r.u8(); // compression; non-zero means a format we cannot read
    if (r.remaining >= 5) {
      const firstSize = r.u32();
      const firstType = r.u8();
      if (firstSize === 4 && firstType === 0xff) r.skip(4);
      else r.pos -= 5; // not the sentinel — put it back and read it as a record
    }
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
        // Real sprite. D10 (spec 74 §2): `size - 8` is the *encoded* length only
        // for a compressed sprite (type bit 0x02); for an uncompressed one it is
        // the **decompressed** size, and the encoded extent can only be found by
        // walking the run-length stream (`SkipSpriteData`, spritecache.cpp:104).
        // The old `size + 7` skip was right for compressed sprites and wrong for
        // every other one, which desynchronised the walk — and with it every
        // sprite id the Action 5 override table depends on.
        if (r.remaining < 7) break;
        const type = info;
        r.skip(7); // height, width, x/y offsets — the walk needs none of them
        const payload = size - 8;
        if (payload < 0) break;
        let encoded: number;
        if ((type & 0x02) !== 0) {
          encoded = payload;
        } else {
          // `payload` is the decompressed size and is passed as-is, including
          // zero — upstream skips nothing for a zero-length sprite
          // (spritecache.cpp:652 → SkipSpriteData's `while (num > 0)`).
          // Substituting width × height here would walk bytes belonging to the
          // next record and desynchronise the walk, and it would disagree with
          // readV1Sprites, which reads the same positions.
          const end = skipRleData(buf, r.pos, payload);
          if (end < 0) break;
          encoded = end - r.pos;
        }
        if (r.remaining < encoded) break;
        r.skip(encoded);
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

/** Feature id for rail vehicles (GSF_TRAINS). */
const GSF_TRAINS = 0x00;

/** Traction-type value → EngineClass — spec 11 (prop 0x19). */
function tractionToClass(v: number): EngineClass {
  if (v <= 0x07) return EngineClass.Steam;
  if (v <= 0x27) return EngineClass.Diesel;
  if (v <= 0x2f) return EngineClass.Electric;
  if (v <= 0x37) return EngineClass.Monorail;
  return EngineClass.Maglev;
}

/**
 * Read one train property item value and apply it to `draft` (if present).
 * Consumes exactly the property's byte width regardless of mapping so decoding
 * stays aligned. Returns false for an unknown property (→ CIR_UNKNOWN, disable
 * the GRF). Sizes/targets per docs/spec/11-newgrf-act0.md
 * (newgrf_act0_trains.cpp:29-354 + newgrf_act0.cpp:33-66 common).
 */
function readTrainProp(r: Reader, prop: number, draft: RailEngineSpec | undefined): boolean {
  switch (prop) {
    // --- train-specific ---
    case 0x05: { const v = r.u8(); if (draft) draft.railType = v & 0x03; return true; }
    case 0x08: r.u8(); return true;
    case 0x09: { const v = r.u16(); if (draft) draft.maxSpeed = v; return true; }
    case 0x0b: { const v = r.u16(); if (draft) draft.power = v; return true; }
    case 0x0d: { const v = r.u8(); if (draft) draft.runningCostFactor = v; return true; }
    case 0x0e: r.u32(); return true;
    case 0x12: r.u8(); return true;
    case 0x13: { const v = r.u8(); if (draft) draft.vehType = v !== 0 ? RailVehType.MultiHead : RailVehType.SingleHead; return true; }
    case 0x14: { const v = r.u8(); if (draft) draft.capacity = v; return true; }
    case 0x15: r.u8(); return true;
    case 0x16: { const v = r.u8(); if (draft) draft.weight = (draft.weight & 0xff00) | v; return true; }
    case 0x17: { const v = r.u8(); if (draft) draft.costFactor = v; return true; }
    case 0x18: r.u8(); return true;
    case 0x19: { const v = r.u8(); if (draft) draft.engClass = tractionToClass(v); return true; }
    case 0x1a: r.extByte(); return true;
    case 0x1b: r.u16(); return true;
    case 0x1c: r.u8(); return true;
    case 0x1d: r.u32(); return true;
    case 0x1e: r.u8(); return true;
    case 0x1f: r.u8(); return true;
    case 0x20: r.u8(); return true;
    case 0x21: r.u8(); return true;
    case 0x22: r.u8(); return true;
    case 0x23: r.u8(); return true;
    case 0x24: { const v = r.u8(); if (draft) draft.weight = (draft.weight & 0x00ff) | (v << 8); return true; }
    case 0x25: r.u8(); return true;
    case 0x26: r.u8(); return true;
    case 0x27: r.u8(); return true;
    case 0x28: r.u16(); return true;
    case 0x29: r.u16(); return true;
    case 0x2a: r.u32(); return true;
    case 0x2b: r.u16(); return true;
    case 0x2c: { const n = r.u8(); r.skip(n); return true; }
    case 0x2d: { const n = r.u8(); r.skip(n); return true; }
    case 0x2e: r.u16(); return true;
    case 0x2f: r.u16(); return true;
    case 0x30: r.u32(); return true;
    case 0x31: r.u8(); return true;
    case 0x32: r.u16(); return true;
    case 0x33: { const n = r.u16(); r.skip(n * 2); return true; }
    case 0x34: { const n = r.u8(); r.skip(n); return true; }
    // --- common vehicle (shared) ---
    case 0x00: { const v = r.u16(); if (draft) draft.introDate = v; return true; }
    case 0x02: r.u8(); return true;
    case 0x03: { const v = r.u8(); if (draft) draft.lifeLength = v; return true; }
    case 0x04: { const v = r.u8(); if (draft) draft.baseLife = v; return true; }
    case 0x06: { const v = r.u8(); if (draft) draft.climates = v; return true; }
    case 0x07: r.u8(); return true;
    default: return false; // CIR_UNKNOWN → DisableGrf
  }
}

interface Act0Decode {
  drafts: Map<number, RailEngineSpec>;
  disabled: boolean;
}

/**
 * Decode one Action 0 record for the train feature into `acc`. Non-train
 * features are inventory-only (feature-specific size tables are follow-up).
 * The generic header is FeatureChangeInfo (newgrf_act0.cpp:172-215).
 */
function decodeAction0(rec: GrfRecord, base: readonly RailEngineSpec[], propsSeen: Map<number, Set<number>>, acc: Act0Decode): void {
  const r = new Reader(rec.data);
  r.u8(); // action id 0x00
  if (r.remaining < 3) return;
  const feature = r.u8();
  const numProps = r.u8();
  const numInfo = r.u8();
  const firstId = r.extByte();

  let set = propsSeen.get(feature);
  if (!set) propsSeen.set(feature, (set = new Set()));

  if (feature !== GSF_TRAINS) return; // inventory-only for other features in P14b

  for (let p = 0; p < numProps; p++) {
    if (r.remaining < 1) return;
    const prop = r.u8();
    set.add(prop);
    for (let i = 0; i < numInfo; i++) {
      const id = firstId + i;
      let draft = acc.drafts.get(id);
      if (!draft && id < base.length) {
        draft = { ...base[id]! };
        acc.drafts.set(id, draft);
      }
      // id >= base.length: consume bytes only (new-engine creation deferred).
      const known = readTrainProp(r, prop, draft);
      if (!known) {
        acc.disabled = true;
        acc.drafts.clear(); // DisableGrf discards the whole GRF's changes
        return;
      }
    }
  }
}

/**
 * Apply decoded train overrides onto a base roster, returning a new roster with
 * each overridden engine id replaced. Non-overridden entries are shared by ref.
 */
export function applyTrainOverrides(
  base: readonly RailEngineSpec[],
  overrides: Map<number, RailEngineSpec>,
): RailEngineSpec[] {
  return base.map((e) => overrides.get(e.id) ?? e);
}

/** Parse a GRF file into an inventory (P14a) + decoded train overrides (P14b). */
export function parseGrf(buf: Uint8Array, base: readonly RailEngineSpec[] = RAIL_ENGINES): GrfInfo {
  const { version, records } = readRecords(buf);
  const info: GrfInfo = {
    containerVersion: version,
    grfId: '',
    name: '',
    description: '',
    actionCounts: new Map(),
    properties: new Map(),
    trainOverrides: new Map(),
    disabled: false,
    records: records.length,
  };

  const acc: Act0Decode = { drafts: info.trainOverrides, disabled: false };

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

    if (action === 0x00 && rec.data.length >= 5 && !acc.disabled) {
      decodeAction0(rec, base, info.properties, acc);
    }
  }

  info.disabled = acc.disabled;
  return info;
}

/* --------------------------------------------- D10 (spec 74): container v1 */

/** One inline v1 real sprite: its header and where its data sits. */
export interface V1Sprite {
  /** Index among the file's real sprites, in order — the id every layer uses. */
  index: number;
  width: number;
  height: number;
  xoff: number;
  yoff: number;
  /** The sprite's type byte: 0x02 compressed, 0x08 transparency-row-table. */
  type: number;
  /** Decompressed byte length (spec 74 §2). */
  decompSize: number;
  /** [start, end) of the encoded data in the buffer. */
  start: number;
  end: number;
}

const i16 = (v: number): number => ((v & 0xffff) << 16) >> 16;

/**
 * Walk a run-length stream until `remaining` decompressed bytes have been
 * produced, returning the offset just past its last encoded byte (or -1 if the
 * stream runs out). This is `SkipSpriteData` (spritecache.cpp:104-123), and it
 * is the only way to find where an *uncompressed* v1 sprite ends.
 */
function skipRleData(buf: Uint8Array, start: number, remaining: number): number {
  let p = start;
  let left = remaining;
  while (left > 0) {
    if (p >= buf.length) return -1;
    const code = (buf[p++]! << 24) >> 24; // int8
    if (code >= 0) {
      const size = code === 0 ? 0x80 : code;
      if (size > left) return -1;
      left -= size;
      p += size;
    } else {
      // Upstream's `num` is unsigned, so an over-long back-reference wraps and
      // it reads until the file ends — i.e. it fails. Ours would instead drive
      // `left` negative and exit quietly with a short `encoded`, which
      // desynchronises the walk on malformed input rather than rejecting it.
      const size = -(code >> 3);
      if (size > left) return -1;
      left -= size;
      p += 1; // the back-reference's low byte
    }
    if (p > buf.length) return -1;
  }
  return p;
}

/**
 * Walk a container-v1 file's real sprites (spec 74 §1-§2).
 *
 * A v1 GRF has no data section: each real sprite sits **inline** after its own
 * header. The record walk (`readRecords`) skips them by size to keep the
 * pseudo-sprite stream aligned; this reads the same positions for their pixels,
 * so the two agree on ordering by construction.
 */
export function readV1Sprites(buf: Uint8Array): V1Sprite[] {
  if (detectContainerVersion(buf) !== 1) return [];
  const out: V1Sprite[] = [];
  const r = new Reader(buf);
  let index = 0;

  for (;;) {
    if (r.remaining < 3) break;
    // The size field is a WORD in v1 and a DWORD in v2 — the single difference
    // that makes one walk unable to read the other (spritecache.cpp:619).
    const num = r.u16();
    if (num === 0) break;
    const grfType = r.u8();

    if (grfType === 0xff) {
      if (r.remaining < num) break;
      r.skip(num);
      continue;
    }

    // The v1 sprite header: height is one byte, width two — the reverse of what
    // a symmetric reader would guess (grf.cpp:233-236).
    if (r.remaining < 7) break;
    const type = grfType;
    const height = r.u8();
    const width = r.u16();
    const xoff = i16(r.u16());
    const yoff = i16(r.u16());
    // Bit 0x02 changes what `num - 8` means (grf.cpp:245-246 + spritecache.cpp
    // :104-123, `SkipSpriteData`):
    //  - set   → the sprite is compressed, `num - 8` is its **encoded** length,
    //            and the decompressed size must be computed as width × height;
    //  - clear → `num - 8` is the **decompressed** size, and the encoded extent
    //            is only found by walking the run-length stream.
    // Assuming `num - 8` is the encoded length either way desynchronises the
    // walk for every uncompressed sprite.
    const payload = num - 8;
    if (payload < 0) break;
    const start = r.pos;
    let encoded: number;
    let decompSize: number;
    if ((type & 0x02) !== 0) {
      encoded = payload;
      decompSize = width * height;
    } else {
      decompSize = payload;
      const end = skipRleData(buf, start, payload);
      if (end < 0) break;
      encoded = end - start;
    }
    if (r.remaining < encoded) break;
    r.skip(encoded);
    out.push({ index: index++, width, height, xoff, yoff, type, decompSize, start, end: start + encoded });
  }
  return out;
}

/** A decode header for one v1 sprite — v1 is always 8bpp palette (§2). */
export function v1SpriteHeader(s: V1Sprite): {
  width: number; height: number; type: number; colourFmt: number;
  containerVersion: number; decompSize: number;
} {
  return {
    width: s.width, height: s.height, type: s.type,
    colourFmt: 0x04, // SpriteComponent.Palette — v1 has no colour-format byte
    containerVersion: 1,
    decompSize: s.decompSize,
  };
}
