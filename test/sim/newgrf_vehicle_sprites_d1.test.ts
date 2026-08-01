/**
 * D1 (spec 65) — Action 1 sprite sets in-world: the set table, the
 * loaded/loading choice, the direction modulo, the vehicle variables and the
 * fall-back-to-base-set property.
 *
 * Expected values are the upstream formulas: `AddSpriteSets`
 * (newgrf_internal.h:98-106), `VehicleResolverObject::ResolveReal`
 * (newgrf_engine.cpp:1012-1035) and `GetCustomEngineSprite` (:1105-1128).
 */

import { describe, expect, it } from 'vitest';
import {
  GrfFeature, isVehicleFeature, resolveRealSet, resolveVehicleSprite,
  scanVehicleSprites, selectFeatureMap, vehicleVariable,
  type VehicleSpriteState,
} from '../../src/sim/newgrf_vehicle_sprites';
import type { ScanRecord } from '../../src/sim/newgrf_act5';
import { climateIndependentCargoTable } from '../../src/sim/data/cargo';

const real = (): ScanRecord => ({ data: new Uint8Array([0]), isRealSprite: true });
const pseudo = (...bytes: number[]): ScanRecord =>
  ({ data: new Uint8Array(bytes), isRealSprite: false });

/** Action 1: `<01> <feature> <num-sets> <num-ents>`. */
const act1 = (feature: number, sets: number, ents: number): ScanRecord =>
  pseudo(0x01, feature, sets, ents);

/** Real sprite group: `<02> <feature> <setid> <n-loaded> <n-loading> <u16...>`. */
const act2real = (
  feature: number, groupId: number, loaded: number[], loading: number[] = [],
): ScanRecord => pseudo(
  0x02, feature, groupId, loaded.length, loading.length,
  ...loaded.flatMap((s) => [s & 0xff, s >> 8]),
  ...loading.flatMap((s) => [s & 0xff, s >> 8]),
);

/**
 * Deterministic group with one adjust and one range:
 * `<02> <feature> <setid> <type=0x89> <var> <varadjust> <and(1)> <nranges>
 *  [<groupid u16> <low> <high>] <default u16>`
 * type 0x89: scope self (bit1 clear), size code 2 → but GB(type,2,2) of 0x89 is
 * 0b10 = 2 → dword. Use 0x81 for byte-sized (GB = 0).
 */
const act2det = (
  feature: number, groupId: number, variable: number,
  ranges: { group: number; low: number; high: number }[], def: number,
): ScanRecord => pseudo(
  0x02, feature, groupId, 0x81,
  variable, 0x00 /* varadjust: shift 0, no type, no continue */, 0xff /* and mask */,
  ranges.length,
  ...ranges.flatMap((r) => [r.group & 0xff, r.group >> 8, r.low, r.high]),
  def & 0xff, def >> 8,
);

/** Action 3: `<03> <feature> <idcount> <ids...> <cidcount> <cargos...> <default u16>`. */
const act3 = (
  feature: number, ids: number[], def: number,
  opts: { wagonOverride?: boolean; cargo?: { ctype: number; groupId: number }[] } = {},
): ScanRecord => pseudo(
  0x03, feature, (opts.wagonOverride ? 0x80 : 0) | ids.length, ...ids,
  (opts.cargo ?? []).length,
  ...(opts.cargo ?? []).flatMap((c) => [c.ctype, c.groupId & 0xff, c.groupId >> 8]),
  def & 0xff, def >> 8,
);

const veh = (over: Partial<VehicleSpriteState> = {}): VehicleSpriteState => ({
  feature: GrfFeature.Trains, engineId: 0, direction: 0,
  cargoCount: 0, cargoCap: 10, loading: false, ...over,
});

