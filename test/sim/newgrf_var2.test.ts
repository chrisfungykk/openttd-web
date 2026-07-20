/**
 * VarAction2 VM oracle tests (P14c). Hand-computed expected values per
 * docs/spec/12-varaction2.md (newgrf_spritegroup.cpp:137-246).
 */

import { describe, expect, it } from 'vitest';
import {
  Var2Op,
  Var2Type,
  type Var2Adjust,
  type Var2Context,
  type Var2Group,
  evalAdjust,
  resolveVar2,
} from '../../src/sim/newgrf_var2';

/** Build an adjust with pass-through defaults (no shift, full and-mask, ADD). */
function A(o: Partial<Var2Adjust>): Var2Adjust {
  return {
    operation: Var2Op.Add,
    type: Var2Type.None,
    variable: 0x00,
    parameter: 0,
    shiftNum: 0,
    andMask: 0xffffffff,
    addVal: 0,
    divmodVal: 0,
    ...o,
  };
}

/** Evaluate a single operator: `last` OP `raw` at the given width. */
function E(operation: Var2Op, last: number, raw: number, bytes: 1 | 2 | 4, extra: Partial<Var2Adjust> = {}): number {
  return evalAdjust(A({ operation, ...extra }), last >>> 0, raw >>> 0, bytes);
}

describe('VarAction2 operand pipeline', () => {
  it('applies shift then and-mask (RST returns processed operand)', () => {
    // 0x1234 >> 4 = 0x123; & 0xFF = 0x23
    expect(E(Var2Op.Rst, 0, 0x1234, 4, { shiftNum: 4, andMask: 0xff })).toBe(0x23);
  });

  it('type DIV: (value + addVal) / divmodVal, signed truncated', () => {
    expect(E(Var2Op.Rst, 0, 100, 4, { type: Var2Type.Div, divmodVal: 7 })).toBe(14);
    // addVal 0xFFFFFFFF = -1 (dword): (10 - 1) / 3 = 3
    expect(E(Var2Op.Rst, 0, 10, 4, { type: Var2Type.Div, addVal: 0xffffffff, divmodVal: 3 })).toBe(3);
  });

  it('type MOD: signed remainder', () => {
    expect(E(Var2Op.Rst, 0, 17, 4, { type: Var2Type.Mod, divmodVal: 5 })).toBe(2);
  });
});

describe('VarAction2 operators', () => {
  it('ADD / SUB with dword wrap', () => {
    expect(E(Var2Op.Add, 10, 5, 4)).toBe(15);
    expect(E(Var2Op.Sub, 0, 1, 4)).toBe(0xffffffff);
  });

  it('signed vs unsigned MIN/MAX at byte width', () => {
    // last=16, raw=0xF0 (byte -16)
    expect(E(Var2Op.Smin, 0x10, 0xf0, 1)).toBe(0xf0); // signed min -16 -> 0xF0
    expect(E(Var2Op.Smax, 0x10, 0xf0, 1)).toBe(0x10);
    expect(E(Var2Op.Umin, 0x10, 0xf0, 1)).toBe(0x10); // unsigned min 16
    expect(E(Var2Op.Umax, 0x10, 0xf0, 1)).toBe(0xf0);
  });

  it('signed / unsigned DIV and MOD, div-by-zero returns accumulator', () => {
    expect(E(Var2Op.Sdiv, 0xfffffff6, 3, 4)).toBe(0xfffffffd); // -10 / 3 = -3
    expect(E(Var2Op.Smod, 0xfffffff6, 3, 4)).toBe(0xffffffff); // -10 % 3 = -1
    expect(E(Var2Op.Udiv, 0xfffffff6, 3, 4)).toBe(1431655762); // 4294967286 / 3
    expect(E(Var2Op.Umod, 10, 3, 4)).toBe(1);
    expect(E(Var2Op.Sdiv, 42, 0, 4)).toBe(42); // div by zero -> last
  });

  it('MUL wraps to width (dword uses 32-bit multiply)', () => {
    expect(E(Var2Op.Mul, 0x10000, 0x10000, 4)).toBe(0); // 2^32 mod 2^32
    expect(E(Var2Op.Mul, 6, 7, 1)).toBe(42);
  });

  it('bitwise AND / OR / XOR', () => {
    expect(E(Var2Op.And, 0xf0, 0x0f, 1)).toBe(0x00);
    expect(E(Var2Op.Or, 0xf0, 0x0f, 1)).toBe(0xff);
    expect(E(Var2Op.Xor, 0xff, 0x0f, 1)).toBe(0xf0);
  });

  it('ROR / SHL / SHR / SAR with 5-bit shift mask', () => {
    expect(E(Var2Op.Ror, 0x00000001, 1, 4)).toBe(0x80000000);
    expect(E(Var2Op.Shl, 1, 4, 4)).toBe(16);
    expect(E(Var2Op.Shr, 0x80, 4, 4)).toBe(8);
    expect(E(Var2Op.Sar, 0xfffffff0, 2, 4)).toBe(0xfffffffc); // -16 >> 2 = -4
    expect(E(Var2Op.Shl, 1, 33, 4)).toBe(2); // 33 & 0x1F = 1
  });

  it('SCMP / UCMP return 0 (<) / 1 (==) / 2 (>)', () => {
    expect(E(Var2Op.Scmp, 5, 10, 4)).toBe(0);
    expect(E(Var2Op.Scmp, 10, 10, 4)).toBe(1);
    expect(E(Var2Op.Scmp, 20, 10, 4)).toBe(2);
    // signed: -1 (0xFFFFFFFF) < 1
    expect(E(Var2Op.Scmp, 0xffffffff, 1, 4)).toBe(0);
    // unsigned: 0xFFFFFFFF > 1
    expect(E(Var2Op.Ucmp, 0xffffffff, 1, 4)).toBe(2);
  });
});

