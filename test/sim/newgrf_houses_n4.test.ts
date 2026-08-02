/**
 * N4 (spec 82) — NewGRF houses: the Action 0 feature-0x07 property table,
 * the substitute-copy allocator, construction-stage helpers, and the
 * variable scope.
 *
 * Expected values are `newgrf_act0_houses.cpp:29-356`, `house.h:27-133`,
 * `town_map.h:184-249` and `newgrf_house.cpp:310-454`.
 */

import { describe, expect, it } from 'vitest';
import {
  GSF_HOUSES, NEW_HOUSE_OFFSET, NUM_HOUSES, NUM_HOUSES_PER_GRF,
  HOUSE_NUM_ACCEPTS, HOUSE_ORIGINAL_NUM_ACCEPTS, TOWN_HOUSE_COMPLETED,
  INVALID_HOUSE_ID, ORIGINAL_BASE_YEAR, MAX_YEAR,
  GrfBuildingFlag, HouseZone, HouseExtraFlag, HouseCallbackMask, AnimationStatus,
  HZ_ZONE_MASK, HZ_CLIMATE_MASK,
  HouseSpecRegistry, scanHouseSpecs, packHouseZones, unpackHouseZones,
  houseConstructionTick, houseConstructionStage, incHouseConstructionCounter, houseBuildingStage,
  decodeOffset, houseVariable,
  type HouseScanRecord, type HouseSubstituteBase, type HouseTileQuery, type NearbyHouseTile,
  type HouseCountQuery,
} from '../../src/sim/newgrf_houses';

const act0 = (...bytes: number[]): HouseScanRecord =>
  ({ data: new Uint8Array([0x00, GSF_HOUSES, ...bytes]), isRealSprite: false });

const baseSubstitute = (): HouseSubstituteBase => ({
  buildingFlags: GrfBuildingFlag.Size1x1 | GrfBuildingFlag.IsChurch | GrfBuildingFlag.IsStadium,
  minYear: 1930,
  maxYear: 2000,
  population: 10,
  mailGeneration: 1,
  cargoAcceptance: [2, 3, 4],
  cargoTypes: [0, 1, 2],
  removeRatingDecrease: 50,
  removalCost: 20,
  buildingNameStringId: 0x8000,
  buildingAvailability: 0x0001,
  callbackMask: 0,
  processingTime: 5,
  probability: 8,
  extraFlags: 0,
  animationFrames: 0,
  animationStatus: AnimationStatus.NoAnimation,
  animationSpeed: 2,
  classId: 0,
  minLifeSpan: 0,
});

const getSub = (map: Record<number, HouseSubstituteBase>) => (id: number): HouseSubstituteBase | null =>
  map[id] ?? null;

const emptyNearbyHouseTile = (): NearbyHouseTile => ({ isHouse: false });

const emptyCounts = (): HouseCountQuery => ({
  countsFor: () => 0,
  resolveHouseId: () => null,
});

const baseQuery = (): HouseTileQuery => ({
  hasTile: true,
  isHouseTile: true,
  buildingStage: 0,
  tileHash2Bit: 0,
  previewView: 0,
  houseAge: 0,
  townZone: 0,
  terrainType: 0,
  counts: emptyCounts(),
  generatingWorld: false,
  animationFrame: 0,
  tileX: 0,
  tileY: 0,
  nearbyTile: () => emptyNearbyHouseTile(),
  nearbyTileInfo: () => 0,
  distanceToNearbyHouse: () => 0,
});

describe('N4 constants (house.h, newgrf.h, timer_game_common.h)', () => {
  it('GSF_HOUSES is 0x07 (newgrf.h)', () => {
    expect(GSF_HOUSES).toBe(0x07);
  });

  it('NEW_HOUSE_OFFSET is 110, NUM_HOUSES / NUM_HOUSES_PER_GRF are 4096 (house.h:27-29)', () => {
    expect(NEW_HOUSE_OFFSET).toBe(110);
    expect(NUM_HOUSES).toBe(4096);
    expect(NUM_HOUSES_PER_GRF).toBe(4096);
  });

  it('HOUSE_NUM_ACCEPTS is 16, HOUSE_ORIGINAL_NUM_ACCEPTS is 3 (house.h:34-35)', () => {
    expect(HOUSE_NUM_ACCEPTS).toBe(16);
    expect(HOUSE_ORIGINAL_NUM_ACCEPTS).toBe(3);
  });

  it('TOWN_HOUSE_COMPLETED is 3, INVALID_HOUSE_ID is 0xFFFF', () => {
    expect(TOWN_HOUSE_COMPLETED).toBe(3);
    expect(INVALID_HOUSE_ID).toBe(0xffff);
  });

  it('ORIGINAL_BASE_YEAR is 1920, MAX_YEAR is 5000000 (timer_game_common.h:163,176)', () => {
    expect(ORIGINAL_BASE_YEAR).toBe(1920);
    expect(MAX_YEAR).toBe(5000000);
  });
});