describe('D1 AddSpriteSets (newgrf_internal.h:98-106)', () => {
  it('lays sets out at first_sprite + i*numents', () => {
    // Two real sprites before the Action 1, so the counter starts at 2.
    const d = scanVehicleSprites([real(), real(), act1(0x00, 3, 8),
      ...Array.from({ length: 24 }, real)]);
    expect(d.sets.get(0x00_0000)).toEqual({ first: 2, count: 8 });
    expect(d.sets.get(0x00_0001)).toEqual({ first: 10, count: 8 });
    expect(d.sets.get(0x00_0002)).toEqual({ first: 18, count: 8 });
  });

  it('keys sets per feature — set 0 of trains is not set 0 of ships', () => {
    const d = scanVehicleSprites([
      act1(0x00, 1, 4), real(), real(), real(), real(),
      act1(0x02, 1, 4), real(), real(), real(), real(),
    ]);
    expect(d.sets.get((0x00 << 16) | 0)).toEqual({ first: 0, count: 4 });
    expect(d.sets.get((0x02 << 16) | 0)).toEqual({ first: 4, count: 4 });
  });

  it('lets a later Action 1 replace the same (feature, set)', () => {
    // GRFs redefine set 0 once per engine; the map assignment is last-write.
    const d = scanVehicleSprites([
      act1(0x00, 1, 2), real(), real(),
      act1(0x00, 1, 2), real(), real(),
    ]);
    expect(d.sets.get(0)).toEqual({ first: 2, count: 2 });
  });

  it('uses the extended form for a non-zero first set', () => {
    // `<01> <feature> 00 <first-set> <num-sets> <num-ent>`
    const d = scanVehicleSprites([pseudo(0x01, 0x00, 0x00, 5, 2, 4),
      ...Array.from({ length: 8 }, real)]);
    expect(d.sets.get(5)).toEqual({ first: 0, count: 4 });
    expect(d.sets.get(6)).toEqual({ first: 4, count: 4 });
  });

  it('counts Action 5 sprites against the same counter', () => {
    // An Action 5 block's real sprites advance the id too, so a set after one
    // must be offset by them — the same alignment property as spec 62 §4.
    const d = scanVehicleSprites([
      pseudo(0x05, 0x04, 3), real(), real(), real(),
      act1(0x00, 1, 4), real(), real(), real(), real(),
    ]);
    expect(d.sets.get(0)).toEqual({ first: 3, count: 4 });
  });
});

describe('D1 isVehicleFeature', () => {
  it('accepts the four vehicle features and nothing else', () => {
    expect([0x00, 0x01, 0x02, 0x03].every(isVehicleFeature)).toBe(true);
    expect([0x04, 0x05, 0x07, 0x0f].some(isVehicleFeature)).toBe(false);
  });

  it('keeps non-vehicle Action 3 maps out of the table', () => {
    const d = scanVehicleSprites([act3(0x04, [0], 1), act3(0x00, [0], 1)]);
    expect(d.maps).toHaveLength(1);
    expect(d.maps[0]!.feature).toBe(0x00);
  });
});

describe('D1 ResolveReal (newgrf_engine.cpp:1012-1035)', () => {
  it('scales the cargo fill fraction across the loaded sets', () => {
    const sets = [10, 11, 12];
    // set = min(count*total/cap, total-1)
    expect(resolveRealSet(sets, [], veh({ cargoCount: 0, cargoCap: 30 }))).toBe(10);
    expect(resolveRealSet(sets, [], veh({ cargoCount: 10, cargoCap: 30 }))).toBe(11);
    expect(resolveRealSet(sets, [], veh({ cargoCount: 20, cargoCap: 30 }))).toBe(12);
    expect(resolveRealSet(sets, [], veh({ cargoCount: 30, cargoCap: 30 }))).toBe(12);
  });

  it('clamps a cargo count past capacity to the last set', () => {
    expect(resolveRealSet([1, 2], [], veh({ cargoCount: 99, cargoCap: 10 }))).toBe(2);
  });

  it('divides by max(1, cargo_cap), so a zero-capacity engine takes set 0', () => {
    expect(resolveRealSet([7, 8, 9], [], veh({ cargoCount: 0, cargoCap: 0 }))).toBe(7);
  });

  it('uses the loading list only while loading', () => {
    expect(resolveRealSet([1], [2], veh({ loading: false }))).toBe(1);
    expect(resolveRealSet([1], [2], veh({ loading: true }))).toBe(2);
  });

  it('returns null when the requested list is empty', () => {
    expect(resolveRealSet([], [2], veh({ loading: false }))).toBeNull();
    expect(resolveRealSet([1], [], veh({ loading: true }))).toBeNull();
  });
});

describe('D1 GetCustomEngineSprite direction (newgrf_engine.cpp:1117)', () => {
  const grf = (ents: number): ReturnType<typeof scanVehicleSprites> =>
    scanVehicleSprites([
      act1(0x00, 1, ents), ...Array.from({ length: ents }, real),
      act2real(0x00, 1, [0]),
      act3(0x00, [0], 1),
    ]);

  it('indexes direction modulo the set size, not by mask', () => {
    const d = grf(8);
    for (let dir = 0; dir < 8; dir++) {
      expect(resolveVehicleSprite(d, veh({ direction: dir }))).toBe(dir);
    }
  });

  it('wraps a 4-entry set so directions 4-7 reuse 0-3', () => {
    const d = grf(4);
    expect(resolveVehicleSprite(d, veh({ direction: 5 }))).toBe(1);
    expect(resolveVehicleSprite(d, veh({ direction: 7 }))).toBe(3);
  });

  it('gives a 1-entry set the same sprite for every direction', () => {
    const d = grf(1);
    for (let dir = 0; dir < 8; dir++) {
      expect(resolveVehicleSprite(d, veh({ direction: dir }))).toBe(0);
    }
  });
});