describe('VarAction2 resolve', () => {
  /** Provider returning fixed values keyed by variable id. */
  function providerOf(map: Record<number, number>): Var2Context {
    return { getVariable: (v) => ({ value: map[v] ?? 0, available: v in map }) };
  }

  it('selects a range by inclusive bounds, else default', () => {
    const group: Var2Group<string> = {
      sizeBytes: 4,
      adjusts: [A({ variable: 0x10, operation: Var2Op.Rst })],
      ranges: [
        { low: 0, high: 9, group: 'a' },
        { low: 10, high: 19, group: 'b' },
      ],
      defaultGroup: 'z',
    };
    expect(resolveVar2(group, providerOf({ 0x10: 5 })).group).toBe('a');
    expect(resolveVar2(group, providerOf({ 0x10: 15 })).group).toBe('b');
    expect(resolveVar2(group, providerOf({ 0x10: 100 })).group).toBe('z');
  });

  it('calculatedResult yields callback = value & 0x7FFF', () => {
    const group: Var2Group<string> = {
      sizeBytes: 4,
      adjusts: [A({ variable: 0x10, operation: Var2Op.Rst })],
      ranges: [],
      defaultGroup: 'z',
      calculatedResult: true,
    };
    const r = resolveVar2(group, providerOf({ 0x10: 0x12345 }));
    expect(r.calculated).toBe(true);
    expect(r.callback).toBe(0x2345);
  });

  it('unavailable variable returns the error group', () => {
    const group: Var2Group<string> = {
      sizeBytes: 4,
      adjusts: [A({ variable: 0x55, operation: Var2Op.Rst })],
      ranges: [{ low: 0, high: 0, group: 'a' }],
      defaultGroup: 'z',
      errorGroup: 'err',
    };
    expect(resolveVar2(group, providerOf({})).group).toBe('err');
  });

  it('STO writes a temp register with the signed accumulator', () => {
    const temp = new Int32Array(0x110);
    const group: Var2Group<string> = {
      sizeBytes: 4,
      adjusts: [
        A({ variable: 0x10, operation: Var2Op.Rst }), // last = 42
        A({ variable: 0x11, operation: Var2Op.Sto }), // reg[5] = 42, last unchanged
      ],
      ranges: [],
      defaultGroup: 'z',
    };
    const ctx: Var2Context = { getVariable: (v) => ({ value: { 0x10: 42, 0x11: 5 }[v] ?? 0, available: true }), temp };
    const r = resolveVar2(group, ctx);
    expect(r.value).toBe(42);
    expect(temp[5]).toBe(42);
  });

  it('variable 0x7B passes the running value as the parameter', () => {
    // a0 sets last=7; a1 (0x7B, param 0x10) -> getVariable(0x10, 7) echoes the param(=last).
    const group: Var2Group<string> = {
      sizeBytes: 4,
      adjusts: [
        A({ variable: 0x20, operation: Var2Op.Rst }), // last = 7
        A({ variable: 0x7b, parameter: 0x10, operation: Var2Op.Rst }),
      ],
      ranges: [],
      defaultGroup: 'z',
    };
    const ctx: Var2Context = {
      getVariable: (v, param) => (v === 0x20 ? { value: 7, available: true } : { value: param, available: true }),
    };
    expect(resolveVar2(group, ctx).value).toBe(7);
  });

  it('variable 0x7E uses the subroutine resolver, unavailable without one', () => {
    const group: Var2Group<string> = {
      sizeBytes: 4,
      adjusts: [A({ variable: 0x7e, subroutine: 3, operation: Var2Op.Rst })],
      ranges: [],
      defaultGroup: 'z',
      errorGroup: 'err',
    };
    const withSub: Var2Context = {
      getVariable: () => ({ value: 0, available: true }),
      subroutine: (i) => ({ value: 0xa0 + i, available: true }),
    };
    expect(resolveVar2(group, withSub).value).toBe(0xa3);
    const noSub: Var2Context = { getVariable: () => ({ value: 0, available: true }) };
    expect(resolveVar2(group, noSub).group).toBe('err');
  });

  it('chains adjusts: (var*2)+3 via MUL then ADD', () => {
    const group: Var2Group<string> = {
      sizeBytes: 4,
      adjusts: [
        A({ variable: 0x10, operation: Var2Op.Rst }), // last = 21
        A({ variable: 0x11, operation: Var2Op.Mul }), // last = 21 * 2 = 42
        A({ variable: 0x12, operation: Var2Op.Add }), // last = 42 + 3 = 45
      ],
      ranges: [],
      defaultGroup: 'z',
    };
    const ctx: Var2Context = {
      getVariable: (v) => ({ value: { 0x10: 21, 0x11: 2, 0x12: 3 }[v] ?? 0, available: true }),
    };
    expect(resolveVar2(group, ctx).value).toBe(45);
  });
});
