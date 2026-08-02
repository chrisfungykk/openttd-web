/**
 * N3 (spec 81) — NewGRF objects: the Action 0 feature-0x0F property table,
 * the allocator-gated spec registry, and the variable scope.
 *
 * Expected values are `newgrf_act0_objects.cpp:25-200` and
 * `newgrf_object.cpp:159-375`.
 */

import { describe, expect, it } from 'vitest';
import {
  GSF_OBJECTS, NUM_OBJECTS_PER_GRF, NUM_OBJECTS, NEW_OBJECT_OFFSET, OBJECT_SIZE_1X1,
  GrfObjectFlag, ObjectAnimationTrigger, ObjectCallbackMask, AnimationStatus,
  ObjectClassRegistry, scanObjectSpecs, decodeOffset, objectVariable, objectRandomBits,
  type ObjectScanRecord, type ObjectTileQuery, type NearbyTile, type ClosestInstanceQuery,
  type GrfObjectSpec,
} from '../../src/sim/newgrf_objects';

const act0 = (...bytes: number[]): ObjectScanRecord =>
  ({ data: new Uint8Array([0x00, GSF_OBJECTS, ...bytes]), isRealSprite: false });

const emptyNearbyTile = (): NearbyTile => ({
  object: { kind: 'none' },
  sameObject: false,
  randomBits: 0,
  tileInfo: 0,
  animationFrame: 0,
});

const emptyClosestInstance = (): ClosestInstanceQuery => ({
  resolveObjectType: () => null,
  instanceStats: () => ({ count: 0, distance: 0 }),
});

const baseQuery = (): ObjectTileQuery => ({
  hasObject: true,
  relX: 0,
  relY: 0,
  slope: 0,
  terrainType: 0,
  buildDate: 0,
  currentDate: 0,
  animationFrame: 0,
  tileOwner: 0,
  currentCompany: 0,
  townZone: 0,
  townManhattanDistance: 0,
  townDistanceSquare: 0,
  objectColour: 0,
  view: 1,
  nearbyTile: () => emptyNearbyTile(),
  closestInstance: emptyClosestInstance(),
  reg100: 0,
  ownGrfId: 0,
});

describe('N3 constants (object_type.h, newgrf.h, newgrf_object.h)', () => {
  it('GSF_OBJECTS is 0x0F (newgrf.h:84)', () => {
    expect(GSF_OBJECTS).toBe(0x0f);
  });

  it('NUM_OBJECTS_PER_GRF / NUM_OBJECTS are 64000 (object_type.h:25-26)', () => {
    expect(NUM_OBJECTS_PER_GRF).toBe(64000);
    expect(NUM_OBJECTS).toBe(64000);
  });

  it('NEW_OBJECT_OFFSET is 5 (object_type.h:24)', () => {
    expect(NEW_OBJECT_OFFSET).toBe(5);
  });

  it('OBJECT_SIZE_1X1 is 0x11 (newgrf_object.h:43)', () => {
    expect(OBJECT_SIZE_1X1).toBe(0x11);
  });
});

describe('N3 the ObjectFlag bit-layout oddity (spec 81 §5)', () => {
  it('matches upstream ObjectFlag exactly (newgrf_object.h:25-40), not S6\'s declaration-order enum', () => {
    expect(GrfObjectFlag.OnlyInScenedit).toBe(1 << 0);
    expect(GrfObjectFlag.CannotRemove).toBe(1 << 1);
    expect(GrfObjectFlag.Autoremove).toBe(1 << 2);
    expect(GrfObjectFlag.BuiltOnWater).toBe(1 << 3);
    expect(GrfObjectFlag.ClearIncome).toBe(1 << 4);
    expect(GrfObjectFlag.HasNoFoundation).toBe(1 << 5);
    expect(GrfObjectFlag.Animation).toBe(1 << 6);
    expect(GrfObjectFlag.OnlyInGame).toBe(1 << 7);
    expect(GrfObjectFlag.Uses2CC).toBe(1 << 8);
    expect(GrfObjectFlag.NotOnLand).toBe(1 << 9);
    expect(GrfObjectFlag.DrawWater).toBe(1 << 10);
    expect(GrfObjectFlag.AllowUnderBridge).toBe(1 << 11);
    expect(GrfObjectFlag.AnimRandomBits).toBe(1 << 12);
    expect(GrfObjectFlag.ScaleByWater).toBe(1 << 13);
  });

  it('S6\'s ObjectFlag disagrees at bit 1 (CannotRemove there vs OnlyInScenedit here)', () => {
    // S6's `ObjectFlag.CannotRemove` (src/sim/objects.ts) is 1<<0; upstream's
    // is 1<<1. A GRF's raw prop-0x10 word must go through GrfObjectFlag, not
    // S6's enum, or CannotRemove/OnlyInScenedit swap.
    expect(GrfObjectFlag.CannotRemove).not.toBe(1 << 0);
  });
});