describe('D1 sprite-set ids vs group ids (act2.cpp:296-336)', () => {
  it('reads a real group\'s entries as Action 1 set ids', () => {
    // Two sets; the real group names set 1, so the sprite is set 1's first.
    const d = scanVehicleSprites([
      act1(0x00, 2, 4), ...Array.from({ length: 8 }, real),
      act2real(0x00, 1, [1]),
      act3(0x00, [0], 1),
    ]);
    expect(resolveVehicleSprite(d, veh())).toBe(4);
  });

  it('reads a deterministic group\'s ranges as Action 2 group ids', () => {
    // var 0x49 (build year): year 1950 takes the range → group 2 → set 1.
    const d = scanVehicleSprites([
      act1(0x00, 2, 4), ...Array.from({ length: 8 }, real),
      act2real(0x00, 1, [0]),
      act2real(0x00, 2, [1]),
      act2det(0x00, 3, 0x49, [{ group: 2, low: 100, high: 200 }], 1),
      act3(0x00, [0], 3),
    ]);
    expect(resolveVehicleSprite(d, veh({ buildYear: 150 }))).toBe(4); // group 2 → set 1
    expect(resolveVehicleSprite(d, veh({ buildYear: 50 }))).toBe(0); // default → set 0
  });

  it('treats bit 15 as a callback result rather than a sprite', () => {
    const d = scanVehicleSprites([
      act1(0x00, 1, 4), ...Array.from({ length: 4 }, real),
      act3(0x00, [0], 0x8123),
    ]);
    expect(resolveVehicleSprite(d, veh())).toBeNull();
  });
});

describe('D1 Action 3 selection', () => {
  const build = (): ReturnType<typeof scanVehicleSprites> => scanVehicleSprites([
    act1(0x00, 3, 2), ...Array.from({ length: 6 }, real),
    act2real(0x00, 1, [0]),
    act2real(0x00, 2, [1]),
    act2real(0x00, 3, [2]),
    // D6 (spec 70 §4): ctype 4 is a *GRF-local* index, translated through the
    // default table — slot 4 is `LVST`, so this maps livestock.
    act3(0x00, [7], 1, { cargo: [{ ctype: 4, groupId: 2 }] }),
    act3(0x00, [9], 3, { wagonOverride: true }),
  ]);

  it('uses the cargo-specific group when the translated cargo matches', () => {
    expect(resolveVehicleSprite(build(), veh({ engineId: 7, cargoType: 'livestock' }))).toBe(2);
  });

  it('falls back to the default group for an unmapped cargo', () => {
    expect(resolveVehicleSprite(build(), veh({ engineId: 7, cargoType: 'goods' }))).toBe(0);
    expect(resolveVehicleSprite(build(), veh({ engineId: 7 }))).toBe(0);
  });

  it('returns null for an engine no map lists', () => {
    expect(resolveVehicleSprite(build(), veh({ engineId: 99 }))).toBeNull();
  });

  it('prefers a wagon override matching the lead engine (spec 65 §7)', () => {
    const d = build();
    // Engine 7's own map would give set 0; hauled by engine 9, the override wins.
    expect(resolveVehicleSprite(d, veh({ engineId: 7, leadEngineId: 9 }))).toBe(4);
    expect(selectFeatureMap(d, veh({ engineId: 7, leadEngineId: 9 }))!.wagonOverride).toBe(true);
  });

  it('ignores a wagon override whose engine does not haul this vehicle', () => {
    expect(resolveVehicleSprite(build(), veh({ engineId: 7, leadEngineId: 3 }))).toBe(0);
  });

  it('does not apply a map from another feature', () => {
    const d = build();
    expect(resolveVehicleSprite(d, veh({ feature: GrfFeature.Ships, engineId: 7 }))).toBeNull();
  });
});

