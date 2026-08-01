/**
 * Action 14 — the NewGRF static-info tree (P1, spec 61) — pure.
 *
 * `newgrf_act14.cpp:232-450`: a nested structure of branch ('C'), binary ('B')
 * and text ('T') nodes, each `type:uint8, id:uint32`, with a zero type byte
 * ending a branch. The ids are four-character tags read as dwords.
 *
 * The property that carries the whole design is that **an unknown node is
 * skipped, not fatal** (`SkipUnknownInfo`, :343-373) — a branch is walked to
 * its terminating zero, a text leaf reads a language byte and a string, a
 * binary leaf reads its own length. Without that, one unrecognised tag
 * desynchronises the entire parse.
 */

/** `GRFParameterType` (newgrf_config.h:121-125). */
export enum GrfParamType { UintEnum = 0, Bool = 1 }
export const PTYPE_END = 2;

/** `GRFConfig::MAX_NUM_PARAMS` (newgrf_config.h:159). */
export const MAX_NUM_PARAMS = 0x80;

/** `GRFParameterInfo` (newgrf_config.h:129-156). */
export interface GrfParamInfo {
  /** Index of this parameter's declaration, and its default `param_nr`. */
  index: number;
  name: string;
  desc: string;
  minValue: number;
  maxValue: number;
  defValue: number;
  type: GrfParamType;
  /** Which of the GRF's parameter dwords this field lives in. */
  paramNr: number;
  firstBit: number;
  numBit: number;
  /** `VALU` — value → label, for enums. */
  valueNames: Map<number, string>;
}

export function emptyParamInfo(index: number): GrfParamInfo {
  return {
    index,
    name: '',
    desc: '',
    minValue: 0,
    maxValue: 0xffffffff,
    defValue: 0,
    type: GrfParamType.UintEnum,
    paramNr: index,
    firstBit: 0,
    numBit: 32,
    valueNames: new Map(),
  };
}

/** Everything Action 14 can tell us about a GRF. */
export interface GrfStaticInfo {
  name: string;
  description: string;
  url: string;
  /** `NPAR` — how many of the declared parameters are valid. */
  numValidParams: number;
  palette: number;
  version: number;
  minLoadableVersion: number;
  params: GrfParamInfo[];
}

export function emptyStaticInfo(): GrfStaticInfo {
  return {
    name: '', description: '', url: '',
    numValidParams: MAX_NUM_PARAMS, palette: 0,
    version: 0, minLoadableVersion: 0,
    params: [],
  };
}

/** A four-character tag as the dword the file stores it as. */
export function tag(s: string): number {
  return (((s.charCodeAt(0) << 24) | (s.charCodeAt(1) << 16)
    | (s.charCodeAt(2) << 8) | s.charCodeAt(3)) >>> 0);
}

const T_INFO = tag('INFO');
const T_NAME = tag('NAME');
const T_DESC = tag('DESC');
const T_URL = tag('URL_');
const T_NPAR = tag('NPAR');
const T_PALS = tag('PALS');
const T_VRSN = tag('VRSN');
const T_MINV = tag('MINV');
const T_PARA = tag('PARA');
const T_TYPE = tag('TYPE');
const T_LIMI = tag('LIMI');
const T_MASK = tag('MASK');
const T_DFLT = tag('DFLT');
const T_VALU = tag('VALU');

/** A cursor over the Action 14 payload. Every read is bounds-checked. */
class Cursor {
  pos = 0;
  constructor(readonly b: Uint8Array) {}
  get done(): boolean { return this.pos >= this.b.length; }
  u8(): number { return this.pos < this.b.length ? this.b[this.pos++]! : 0; }
  /** `ReadWord` — little-endian (newgrf_bytereader.h:45-50). */
  u16(): number { return this.u8() | (this.u8() << 8); }
  /**
   * A node **id**. The file stores the tag's four characters in order and
   * upstream compares `byteswap(ReadDWord())` against a multi-character
   * literal (`:422`) — which is exactly reading those bytes big-endian.
   * Data dwords are *not* read this way; see `leU32`.
   */
  tagId(): number {
    return ((this.u8() << 24) | (this.u8() << 16) | (this.u8() << 8) | this.u8()) >>> 0;
  }
  skip(n: number): void { this.pos = Math.min(this.pos + n, this.b.length); }
  /** A NUL-terminated Latin-1 string. */
  str(): string {
    let out = '';
    while (this.pos < this.b.length) {
      const c = this.b[this.pos++]!;
      if (c === 0) break;
      out += String.fromCharCode(c);
    }
    return out;
  }
  bytes(n: number): Uint8Array {
    const end = Math.min(this.pos + n, this.b.length);
    const out = this.b.subarray(this.pos, end);
    this.pos = end;
    return out;
  }
}