describe('N3 ObjectAnimationTrigger / ObjectCallbackMask / AnimationStatus', () => {
  it('ObjectAnimationTrigger bits (object_type.h:36-40)', () => {
    expect(ObjectAnimationTrigger.Built).toBe(1 << 0);
    expect(ObjectAnimationTrigger.TileLoop).toBe(1 << 1);
    expect(ObjectAnimationTrigger.TileLoopNorth).toBe(1 << 2);
  });

  it('ObjectCallbackMask bits (newgrf_callbacks.h:414-421)', () => {
    expect(ObjectCallbackMask.SlopeCheck).toBe(1 << 0);
    expect(ObjectCallbackMask.AnimationNextFrame).toBe(1 << 1);
    expect(ObjectCallbackMask.AnimationSpeed).toBe(1 << 2);
    expect(ObjectCallbackMask.Colour).toBe(1 << 3);
    expect(ObjectCallbackMask.FundMoreText).toBe(1 << 4);
    expect(ObjectCallbackMask.Autoslope).toBe(1 << 5);
  });

  it('AnimationStatus (newgrf_animation_type.h:13-17)', () => {
    expect(AnimationStatus.NonLooping).toBe(0x00);
    expect(AnimationStatus.Looping).toBe(0x01);
    expect(AnimationStatus.NoAnimation).toBe(0xff);
  });
});

describe('N3 the allocator oddity — only prop 0x08 allocates (act0_objects.cpp:80-96)', () => {
  it('a non-0x08 property on an unallocated id is read and discarded, not stored', () => {
    const reg = scanObjectSpecs([act0(1, 1, 0, 0x0b, 0x03)]);
    expect(reg.get(0)).toBeNull();
  });

  it('prop 0x08 allocates the spec with size defaulted to OBJECT_SIZE_1X1', () => {
    const reg = scanObjectSpecs([act0(1, 1, 0, 0x08, 0x41, 0x42, 0x43, 0x44)]);
    const spec = reg.get(0)!;
    expect(spec).not.toBeNull();
    expect(spec.size).toBe(OBJECT_SIZE_1X1);
    expect(spec.views).toBe(1);
  });

  it('once allocated, later non-0x08 properties on that id do apply', () => {
    const reg = scanObjectSpecs([act0(
      2, 1, 0,
      0x08, 0x41, 0x42, 0x43, 0x44,
      0x0b, 0x07,
    )]);
    expect(reg.get(0)!.climates).toBe(0x07);
  });

  it('a property preceding 0x08 in the same record for the same id is still discarded', () => {
    // Properties are applied prop-by-prop across the whole id run (outer loop
    // is properties, inner loop is ids) — 0x0B is fully processed for every id
    // in the run, allocating nothing, before 0x08 is even read.
    const reg = scanObjectSpecs([act0(
      2, 1, 0,
      0x0b, 0x07,
      0x08, 0x41, 0x42, 0x43, 0x44,
    )]);
    expect(reg.get(0)!.climates).toBe(0); // discarded, not applied
    expect(reg.get(0)!.classId).toBe(String.fromCharCode(0x41, 0x42, 0x43, 0x44));
  });
});