describe('D1 vehicle variables (newgrf_engine.cpp:415-470)', () => {
  it('packs position | length << 8 for 0x40 and 0x41', () => {
    const v = veh({ positionInConsist: 3, consistLength: 7 });
    expect(vehicleVariable(v, 0x40, 0)).toEqual({ value: 3 | (7 << 8), available: true });
    expect(vehicleVariable(v, 0x41, 0)).toEqual({ value: 3 | (7 << 8), available: true });
  });

  it('puts the cargo bit number in bits 8-15 for 0x42', () => {
    // D6: the bit number is the translation table's slot — grain is bitnum 6.
    const table = climateIndependentCargoTable();
    expect(vehicleVariable(veh({ cargoType: 'grain' }), 0x42, 0, table))
      .toEqual({ value: 6 << 8, available: true });
    expect(vehicleVariable(veh({ cargoType: 'passengers' }), 0x42, 0, table))
      .toEqual({ value: 0, available: true });
  });

  it('reports zero, available, for 0x4D — we have no articulated parts', () => {
    expect(vehicleVariable(veh(), 0x4d, 0)).toEqual({ value: 0, available: true });
  });

  it('counts an engine id occurrence for 0x60 by the parameter', () => {
    expect(vehicleVariable(veh({ engineId: 5 }), 0x60, 5).value).toBe(1);
    expect(vehicleVariable(veh({ engineId: 5 }), 0x60, 6).value).toBe(0);
  });

  it('reports unavailable — not zero — for state we do not model', () => {
    // A group branching on an unbound variable must take its error branch, not
    // the branch for "zero", which would silently pick the wrong art.
    for (const variable of [0x0c, 0x43, 0x46, 0x48, 0x49, 0x4b, 0x4c, 0x4a, 0x61]) {
      expect(vehicleVariable(veh(), variable, 0).available).toBe(false);
    }
  });

  it('reports available once the state is supplied', () => {
    expect(vehicleVariable(veh({ motionCounter: 42 }), 0x46, 0)).toEqual({ value: 42, available: true });
    expect(vehicleVariable(veh({ numOrders: 3 }), 0x0c, 0)).toEqual({ value: 3, available: true });
  });
});

describe('D1 fallback (train_cmd.cpp:494-512)', () => {
  it('returns null when the GRF has no Action 3 at all', () => {
    const d = scanVehicleSprites([act1(0x00, 1, 8), ...Array.from({ length: 8 }, real)]);
    expect(resolveVehicleSprite(d, veh())).toBeNull();
  });

  it('returns null when the mapped group does not exist', () => {
    const d = scanVehicleSprites([
      act1(0x00, 1, 8), ...Array.from({ length: 8 }, real),
      act3(0x00, [0], 99),
    ]);
    expect(resolveVehicleSprite(d, veh())).toBeNull();
  });

  it('returns null when the group names a set the GRF never defined', () => {
    const d = scanVehicleSprites([
      act1(0x00, 1, 8), ...Array.from({ length: 8 }, real),
      act2real(0x00, 1, [9]),
      act3(0x00, [0], 1),
    ]);
    expect(resolveVehicleSprite(d, veh())).toBeNull();
  });

  it('returns null when a variable the group needs is unavailable', () => {
    // The error group is range[0] (spec 12), which here names a missing group.
    const d = scanVehicleSprites([
      act1(0x00, 1, 8), ...Array.from({ length: 8 }, real),
      act2det(0x00, 3, 0x43 /* company info: unbound */, [{ group: 88, low: 0, high: 255 }], 88),
      act3(0x00, [0], 3),
    ]);
    expect(resolveVehicleSprite(d, veh())).toBeNull();
  });

  it('does not loop forever on a self-referencing group', () => {
    const d = scanVehicleSprites([
      act1(0x00, 1, 8), ...Array.from({ length: 8 }, real),
      act2det(0x00, 3, 0x4d, [{ group: 3, low: 0, high: 255 }], 3),
      act3(0x00, [0], 3),
    ]);
    expect(resolveVehicleSprite(d, veh())).toBeNull();
  });
});

describe('D1 randomized groups stay replay-stable', () => {
  /** `<02> <feature> <setid> <type=0x80> <triggers> <lowest> <n> <u16...>` */
  const act2rand = (groupId: number, groups: number[]): ScanRecord => pseudo(
    0x02, 0x00, groupId, 0x80, 0x00, 0x00, groups.length,
    ...groups.flatMap((g) => [g & 0xff, g >> 8]),
  );

  it('picks by the caller-supplied random bits, not an internal RNG', () => {
    const d = scanVehicleSprites([
      act1(0x00, 2, 4), ...Array.from({ length: 8 }, real),
      act2real(0x00, 1, [0]),
      act2real(0x00, 2, [1]),
      act2rand(3, [1, 2]),
      act3(0x00, [0], 3),
    ]);
    expect(resolveVehicleSprite(d, veh({ randomBits: 0 }))).toBe(0);
    expect(resolveVehicleSprite(d, veh({ randomBits: 1 }))).toBe(4);
    // Same input, same answer — the whole point of taking the bits from outside.
    expect(resolveVehicleSprite(d, veh({ randomBits: 1 }))).toBe(4);
  });
});
