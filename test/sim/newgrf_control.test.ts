/**
 * Action D/7/9/6 oracle tests (P14f). Hand-computed per docs/spec/17-action-d79.md
 * (newgrf_actd/act7_9/act6.cpp).
 */

import { describe, expect, it } from 'vitest';
import {
  evalSkipCondition,
  paramSetOp,
  parseAction6,
  parseParamSet,
  parseSkipIf,
} from '../../src/sim/newgrf_control';

const u32 = (v: number): number[] => [v & 0xff, (v >> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff];
const b = (arr: number[]): Uint8Array => new Uint8Array(arr);

describe('ParamSet operations', () => {
  it('arithmetic + bitwise with uint32 wrap', () => {
    expect(paramSetOp(0x00, 5, 9)).toBe(5);
    expect(paramSetOp(0x01, 10, 5)).toBe(15);
    expect(paramSetOp(0x02, 5, 10)).toBe(0xfffffffb); // -5 mod 2^32
    expect(paramSetOp(0x03, 6, 7)).toBe(42);
    expect(paramSetOp(0x04, 0xfffffffe, 3)).toBe(4294967290); // -2 * 3 = -6
    expect(paramSetOp(0x07, 0xff00, 0x0ff0)).toBe(0x0f00);
    expect(paramSetOp(0x08, 0xf0, 0x0f)).toBe(0xff);
  });

  it('shifts: unsigned (0x05) vs signed (0x06), negative src2 = right', () => {
    expect(paramSetOp(0x05, 1, 4)).toBe(16); // left
    expect(paramSetOp(0x05, 0x100, 0xffffffff)).toBe(0x80); // src2=-1 -> >>1
    expect(paramSetOp(0x06, 0xfffffff0, 0xfffffffe)).toBe(0xfffffffc); // -16 >> 2 = -4
    expect(paramSetOp(0x06, 0xffffffff, 1)).toBe(0xfffffffe); // -1 << 1 = -2
  });

  it('division / modulo, signed + unsigned, div-by-zero returns src1', () => {
    expect(paramSetOp(0x09, 100, 7)).toBe(14);
    expect(paramSetOp(0x09, 42, 0)).toBe(42);
    expect(paramSetOp(0x0a, 0xfffffff6, 3)).toBe(0xfffffffd); // -10 / 3 = -3
    expect(paramSetOp(0x0b, 17, 5)).toBe(2);
    expect(paramSetOp(0x0c, 0xfffffff6, 3)).toBe(0xffffffff); // -10 % 3 = -1
  });
});

describe('ParamSet parse + apply', () => {
  it('assigns a constant, then computes from a param', () => {
    const params = new Map<number, number>();
    // target 5 = data (assign): src1=0xFF (const), data=1234
    expect(parseParamSet(params, b([0x0d, 5, 0x00, 0xff, 0x00, ...u32(1234)]))).toEqual({ target: 5, res: 1234, applied: true });
    expect(params.get(5)).toBe(1234);
    // target 6 = param[5] + const 1
    expect(parseParamSet(params, b([0x0d, 6, 0x01, 0x05, 0xff, ...u32(1)]))).toEqual({ target: 6, res: 1235, applied: true });
  });

  it('conditional apply (oper bit 7) skips a defined target', () => {
    const params = new Map<number, number>([[5, 1234]]);
    const r = parseParamSet(params, b([0x0d, 5, 0x80, 0xff, 0x00, ...u32(999)]));
    expect(r.applied).toBe(false);
    expect(params.get(5)).toBe(1234); // unchanged
  });

  it('defers special source (src2 == 0xFE) and patch targets (>= 0x80)', () => {
    const params = new Map<number, number>();
    expect(parseParamSet(params, b([0x0d, 0, 0x00, 0x00, 0xfe, ...u32(0)])).applied).toBe(false);
    expect(parseParamSet(params, b([0x0d, 0x8f, 0x00, 0xff, 0x00, ...u32(1)])).applied).toBe(false);
  });
});

describe('SkipIf parse + condition eval', () => {
  it('parses value/mask by paramsize', () => {
    expect(parseSkipIf(b([0x07, 0x00, 4, 0x02, ...u32(100), 3]))).toEqual({
      param: 0,
      condtype: 2,
      condVal: 100,
      mask: 0xffffffff,
      numSprites: 3,
    });
  });

  it('forces paramsize 1 for bit-test conditions (condtype < 2)', () => {
    const s = parseSkipIf(b([0x07, 0x00, 4, 0x00, 3, 2])); // paramsize byte 4 ignored -> 1
    expect(s).toEqual({ param: 0, condtype: 0, condVal: 3, mask: 0x000000ff, numSprites: 2 });
  });

  it('evaluates conditions 0x00-0x05 (unsigned compares)', () => {
    expect(evalSkipCondition(0x00, 0b1000, 3, 0xff)).toBe(true); // bit 3 set
    expect(evalSkipCondition(0x01, 0b0000, 3, 0xff)).toBe(true); // bit 3 clear
    expect(evalSkipCondition(0x02, 100, 100, 0xff)).toBe(true);
    expect(evalSkipCondition(0x03, 100, 99, 0xff)).toBe(true);
    expect(evalSkipCondition(0x04, 5, 10, 0xffffffff)).toBe(true);
    expect(evalSkipCondition(0x05, 0x80000000, 1, 0xffffffff)).toBe(true); // unsigned: 2^31 > 1
    expect(evalSkipCondition(0x06, 0, 0, 0)).toBeNull(); // GRFID: deferred
  });
});

describe('Action 6 (CfgApply) parse', () => {
  it('parses substitution records until 0xFF', () => {
    // rec0: param 2, size 1, add-with-carry (0x81), offset 4; rec1: param 3, size 2, replace, offset 10.
    const recs = parseAction6(b([0x06, 2, 0x81, 4, 3, 0x02, 10, 0xff]));
    expect(recs).toEqual([
      { paramNum: 2, size: 1, addValue: true, offset: 4 },
      { paramNum: 3, size: 2, addValue: false, offset: 10 },
    ]);
  });
});