/**
 * A dword out of a binary leaf's payload — **little-endian**, because those go
 * through `ReadDWord` (`TryReadUint32LE`). Only node ids are read big-endian.
 */
function leU32(b: Uint8Array, off = 0): number {
  return (((b[off + 3] ?? 0) << 24) | ((b[off + 2] ?? 0) << 16)
    | ((b[off + 1] ?? 0) << 8) | (b[off] ?? 0)) >>> 0;
}

/**
 * `SkipUnknownInfo` (:343-373) — consume a node of unknown id without losing
 * alignment. Returns false only on an unrecognised *node type*, which is the
 * one thing that genuinely cannot be skipped.
 */
function skipNode(c: Cursor, type: number): boolean {
  switch (String.fromCharCode(type)) {
    case 'C': {
      let t = c.u8();
      while (t !== 0 && !c.done) {
        c.tagId(); // the id
        if (!skipNode(c, t)) return false;
        t = c.u8();
      }
      return true;
    }
    case 'T':
      c.u8();   // language
      c.str();  // the text
      return true;
    case 'B':
      c.skip(c.u16());
      return true;
    default:
      return false;
  }
}

/** One parameter's `VALU` branch: child id = the value, text = its label. */
function readValueNames(c: Cursor, into: Map<number, string>): boolean {
  let type = c.u8();
  while (type !== 0 && !c.done) {
    const id = c.tagId();
    if (String.fromCharCode(type) === 'T') {
      c.u8();
      into.set(id, c.str());
    } else if (!skipNode(c, type)) {
      return false;
    }
    type = c.u8();
  }
  return true;
}

/** One `PARA` child: the parameter at index `id`. */
function readParameter(c: Cursor, p: GrfParamInfo): boolean {
  let type = c.u8();
  while (type !== 0 && !c.done) {
    const id = c.tagId();
    const kind = String.fromCharCode(type);

    if (kind === 'T' && (id === T_NAME || id === T_DESC)) {
      c.u8(); // language
      const text = c.str();
      if (id === T_NAME) p.name = text; else p.desc = text;
    } else if (kind === 'B') {
      const len = c.u16();
      const data = c.bytes(len);
      switch (id) {
        case T_TYPE:
          // Only 0/1 are types; anything else is ignored, not fatal (:156-160).
          if (len === 1 && (data[0] ?? PTYPE_END) < PTYPE_END) p.type = data[0]! as GrfParamType;
          break;
        case T_LIMI: {
          // uint/enum only, and incoherent bounds are ignored (:169-183).
          if (p.type !== GrfParamType.UintEnum || len !== 8) break;
          const min = leU32(data, 0);
          const max = leU32(data, 4);
          if (min <= max) { p.minValue = min; p.maxValue = max; }
          break;
        }
        case T_MASK: {
          if (len < 1 || len > 3) break;
          const nr = data[0]!;
          if (nr >= MAX_NUM_PARAMS) break;
          p.paramNr = nr;
          // The clamps stop a malformed mask addressing past its own dword.
          if (len >= 2) p.firstBit = Math.min(data[1]!, 31);
          if (len >= 3) p.numBit = Math.min(data[2]!, 32 - p.firstBit);
          break;
        }
        case T_DFLT:
          if (len === 4) p.defValue = leU32(data, 0);
          break;
        default:
          break; // unknown binary leaf: already consumed by its own length
      }
    } else if (kind === 'C' && id === T_VALU) {
      if (!readValueNames(c, p.valueNames)) return false;
    } else if (!skipNode(c, type)) {
      return false;
    }
    type = c.u8();
  }
  return true;
}

