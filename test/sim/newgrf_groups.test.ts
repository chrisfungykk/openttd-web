/**
 * Action 1/2/3 parse oracle tests (P14e). Hand-built pseudo-sprites per
 * docs/spec/14-action123.md (newgrf_act1/2/3.cpp). Deterministic groups are
 * parsed then run through resolveVar2 (P14c) end-to-end.
 */

import { describe, expect, it } from 'vitest';
import { parseAction1, parseAction2, parseAction3, type DeterministicSpriteGroup } from '../../src/sim/newgrf_groups';
import { Var2Op, Var2Type, resolveVar2, type Var2Context } from '../../src/sim/newgrf_var2';

const w = (v: number): number[] => [v & 0xff, (v >> 8) & 0xff];
const d = (v: number): number[] => [v & 0xff, (v >> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff];
const u8 = (bytes: number[]): Uint8Array => new Uint8Array(bytes);

function providerOf(map: Record<number, number>): Var2Context {
  return { getVariable: (v) => ({ value: map[v] ?? 0, available: v in map }) };
}

describe('Action 1 (sprite sets)', () => {
  it('basic form: numSets then numEnts', () => {
    expect(parseAction1(u8([0x01, 0x00, 4, 8]))).toEqual({ feature: 0, firstSet: 0, numSets: 4, numEnts: 8 });
  });

  it('extended form (b1 == 0): firstSet/numSets/numEnts', () => {
    expect(parseAction1(u8([0x01, 0x00, 0x00, 2, 10, 16]))).toEqual({ feature: 0, firstSet: 2, numSets: 10, numEnts: 16 });
  });
});

describe('Action 2 deterministic', () => {
  // type 0x89 = self scope, dword (varsize 4). Single ADD adjust reading var 0x10.
  const dwordGroup = u8([
    0x02, 0x00, 0x2a, 0x89,
    // adjust 0 (implicit ADD): variable 0x10, varadjust 0x00 (shift 0, none, stop), and_mask
    0x10, 0x00, ...d(0xffffffff),
    // 2 ranges
    0x02,
    ...w(0x0005), ...d(0), ...d(9),
    ...w(0x0006), ...d(10), ...d(19),
    // default
    ...w(0x00ff),
  ]);

  it('parses header, scope, size and the adjust chain', () => {
    const g = parseAction2(dwordGroup) as DeterministicSpriteGroup;
    expect(g.kind).toBe('deterministic');
    expect(g.groupId).toBe(0x2a);
    expect(g.scope).toBe('self');
    expect(g.var2.sizeBytes).toBe(4);
    expect(g.var2.adjusts).toHaveLength(1);
    expect(g.var2.adjusts[0]).toMatchObject({ operation: Var2Op.Add, variable: 0x10, shiftNum: 0, andMask: 0xffffffff, type: Var2Type.None });
    expect(g.var2.ranges).toHaveLength(2);
    expect(g.var2.defaultGroup).toEqual({ calculated: false, groupId: 0xff });
  });

  it('resolves to the correct range group end-to-end', () => {
    const g = parseAction2(dwordGroup) as DeterministicSpriteGroup;
    expect(resolveVar2(g.var2, providerOf({ 0x10: 5 })).group).toEqual({ calculated: false, groupId: 5 });
    expect(resolveVar2(g.var2, providerOf({ 0x10: 15 })).group).toEqual({ calculated: false, groupId: 6 });
    expect(resolveVar2(g.var2, providerOf({ 0x10: 100 })).group).toEqual({ calculated: false, groupId: 0xff });
  });

  it('multi-adjust with operation byte: (var * 2)', () => {
    // adjust0 implicit ADD var 0x10 varadjust 0x20 (continue); adjust1 MUL var 0x11 varadjust 0x00.
    const grp = u8([
      0x02, 0x00, 0x01, 0x89,
      0x10, 0x20, ...d(0xffffffff),
      Var2Op.Mul, 0x11, 0x00, ...d(0xffffffff),
      0x00, // no ranges
      ...w(0x0007), // default
    ]);
    const g = parseAction2(grp) as DeterministicSpriteGroup;
    expect(g.var2.adjusts).toHaveLength(2);
    expect(g.var2.adjusts[1]).toMatchObject({ operation: Var2Op.Mul, variable: 0x11 });
    expect(resolveVar2(g.var2, providerOf({ 0x10: 6, 0x11: 7 })).value).toBe(42);
  });

  it('div-type adjust reads add/divmod (0 divmod guarded to 1) + calculated default', () => {
    const grp = u8([
      0x02, 0x00, 0x02, 0x89,
      // var 0x10, varadjust 0x40 (div type, shift0, stop), and_mask, add=2, divmod=0->1
      0x10, 0x40, ...d(0xffffffff), ...d(2), ...d(0),
      0x00, // no ranges
      ...w(0x7ffe), // default = calculated
    ]);
    const g = parseAction2(grp) as DeterministicSpriteGroup;
    expect(g.var2.adjusts[0]).toMatchObject({ type: Var2Type.Div, addVal: 2, divmodVal: 1 });
    const r = resolveVar2(g.var2, providerOf({ 0x10: 10 }));
    expect(r.value).toBe(12); // (10 + 2) / 1
    expect(r.group).toEqual({ calculated: true, groupId: 0x7ffe });
  });
});

describe('Action 2 real & randomized', () => {
  it('real sprite group: num_loaded from type, then loaded/loading words', () => {
    const grp = u8([0x02, 0x00, 0x0a, 0x02 /*num_loaded*/, 0x01 /*num_loading*/, ...w(100), ...w(101), ...w(200)]);
    const g = parseAction2(grp);
    expect(g.kind).toBe('real');
    if (g.kind === 'real') {
      expect(g.loaded).toEqual([100, 101]);
      expect(g.loading).toEqual([200]);
    }
  });

  it('randomized sprite group: triggers/randbit/groups', () => {
    // type 0x80 (no count byte). triggers 0x83 (bits 0-6 = 3, cmp-all set), randbit 2, 2 groups.
    const grp = u8([0x02, 0x00, 0x05, 0x80, 0x83, 0x02, 0x02, ...w(11), ...w(22)]);
    const g = parseAction2(grp);
    expect(g.kind).toBe('randomized');
    if (g.kind === 'randomized') {
      expect(g.triggers).toBe(3);
      expect(g.cmpAll).toBe(true);
      expect(g.lowestRandBit).toBe(2);
      expect(g.groups).toEqual([11, 22]);
    }
  });
});

describe('Action 3 (feature map)', () => {
  it('maps ids + cargo groups + default, decodes wagon-override bit', () => {
    // idcount = 0x82 -> wagover, 2 ids; ids 3,4; 1 cargo mapping (ctype 0, group 9); default 7.
    const a3 = u8([0x03, 0x00, 0x82, 3, 4, 0x01, 0x00, ...w(9), ...w(7)]);
    const m = parseAction3(a3);
    expect(m.wagonOverride).toBe(true);
    expect(m.ids).toEqual([3, 4]);
    expect(m.cargoMap).toEqual([{ ctype: 0, groupId: 9 }]);
    expect(m.defaultGroup).toBe(7);
  });
});