describe('N3 the class id — prop 0x08', () => {
  it('reads four raw bytes as the class id, in file order', () => {
    const reg = scanObjectSpecs([act0(1, 1, 0, 0x08, 0x41, 0x42, 0x43, 0x44)]);
    expect(reg.get(0)!.classId).toBe('ABCD');
  });
});

describe('N3 every property (act0_objects.cpp:76-200)', () => {
  const withId = (...propBytes: number[]): GrfObjectSpec => {
    const reg = scanObjectSpecs([act0(2, 1, 0, 0x08, 0, 0, 0, 0, ...propBytes)]);
    return reg.get(0)!;
  };

  it('0x09 class name string id (word)', () => {
    expect(withId(0x09, 0x34, 0x12).classNameStringId).toBe(0x1234);
  });

  it('0x0A object name string id (word)', () => {
    expect(withId(0x0a, 0x34, 0x12).nameStringId).toBe(0x1234);
  });

  it('0x0B climate availability (byte)', () => {
    expect(withId(0x0b, 0x05).climates).toBe(0x05);
  });

  it('0x0C size (byte) — a normal packed size is kept as-is', () => {
    expect(withId(0x0c, 0x23).size).toBe(0x23);
  });

  it('0x0C size — zero X nibble resets to OBJECT_SIZE_1X1 (act0_objects.cpp:128-131)', () => {
    expect(withId(0x0c, 0x20).size).toBe(OBJECT_SIZE_1X1);
  });

  it('0x0C size — zero Y nibble resets to OBJECT_SIZE_1X1', () => {
    expect(withId(0x0c, 0x02).size).toBe(OBJECT_SIZE_1X1);
  });

  it('0x0D build cost multiplier (byte) also seeds the clear cost multiplier (:134-137)', () => {
    const spec = withId(0x0d, 0x07);
    expect(spec.buildCostMultiplier).toBe(0x07);
    expect(spec.clearCostMultiplier).toBe(0x07);
  });

  it('0x0E intro date (dword)', () => {
    expect(withId(0x0e, 0x01, 0x00, 0x00, 0x00).introDate).toBe(1);
  });

  it('0x0F end-of-life date (dword)', () => {
    expect(withId(0x0f, 0x02, 0x00, 0x00, 0x00).endOfLifeDate).toBe(2);
  });

  it('0x10 flags (word)', () => {
    expect(withId(0x10, 0x34, 0x12).flags).toBe(0x1234);
  });

  it('0x11 animation info: frames byte then status byte', () => {
    const spec = withId(0x11, 0x08, 0x01);
    expect(spec.animation.frames).toBe(0x08);
    expect(spec.animation.status).toBe(AnimationStatus.Looping);
  });

  it('0x12 animation speed (byte)', () => {
    expect(withId(0x12, 0x03).animation.speed).toBe(0x03);
  });

  it('0x13 animation triggers (word)', () => {
    expect(withId(0x13, 0x03, 0x00).animation.triggers).toBe(0x03);
  });

  it('0x14 removal cost multiplier (byte) overrides the clear cost multiplier independently', () => {
    const reg = scanObjectSpecs([act0(
      3, 1, 0,
      0x08, 0, 0, 0, 0,
      0x0d, 0x07,
      0x14, 0x09,
    )]);
    const spec = reg.get(0)!;
    expect(spec.buildCostMultiplier).toBe(0x07);
    expect(spec.clearCostMultiplier).toBe(0x09); // overridden, not 0x07
  });

  it('0x15 callback mask (word)', () => {
    expect(withId(0x15, 0x02, 0x00).callbackMask).toBe(ObjectCallbackMask.AnimationNextFrame);
  });

  it('0x16 height (byte)', () => {
    expect(withId(0x16, 0x04).height).toBe(0x04);
  });

  it('0x17 views (byte) — a valid value (1/2/4) is kept', () => {
    expect(withId(0x17, 0x04).views).toBe(4);
    expect(withId(0x17, 0x02).views).toBe(2);
  });

  it('0x17 views — anything else resets to 1 (act0_objects.cpp:179-182)', () => {
    expect(withId(0x17, 0x03).views).toBe(1);
    expect(withId(0x17, 0x00).views).toBe(1);
  });

  it('0x18 generation amount (byte)', () => {
    expect(withId(0x18, 0x0a).genAmount).toBe(0x0a);
  });

  it('0x19 badge list is skipped as a word count + that many words, without erroring (spec 81 §7)', () => {
    const reg = scanObjectSpecs([act0(
      2, 1, 0,
      0x08, 0, 0, 0, 0,
      0x19, 0x02, 0x00, 0xaa, 0xaa, 0xbb, 0xbb,
      // followed by nothing else — if the skip miscounts, this record either
      // throws or misreads; either way the registry would not come back clean
    )]);
    expect(reg.get(0)).not.toBeNull();
  });
});