describe('N4 GrfBuildingFlag / HouseZone / HouseExtraFlag / HouseCallbackMask / AnimationStatus', () => {
  it('GrfBuildingFlag bits (house.h:37-46)', () => {
    expect(GrfBuildingFlag.Size1x1).toBe(1 << 0);
    expect(GrfBuildingFlag.NotSloped).toBe(1 << 1);
    expect(GrfBuildingFlag.Size2x1).toBe(1 << 2);
    expect(GrfBuildingFlag.Size1x2).toBe(1 << 3);
    expect(GrfBuildingFlag.Size2x2).toBe(1 << 4);
    expect(GrfBuildingFlag.IsAnimated).toBe(1 << 5);
    expect(GrfBuildingFlag.IsChurch).toBe(1 << 6);
    expect(GrfBuildingFlag.IsStadium).toBe(1 << 7);
  });

  it('HouseZone values (house.h:51-66) — zone 0-4, climate 11-15', () => {
    expect(HouseZone.TownEdge).toBe(0);
    expect(HouseZone.TownOutskirt).toBe(1);
    expect(HouseZone.TownOuterSuburb).toBe(2);
    expect(HouseZone.TownInnerSuburb).toBe(3);
    expect(HouseZone.TownCentre).toBe(4);
    expect(HouseZone.ClimateSubarcticAboveSnow).toBe(11);
    expect(HouseZone.ClimateTemperate).toBe(12);
    expect(HouseZone.ClimateSubarcticBelowSnow).toBe(13);
    expect(HouseZone.ClimateSubtropic).toBe(14);
    expect(HouseZone.ClimateToyland).toBe(15);
  });

  it('HouseExtraFlag bits (house.h:71-76)', () => {
    expect(HouseExtraFlag.BuildingIsHistorical).toBe(1 << 0);
    expect(HouseExtraFlag.BuildingIsProtected).toBe(1 << 1);
    expect(HouseExtraFlag.SynchronisedCallback1B).toBe(1 << 2);
    expect(HouseExtraFlag.Callback1ARandomBits).toBe(1 << 3);
  });

  it('HouseCallbackMask bits (newgrf_callbacks.h:341-356)', () => {
    expect(HouseCallbackMask.AllowConstruction).toBe(1 << 0);
    expect(HouseCallbackMask.AnimationNextFrame).toBe(1 << 1);
    expect(HouseCallbackMask.AnimationTriggerTileLoop).toBe(1 << 2);
    expect(HouseCallbackMask.AnimationTriggerConstructionStageChanged).toBe(1 << 3);
    expect(HouseCallbackMask.Colour).toBe(1 << 4);
    expect(HouseCallbackMask.CargoAcceptance).toBe(1 << 5);
    expect(HouseCallbackMask.AnimationSpeed).toBe(1 << 6);
    expect(HouseCallbackMask.Destruction).toBe(1 << 7);
    expect(HouseCallbackMask.AcceptCargo).toBe(1 << 8);
    expect(HouseCallbackMask.ProduceCargo).toBe(1 << 9);
    expect(HouseCallbackMask.DenyDestruction).toBe(1 << 10);
    expect(HouseCallbackMask.DrawFoundations).toBe(1 << 11);
    expect(HouseCallbackMask.Autoslope).toBe(1 << 12);
  });

  it('AnimationStatus (newgrf_animation_type.h:13-17)', () => {
    expect(AnimationStatus.NonLooping).toBe(0x00);
    expect(AnimationStatus.Looping).toBe(0x01);
    expect(AnimationStatus.NoAnimation).toBe(0xff);
  });
});

describe('N4 the zone/climate bit-gap oddity (spec 82 §6, house.h:51-66)', () => {
  it('packs zone into bits 0-4 and climate into bits 11-15', () => {
    const word = packHouseZones(0x1f, 0x1f);
    expect(word & HZ_ZONE_MASK).toBe(0x1f);
    expect((word & HZ_CLIMATE_MASK) >>> 11).toBe(0x1f);
    expect(word).toBe(0xffff & ~0x07e0); // bits 5-10 never set
  });

  it('bits 5-10 are always zero, even if the input tries to set them', () => {
    // zoneBits/climateBits are masked before packing — an over-wide input
    // cannot leak into the unused gap.
    const word = packHouseZones(0xff, 0xff);
    expect(word & 0x07e0).toBe(0);
  });

  it('unpack ignores bits 5-10 entirely', () => {
    const withGapBitsSet = packHouseZones(0x03, 0x03) | 0x07e0;
    const { zoneBits, climateBits } = unpackHouseZones(withGapBitsSet);
    expect(zoneBits).toBe(0x03);
    expect(climateBits).toBe(0x03);
  });

  it('round-trips a realistic zone+climate combination', () => {
    const zoneBits = (1 << HouseZone.TownEdge) | (1 << HouseZone.TownCentre);
    const climateBits = 1 << (HouseZone.ClimateTemperate - 11);
    const word = packHouseZones(zoneBits, climateBits);
    expect(unpackHouseZones(word)).toEqual({ zoneBits, climateBits });
  });
});

