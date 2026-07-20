/**
 * NewGRF control-flow actions D / 7 / 9 / 6 — P14f. Pure, deterministic.
 *
 * Exact port. Spec: docs/spec/17-action-d79.md.
 * Upstream: ref/openttd @ 15.3
 *   src/newgrf/newgrf_actd.cpp:182-483 (ParamSet)
 *   src/newgrf/newgrf_act7_9.cpp:116-338 (SkipIf)
 *   src/newgrf/newgrf_act6.cpp:21-111 (CfgApply)
 *
 * Arithmetic + conditional control flow only; global/patch-var reads, GRM, cross-GRF
 * params and the actual skip/sprite-mutation execution are wiring layers on top.
 */

import { Reader } from './newgrf';

// ---------------------------------------------------------------------------
// Action D — ParamSet
// ---------------------------------------------------------------------------

/** Apply a ParamSet operation to two uint32 operands (actd.cpp:341-419). */
export function paramSetOp(oper: number, src1: number, src2: number): number {
  const s1 = src1 >>> 0;
  const s2 = src2 >>> 0;
  const i1 = s1 | 0;
  const i2 = s2 | 0;
  switch (oper) {
    case 0x00: return s1;
    case 0x01: return (s1 + s2) >>> 0;
    case 0x02: return (s1 - s2) >>> 0;
    case 0x03: return Math.imul(s1, s2) >>> 0;
    case 0x04: return Math.imul(i1, i2) >>> 0;
    case 0x05: return (i2 < 0 ? s1 >>> -i2 : (s1 << (s2 & 0x1f)) >>> 0) >>> 0;
    case 0x06: return (i2 < 0 ? i1 >> -i2 : i1 << (s2 & 0x1f)) >>> 0;
    case 0x07: return (s1 & s2) >>> 0;
    case 0x08: return (s1 | s2) >>> 0;
    case 0x09: return (s2 === 0 ? s1 : Math.floor(s1 / s2)) >>> 0;
    case 0x0a: return (s2 === 0 ? s1 : Math.trunc(i1 / i2)) >>> 0;
    case 0x0b: return (s2 === 0 ? s1 : s1 % s2) >>> 0;
    case 0x0c: return (s2 === 0 ? s1 : i1 % i2) >>> 0;
    default: return s1; // unknown op: upstream skips (leaves target unchanged)
  }
}

export interface ParamSetResult {
  target: number;
  res: number;
  /** False when a deferred source/target (0xFE special, global var, target ≥ 0x80) was hit. */
  applied: boolean;
}

/** Resolve a ParamSet source operand; null = deferred (global/special). */
function resolveSource(src: number, data: number, params: Map<number, number>): number | null {
  if (src === 0xff) return data >>> 0;
  if (src < 0x80) return (params.get(src) ?? 0) >>> 0;
  return null; // 0x80-0xFE global/special reads: deferred
}

/** Parse + apply an Action D pseudo-sprite (data[0] = 0x0D) against `params`. */
export function parseParamSet(params: Map<number, number>, data: Uint8Array): ParamSetResult {
  const r = new Reader(data);
  r.u8(); // action id
  const target = r.u8();
  let oper = r.u8();
  const src1 = r.u8();
  const src2 = r.u8();
  const dword = r.remaining >= 4 ? r.u32() : 0;

  const onlyIfUndefined = (oper & 0x80) !== 0;
  oper &= 0x7f;

  // src2 == 0xFE selects a special src1 (patch var / GRM / cross-GRF) — deferred.
  if (src2 === 0xfe) return { target, res: 0, applied: false };

  const a = resolveSource(src1, dword, params);
  const b = resolveSource(src2, dword, params);
  if (a === null || b === null) return { target, res: 0, applied: false };

  const res = paramSetOp(oper, a, b);

  if (target >= 0x80) return { target, res, applied: false }; // patch globals: deferred
  if (onlyIfUndefined && params.has(target)) return { target, res, applied: false };
  params.set(target, res);
  return { target, res, applied: true };
}

// ---------------------------------------------------------------------------
// Action 7 / 9 — SkipIf
// ---------------------------------------------------------------------------

export interface SkipIf {
  param: number;
  condtype: number;
  condVal: number;
  mask: number;
  numSprites: number;
}

/** Parse an Action 7/9 pseudo-sprite (data[0] = 0x07 or 0x09). */
export function parseSkipIf(data: Uint8Array): SkipIf {
  const r = new Reader(data);
  r.u8(); // action id
  const param = r.u8();
  let paramsize = r.u8();
  const condtype = r.u8();
  if (condtype < 2) paramsize = 1; // bit tests are byte-sized

  let condVal: number;
  let mask: number;
  if (paramsize === 8) {
    condVal = r.u32();
    mask = r.u32();
  } else if (paramsize === 4) {
    condVal = r.u32();
    mask = 0xffffffff;
  } else if (paramsize === 2) {
    condVal = r.u16();
    mask = 0x0000ffff;
  } else {
    condVal = r.u8();
    mask = 0x000000ff;
  }
  const numSprites = r.u8();
  return { param, condtype, condVal: condVal >>> 0, mask: mask >>> 0, numSprites };
}

/** Evaluate a SkipIf condition (0x00-0x05) against a param value; null = deferred. */
export function evalSkipCondition(condtype: number, paramValue: number, condVal: number, mask: number): boolean | null {
  const pv = paramValue >>> 0;
  const cv = condVal >>> 0;
  const masked = (pv & mask) >>> 0;
  switch (condtype) {
    case 0x00: return (pv & (1 << (cv & 31))) !== 0;
    case 0x01: return (pv & (1 << (cv & 31))) === 0;
    case 0x02: return masked === cv;
    case 0x03: return masked !== cv;
    case 0x04: return masked < cv;
    case 0x05: return masked > cv;
    default: return null; // GRFID / cargo / rail-road-type conditions: deferred
  }
}

// ---------------------------------------------------------------------------
// Action 6 — CfgApply
// ---------------------------------------------------------------------------

export interface CfgApplyRecord {
  paramNum: number;
  size: number;
  /** Add-with-carry (bit 7 of param_size) vs. replace. */
  addValue: boolean;
  offset: number;
}

/** Parse an Action 6 pseudo-sprite (data[0] = 0x06) into its substitution records. */
export function parseAction6(data: Uint8Array): CfgApplyRecord[] {
  const r = new Reader(data);
  r.u8(); // action id
  const records: CfgApplyRecord[] = [];
  for (;;) {
    if (r.remaining < 1) break;
    const paramNum = r.u8();
    if (paramNum === 0xff) break;
    const sizeByte = r.u8();
    const offset = r.extByte();
    records.push({ paramNum, size: sizeByte & 0x7f, addValue: (sizeByte & 0x80) !== 0, offset });
  }
  return records;
}