describe('N3 an unknown property tolerance (mirrors N2/D8)', () => {
  it('an unknown property after 0x08 bails the rest of the record but keeps what was applied', () => {
    const reg = scanObjectSpecs([act0(
      2, 1, 0,
      0x08, 0, 0, 0, 0,
      0xfe, 0x02,
    )]);
    expect(reg.get(0)).not.toBeNull();
  });

  it('an unknown property before any 0x08 for the id bails outright (nothing allocated)', () => {
    const reg = scanObjectSpecs([act0(1, 1, 0, 0xfe, 0x02)]);
    expect(reg.get(0)).toBeNull();
  });
});

describe('N3 applies one property across an id run, one value per id', () => {
  it('prop 0x0B across three ids after each is allocated via 0x08', () => {
    const reg = scanObjectSpecs([act0(
      2, 3, 0,
      0x08, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
      0x0b, 0x01, 0x02, 0x03,
    )]);
    expect(reg.get(0)!.climates).toBe(0x01);
    expect(reg.get(1)!.climates).toBe(0x02);
    expect(reg.get(2)!.climates).toBe(0x03);
  });
});

describe('N3 the id-range bound (act0_objects.cpp:80-83)', () => {
  it('accepts last == NUM_OBJECTS_PER_GRF at the boundary', () => {
    // first = 63999, numIds = 1 -> last = 64000 = NUM_OBJECTS_PER_GRF: admitted.
    // 63999 = 0xF9FF; ExtendedByte encodes it as marker 0xFF then u16 LE (0xFF, 0xF9).
    const reg = scanObjectSpecs([
      { data: new Uint8Array([0x00, GSF_OBJECTS, 1, 1, 0xff, 0xff, 0xf9, 0x08, 0x01, 0x02, 0x03, 0x04]), isRealSprite: false },
    ]);
    expect(reg.get(63999)).not.toBeNull();
  });

  it('rejects last > NUM_OBJECTS_PER_GRF outright, applying nothing from the record', () => {
    // first = 63999, numIds = 2 -> last = 64001 > NUM_OBJECTS_PER_GRF: skipped whole.
    const reg = scanObjectSpecs([
      { data: new Uint8Array([0x00, GSF_OBJECTS, 1, 2, 0xff, 0xff, 0xf9, 0x08, 0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07, 0x08]), isRealSprite: false },
    ]);
    expect(reg.get(63999)).toBeNull();
    expect(reg.get(64000)).toBeNull();
  });
});

describe('N3 record hygiene (mirrors N2)', () => {
  it('ignores records for other features', () => {
    const reg = scanObjectSpecs([
      { data: new Uint8Array([0x00, 0x04, 1, 1, 0, 0x08, 0x01, 0x02, 0x03, 0x04]), isRealSprite: false },
    ]);
    expect(reg.get(0)).toBeNull();
  });

  it('ignores real sprites and empty records', () => {
    const reg = scanObjectSpecs([
      { data: new Uint8Array([0]), isRealSprite: true },
      { data: new Uint8Array([]), isRealSprite: false },
    ]);
    expect(reg.get(0)).toBeNull();
  });
});