describe('N4 construction stage/tick (town_map.h:184-249)', () => {
  it('tick is the low 3 bits, stage is the next 2 bits', () => {
    // counter = 0b10_101 = stage 2, tick 5
    expect(houseConstructionTick(0b10101)).toBe(5);
    expect(houseConstructionStage(0b10101)).toBe(2);
  });

  it('incrementing wraps the 5-bit counter and carries tick overflow into stage', () => {
    // tick=7, stage=0 -> +1 -> tick=0, stage=1 (carry)
    const counter = incHouseConstructionCounter(0b00_111);
    expect(houseConstructionTick(counter)).toBe(0);
    expect(houseConstructionStage(counter)).toBe(1);
  });

  it('the full 5-bit counter itself wraps at 32', () => {
    expect(incHouseConstructionCounter(0b11_111)).toBe(0);
  });

  it('houseBuildingStage reports TOWN_HOUSE_COMPLETED when completed, ignoring the counter bits', () => {
    // A counter whose raw stage bits would read 1, but the house is flagged
    // completed — completed wins, the bits are repurposed (spec 82 §9).
    expect(houseBuildingStage(true, 0b01_010)).toBe(TOWN_HOUSE_COMPLETED);
  });

  it('houseBuildingStage reads the counter bits when not completed', () => {
    expect(houseBuildingStage(false, 0b01_010)).toBe(1);
  });
});

describe('N4 the allocator oddity — prop 0x08 copies, only on first allocation (spec 82 §2, act0_houses.cpp:119-161)', () => {
  it('a non-0x08 property on an unallocated id is read and discarded, not stored', () => {
    const reg = scanHouseSpecs([act0(1, 1, 0, 0x0b, 0x2a)], getSub({}));
    expect(reg.get(0)).toBeNull();
  });

  it('prop 0x08 copies the substitute\'s fields onto the new id', () => {
    const sub = baseSubstitute();
    const reg = scanHouseSpecs([act0(1, 1, 0, 0x08, 5)], getSub({ 5: sub }));
    const spec = reg.get(0)!;
    expect(spec).not.toBeNull();
    expect(spec.substituteId).toBe(5);
    expect(spec.population).toBe(10);
    expect(spec.minYear).toBe(1930);
    expect(spec.maxYear).toBe(2000);
    expect(spec.cargoAcceptance).toEqual([2, 3, 4]);
  });

  it('IsChurch/IsStadium are always cleared on allocation, regardless of the substitute (spec 82 §3)', () => {
    const sub = baseSubstitute(); // has both IsChurch and IsStadium set
    const reg = scanHouseSpecs([act0(1, 1, 0, 0x08, 5)], getSub({ 5: sub }));
    const spec = reg.get(0)!;
    expect(spec.buildingFlags & GrfBuildingFlag.IsChurch).toBe(0);
    expect(spec.buildingFlags & GrfBuildingFlag.IsStadium).toBe(0);
    expect(spec.buildingFlags & GrfBuildingFlag.Size1x1).toBe(GrfBuildingFlag.Size1x1); // other bits kept
  });

  it('random colours are seeded to RED/BLUE/ORANGE/GREEN, never copied from the substitute', () => {
    const sub = baseSubstitute();
    const reg = scanHouseSpecs([act0(1, 1, 0, 0x08, 5)], getSub({ 5: sub }));
    expect(reg.get(0)!.randomColours).toEqual([4, 8, 12, 6]);
  });

  it('a later prop 0x08 for an already-allocated id is a no-op (the headline trap)', () => {
    const subA = { ...baseSubstitute(), population: 10 };
    const subB = { ...baseSubstitute(), population: 99 };
    const reg = scanHouseSpecs([act0(
      2, 1, 0,
      0x08, 1, // first allocation: copies subA
      0x08, 2, // second 0x08 for the same id: byte consumed, nothing re-copied
    )], getSub({ 1: subA, 2: subB }));
    const spec = reg.get(0)!;
    expect(spec.population).toBe(10); // still subA's value, not subB's
    expect(spec.substituteId).toBe(1); // not updated to 2
  });

  it('once allocated, later non-0x08 properties on that id do apply', () => {
    const reg = scanHouseSpecs([act0(
      2, 1, 0,
      0x08, 5,
      0x0b, 0x2a,
    )], getSub({ 5: baseSubstitute() }));
    expect(reg.get(0)!.population).toBe(0x2a);
  });

  it('a property preceding 0x08 in the same record for the same id is still discarded', () => {
    const reg = scanHouseSpecs([act0(
      2, 1, 0,
      0x0b, 0x2a,
      0x08, 5,
    )], getSub({ 5: baseSubstitute() }));
    expect(reg.get(0)!.population).toBe(10); // from the substitute, not 0x2a
  });

  it('subs_id >= NEW_HOUSE_OFFSET is rejected — a new house cannot be used as a template', () => {
    const reg = scanHouseSpecs([act0(1, 1, 0, 0x08, 200)], getSub({ 200: baseSubstitute() }));
    expect(reg.get(0)).toBeNull();
  });

  it('subs_id === 0xFF is a no-op for a new-house id (>= NEW_HOUSE_OFFSET target)', () => {
    // targeting id 110 (a new house, literal firstId byte since 110 < 0xFF)
    // with subs_id 0xFF: disables nothing, allocates nothing.
    const reg = scanHouseSpecs([
      { data: new Uint8Array([0x00, GSF_HOUSES, 1, 1, 110, 0x08, 0xff]), isRealSprite: false },
    ], getSub({}));
    expect(reg.get(110)).toBeNull();
  });

  it('getSubstitute returning null rejects the allocation (subs_id out of the caller\'s original set)', () => {
    const reg = scanHouseSpecs([act0(1, 1, 0, 0x08, 7)], getSub({}));
    expect(reg.get(0)).toBeNull();
  });

  it('a GRF may redefine an original house in place (id < NEW_HOUSE_OFFSET)', () => {
    const reg = scanHouseSpecs([act0(1, 1, 3, 0x08, 3)], getSub({ 3: baseSubstitute() }));
    expect(reg.get(3)).not.toBeNull();
    expect(reg.get(3)!.substituteId).toBe(3);
  });
});

