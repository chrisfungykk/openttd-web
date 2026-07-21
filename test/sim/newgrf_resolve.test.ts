/**
 * NewGRF sprite-group resolution (P14j): Action 3 map → sprite-group tree
 * (VarAction2 chain) → real sprite group → sprite set.
 */

import { describe, expect, it } from 'vitest';
import {
  buildRegistry,
  pickSpriteSet,
  resolveFeatureSprite,
  resolveSpriteGroup,
  type ResolveContext,
} from '../../src/sim/newgrf_resolve';
import type {
  DeterministicSpriteGroup,
  FeatureMap,
  RandomizedSpriteGroup,
  RealSpriteGroup,
  SpriteSet,
} from '../../src/sim/newgrf_groups';
import { Var2Op, Var2Type, type Var2Group } from '../../src/sim/newgrf_var2';
import { parseAction1, parseAction2, parseAction3 } from '../../src/sim/newgrf_groups';

const setA: SpriteSet = { feature: 0, firstSet: 10, numSets: 1, numEnts: 8 };
const setB: SpriteSet = { feature: 0, firstSet: 20, numSets: 1, numEnts: 4 };
const real1: RealSpriteGroup = { kind: 'real', feature: 0, groupId: 1, loaded: [10], loading: [11] };
const real2: RealSpriteGroup = { kind: 'real', feature: 0, groupId: 2, loaded: [20], loading: [] };

// Deterministic group 3: reads variable 0x10; value 0..4 → group 1, else default → group 2.
const readVar10: Var2Group<{ calculated: boolean; groupId: number }> = {
  sizeBytes: 1,
  adjusts: [
    { operation: Var2Op.Add, type: Var2Type.None, variable: 0x10, parameter: 0, shiftNum: 0, andMask: 0xff, addVal: 0, divmodVal: 1 },
  ],
  ranges: [{ low: 0, high: 4, group: { calculated: false, groupId: 1 } }],
  defaultGroup: { calculated: false, groupId: 2 },
};
const det3: DeterministicSpriteGroup = { kind: 'deterministic', feature: 0, groupId: 3, scope: 'self', var2: readVar10 };

const ctxVar = (v: number): ResolveContext => ({ getVariable: () => ({ value: v, available: true }) });

const map3: FeatureMap = { feature: 0, wagonOverride: false, ids: [5], cargoMap: [{ ctype: 0, groupId: 3 }], defaultGroup: 3 };

describe('NewGRF sprite-group resolution', () => {
  it('resolves a deterministic group down to the range-selected real group', () => {
    const reg = buildRegistry([real1, real2, det3], [setA, setB]);
    expect(resolveFeatureSprite(map3, 5, 0, reg, ctxVar(2))!.groupId).toBe(1); // 2 in [0,4] → group 1
    expect(resolveFeatureSprite(map3, 5, 0, reg, ctxVar(9))!.groupId).toBe(2); // 9 → default group 2
  });

  it('returns null when the id is not covered by the Action 3 map', () => {
    const reg = buildRegistry([real1, real2, det3], [setA, setB]);
    expect(resolveFeatureSprite(map3, 99, 0, reg, ctxVar(2))).toBeNull();
  });

  it('falls back to the default group when the cargo type is unmapped', () => {
    const reg = buildRegistry([real1, real2, det3], [setA, setB]);
    // cargo 7 not in cargoMap → default group 3 → deterministic → var 2 → group 1
    expect(resolveFeatureSprite(map3, 5, 7, reg, ctxVar(2))!.groupId).toBe(1);
  });

  it('picks loaded/loading sprite sets from a real group', () => {
    expect(pickSpriteSet(real1, false)).toEqual({ setId: 10, entry: 0 });
    expect(pickSpriteSet(real1, true)).toEqual({ setId: 11, entry: 0 });
    expect(pickSpriteSet(real2, true)).toBeNull(); // no loading sets
  });

  it('selects a randomized sub-group deterministically by random value', () => {
    const rnd: RandomizedSpriteGroup = {
      kind: 'randomized', feature: 0, groupId: 4, count: 2, triggers: 0, cmpAll: false, lowestRandBit: 0, groups: [1, 2],
    };
    const reg = buildRegistry([real1, real2, rnd], [setA, setB]);
    expect(resolveSpriteGroup(4, reg, { ...ctxVar(0), randomValue: 0 })!.groupId).toBe(1);
    expect(resolveSpriteGroup(4, reg, { ...ctxVar(0), randomValue: 1 })!.groupId).toBe(2);
  });

  it('returns null for unknown ids and self-referential cycles (depth cap)', () => {
    const cycle: DeterministicSpriteGroup = {
      kind: 'deterministic', feature: 0, groupId: 7, scope: 'self',
      var2: { sizeBytes: 1, adjusts: readVar10.adjusts, ranges: [], defaultGroup: { calculated: false, groupId: 7 } },
    };
    const reg = buildRegistry([cycle], []);
    expect(resolveSpriteGroup(999, reg, ctxVar(0))).toBeNull();
    expect(resolveSpriteGroup(7, reg, ctxVar(0))).toBeNull(); // cycles until depth cap
  });

  it('resolves end-to-end from parsed Action 1/2/3 bytes', () => {
    const set = parseAction1(new Uint8Array([0x01, 0x00, 0x01, 0x08])); // feat 0, 1 set of 8 ents, firstSet 0
    const grp = parseAction2(new Uint8Array([0x02, 0x00, 0x0a, 0x01, 0x01, 0x00, 0x00, 0x00, 0x00])); // real group 0x0A, loaded[0], loading[0]
    const map = parseAction3(new Uint8Array([0x03, 0x00, 0x01, 0x05, 0x00, 0x0a, 0x00])); // id 5 → default group 0x0A
    const reg = buildRegistry([grp], [set]);
    const resolved = resolveFeatureSprite(map, 5, 0, reg, ctxVar(0));
    expect(resolved!.kind).toBe('real');
    expect(pickSpriteSet(resolved as RealSpriteGroup, false)).toEqual({ setId: 0, entry: 0 });
  });
});
