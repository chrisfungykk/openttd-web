/**
 * NewGRF VarAction2 (deterministic sprite group) evaluation VM — P14c.
 *
 * Exact port of the evaluation engine. Spec: docs/spec/12-varaction2.md.
 * Upstream: ref/openttd @ 15.3
 *   src/newgrf_spritegroup.cpp:137-179 (EvalAdjustT)
 *   src/newgrf_spritegroup.cpp:186-246 (DeterministicSpriteGroup::Resolve)
 *   src/newgrf_spritegroup.h:93-142 (enums + adjust struct)
 *
 * Pure, deterministic, integer-only (sim boundary): variable reads come through
 * a caller-supplied VariableProvider, and range payloads are generic, so the VM
 * is testable in isolation. Binding real game variables and Action 1/2/3 sprite
 * group linkage are follow-up wiring layers.
 */

/** Operation codes — spritegroup.h:105-129 (enum order = GRF encoding). */
export enum Var2Op {
  Add = 0, Sub, Smin, Smax, Umin, Umax, Sdiv, Smod, Udiv, Umod, Mul, And, Or, Xor,
  Sto, Rst, Stop, Ror, Scmp, Ucmp, Shl, Shr, Sar,
}

/** Operand post-process type — spritegroup.h:99-103. */
export enum Var2Type { None = 0, Div, Mod }

export interface Var2Adjust {
  operation: Var2Op;
  type: Var2Type;
  variable: number;
  parameter: number;
  shiftNum: number;
  andMask: number;
  addVal: number;
  divmodVal: number;
  /** Subroutine index for variable 0x7E (resolved via ctx.subroutine). */
  subroutine?: number;
}

export interface Var2Range<G> {
  low: number;
  high: number;
  group: G;
}

export interface Var2Group<G> {
  /** Value width in bytes: 1, 2 or 4. */
  sizeBytes: 1 | 2 | 4;
  adjusts: Var2Adjust[];
  ranges: Var2Range<G>[];
  defaultGroup: G;
  /** When set, the group yields a calculated callback (value & 0x7FFF), not a group. */
  calculatedResult?: boolean;
  /** Group used when a variable is unavailable (upstream error_group). Defaults to defaultGroup. */
  errorGroup?: G;
}

export interface VarRead {
  value: number;
  available: boolean;
}

export interface Var2Context {
  /** Read a variable. For 0x7B the caller passes lastValue as `param`. */
  getVariable(variable: number, param: number): VarRead;
  /** Temp registers (0x110, int32), cleared per top-level resolve if omitted. */
  temp?: Int32Array;
  /** Persistent storage (STOP / variable 0x7C). */
  persistent?: Map<number, number>;
  /** Resolver for subroutine calls (variable 0x7E). */
  subroutine?(index: number): VarRead;
}

export interface Var2Result<G> {
  /** Final accumulator (width-truncated, unsigned). */
  value: number;
  calculated: boolean;
  /** Callback value (value & 0x7FFF) when `calculated`; else undefined. */
  callback?: number;
  /** Selected group when not calculated. */
  group: G | null;
}

/** DSG_SIZE code (0/1/2) → byte width (spritegroup.h:93-97). */
export function dsgSizeToBytes(code: number): 1 | 2 | 4 {
  return code === 0 ? 1 : code === 1 ? 2 : 4;
}

const TEMP_REGISTERS = 0x110;

function rotr32(x: number, n: number): number {
  x >>>= 0;
  n &= 31;
  return n === 0 ? x >>> 0 : ((x >>> n) | (x << (32 - n))) >>> 0;
}

/**
 * Evaluate one adjust against the running accumulator `last` (already width-U)
 * and the freshly-read `rawValue` (full uint32). Returns the new accumulator
 * (width-truncated unsigned). EvalAdjustT, cpp:137-179.
 */