describe('N4 every property (act0_houses.cpp:96-356)', () => {
  const withId = (...propBytes: number[]) => {
    const reg = scanHouseSpecs([act0(2, 1, 0, 0x08, 9, ...propBytes)], getSub({ 9: baseSubstitute() }));
    return reg.get(0)!;
  };

  it('0x09 building flags (byte) overwrites the whole byte, including church/stadium', () => {
    const spec = withId(0x09, GrfBuildingFlag.IsChurch);
    expect(spec.buildingFlags).toBe(GrfBuildingFlag.IsChurch);
  });

  it('0x0A packed years — plain offsets from ORIGINAL_BASE_YEAR', () => {
    const spec = withId(0x0a, 10, 20); // min=+10, max=+20
    expect(spec.minYear).toBe(1930);
    expect(spec.maxYear).toBe(1940);
  });

  it('0x0A packed years — a byte > 150 saturates to MAX_YEAR', () => {
    const spec = withId(0x0a, 200, 0);
    expect(spec.minYear).toBe(MAX_YEAR);
  });

  it('0x0B population (byte)', () => {
    expect(withId(0x0b, 42).population).toBe(42);
  });

  it('0x0C mail generation (byte)', () => {
    expect(withId(0x0c, 3).mailGeneration).toBe(3);
  });

  it('0x0D passenger acceptance (byte) writes slot 0', () => {
    expect(withId(0x0d, 7).cargoAcceptance[0]).toBe(7);
  });

  it('0x0E mail acceptance (byte) writes slot 1', () => {
    expect(withId(0x0e, 6).cargoAcceptance[1]).toBe(6);
  });

  it('0x0F goods acceptance (signed byte) — positive value', () => {
    const spec = withId(0x0f, 5);
    expect(spec.cargoAcceptance[2]).toBe(5);
    expect(spec.goodsCargoSigned).toBe(5);
  });

  it('0x0F goods acceptance (signed byte) — negative value stores magnitude, keeps the sign separately', () => {
    const spec = withId(0x0f, 0x100 - 5); // -5 as an unsigned byte
    expect(spec.cargoAcceptance[2]).toBe(5);
    expect(spec.goodsCargoSigned).toBe(-5);
  });

  it('0x10 remove rating decrease (word)', () => {
    expect(withId(0x10, 0x34, 0x12).removeRatingDecrease).toBe(0x1234);
  });

  it('0x11 removal cost multiplier (byte)', () => {
    expect(withId(0x11, 9).removalCost).toBe(9);
  });

  it('0x12 building name string id (word)', () => {
    expect(withId(0x12, 0x34, 0x12).buildingNameStringId).toBe(0x1234);
  });

  it('0x13 building availability (word)', () => {
    expect(withId(0x13, 0x1f, 0x00).buildingAvailability).toBe(0x1f);
  });

  it('0x14 callback mask low byte combines with 0x1D high byte', () => {
    const reg = scanHouseSpecs([act0(
      3, 1, 0,
      0x08, 9,
      0x14, 0xab,
      0x1d, 0xcd,
    )], getSub({ 9: baseSubstitute() }));
    expect(reg.get(0)!.callbackMask).toBe(0xcdab);
  });

  it('0x15 override id (byte)', () => {
    expect(withId(0x15, 0x2a).overrideId).toBe(0x2a);
  });

  it('0x16 processing time (byte) clamped to 63', () => {
    expect(withId(0x16, 10).processingTime).toBe(10);
    expect(withId(0x16, 200).processingTime).toBe(63);
  });

  it('0x17 four random colours, each masked to 4 bits, overwriting the allocation seed', () => {
    const spec = withId(0x17, 0xff, 0x01, 0x02, 0x03);
    expect(spec.randomColours).toEqual([0x0f, 0x01, 0x02, 0x03]);
  });

  it('0x18 probability (byte)', () => {
    expect(withId(0x18, 55).probability).toBe(55);
  });

  it('0x19 extra flags (byte)', () => {
    expect(withId(0x19, HouseExtraFlag.BuildingIsProtected).extraFlags).toBe(HouseExtraFlag.BuildingIsProtected);
  });

  it('0x1A animation frames (7 bits) + status (1 bit), one byte', () => {
    const looping = withId(0x1a, 0x85); // frames=5, status bit set
    expect(looping.animationFrames).toBe(5);
    expect(looping.animationStatus).toBe(AnimationStatus.Looping);

    const nonLooping = withId(0x1a, 0x05);
    expect(nonLooping.animationFrames).toBe(5);
    expect(nonLooping.animationStatus).toBe(AnimationStatus.NonLooping);
  });

  it('0x1B animation speed (byte) clamped to [2, 16]', () => {
    expect(withId(0x1b, 0).animationSpeed).toBe(2);
    expect(withId(0x1b, 20).animationSpeed).toBe(16);
    expect(withId(0x1b, 8).animationSpeed).toBe(8);
  });

  it('0x1C class id (byte)', () => {
    expect(withId(0x1c, 7).classId).toBe(7);
  });

  it('0x1D callback mask high byte combines with 0x14 low byte (order-independent)', () => {
    const reg = scanHouseSpecs([act0(
      3, 1, 0,
      0x08, 9,
      0x1d, 0xcd,
      0x14, 0xab,
    )], getSub({ 9: baseSubstitute() }));
    expect(reg.get(0)!.callbackMask).toBe(0xcdab);
  });

  it('0x1E accepted cargo types — only the first HOUSE_ORIGINAL_NUM_ACCEPTS bytes of the dword are used (spec 82 §5)', () => {
    const spec = withId(0x1e, 0x0a, 0x0b, 0x0c, 0xff); // 4th byte (0xff) must be ignored
    expect(spec.cargoTypes).toEqual([0x0a, 0x0b, 0x0c]);
  });

  it('0x1E 0xFFFFFFFF is a "leave unchanged" sentinel', () => {
    const spec = withId(0x1e, 0xff, 0xff, 0xff, 0xff);
    expect(spec.cargoTypes).toEqual([0, 1, 2]); // untouched, from the substitute
  });

  it('0x1F minimum life span (byte)', () => {
    expect(withId(0x1f, 4).minLifeSpan).toBe(4);
  });

  it('0x20 cargo acceptance watch list is skipped as a count byte + that many bytes', () => {
    const reg = scanHouseSpecs([act0(
      2, 1, 0,
      0x08, 9,
      0x20, 0x03, 0xaa, 0xbb, 0xcc,
      // nothing else follows — if the skip miscounts, the record misreads
    )], getSub({ 9: baseSubstitute() }));
    expect(reg.get(0)).not.toBeNull();
  });

  it('0x21 long introduction year is absolute, no ORIGINAL_BASE_YEAR offset', () => {
    expect(withId(0x21, 0x00, 0x08).minYear).toBe(0x0800); // 2048, literal
  });

  it('0x22 long maximum year: 0xFFFF saturates to MAX_YEAR, otherwise literal', () => {
    expect(withId(0x22, 0x00, 0x08).maxYear).toBe(0x0800);
    expect(withId(0x22, 0xff, 0xff).maxYear).toBe(MAX_YEAR);
  });

  it('0x23 variable-length cargo acceptance rewrites the full slot arrays', () => {
    const spec = withId(0x23, 0x02, 0x05, 0x0a, 0x06, 0x0b); // 2 pairs: (type,level)
    expect(spec.cargoTypes).toEqual([0x05, 0x06]);
    expect(spec.cargoAcceptance).toEqual([0x0a, 0x0b]);
  });

  it('0x24 badge list is skipped as a word count + that many words, without erroring', () => {
    const reg = scanHouseSpecs([act0(
      2, 1, 0,
      0x08, 9,
      0x24, 0x02, 0x00, 0xaa, 0xaa, 0xbb, 0xbb,
    )], getSub({ 9: baseSubstitute() }));
    expect(reg.get(0)).not.toBeNull();
  });
});