describe('N3 class grouping (BindToClasses, newgrf_object.cpp:115-122)', () => {
  it('groups allocated, enabled specs by class id, ascending by object id', () => {
    const reg = scanObjectSpecs([
      act0(1, 1, 2, 0x08, 0x41, 0x41, 0x41, 0x41), // id 2, class AAAA
      act0(1, 1, 0, 0x08, 0x42, 0x42, 0x42, 0x42), // id 0, class BBBB
      act0(1, 1, 1, 0x08, 0x41, 0x41, 0x41, 0x41), // id 1, class AAAA
    ]);
    const byClass = reg.byClass();
    expect(byClass.get('AAAA')).toEqual([1, 2]);
    expect(byClass.get('BBBB')).toEqual([0]);
  });
});

describe('N3 decodeOffset — signed nibbles, no axis swap (newgrf_commons.cpp:411-425)', () => {
  it('decodes small positive nibbles as-is', () => {
    expect(decodeOffset(0x21)).toEqual([1, 2]);
  });

  it('rebases nibbles >= 8 by -16 (signed)', () => {
    expect(decodeOffset(0xf8)).toEqual([-8, -1]);
  });
});

describe('N3 the variable scope (newgrf_object.cpp:262-375)', () => {
  it('0x40 relative position, packed into all four byte lanes', () => {
    const q = { ...baseQuery(), relX: 3, relY: 5 };
    expect(objectVariable(q, 0x40, 0)).toEqual({ value: (5 << 20) | (3 << 16) | (5 << 8) | 3, available: true });
  });

  it('0x40 is unavailable without an object (object-only gate, spec 81 §4)', () => {
    const q = { ...baseQuery(), hasObject: false };
    expect(objectVariable(q, 0x40, 0)).toEqual({ value: 0xffffffff, available: false });
  });

  it('0x41 slope (high byte) + terrain type (low byte)', () => {
    const q = { ...baseQuery(), slope: 0x0a, terrainType: 0x03 };
    expect(objectVariable(q, 0x41, 0)).toEqual({ value: (0x0a << 8) | 0x03, available: true });
  });

  it('0x42 construction date — the build date when there is an object', () => {
    const q = { ...baseQuery(), hasObject: true, buildDate: 777, currentDate: 111 };
    expect(objectVariable(q, 0x42, 0)).toEqual({ value: 777, available: true });
  });

  it('0x42 construction date — the current date without an object', () => {
    const q = { ...baseQuery(), hasObject: false, buildDate: 777, currentDate: 111 };
    expect(objectVariable(q, 0x42, 0)).toEqual({ value: 111, available: true });
  });

  it('0x43 animation frame — object only', () => {
    const q = { ...baseQuery(), animationFrame: 9 };
    expect(objectVariable(q, 0x43, 0)).toEqual({ value: 9, available: true });
    expect(objectVariable({ ...q, hasObject: false }, 0x43, 0)).toEqual({ value: 0xffffffff, available: false });
  });

  it('0x44 founder — the tile owner when there is an object', () => {
    const q = { ...baseQuery(), hasObject: true, tileOwner: 2, currentCompany: 5 };
    expect(objectVariable(q, 0x44, 0)).toEqual({ value: 2, available: true });
  });

  it('0x44 founder — the acting company without an object', () => {
    const q = { ...baseQuery(), hasObject: false, tileOwner: 2, currentCompany: 5 };
    expect(objectVariable(q, 0x44, 0)).toEqual({ value: 5, available: true });
  });

  it('0x45 town zone (high word) + clamped Manhattan distance (low word)', () => {
    const q = { ...baseQuery(), townZone: 3, townManhattanDistance: 40 };
    expect(objectVariable(q, 0x45, 0)).toEqual({ value: (3 << 16) | 40, available: true });
  });

  it('0x45 clamps the Manhattan distance to 0xFFFF', () => {
    const q = { ...baseQuery(), townZone: 0, townManhattanDistance: 100000 };
    expect(objectVariable(q, 0x45, 0)).toEqual({ value: 0xffff, available: true });
  });

  it('0x46 squared distance to town', () => {
    const q = { ...baseQuery(), townDistanceSquare: 1234 };
    expect(objectVariable(q, 0x46, 0)).toEqual({ value: 1234, available: true });
  });

  it('0x47 object colour — object only', () => {
    const q = { ...baseQuery(), objectColour: 6 };
    expect(objectVariable(q, 0x47, 0)).toEqual({ value: 6, available: true });
    expect(objectVariable({ ...q, hasObject: false }, 0x47, 0)).toEqual({ value: 0xffffffff, available: false });
  });

  it('0x48 view — available whether or not there is an object', () => {
    const q = { ...baseQuery(), hasObject: true, view: 2 };
    expect(objectVariable(q, 0x48, 0)).toEqual({ value: 2, available: true });
    expect(objectVariable({ ...q, hasObject: false, view: 4 }, 0x48, 0)).toEqual({ value: 4, available: true });
  });

  it('an unhandled variable (e.g. 0x7A, badges) is unavailable and reads UINT_MAX', () => {
    expect(objectVariable(baseQuery(), 0x7a, 0)).toEqual({ value: 0xffffffff, available: false });
    expect(objectVariable(baseQuery(), 0x50, 0)).toEqual({ value: 0xffffffff, available: false });
  });
});