export function evalAdjust(
  adjust: Var2Adjust,
  last: number,
  rawValue: number,
  bytes: 1 | 2 | 4,
  temp?: Int32Array,
  persistent?: Map<number, number>,
): number {
  const mask = bytes === 1 ? 0xff : bytes === 2 ? 0xffff : 0xffffffff;
  const U = (x: number): number => (bytes === 4 ? x >>> 0 : (x & mask) >>> 0);
  const S = (x: number): number =>
    bytes === 4 ? x | 0 : bytes === 2 ? ((x & 0xffff) << 16) >> 16 : ((x & 0xff) << 24) >> 24;

  // Operand pipeline (cpp:141-150).
  let v = (rawValue >>> adjust.shiftNum) >>> 0;
  v = (v & adjust.andMask) >>> 0;
  if (adjust.type !== Var2Type.None) {
    const d = S(adjust.divmodVal);
    if (d !== 0) {
      const sum = (S(v) + S(adjust.addVal)) | 0;
      v = (adjust.type === Var2Type.Div ? Math.trunc(sum / d) : sum % d) >>> 0;
    }
  }

  const n = v & 0x1f;
  switch (adjust.operation) {
    case Var2Op.Add: return U(last + v);
    case Var2Op.Sub: return U(last - v);
    case Var2Op.Smin: return U(Math.min(S(last), S(v)));
    case Var2Op.Smax: return U(Math.max(S(last), S(v)));
    case Var2Op.Umin: return U(Math.min(U(last), U(v)));
    case Var2Op.Umax: return U(Math.max(U(last), U(v)));
    case Var2Op.Sdiv: { const d = S(v); return U(d === 0 ? S(last) : Math.trunc(S(last) / d)); }
    case Var2Op.Smod: { const d = S(v); return U(d === 0 ? S(last) : S(last) % d); }
    case Var2Op.Udiv: { const d = U(v); return U(d === 0 ? U(last) : Math.floor(U(last) / d)); }
    case Var2Op.Umod: { const d = U(v); return U(d === 0 ? U(last) : U(last) % d); }
    case Var2Op.Mul: return bytes === 4 ? Math.imul(last, v) >>> 0 : U(last * v);
    case Var2Op.And: return U(last & v);
    case Var2Op.Or: return U(last | v);
    case Var2Op.Xor: return U(last ^ v);
    case Var2Op.Sto: {
      const idx = U(v);
      if (temp && idx < temp.length) temp[idx] = S(last) | 0;
      return U(last);
    }
    case Var2Op.Rst: return U(v);
    case Var2Op.Stop: {
      if (persistent) persistent.set(U(v), S(last) | 0);
      return U(last);
    }
    case Var2Op.Ror: return U(rotr32(U(last), n));
    case Var2Op.Scmp: { const a = S(last), b = S(v); return a === b ? 1 : a < b ? 0 : 2; }
    case Var2Op.Ucmp: { const a = U(last), b = U(v); return a === b ? 1 : a < b ? 0 : 2; }
    case Var2Op.Shl: return U((U(last) << n) >>> 0);
    case Var2Op.Shr: return U(U(last) >>> n);
    case Var2Op.Sar: return U(S(last) >> n);
    default: return U(v);
  }
}

/** Resolve a deterministic sprite group to its final value + selected result. */
export function resolveVar2<G>(group: Var2Group<G>, ctx: Var2Context): Var2Result<G> {
  const bytes = group.sizeBytes;
  const temp = ctx.temp ?? new Int32Array(TEMP_REGISTERS);
  let last = 0;

  for (const adjust of group.adjusts) {
    let read: VarRead;
    if (adjust.variable === 0x7e) {
      read = ctx.subroutine ? ctx.subroutine(adjust.subroutine ?? 0) : { value: 0xffff, available: false };
    } else if (adjust.variable === 0x7b) {
      read = ctx.getVariable(adjust.parameter, last >>> 0);
    } else {
      read = ctx.getVariable(adjust.variable, adjust.parameter);
    }
    if (!read.available) {
      return { value: last >>> 0, calculated: false, group: group.errorGroup ?? group.defaultGroup };
    }
    last = evalAdjust(adjust, last, read.value >>> 0, bytes, temp, ctx.persistent);
  }

  const value = last >>> 0;

  if (group.calculatedResult) {
    return { value, calculated: true, callback: value & 0x7fff, group: null };
  }

  let matched: G | null = null;
  for (const r of group.ranges) {
    if (r.low <= value && value <= r.high) {
      matched = r.group;
      break;
    }
  }
  return { value, calculated: false, group: matched ?? group.defaultGroup };
}