/** The `PARA` branch: one child per parameter, keyed by index. */
function readParameters(c: Cursor, info: GrfStaticInfo): boolean {
  let type = c.u8();
  while (type !== 0 && !c.done) {
    const id = c.tagId();
    if (String.fromCharCode(type) === 'C') {
      const p = emptyParamInfo(id);
      if (!readParameter(c, p)) return false;
      info.params.push(p);
    } else if (!skipNode(c, type)) {
      return false;
    }
    type = c.u8();
  }
  return true;
}

/** The `INFO` branch. */
function readInfo(c: Cursor, info: GrfStaticInfo): boolean {
  let type = c.u8();
  while (type !== 0 && !c.done) {
    const id = c.tagId();
    const kind = String.fromCharCode(type);

    if (kind === 'T' && (id === T_NAME || id === T_DESC || id === T_URL)) {
      c.u8(); // language
      const text = c.str();
      if (id === T_NAME) info.name = text;
      else if (id === T_DESC) info.description = text;
      else info.url = text;
    } else if (kind === 'B') {
      const len = c.u16();
      const data = c.bytes(len);
      if (id === T_NPAR && len === 1) info.numValidParams = Math.min(data[0]!, MAX_NUM_PARAMS);
      else if (id === T_PALS && len === 1) info.palette = data[0]!;
      else if (id === T_VRSN && len === 4) info.version = leU32(data, 0);
      else if (id === T_MINV && len === 4) info.minLoadableVersion = leU32(data, 0);
    } else if (kind === 'C' && id === T_PARA) {
      if (!readParameters(c, info)) return false;
    } else if (!skipNode(c, type)) {
      return false;
    }
    type = c.u8();
  }
  return true;
}

/**
 * Parse an Action 14 payload (the bytes *after* the `0x14` action byte).
 *
 * A malformed tree yields whatever was read before the problem rather than
 * throwing: upstream treats Action 14 as advisory, and a GRF whose static info
 * is broken still loads and runs.
 */
export function parseAction14(payload: Uint8Array): GrfStaticInfo {
  const info = emptyStaticInfo();
  const c = new Cursor(payload);
  let type = c.u8();
  while (type !== 0 && !c.done) {
    const id = c.tagId();
    if (String.fromCharCode(type) === 'C' && id === T_INFO) {
      if (!readInfo(c, info)) break;
    } else if (!skipNode(c, type)) {
      break;
    }
    type = c.u8();
  }
  return info;
}

/* ------------------------------------------------------ parameter packing */

/**
 * `GRFConfig::GetValue` (newgrf_config.cpp:164-173).
 *
 * The `numBit === 32` special case is not defensive noise: the mask is
 * `(1 << n) - 1`, which overflows at 32, so the full-dword case has to be
 * handled on its own.
 */
export function getParamValue(params: readonly number[], info: GrfParamInfo): number {
  if (info.paramNr >= params.length) return 0;
  const word = params[info.paramNr] ?? 0;
  if (info.numBit === 32) return word >>> 0;
  return (word >>> info.firstBit) & (((1 << info.numBit) >>> 0) - 1);
}

/** `GRFConfig::SetValue` (:180-196) — clamped, and growing the dword array. */
export function setParamValue(
  params: number[], info: GrfParamInfo, value: number,
): void {
  const v = Math.min(Math.max(value, info.minValue), info.maxValue) >>> 0;
  while (params.length <= info.paramNr) params.push(0);
  if (info.numBit === 32) {
    params[info.paramNr] = v;
    return;
  }
  const mask = ((((1 << info.numBit) >>> 0) - 1) << info.firstBit) >>> 0;
  const word = params[info.paramNr] ?? 0;
  params[info.paramNr] = (((word & ~mask) >>> 0) | ((v << info.firstBit) & mask)) >>> 0;
}

/**
 * `SetParameterDefaults` (:200-215): write every declared parameter's default
 * through `setParamValue`, so a GRF with defaults arrives configured rather
 * than zeroed.
 */
export function setParameterDefaults(info: GrfStaticInfo): number[] {
  const params: number[] = [];
  for (const p of info.params) setParamValue(params, p, p.defValue);
  return params;
}

/** The label for a value, where `VALU` supplied one. */
export function paramValueLabel(p: GrfParamInfo, value: number): string {
  return p.valueNames.get(value) ?? String(value);
}