describe('N4 prop 0x24 missing from the ignore table — a genuine upstream bug, ported faithfully (spec 82 §8)', () => {
  it('0x24 on an unallocated id is treated as an unknown property and bails the scan', () => {
    // No 0x08 precedes 0x24 here, so the id is never allocated, and
    // `ignoreHouseProperty` has no case for 0x24 — the scan must bail exactly
    // as it would for any other truly-unrecognized property.
    const reg = scanHouseSpecs([act0(1, 1, 0, 0x24, 0x01, 0x00, 0xaa, 0xaa)], getSub({}));
    expect(reg.get(0)).toBeNull();
  });
});

describe('N4 an unknown property tolerance (mirrors N2/N3)', () => {
  it('an unknown property after allocation bails the rest of the record but keeps what was applied', () => {
    const reg = scanHouseSpecs([act0(
      2, 1, 0,
      0x08, 9,
      0xfe, 0x02,
    )], getSub({ 9: baseSubstitute() }));
    expect(reg.get(0)).not.toBeNull();
  });

  it('an unknown property before any allocation for the id bails outright (nothing allocated)', () => {
    const reg = scanHouseSpecs([act0(1, 1, 0, 0xfe, 0x02)], getSub({}));
    expect(reg.get(0)).toBeNull();
  });
});