describe('N3 nearby-tile variables 0x60-0x63 (newgrf_object.cpp:347-362)', () => {
  it('0x60 reports 0xFFFF for a non-object tile', () => {
    const q = { ...baseQuery(), nearbyTile: () => ({ ...emptyNearbyTile(), object: { kind: 'none' as const } }) };
    expect(objectVariable(q, 0x60, 0x00)).toEqual({ value: 0xffff, available: true });
  });

  it('0x60 reports 0xFFFE for a default object or a different GRF\'s object', () => {
    const q = { ...baseQuery(), nearbyTile: () => ({ ...emptyNearbyTile(), object: { kind: 'other-grf' as const } }) };
    expect(objectVariable(q, 0x60, 0x00)).toEqual({ value: 0xfffe, available: true });
  });

  it('0x60 packs localId | (view << 16) for the same GRF', () => {
    const q = {
      ...baseQuery(),
      nearbyTile: () => ({ ...emptyNearbyTile(), object: { kind: 'same-grf' as const, localId: 7, view: 2 } }),
    };
    expect(objectVariable(q, 0x60, 0x00)).toEqual({ value: 7 | (2 << 16), available: true });
  });

  it('0x60 decodes the offset from the parameter and forwards it to nearbyTile', () => {
    const seen: [number, number][] = [];
    const q = {
      ...baseQuery(),
      nearbyTile: (dx: number, dy: number) => {
        seen.push([dx, dy]);
        return emptyNearbyTile();
      },
    };
    objectVariable(q, 0x60, 0x21);
    expect(seen).toEqual([[1, 2]]);
  });

  it('0x61 reports random bits only when it is the same object instance', () => {
    const sameQ = { ...baseQuery(), nearbyTile: () => ({ ...emptyNearbyTile(), sameObject: true, randomBits: 0x2a }) };
    expect(objectVariable(sameQ, 0x61, 0)).toEqual({ value: 0x2a, available: true });

    const otherQ = { ...baseQuery(), nearbyTile: () => ({ ...emptyNearbyTile(), sameObject: false, randomBits: 0x2a }) };
    expect(objectVariable(otherQ, 0x61, 0)).toEqual({ value: 0, available: true });
  });

  it('0x62 packs tile info (low) with the same-object bit at bit 8', () => {
    const q = { ...baseQuery(), nearbyTile: () => ({ ...emptyNearbyTile(), tileInfo: 0x00ab, sameObject: true }) };
    expect(objectVariable(q, 0x62, 0)).toEqual({ value: 0x00ab | (1 << 8), available: true });
  });

  it('0x62 same-object bit is clear when it is a different object', () => {
    const q = { ...baseQuery(), nearbyTile: () => ({ ...emptyNearbyTile(), tileInfo: 0x00ab, sameObject: false }) };
    expect(objectVariable(q, 0x62, 0)).toEqual({ value: 0x00ab, available: true });
  });

  it('0x63 reports the animation frame only when it is the same object instance, and only with an object', () => {
    const sameQ = { ...baseQuery(), nearbyTile: () => ({ ...emptyNearbyTile(), sameObject: true, animationFrame: 5 }) };
    expect(objectVariable(sameQ, 0x63, 0)).toEqual({ value: 5, available: true });

    const otherQ = { ...baseQuery(), nearbyTile: () => ({ ...emptyNearbyTile(), sameObject: false, animationFrame: 5 }) };
    expect(objectVariable(otherQ, 0x63, 0)).toEqual({ value: 0, available: true });

    expect(objectVariable({ ...sameQ, hasObject: false }, 0x63, 0)).toEqual({ value: 0xffffffff, available: false });
  });
});