describe('N4 applies one property across an id run, one value per id', () => {
  it('prop 0x0B across three ids after each is allocated via 0x08', () => {
    const reg = scanHouseSpecs([act0(
      2, 3, 0,
      0x08, 9, 9, 9,
      0x0b, 0x01, 0x02, 0x03,
    )], getSub({ 9: baseSubstitute() }));
    expect(reg.get(0)!.population).toBe(0x01);
    expect(reg.get(1)!.population).toBe(0x02);
    expect(reg.get(2)!.population).toBe(0x03);
  });
});

describe('N4 the id-range bound (act0_houses.cpp, mirrors N3)', () => {
  it('accepts last == NUM_HOUSES_PER_GRF at the boundary', () => {
    // first = 4095, numIds = 1 -> last = 4096 = NUM_HOUSES_PER_GRF: admitted.
    const reg = scanHouseSpecs([
      { data: new Uint8Array([0x00, GSF_HOUSES, 1, 1, 0xff, 0xff, 0x0f, 0x08, 9]), isRealSprite: false },
    ], getSub({ 9: baseSubstitute() }));
    expect(reg.get(4095)).not.toBeNull();
  });

  it('rejects last > NUM_HOUSES_PER_GRF outright, applying nothing from the record', () => {
    // first = 4095, numIds = 2 -> last = 4097 > NUM_HOUSES_PER_GRF: skipped whole.
    const reg = scanHouseSpecs([
      { data: new Uint8Array([0x00, GSF_HOUSES, 1, 2, 0xff, 0xff, 0x0f, 0x08, 9, 9]), isRealSprite: false },
    ], getSub({ 9: baseSubstitute() }));
    expect(reg.get(4095)).toBeNull();
    expect(reg.get(4096)).toBeNull();
  });
});

describe('N4 record hygiene (mirrors N2/N3)', () => {
  it('ignores records for other features', () => {
    const reg = scanHouseSpecs([
      { data: new Uint8Array([0x00, 0x04, 1, 1, 0, 0x08, 9]), isRealSprite: false },
    ], getSub({ 9: baseSubstitute() }));
    expect(reg.get(0)).toBeNull();
  });

  it('ignores real sprites and empty records', () => {
    const reg = scanHouseSpecs([
      { data: new Uint8Array([0]), isRealSprite: true },
      { data: new Uint8Array([]), isRealSprite: false },
    ], getSub({}));
    expect(reg.get(0)).toBeNull();
  });
});

describe('N4 HouseSpecRegistry basics', () => {
  it('get() returns null for an untouched id', () => {
    const reg = new HouseSpecRegistry();
    expect(reg.get(0)).toBeNull();
  });

  it('allocate() is idempotent for the same id (mirrors the scanner\'s own guard)', () => {
    const reg = new HouseSpecRegistry();
    const s1 = reg.allocate(0, 9, baseSubstitute());
    const s2 = reg.allocate(0, 3, { ...baseSubstitute(), population: 999 });
    expect(s1).toBe(s2);
    expect(s2.population).toBe(10); // unaffected by the second call's substitute
  });
});

describe('N4 decodeOffset — signed nibbles (shared formula, spec 82 §7)', () => {
  it('decodes small positive nibbles as-is', () => {
    expect(decodeOffset(0x21)).toEqual([1, 2]);
  });

  it('rebases nibbles >= 8 by -16 (signed)', () => {
    expect(decodeOffset(0xf8)).toEqual([-8, -1]);
  });
});

describe('N4 the variable scope, no-tile mode (spec 82 §7, newgrf_house.cpp:312-338)', () => {
  it('0x40 reports TOWN_HOUSE_COMPLETED | (previewView << 2)', () => {
    const q = { ...baseQuery(), hasTile: false, previewView: 3 };
    expect(houseVariable(q, 0x40, 0)).toEqual({ value: TOWN_HOUSE_COMPLETED | (3 << 2), available: true });
  });

  it('0x45 reports the generating-world flag', () => {
    const q = { ...baseQuery(), hasTile: false, generatingWorld: true };
    expect(houseVariable(q, 0x45, 0)).toEqual({ value: 1, available: true });
    expect(houseVariable({ ...q, generatingWorld: false }, 0x45, 0)).toEqual({ value: 0, available: true });
  });

  it('0x66 reports 0xFFFFFFFF (no nearby house tile without a tile at all)', () => {
    const q = { ...baseQuery(), hasTile: false };
    expect(houseVariable(q, 0x66, 0)).toEqual({ value: 0xffffffff, available: true });
  });

  it('other with-tile variables (0x41-0x47, 0x60-0x63, 0x65, 0x67) trivially report zero', () => {
    const q = { ...baseQuery(), hasTile: false };
    for (const v of [0x41, 0x42, 0x43, 0x44, 0x46, 0x47, 0x60, 0x61, 0x62, 0x63, 0x65, 0x67]) {
      expect(houseVariable(q, v, 0)).toEqual({ value: 0, available: true });
    }
  });

  it('0x64 and 0x7A are unavailable even without a tile', () => {
    const q = { ...baseQuery(), hasTile: false };
    expect(houseVariable(q, 0x64, 0)).toEqual({ value: 0xffffffff, available: false });
    expect(houseVariable(q, 0x7a, 0)).toEqual({ value: 0xffffffff, available: false });
  });
});