describe('N3 var 0x64 — count + distance of closest instance (newgrf_object.cpp:235-259)', () => {
  it('reg100 === 0: localId is already the global type index', () => {
    const q: ObjectTileQuery = {
      ...baseQuery(),
      reg100: 0,
      closestInstance: { resolveObjectType: () => { throw new Error('should not be called'); }, instanceStats: (idx) => (idx === 42 ? { count: 3, distance: 12 } : { count: 0, distance: 0 }) },
    };
    expect(objectVariable(q, 0x64, 42)).toEqual({ value: (3 << 16) | 12, available: true });
  });

  it('reg100 === 0xFFFFFFFF: substitutes this GRF\'s own id for the lookup', () => {
    const seen: number[] = [];
    const q: ObjectTileQuery = {
      ...baseQuery(),
      reg100: 0xffffffff,
      ownGrfId: 0xcafebabe,
      closestInstance: {
        resolveObjectType: (localId, grfId) => { seen.push(grfId); return localId + 100; },
        instanceStats: (idx) => ({ count: 1, distance: idx }),
      },
    };
    const r = objectVariable(q, 0x64, 5);
    expect(seen).toEqual([0xcafebabe >>> 0]);
    expect(r).toEqual({ value: (1 << 16) | 105, available: true });
  });

  it('an unresolvable type reports zero count, distance 0xFFFF', () => {
    const q: ObjectTileQuery = {
      ...baseQuery(),
      reg100: 123,
      closestInstance: { resolveObjectType: () => null, instanceStats: () => ({ count: 9, distance: 9 }) },
    };
    expect(objectVariable(q, 0x64, 5)).toEqual({ value: 0xffff, available: true });
  });

  it('a resolved index at or past NUM_OBJECTS reports the same "nothing found" result', () => {
    const q: ObjectTileQuery = {
      ...baseQuery(),
      reg100: 123,
      closestInstance: { resolveObjectType: () => NUM_OBJECTS, instanceStats: () => ({ count: 9, distance: 9 }) },
    };
    expect(objectVariable(q, 0x64, 5)).toEqual({ value: 0xffff, available: true });
  });

  it('distance is clamped to 0xFFFF', () => {
    const q: ObjectTileQuery = {
      ...baseQuery(),
      reg100: 0,
      closestInstance: { resolveObjectType: () => null, instanceStats: () => ({ count: 1, distance: 999999 }) },
    };
    expect(objectVariable(q, 0x64, 0)).toEqual({ value: (1 << 16) | 0xffff, available: true });
  });
});

describe('N3 objectRandomBits — the resolver\'s own random source (newgrf_object.cpp:159-162)', () => {
  it('reports the tile\'s random bits on an object tile', () => {
    expect(objectRandomBits(true, 0x2a)).toBe(0x2a);
  });

  it('reports zero off an object tile', () => {
    expect(objectRandomBits(false, 0x2a)).toBe(0);
  });
});

describe('N3 ObjectClassRegistry basics', () => {
  it('specFor allocates once, get() returns null for an untouched id', () => {
    const reg = new ObjectClassRegistry();
    expect(reg.get(0)).toBeNull();
    const s1 = reg.specFor(0);
    const s2 = reg.specFor(0);
    expect(s1).toBe(s2);
  });
});