describe('N4 the variable scope, with-tile mode (newgrf_house.cpp:340-454)', () => {
  it('0x40 packs construction stage (low) with tile hash (high 2 bits)', () => {
    const q = { ...baseQuery(), isHouseTile: true, buildingStage: 2, tileHash2Bit: 3 };
    expect(houseVariable(q, 0x40, 0)).toEqual({ value: 2 | (3 << 2), available: true });
  });

  it('0x40 reports 0 stage when the tile is not itself a house (still under construction elsewhere)', () => {
    const q = { ...baseQuery(), isHouseTile: false, buildingStage: 2, tileHash2Bit: 1 };
    expect(houseVariable(q, 0x40, 0)).toEqual({ value: 0 | (1 << 2), available: true });
  });

  it('0x41 building age — zero when the tile is not a house', () => {
    const q = { ...baseQuery(), isHouseTile: false, houseAge: 50 };
    expect(houseVariable(q, 0x41, 0)).toEqual({ value: 0, available: true });
    expect(houseVariable({ ...q, isHouseTile: true }, 0x41, 0)).toEqual({ value: 50, available: true });
  });

  it('0x42 town zone', () => {
    const q = { ...baseQuery(), townZone: 4 };
    expect(houseVariable(q, 0x42, 0)).toEqual({ value: 4, available: true });
  });

  it('0x43 terrain type', () => {
    const q = { ...baseQuery(), terrainType: 2 };
    expect(houseVariable(q, 0x43, 0)).toEqual({ value: 2, available: true });
  });

  it('0x44 delegates to counts.countsFor(parameter)', () => {
    const seen: number[] = [];
    const q = { ...baseQuery(), counts: { countsFor: (id: number) => { seen.push(id); return 7; }, resolveHouseId: () => null } };
    expect(houseVariable(q, 0x44, 42)).toEqual({ value: 7, available: true });
    expect(seen).toEqual([42]);
  });

  it('0x45 town generation phase', () => {
    const q = { ...baseQuery(), generatingWorld: true };
    expect(houseVariable(q, 0x45, 0)).toEqual({ value: 1, available: true });
  });

  it('0x46 animation frame — zero when the tile is not a house', () => {
    const q = { ...baseQuery(), isHouseTile: false, animationFrame: 9 };
    expect(houseVariable(q, 0x46, 0)).toEqual({ value: 0, available: true });
    expect(houseVariable({ ...q, isHouseTile: true }, 0x46, 0)).toEqual({ value: 9, available: true });
  });

  it('0x47 packs tileY<<16 | tileX', () => {
    const q = { ...baseQuery(), tileX: 5, tileY: 9 };
    expect(houseVariable(q, 0x47, 0)).toEqual({ value: (9 << 16) | 5, available: true });
  });

  it('0x60 counts an arbitrary original house id, 0 if parameter is a new house id', () => {
    const q = { ...baseQuery(), counts: { countsFor: (id: number) => (id === 3 ? 11 : 0), resolveHouseId: () => null } };
    expect(houseVariable(q, 0x60, 3)).toEqual({ value: 11, available: true });
    expect(houseVariable(q, 0x60, 200)).toEqual({ value: 0, available: true });
  });

  it('0x61 resolves a (localId, grfId) pair through the registry before counting', () => {
    const seen: [number, number][] = [];
    const q = {
      ...baseQuery(),
      counts: {
        countsFor: (id: number) => (id === 55 ? 3 : 0),
        resolveHouseId: (localId: number, grfId: number) => { seen.push([localId, grfId]); return localId === 7 ? 55 : null; },
      },
    };
    expect(houseVariable(q, 0x61, (0xab << 8) | 7)).toEqual({ value: 3, available: true });
    expect(seen).toEqual([[7, 0xab]]);
  });

  it('0x61 reports 0 when the registry cannot resolve the pair', () => {
    const q = { ...baseQuery(), counts: { countsFor: () => 99, resolveHouseId: () => null } };
    expect(houseVariable(q, 0x61, 7)).toEqual({ value: 0, available: true });
  });

  it('0x62 forwards the decoded offset to nearbyTileInfo, ungated by house-ness', () => {
    const seen: [number, number][] = [];
    const q = {
      ...baseQuery(),
      nearbyTileInfo: (dx: number, dy: number) => { seen.push([dx, dy]); return 0x00ab; },
    };
    expect(houseVariable(q, 0x62, 0x21)).toEqual({ value: 0x00ab, available: true });
    expect(seen).toEqual([[1, 2]]);
  });

  it('0x63 animation frame at offset — 0 when the offset tile is not a house', () => {
    const q = { ...baseQuery(), nearbyTile: () => emptyNearbyHouseTile() };
    expect(houseVariable(q, 0x63, 0)).toEqual({ value: 0, available: true });
  });

  it('0x63 animation frame at offset — the frame when the offset tile is a house', () => {
    const q = { ...baseQuery(), nearbyTile: () => ({ isHouse: true as const, animationFrame: 4, classAndId: 0, grfId: 0 }) };
    expect(houseVariable(q, 0x63, 0)).toEqual({ value: 4, available: true });
  });

  it('0x64 (cargo acceptance history of nearby stations) is unavailable — Station registry out of scope', () => {
    expect(houseVariable(baseQuery(), 0x64, 0)).toEqual({ value: 0xffffffff, available: false });
  });

  it('0x65 delegates to distanceToNearbyHouse(parameter)', () => {
    const q = { ...baseQuery(), distanceToNearbyHouse: (p: number) => (p === 9 ? 12 : 0) };
    expect(houseVariable(q, 0x65, 9)).toEqual({ value: 12, available: true });
  });

  it('0x66 class+id at offset — 0xFFFFFFFF (not 0) when the offset tile is not a house', () => {
    const q = { ...baseQuery(), nearbyTile: () => emptyNearbyHouseTile() };
    expect(houseVariable(q, 0x66, 0)).toEqual({ value: 0xffffffff, available: true });
  });

  it('0x66 class+id at offset — the packed value when it is a house', () => {
    const q = { ...baseQuery(), nearbyTile: () => ({ isHouse: true as const, animationFrame: 0, classAndId: 0x1234, grfId: 0 }) };
    expect(houseVariable(q, 0x66, 0)).toEqual({ value: 0x1234, available: true });
  });

  it('0x67 GRFID at offset — 0xFFFFFFFF when the offset tile is not a house (same sentinel as 0x66, unlike 0x63)', () => {
    const q = { ...baseQuery(), nearbyTile: () => emptyNearbyHouseTile() };
    expect(houseVariable(q, 0x67, 0)).toEqual({ value: 0xffffffff, available: true });
  });

  it('0x67 GRFID at offset — the value when it is a house', () => {
    const q = { ...baseQuery(), nearbyTile: () => ({ isHouse: true as const, animationFrame: 0, classAndId: 0, grfId: 0xdeadbeef }) };
    expect(houseVariable(q, 0x67, 0)).toEqual({ value: 0xdeadbeef, available: true });
  });

  it('an unhandled variable (e.g. 0x7A, badges) is unavailable and reads UINT_MAX', () => {
    expect(houseVariable(baseQuery(), 0x7a, 0)).toEqual({ value: 0xffffffff, available: false });
    expect(houseVariable(baseQuery(), 0x50, 0)).toEqual({ value: 0xffffffff, available: false });
  });
});
