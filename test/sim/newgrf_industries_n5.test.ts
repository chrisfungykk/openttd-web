/**
 * N5 (spec 83) — NewGRF industries (feature 0x0A) + industry tiles
 * (feature 0x09): Action 0 property tables, the copy-once substitute
 * allocators (with the 0xFF-disable asymmetry between the two features),
 * the multi-tile layout parser/validator, and both variable scopes.
 *
 * Expected values are `newgrf_act0_industries.cpp` (both ChangeInfo/Ignore
 * pairs), `industrytype.h`, `industry_type.h`, `newgrf_callbacks.h`,
 * `newgrf_industries.cpp` (IndustriesScopeResolver::GetVariable) and
 * `newgrf_industrytiles.cpp` (IndustryTileScopeResolver::GetVariable).
 */

import { describe, expect, it } from 'vitest';
import {
  GSF_INDUSTRIES, NEW_INDUSTRYOFFSET, NUM_INDUSTRYTYPES_PER_GRF, NUM_INDUSTRYTYPES,
  IT_INVALID, INDUSTRY_NUM_INPUTS, INDUSTRY_NUM_OUTPUTS,
  INDUSTRY_ORIGINAL_NUM_INPUTS, INDUSTRY_ORIGINAL_NUM_OUTPUTS,
  GFX_WATERTILE_SPECIALCHECK, CHECK_NOTHING,
  IndustryLifeType, IndustryBehaviour, IndustryCallbackMask,
  IndustrySpecRegistry, scanIndustrySpecs, validateIndustryLayout,
  decodeOffsetUnsigned, decodeOffsetSigned, industryVariable,
  type IndustryScanRecord, type IndustrySubstituteBase, type IndustryQuery,
  type IndustryLayoutEntry, type CountAndDistance,
} from '../../src/sim/newgrf_industries';
import {
  GSF_INDUSTRYTILES, NEW_INDUSTRYTILEOFFSET, NUM_INDUSTRYTILES_PER_GRF, NUM_INDUSTRYTILES,
  INVALID_INDUSTRYTILE, INDUSTRYTILE_NOANIM,
  INDUSTRY_NUM_INPUTS as TILE_NUM_INPUTS, INDUSTRY_ORIGINAL_NUM_INPUTS as TILE_ORIGINAL_NUM_INPUTS,
  IndustryTileSpecialFlag, IndustryTileCallbackMask, AnimationStatus,
  IndustryTileSpecRegistry, scanIndustryTileSpecs, decodeOffsetSigned as decodeTileOffsetSigned,
  industryTileVariable,
  type IndustryTileScanRecord, type IndustryTileSubstituteBase, type IndustryTileQuery,
} from '../../src/sim/newgrf_industry_tiles';

/* ------------------------------------------------------------------ helpers */

const act0Ind = (...bytes: number[]): IndustryScanRecord =>
  ({ data: new Uint8Array([0x00, GSF_INDUSTRIES, ...bytes]), isRealSprite: false });

const act0Tile = (...bytes: number[]): IndustryTileScanRecord =>
  ({ data: new Uint8Array([0x00, GSF_INDUSTRYTILES, ...bytes]), isRealSprite: false });

const baseIndustrySubstitute = (): IndustrySubstituteBase => ({
  layouts: [],
  lifeType: IndustryLifeType.Organic,
  closureTextId: 0x1000,
  productionUpTextId: 0x1001,
  productionDownTextId: 0x1002,
  costMultiplier: 8,
  producedCargo: new Array(INDUSTRY_NUM_OUTPUTS).fill(0xff),
  acceptedCargo: new Array(INDUSTRY_NUM_INPUTS).fill(0xff),
  productionRate: new Array(INDUSTRY_NUM_OUTPUTS).fill(0),
  minimalCargoDistributed: 0,
  randomSounds: [1, 2],
  conflicting: [0xff, 0xff, 0xff],
  appearCreation: [0, 0, 0, 0],
  appearIngame: [0, 0, 0, 0],
  mapColour: 0xa0,
  behaviour: 0,
  newIndustryTextId: 0x2000,
  inputCargoMultiplier: Array.from({ length: INDUSTRY_NUM_INPUTS }, () => new Array(INDUSTRY_NUM_OUTPUTS).fill(0)),
  nameTextId: 0x3000,
  prospectingChance: 0x10000,
  callbackMask: 0,
  removalCostMultiplier: 1,
  stationNameId: null,
});

const getIndSub = (map: Record<number, IndustrySubstituteBase>) => (id: number): IndustrySubstituteBase | null =>
  map[id] ?? null;

const baseIndustryTileSubstitute = (): IndustryTileSubstituteBase => ({
  acceptsCargo: new Array(TILE_NUM_INPUTS).fill(0xff),
  acceptance: new Array(TILE_NUM_INPUTS).fill(0),
  landShapeFlags: 0,
  callbackMask: 0,
  animationFrames: 0,
  animationStatus: AnimationStatus.NonLooping,
  animationSpeed: 1,
  animationTriggers: 0,
  specialFlags: 0,
});

const getTileSub = (map: Record<number, IndustryTileSubstituteBase>) => (id: number): IndustryTileSubstituteBase | null =>
  map[id] ?? null;

const baseIndustryQuery = (): IndustryQuery => ({
  isLocationCallback: false,
  candidateLayoutNumber: 0,
  candidateTerrainType: 0,
  candidateTownZone: 0,
  candidateTownDistanceManhattan: 0,
  candidateTileHeight: 0,
  candidateWaterDistance: 0,
  candidateTownDistanceSquared: 0,
  candidateRandomBits: 0,
  hasProductionCallback: false,
  prodMultiHandling: false,
  prodLevel: 0,
  getAcceptedWaiting: () => 0,
  hasTile: true,
  waterDistance: 0,
  selectedLayout: 0,
  founderId: 0,
  founderIsAi: false,
  founderColours: 0,
  constructionDateDays: 0,
  ctlFlags: 0,
  industryIdAtOffset: () => 0,
  randomBitsAtOffset: () => 0,
  nearbyTileInfo: () => 0,
  nearbyAnimationFrame: () => 0,
  resolveOwnIndustryType: () => null,
  closestIndustryOfType: () => 0,
  townZoneAndDistanceAtOffset: () => ({ zone: 0, distance: 0 }),
  townDistanceSquaredAtOffset: () => 0,
  reg100: 0,
  ownGrfId: 0,
  resolveIndustryType: () => null,
  reg101: 0,
  countAndDistance: (): CountAndDistance => ({ count: 0, distance: 0 }),
  getCargoTranslation: () => null,
  getProduced: () => null,
  getAccepted: () => null,
  psaValue: () => 0,
  tile: 0,
  townIndex: 0,
  locationWidth: 0,
  locationHeight: 0,
  getProducedCargoType: () => 0,
  getProducedWaiting: () => 0,
  getProducedRate: () => 0,
  getAcceptedCargoType: () => 0,
  prodLevelRaw: 0,
  getProducedThisMonthProduction: () => 0,
  getProducedThisMonthTransported: () => 0,
  getProducedLastMonthProduction: () => 0,
  getProducedLastMonthTransported: () => 0,
  getProducedLastMonthPct: () => 0,
  localId: 0,
  founderIdRaw: 0,
  randomColour: 0,
  lastProdYearOffset: 0,
  counter: 0,
  wasCargoDelivered: false,
  constructionDateSince1920: 0,
  constructionType: 0,
  latestAcceptedDateSince1920: 0,
});

const baseIndustryTileQuery = (): IndustryTileQuery => ({
  isIndustryTile: true,
  constructionStage: 0,
  terrainType: 0,
  townZone: 0,
  relativePosition: 0,
  animationFrame: 0,
  nearbyTileInfo: () => 0,
  nearbyAnimationFrame: () => 0,
  nearbyTileId: () => 0,
});

/* =========================================================== industries (0x0A) */

describe('N5 industries constants (industry_type.h, newgrf.h)', () => {
  it('GSF_INDUSTRIES is 0x0A', () => expect(GSF_INDUSTRIES).toBe(0x0a));

  it('NEW_INDUSTRYOFFSET 37, NUM_INDUSTRYTYPES_PER_GRF 128, NUM_INDUSTRYTYPES 240', () => {
    expect(NEW_INDUSTRYOFFSET).toBe(37);
    expect(NUM_INDUSTRYTYPES_PER_GRF).toBe(128);
    expect(NUM_INDUSTRYTYPES).toBe(240);
  });

  it('IT_INVALID is 0xFF', () => expect(IT_INVALID).toBe(0xff));

  it('INDUSTRY_NUM_INPUTS/OUTPUTS are 16, ORIGINAL variants are 3/2', () => {
    expect(INDUSTRY_NUM_INPUTS).toBe(16);
    expect(INDUSTRY_NUM_OUTPUTS).toBe(16);
    expect(INDUSTRY_ORIGINAL_NUM_INPUTS).toBe(3);
    expect(INDUSTRY_ORIGINAL_NUM_OUTPUTS).toBe(2);
  });

  it('GFX_WATERTILE_SPECIALCHECK is 0xFF, CHECK_NOTHING is 0', () => {
    expect(GFX_WATERTILE_SPECIALCHECK).toBe(0xff);
    expect(CHECK_NOTHING).toBe(0);
  });
});

describe('N5 IndustryLifeType / IndustryBehaviour / IndustryCallbackMask', () => {
  it('IndustryLifeType is a bitmask, not mutually exclusive (industrytype.h:24-31)', () => {
    expect(IndustryLifeType.Extractive).toBe(1 << 0);
    expect(IndustryLifeType.Organic).toBe(1 << 1);
    expect(IndustryLifeType.Processing).toBe(1 << 2);
    // value 0 is the "black hole" sentinel — no bits set is a valid state.
    expect(IndustryLifeType.Extractive | IndustryLifeType.Organic).toBe(3);
  });

  it('IndustryBehaviour is 20 flags in upstream declaration order', () => {
    expect(IndustryBehaviour.PlantFields).toBe(1 << 0);
    expect(IndustryBehaviour.CutTrees).toBe(1 << 1);
    expect(IndustryBehaviour.BuiltOnWater).toBe(1 << 2);
    expect(IndustryBehaviour.Town1200More).toBe(1 << 3);
    expect(IndustryBehaviour.OnlyInTown).toBe(1 << 4);
    expect(IndustryBehaviour.OnlyNearTown).toBe(1 << 5);
    expect(IndustryBehaviour.PlantOnBuild).toBe(1 << 6);
    expect(IndustryBehaviour.DontIncrProd).toBe(1 << 7);
    expect(IndustryBehaviour.Before1950).toBe(1 << 8);
    expect(IndustryBehaviour.After1960).toBe(1 << 9);
    expect(IndustryBehaviour.AIAirShipRoutes).toBe(1 << 10);
    expect(IndustryBehaviour.AirplaneAttacks).toBe(1 << 11);
    expect(IndustryBehaviour.ChopperAttacks).toBe(1 << 12);
    expect(IndustryBehaviour.CanSubsidence).toBe(1 << 13);
    expect(IndustryBehaviour.ProdMultiHandling).toBe(1 << 14);
    expect(IndustryBehaviour.ProdCallbackRandom).toBe(1 << 15);
    expect(IndustryBehaviour.NoBuildMapCreation).toBe(1 << 16);
    expect(IndustryBehaviour.CanCloseLastInstance).toBe(1 << 17);
    expect(IndustryBehaviour.CargoTypesUnlimited).toBe(1 << 18);
    expect(IndustryBehaviour.NoPaxProdClamp).toBe(1 << 19);
  });

  it('IndustryCallbackMask is 15 flags (props 0x21 low + 0x22 high)', () => {
    expect(IndustryCallbackMask.Probability).toBe(1 << 0);
    expect(IndustryCallbackMask.ProductionCargoArrival).toBe(1 << 1);
    expect(IndustryCallbackMask.Production256Ticks).toBe(1 << 2);
    expect(IndustryCallbackMask.Location).toBe(1 << 3);
    expect(IndustryCallbackMask.ProductionChange).toBe(1 << 4);
    expect(IndustryCallbackMask.MonthlyProdChange).toBe(1 << 5);
    expect(IndustryCallbackMask.CargoSuffix).toBe(1 << 6);
    expect(IndustryCallbackMask.FundMoreText).toBe(1 << 7);
    expect(IndustryCallbackMask.WindowMoreText).toBe(1 << 8);
    expect(IndustryCallbackMask.SpecialEffect).toBe(1 << 9);
    expect(IndustryCallbackMask.RefuseCargo).toBe(1 << 10);
    expect(IndustryCallbackMask.DecideColour).toBe(1 << 11);
    expect(IndustryCallbackMask.InputCargoTypes).toBe(1 << 12);
    expect(IndustryCallbackMask.OutputCargoTypes).toBe(1 << 13);
    expect(IndustryCallbackMask.ProdChangeBuild).toBe(1 << 14);
  });
});

describe('N5 industries allocator — copy-once from substitute, with 0xFF-disable (spec 83 §1)', () => {
  it('a non-0x08 property on an unallocated id is discarded, nothing allocated', () => {
    const reg = scanIndustrySpecs([act0Ind(1, 1, 0, 0x0b, 2)], getIndSub({}), 1);
    expect(reg.get(0)).toBeNull();
  });

  it('prop 0x08 copies the substitute onto the new id', () => {
    const sub = baseIndustrySubstitute();
    const reg = scanIndustrySpecs([act0Ind(1, 1, 0, 0x08, 5)], getIndSub({ 5: sub }), 1);
    const spec = reg.get(0)!;
    expect(spec.substituteId).toBe(5);
    expect(spec.costMultiplier).toBe(8);
    expect(spec.mapColour).toBe(0xa0);
    expect(spec.randomSounds).toEqual([1, 2]);
  });

  it('a later prop 0x08 for an already-allocated id is a no-op', () => {
    const subA = { ...baseIndustrySubstitute(), costMultiplier: 8 };
    const subB = { ...baseIndustrySubstitute(), costMultiplier: 99 };
    const reg = scanIndustrySpecs([act0Ind(
      2, 1, 0,
      0x08, 1,
      0x08, 2,
    )], getIndSub({ 1: subA, 2: subB }), 1);
    const spec = reg.get(0)!;
    expect(spec.costMultiplier).toBe(8);
    expect(spec.substituteId).toBe(1);
  });

  it('once allocated, later non-0x08 properties do apply', () => {
    const reg = scanIndustrySpecs([act0Ind(2, 1, 0, 0x08, 5, 0x0b, 7)], getIndSub({ 5: baseIndustrySubstitute() }), 1);
    expect(reg.get(0)!.lifeType).toBe(7);
  });

  it('a property preceding 0x08 for the same id is still discarded', () => {
    const reg = scanIndustrySpecs([act0Ind(2, 1, 0, 0x0b, 7, 0x08, 5)], getIndSub({ 5: baseIndustrySubstitute() }), 1);
    expect(reg.get(0)!.lifeType).toBe(IndustryLifeType.Organic); // from the substitute, not 7
  });

  it('subs_id >= NEW_INDUSTRYOFFSET is rejected', () => {
    const reg = scanIndustrySpecs([act0Ind(1, 1, 0, 0x08, 200)], getIndSub({ 200: baseIndustrySubstitute() }), 1);
    expect(reg.get(0)).toBeNull();
  });

  it('subs_id === 0xFF ("disable original in place") is a no-op in this port — nothing allocated', () => {
    const reg = scanIndustrySpecs([act0Ind(1, 1, 3, 0x08, 0xff)], getIndSub({}), 1);
    expect(reg.get(3)).toBeNull();
  });

  it('getSubstitute returning null rejects the allocation', () => {
    const reg = scanIndustrySpecs([act0Ind(1, 1, 0, 0x08, 7)], getIndSub({}), 1);
    expect(reg.get(0)).toBeNull();
  });

  it('a GRF may redefine an original industry in place (id < NEW_INDUSTRYOFFSET)', () => {
    const reg = scanIndustrySpecs([act0Ind(1, 1, 3, 0x08, 3)], getIndSub({ 3: baseIndustrySubstitute() }), 1);
    expect(reg.get(3)).not.toBeNull();
    expect(reg.get(3)!.substituteId).toBe(3);
  });
});

describe('N5 industries every property (act0_industries.cpp:337-702)', () => {
  // Each act0Ind call's leading numProps byte must match the number of
  // property *entries* that follow (not the number of raw bytes) — the scan
  // loop iterates numProps times, one property id per iteration. withId/w
  // are for exactly one property beyond the 0x08 allocation; withProps takes
  // one array per property entry, issuing each as its own record (the
  // registry accumulates across records) so numProps is always 1 per record
  // and never has to be hand-counted.
  const withId = (landscapeIndex: 0 | 1 | 2 | 3, ...propBytes: number[]) => {
    const reg = scanIndustrySpecs([act0Ind(2, 1, 0, 0x08, 9, ...propBytes)], getIndSub({ 9: baseIndustrySubstitute() }), landscapeIndex);
    return reg.get(0)!;
  };
  const w = (...propBytes: number[]) => withId(1, ...propBytes);
  const withProps = (landscapeIndex: 0 | 1 | 2 | 3, ...props: number[][]) => {
    const reg = scanIndustrySpecs(
      [act0Ind(1, 1, 0, 0x08, 9), ...props.map((bytes) => act0Ind(1, 1, 0, ...bytes))],
      getIndSub({ 9: baseIndustrySubstitute() }),
      landscapeIndex,
    );
    return reg.get(0)!;
  };

  it('0x09 override id (byte)', () => expect(w(0x09, 0x2a).overrideId).toBe(0x2a));

  it('0x0A layouts — terminator ends a layout, only real tiles kept', () => {
    const spec = w(
      0x0a,
      1, // numLayouts
      0x00, 0x00, 0x00, 0x00, // definition_size (unenforced)
      1, 2, 5, // one tile: dx=1 dy=2 gfx=5
      0, 0x80, // terminator
    );
    expect(spec.layouts).toHaveLength(1);
    expect(spec.layouts[0]).toEqual({ borrowed: false, tiles: [{ dx: 1, dy: 2, gfx: 5 }] });
  });

  it('0x0A layouts — gfx 0xFE reads an extra word as an unresolved new-tile id', () => {
    const spec = w(
      0x0a,
      1,
      0x00, 0x00, 0x00, 0x00,
      3, 4, 0xfe, 0x34, 0x12, // dx=3 dy=4 gfx=0xFE localTileId=0x1234
      0, 0x80,
    );
    expect(spec.layouts[0]).toEqual({ borrowed: false, tiles: [{ dx: 3, dy: 4, gfx: 0xfe, newTileLocalId: 0x1234 }] });
  });

  it('0x0A layouts — gfx 0xFF (GFX_WATERTILE_SPECIALCHECK) reinterprets x/y as signed int8', () => {
    const spec = w(
      0x0a,
      1,
      0x00, 0x00, 0x00, 0x00,
      1, 2, 5, // a real tile so the layout is valid
      0x100 - 3, 0x100 - 4, 0xff, // dx=-3 dy=-4 as unsigned bytes
      0, 0x80,
    );
    expect(spec.layouts[0]!.borrowed).toBe(false);
    if (!spec.layouts[0]!.borrowed) {
      expect(spec.layouts[0]!.tiles).toEqual([
        { dx: 1, dy: 2, gfx: 5 },
        { dx: -3, dy: -4, gfx: 0xff },
      ]);
    }
  });

  it('0x0A layouts — a borrow marker (x=0xFE at k=0) produces a borrowed entry', () => {
    const spec = w(
      0x0a,
      1,
      0x00, 0x00, 0x00, 0x00,
      0xfe, 3, 1, // borrow industryType=3 layoutIndex=1
    );
    expect(spec.layouts).toEqual([{ borrowed: true, industryType: 3, layoutIndex: 1 }]);
  });

  it('0x0A layouts — a layout with duplicate tile coords is silently dropped', () => {
    const spec = w(
      0x0a,
      1,
      0x00, 0x00, 0x00, 0x00,
      1, 1, 5,
      1, 1, 6, // same dx,dy as the previous tile
      0, 0x80,
    );
    expect(spec.layouts).toHaveLength(0);
  });

  it('0x0A layouts — a layout with only watercheck tiles (no real tile) is silently dropped', () => {
    const spec = w(
      0x0a,
      1,
      0x00, 0x00, 0x00, 0x00,
      1, 2, 0xff,
      0, 0x80,
    );
    expect(spec.layouts).toHaveLength(0);
  });

  it('validateIndustryLayout: a borrowed entry is always valid', () => {
    const borrowed: IndustryLayoutEntry = { borrowed: true, industryType: 0, layoutIndex: 0 };
    expect(validateIndustryLayout(borrowed)).toBe(true);
  });

  it('0x0B life type (byte, bitmask)', () => {
    expect(w(0x0b, IndustryLifeType.Extractive | IndustryLifeType.Processing).lifeType)
      .toBe(IndustryLifeType.Extractive | IndustryLifeType.Processing);
  });

  it('0x0C/0x0D/0x0E closure/production text ids (word each)', () => {
    const spec = withProps(1, [0x0c, 0x34, 0x12], [0x0d, 0x78, 0x56], [0x0e, 0xbc, 0x9a]);
    expect(spec.closureTextId).toBe(0x1234);
    expect(spec.productionUpTextId).toBe(0x5678);
    expect(spec.productionDownTextId).toBe(0x9abc);
  });

  it('0x0F cost multiplier (byte)', () => expect(w(0x0f, 42).costMultiplier).toBe(42));

  it('0x10 classic produced cargo — writes only INDUSTRY_ORIGINAL_NUM_OUTPUTS slots', () => {
    const spec = w(0x10, 0x01, 0x02);
    expect(spec.producedCargo.slice(0, 2)).toEqual([0x01, 0x02]);
    expect(spec.producedCargo[2]).toBe(0xff); // untouched
  });

  it('0x11 classic accepted cargo — writes 3 slots + eats one unused trailing byte (spec 83 §6)', () => {
    const reg = scanIndustrySpecs([act0Ind(
      3, 1, 0, // numProps=3: 0x08, 0x11, 0x0f
      0x08, 9,
      0x11, 0x01, 0x02, 0x03, 0xaa, // 3 accepted + 1 unused
      0x0f, 55, // next prop must still parse correctly if the extra byte was eaten
    )], getIndSub({ 9: baseIndustrySubstitute() }), 1);
    const spec = reg.get(0)!;
    expect(spec.acceptedCargo.slice(0, 3)).toEqual([0x01, 0x02, 0x03]);
    expect(spec.costMultiplier).toBe(55);
  });

  it('0x12/0x13 production rate slots 0/1 (byte each)', () => {
    const spec = withProps(1, [0x12, 10], [0x13, 20]);
    expect(spec.productionRate[0]).toBe(10);
    expect(spec.productionRate[1]).toBe(20);
  });

  it('0x14 minimal cargo distributed (byte)', () => expect(w(0x14, 99).minimalCargoDistributed).toBe(99));

  it('0x15 random sounds — count byte + that many bytes', () => {
    expect(w(0x15, 3, 1, 2, 3).randomSounds).toEqual([1, 2, 3]);
  });

  it('0x16 conflicting industry types — fixed width 3', () => {
    expect(w(0x16, 1, 2, 3).conflicting).toEqual([1, 2, 3]);
  });

  it('0x17/0x18 appear-creation/ingame write only the caller-supplied landscape slot', () => {
    const spec = withProps(2, [0x17, 5], [0x18, 6]);
    expect(spec.appearCreation).toEqual([0, 0, 5, 0]);
    expect(spec.appearIngame).toEqual([0, 0, 6, 0]);
  });

  it('0x19 map colour (byte)', () => expect(w(0x19, 0x50).mapColour).toBe(0x50));

  it('0x1A behaviour (dword)', () => {
    expect(w(0x1a, 0x02, 0, 0, 0).behaviour).toBe(IndustryBehaviour.CutTrees);
  });

  it('0x1B new-industry text id (word)', () => expect(w(0x1b, 0x34, 0x12).newIndustryTextId).toBe(0x1234));

  it('0x1C/0x1D/0x1E each write only columns 0/1 of their input-slot row (spec 83 §6)', () => {
    const spec = w(0x1c, 0x34, 0x12, 0x78, 0x56); // slot 0: lo=0x1234 hi=0x5678
    expect(spec.inputCargoMultiplier[0]![0]).toBe(0x1234);
    expect(spec.inputCargoMultiplier[0]![1]).toBe(0x5678);
    expect(spec.inputCargoMultiplier[0]![2]).toBe(0); // untouched
  });

  it('0x1F name text id (word)', () => expect(w(0x1f, 0x34, 0x12).nameTextId).toBe(0x1234));

  it('0x20 prospecting chance (dword)', () => expect(w(0x20, 0, 0, 0, 1).prospectingChance).toBe(0x01000000));

  it('0x21/0x22 callback mask low/high bytes combine', () => {
    const spec = withProps(1, [0x21, 0xab], [0x22, 0xcd]);
    expect(spec.callbackMask).toBe(0xcdab);
  });

  it('0x23 removal cost multiplier (dword)', () => expect(w(0x23, 9, 0, 0, 0).removalCostMultiplier).toBe(9));

  it('0x24 station name id — 0 is the explicit STR_NULL sentinel, distinct from null', () => {
    expect(w(0x24, 0, 0).stationNameId).toBe(0);
    expect(baseIndustrySubstitute().stationNameId).toBeNull(); // never-set state
  });

  it('0x25 variable-length produced cargo rewrites the full 16-slot array', () => {
    const spec = w(0x25, 2, 0x05, 0x06);
    expect(spec.producedCargo.slice(0, 2)).toEqual([0x05, 0x06]);
    expect(spec.producedCargo[2]).toBe(0xff);
  });

  it('0x26 variable-length accepted cargo rewrites the full 16-slot array', () => {
    const spec = w(0x26, 2, 0x07, 0x08);
    expect(spec.acceptedCargo.slice(0, 2)).toEqual([0x07, 0x08]);
  });

  it('0x27 variable-length production rate rewrites the full 16-slot array', () => {
    const spec = w(0x27, 2, 10, 20);
    expect(spec.productionRate.slice(0, 2)).toEqual([10, 20]);
    expect(spec.productionRate[2]).toBe(0);
  });

  it('0x28 always zeroes the full 16x16 grid, only reading the numInputs x numOutputs sub-rectangle', () => {
    const spec = w(0x28, 2, 1, 0x11, 0x00, 0x22, 0x00); // 2 inputs x 1 output
    expect(spec.inputCargoMultiplier[0]![0]).toBe(0x11);
    expect(spec.inputCargoMultiplier[1]![0]).toBe(0x22);
    expect(spec.inputCargoMultiplier[0]![1]).toBe(0); // outside the sub-rectangle, zeroed
    expect(spec.inputCargoMultiplier[2]![0]).toBe(0);
  });

  it('0x29 badge list is skipped as a word count + that many words, without erroring', () => {
    const reg = scanIndustrySpecs([act0Ind(
      2, 1, 0,
      0x08, 9,
      0x29, 0x02, 0x00, 0xaa, 0xaa, 0xbb, 0xbb,
    )], getIndSub({ 9: baseIndustrySubstitute() }), 1);
    expect(reg.get(0)).not.toBeNull();
  });
});

describe('N5 industries ignore-property table (act0_industries.cpp:210-297)', () => {
  it('an unknown property before allocation bails outright', () => {
    const reg = scanIndustrySpecs([act0Ind(1, 1, 0, 0xfe, 2)], getIndSub({}), 1);
    expect(reg.get(0)).toBeNull();
  });

  // numIds is always 1 in these records, so every property entry targets the
  // SAME id (0) — there is no separate "id 1" to check. Instead, each test
  // ignores a property on the still-unallocated id, then follows with a real
  // 0x08 allocation for that same id: if the ignore path consumed the wrong
  // number of bytes, the 0x08's subs_id byte would desync and either throw
  // or allocate with a garbage substituteId.
  it('0x0A layout table is skipped correctly when the id is unallocated — the IGNORE path has no definition_size dword (unlike the real ChangeInfo parser)', () => {
    const reg = scanIndustrySpecs([act0Ind(
      2, 1, 0, // numProps=2: 0x0a (ignored), 0x08 (allocates)
      0x0a, // targets id 0, unallocated: must be ignored, not applied
      1, 1, 2, 5, 0, 0x80, // numTable=1, one real tile, terminator — NO definition_size dword here
      0x08, 9, // now allocates id 0 — only reaches the right byte if 0x0a's width was correct
    )], getIndSub({ 9: baseIndustrySubstitute() }), 1);
    expect(reg.get(0)).not.toBeNull();
    expect(reg.get(0)!.substituteId).toBe(9);
  });

  it('0x28 ignore-width consumes numInputs*numOutputs*2 bytes', () => {
    const reg = scanIndustrySpecs([act0Ind(
      2, 1, 0, // numProps=2: 0x28 (ignored), 0x08 (allocates)
      0x28, 1, 1, 0x11, 0x00, // targets id 0, unallocated
      0x08, 9,
    )], getIndSub({ 9: baseIndustrySubstitute() }), 1);
    expect(reg.get(0)).not.toBeNull();
    expect(reg.get(0)!.substituteId).toBe(9);
  });

  it('0x29 badge-list ignore width', () => {
    const reg = scanIndustrySpecs([act0Ind(
      2, 1, 0, // numProps=2: 0x29 (ignored), 0x08 (allocates)
      0x29, 0x01, 0x00, 0xaa, 0xaa,
      0x08, 9,
    )], getIndSub({ 9: baseIndustrySubstitute() }), 1);
    expect(reg.get(0)).not.toBeNull();
    expect(reg.get(0)!.substituteId).toBe(9);
  });
});

describe('N5 industries id-range bound + record hygiene (mirrors N2/N3/N4)', () => {
  it('rejects last > NUM_INDUSTRYTYPES_PER_GRF outright', () => {
    const reg = scanIndustrySpecs([
      { data: new Uint8Array([0x00, GSF_INDUSTRIES, 1, 2, 0xff, 0x7f, 0x00, 0x08, 9, 9]), isRealSprite: false },
    ], getIndSub({ 9: baseIndustrySubstitute() }), 1);
    expect(reg.get(127)).toBeNull();
  });

  it('ignores records for other features, real sprites, and empty records', () => {
    const reg = scanIndustrySpecs([
      { data: new Uint8Array([0x00, 0x04, 1, 1, 0, 0x08, 9]), isRealSprite: false },
      { data: new Uint8Array([0]), isRealSprite: true },
      { data: new Uint8Array([]), isRealSprite: false },
    ], getIndSub({ 9: baseIndustrySubstitute() }), 1);
    expect(reg.get(0)).toBeNull();
  });
});

describe('N5 IndustrySpecRegistry basics', () => {
  it('get() returns null for an untouched id', () => {
    expect(new IndustrySpecRegistry().get(0)).toBeNull();
  });

  it('allocate() is idempotent for the same id', () => {
    const reg = new IndustrySpecRegistry();
    const s1 = reg.allocate(0, 9, baseIndustrySubstitute());
    const s2 = reg.allocate(0, 3, { ...baseIndustrySubstitute(), costMultiplier: 99 });
    expect(s1).toBe(s2);
    expect(s2.costMultiplier).toBe(8);
  });
});

describe('N5 industries offset decode split (spec 83 §8)', () => {
  it('decodeOffsetUnsigned: raw nibbles, no rebase (vars 0x60-0x63)', () => {
    expect(decodeOffsetUnsigned(0xf1)).toEqual([1, 15]);
  });

  it('decodeOffsetSigned: nibbles >= 8 rebase by -16 (vars 0x65/0x66)', () => {
    expect(decodeOffsetSigned(0xf8)).toEqual([-8, -1]);
    expect(decodeOffsetSigned(0x21)).toEqual([1, 2]);
  });
});

describe('N5 industryVariable — CBID_INDUSTRY_LOCATION double-booking (spec 83 §8, exactly 8 variables)', () => {
  it('0x86-0x8B, 0x8D, 0x8F resolve to the candidate fields when isLocationCallback', () => {
    const q: IndustryQuery = {
      ...baseIndustryQuery(),
      isLocationCallback: true,
      candidateLayoutNumber: 1,
      candidateTerrainType: 2,
      candidateTownZone: 3,
      candidateTownDistanceManhattan: 4,
      candidateTileHeight: 5,
      candidateWaterDistance: 6,
      candidateTownDistanceSquared: 7,
      candidateRandomBits: 8,
    };
    expect(industryVariable(q, 0x86, 0)).toEqual({ value: 1, available: true });
    expect(industryVariable(q, 0x87, 0)).toEqual({ value: 2, available: true });
    expect(industryVariable(q, 0x88, 0)).toEqual({ value: 3, available: true });
    expect(industryVariable(q, 0x89, 0)).toEqual({ value: 4, available: true });
    expect(industryVariable(q, 0x8a, 0)).toEqual({ value: 5, available: true });
    expect(industryVariable(q, 0x8b, 0)).toEqual({ value: 6, available: true });
    expect(industryVariable(q, 0x8d, 0)).toEqual({ value: 7, available: true });
    expect(industryVariable(q, 0x8f, 0)).toEqual({ value: 8, available: true });
  });

  it('the same 8 variables fall through to the general table when isLocationCallback is false', () => {
    const q: IndustryQuery = {
      ...baseIndustryQuery(),
      isLocationCallback: false,
      candidateLayoutNumber: 111, // must NOT be read
      locationWidth: 20,
      locationHeight: 21,
      getProducedCargoType: (slot) => (slot === 0 ? 30 : 31),
    };
    expect(industryVariable(q, 0x86, 0)).toEqual({ value: 20, available: true }); // general: locationWidth
    expect(industryVariable(q, 0x87, 0)).toEqual({ value: 21, available: true }); // general: locationHeight
    expect(industryVariable(q, 0x88, 0)).toEqual({ value: 30, available: true }); // general: getProducedCargoType(0)
  });

  it('a variable NOT in the double-booked set (e.g. 0x80) resolves identically either way', () => {
    const base = { ...baseIndustryQuery(), tile: 0x1234 };
    expect(industryVariable({ ...base, isLocationCallback: true }, 0x80, 0))
      .toEqual(industryVariable({ ...base, isLocationCallback: false }, 0x80, 0));
  });
});

describe('N5 industryVariable — production-callback gating (0x40-0x42, spec 83 §8)', () => {
  it('reports 0 when hasProductionCallback is false', () => {
    const q = { ...baseIndustryQuery(), hasProductionCallback: false };
    expect(industryVariable(q, 0x40, 0)).toEqual({ value: 0, available: true });
  });

  it('reports raw waiting when prodMultiHandling is not set', () => {
    const q = { ...baseIndustryQuery(), hasProductionCallback: true, getAcceptedWaiting: () => 500 };
    expect(industryVariable(q, 0x41, 0)).toEqual({ value: 500, available: true });
  });

  it('divides by prodLevel when prodMultiHandling is set', () => {
    const q = { ...baseIndustryQuery(), hasProductionCallback: true, prodMultiHandling: true, prodLevel: 4, getAcceptedWaiting: () => 100 };
    expect(industryVariable(q, 0x42, 0)).toEqual({ value: 25, available: true });
  });

  it('returns 0 for prodLevel === 0 under prodMultiHandling (avoids div-by-zero)', () => {
    const q = { ...baseIndustryQuery(), hasProductionCallback: true, prodMultiHandling: true, prodLevel: 0, getAcceptedWaiting: () => 100 };
    expect(industryVariable(q, 0x40, 0)).toEqual({ value: 0, available: true });
  });
});

describe('N5 industryVariable — tile-validity gate (0x43, 0x61-0x66)', () => {
  it('0x43 is unavailable without a tile, otherwise reports waterDistance', () => {
    expect(industryVariable({ ...baseIndustryQuery(), hasTile: false }, 0x43, 0)).toEqual({ value: 0xffffffff, available: false });
    expect(industryVariable({ ...baseIndustryQuery(), hasTile: true, waterDistance: 9 }, 0x43, 0)).toEqual({ value: 9, available: true });
  });

  it('0x60 is available even without a tile (industryIdAtOffset has no gate)', () => {
    const q = { ...baseIndustryQuery(), hasTile: false, industryIdAtOffset: () => 42 };
    expect(industryVariable(q, 0x60, 0)).toEqual({ value: 42, available: true });
  });

  it('0x61/0x62/0x63/0x64/0x65/0x66 are all unavailable without a tile', () => {
    const q = { ...baseIndustryQuery(), hasTile: false };
    for (const v of [0x61, 0x62, 0x63, 0x64, 0x65, 0x66]) {
      expect(industryVariable(q, v, 0)).toEqual({ value: 0xffffffff, available: false });
    }
  });

  it('0x60/0x61/0x62/0x63 decode the offset UNSIGNED (nibbles 0-15, no rebase)', () => {
    const seen: [number, number][] = [];
    const q = { ...baseIndustryQuery(), industryIdAtOffset: (dx: number, dy: number) => { seen.push([dx, dy]); return 0; } };
    industryVariable(q, 0x60, 0xf1);
    expect(seen).toEqual([[1, 15]]); // NOT [1, -1]
  });

  it('0x65/0x66 decode the offset SIGNED (nibbles >= 8 rebase by -16)', () => {
    const seen: [number, number][] = [];
    const q = { ...baseIndustryQuery(), townDistanceSquaredAtOffset: (dx: number, dy: number) => { seen.push([dx, dy]); return 0; } };
    industryVariable(q, 0x66, 0xf1);
    expect(seen).toEqual([[1, -1]]);
  });

  it('0x65 packs zone (high word) with clamped Manhattan distance (low word)', () => {
    const q = { ...baseIndustryQuery(), townZoneAndDistanceAtOffset: () => ({ zone: 3, distance: 0x1234 }) };
    expect(industryVariable(q, 0x65, 0)).toEqual({ value: (3 << 16) | 0x1234, available: true });
  });
});

describe('N5 industryVariable — var 0x64 (resolve own GRF type, then closest instance)', () => {
  it('resolves via resolveOwnIndustryType then delegates to closestIndustryOfType', () => {
    const q = {
      ...baseIndustryQuery(),
      resolveOwnIndustryType: (localId: number) => (localId === 3 ? 50 : null),
      closestIndustryOfType: (type: number) => (type === 50 ? 7 : 0xffffffff),
    };
    expect(industryVariable(q, 0x64, 3)).toEqual({ value: 7, available: true });
  });

  it('reports 0xFFFFFFFF when resolution fails or the type is out of range', () => {
    const q = { ...baseIndustryQuery(), resolveOwnIndustryType: () => null };
    expect(industryVariable(q, 0x64, 3)).toEqual({ value: 0xffffffff, available: true });
    const q2 = { ...baseIndustryQuery(), resolveOwnIndustryType: () => NUM_INDUSTRYTYPES };
    expect(industryVariable(q2, 0x64, 3)).toEqual({ value: 0xffffffff, available: true });
  });
});

describe('N5 industryVariable — var 0x67/0x68 register-driven type resolution (spec 83 §8, corrected)', () => {
  it('reg100 === 0: parameter is already a global type index', () => {
    const q = {
      ...baseIndustryQuery(),
      reg100: 0,
      countAndDistance: (typeIdx: number): CountAndDistance => (typeIdx === 12 ? { count: 3, distance: 40 } : { count: 0, distance: 0 }),
    };
    expect(industryVariable(q, 0x67, 12)).toEqual({ value: (3 << 16) | 40, available: true });
  });

  it('reg100 === 0xFFFFFFFF: resolves parameter as a local id against ownGrfId', () => {
    const seen: [number, number][] = [];
    const q = {
      ...baseIndustryQuery(),
      reg100: 0xffffffff,
      ownGrfId: 0xdeadbeef,
      resolveIndustryType: (localId: number, grfId: number) => { seen.push([localId, grfId]); return localId === 5 ? 20 : null; },
      countAndDistance: (): CountAndDistance => ({ count: 1, distance: 2 }),
    };
    expect(industryVariable(q, 0x67, 5)).toEqual({ value: (1 << 16) | 2, available: true });
    expect(seen).toEqual([[5, 0xdeadbeef]]);
  });

  it('reg100 === explicit grfId: resolves parameter as a local id against that grfid, masked to 7 bits (NOT | 0x80)', () => {
    const seen: [number, number][] = [];
    const q = {
      ...baseIndustryQuery(),
      reg100: 0x12345678,
      resolveIndustryType: (localId: number, grfId: number) => { seen.push([localId, grfId]); return 9; },
      countAndDistance: (): CountAndDistance => ({ count: 0, distance: 0 }),
    };
    industryVariable(q, 0x67, 0xff); // parameter's low 7 bits = 0x7f
    expect(seen).toEqual([[0x7f, 0x12345678]]);
  });

  it('resolution failure reports 0xFFFF (not 0xFFFFFFFF) as the packed count/distance sentinel', () => {
    const q = { ...baseIndustryQuery(), reg100: 5, resolveIndustryType: () => null };
    expect(industryVariable(q, 0x67, 1)).toEqual({ value: 0xffff, available: true });
  });

  it('a resolved type >= NUM_INDUSTRYTYPES also reports 0xFFFF', () => {
    const q = { ...baseIndustryQuery(), reg100: 0 };
    expect(industryVariable(q, 0x67, NUM_INDUSTRYTYPES)).toEqual({ value: 0xffff, available: true });
  });

  it('var 0x68 additionally derives layoutFilter (low byte) and townFilter (bit 8) from reg101; var 0x67 never does', () => {
    const seen: [number, number, boolean][] = [];
    const q = {
      ...baseIndustryQuery(),
      reg100: 0,
      reg101: 0x142, // layoutFilter=0x42, townFilter=true
      countAndDistance: (typeIdx: number, layoutFilter: number, townFilter: boolean): CountAndDistance => {
        seen.push([typeIdx, layoutFilter, townFilter]);
        return { count: 0, distance: 0 };
      },
    };
    industryVariable(q, 0x68, 7);
    expect(seen).toEqual([[7, 0x42, true]]);

    seen.length = 0;
    industryVariable(q, 0x67, 7);
    expect(seen).toEqual([[7, 0, false]]); // var 0x67 always uses filter 0/false
  });
});

describe('N5 industryVariable — cargo detail (0x69-0x71, 0x6E/0x6F)', () => {
  it('0x69-0x6D, 0x70/0x71 read produced-cargo detail via the translated cargo type', () => {
    const q = {
      ...baseIndustryQuery(),
      getCargoTranslation: (p: number) => (p === 3 ? 9 : null),
      getProduced: (cargo: number) => (cargo === 9
        ? { waiting: 1, thisMonthProd: 2, thisMonthTransported: 3, lastMonthProd: 4, lastMonthTransported: 5, rate: 6, lastMonthPct: 7 }
        : null),
    };
    expect(industryVariable(q, 0x69, 3)).toEqual({ value: 1, available: true });
    expect(industryVariable(q, 0x6a, 3)).toEqual({ value: 2, available: true });
    expect(industryVariable(q, 0x6b, 3)).toEqual({ value: 3, available: true });
    expect(industryVariable(q, 0x6c, 3)).toEqual({ value: 4, available: true });
    expect(industryVariable(q, 0x6d, 3)).toEqual({ value: 5, available: true });
    expect(industryVariable(q, 0x70, 3)).toEqual({ value: 6, available: true });
    expect(industryVariable(q, 0x71, 3)).toEqual({ value: 7, available: true });
  });

  it('an untranslatable parameter reports 0 rather than erroring', () => {
    const q = { ...baseIndustryQuery(), getCargoTranslation: () => null };
    expect(industryVariable(q, 0x69, 99)).toEqual({ value: 0, available: true });
  });

  it('0x6E/0x6F read accepted-cargo detail', () => {
    const q = {
      ...baseIndustryQuery(),
      getCargoTranslation: () => 4,
      getAccepted: (cargo: number) => (cargo === 4 ? { lastAcceptedDays: 11, waiting: 22 } : null),
    };
    expect(industryVariable(q, 0x6e, 0)).toEqual({ value: 11, available: true });
    expect(industryVariable(q, 0x6f, 0)).toEqual({ value: 22, available: true });
  });
});

describe('N5 industryVariable — remaining struct-access fields and deferred variables', () => {
  it('0x7A (badges) is unavailable', () => {
    expect(industryVariable(baseIndustryQuery(), 0x7a, 0)).toEqual({ value: 0xffffffff, available: false });
  });

  it('0x7C persistent storage delegates to psaValue', () => {
    const q = { ...baseIndustryQuery(), psaValue: (p: number) => (p === 2 ? 77 : 0) };
    expect(industryVariable(q, 0x7c, 2)).toEqual({ value: 77, available: true });
  });

  it('0x83/0x84/0x85 ("pointer magic") are unavailable', () => {
    for (const v of [0x83, 0x84, 0x85]) {
      expect(industryVariable(baseIndustryQuery(), v, 0)).toEqual({ value: 0xffffffff, available: false });
    }
  });

  it('0xA6 local id, 0xAC cargo-delivered flag', () => {
    expect(industryVariable({ ...baseIndustryQuery(), localId: 5 }, 0xa6, 0)).toEqual({ value: 5, available: true });
    expect(industryVariable({ ...baseIndustryQuery(), wasCargoDelivered: true }, 0xac, 0)).toEqual({ value: 1, available: true });
  });

  it('an unhandled variable is unavailable and reads UINT_MAX', () => {
    expect(industryVariable(baseIndustryQuery(), 0x50, 0)).toEqual({ value: 0xffffffff, available: false });
  });
});

/* ======================================================== industry tiles (0x09) */

describe('N5 industry-tiles constants (industry_type.h)', () => {
  it('GSF_INDUSTRYTILES is 0x09', () => expect(GSF_INDUSTRYTILES).toBe(0x09));

  it('NEW_INDUSTRYTILEOFFSET 175, NUM_INDUSTRYTILES_PER_GRF 255, NUM_INDUSTRYTILES 512', () => {
    expect(NEW_INDUSTRYTILEOFFSET).toBe(175);
    expect(NUM_INDUSTRYTILES_PER_GRF).toBe(255);
    expect(NUM_INDUSTRYTILES).toBe(512);
  });

  it('INVALID_INDUSTRYTILE is 512, INDUSTRYTILE_NOANIM is 0xFF', () => {
    expect(INVALID_INDUSTRYTILE).toBe(512);
    expect(INDUSTRYTILE_NOANIM).toBe(0xff);
  });

  it('INDUSTRY_NUM_INPUTS is 16, ORIGINAL_NUM_INPUTS is 3', () => {
    expect(TILE_NUM_INPUTS).toBe(16);
    expect(TILE_ORIGINAL_NUM_INPUTS).toBe(3);
  });
});

describe('N5 IndustryTileSpecialFlag / IndustryTileCallbackMask / AnimationStatus', () => {
  it('IndustryTileSpecialFlag bits', () => {
    expect(IndustryTileSpecialFlag.NextFrameRandomBits).toBe(1 << 0);
    expect(IndustryTileSpecialFlag.AcceptsAllCargo).toBe(1 << 1);
  });

  it('IndustryTileCallbackMask is 7 flags', () => {
    expect(IndustryTileCallbackMask.AnimationNextFrame).toBe(1 << 0);
    expect(IndustryTileCallbackMask.AnimationSpeed).toBe(1 << 1);
    expect(IndustryTileCallbackMask.CargoAcceptance).toBe(1 << 2);
    expect(IndustryTileCallbackMask.AcceptCargo).toBe(1 << 3);
    expect(IndustryTileCallbackMask.ShapeCheck).toBe(1 << 4);
    expect(IndustryTileCallbackMask.DrawFoundations).toBe(1 << 5);
    expect(IndustryTileCallbackMask.Autoslope).toBe(1 << 6);
  });

  it('AnimationStatus (shared shape with houses/objects)', () => {
    expect(AnimationStatus.NonLooping).toBe(0x00);
    expect(AnimationStatus.Looping).toBe(0x01);
    expect(AnimationStatus.NoAnimation).toBe(0xff);
  });
});

describe('N5 industry-tiles allocator — copy-once, NO 0xFF-disable branch (spec 83 §1)', () => {
  it('a non-0x08 property on an unallocated id is discarded', () => {
    const reg = scanIndustryTileSpecs([act0Tile(1, 1, 0, 0x0d, 2)], getTileSub({}));
    expect(reg.get(0)).toBeNull();
  });

  it('prop 0x08 copies the substitute onto the new id', () => {
    const sub = { ...baseIndustryTileSubstitute(), landShapeFlags: 0x11 };
    const reg = scanIndustryTileSpecs([act0Tile(1, 1, 0, 0x08, 5)], getTileSub({ 5: sub }));
    const spec = reg.get(0)!;
    expect(spec.substituteId).toBe(5);
    expect(spec.landShapeFlags).toBe(0x11);
  });

  it('animProduction/animNext are always forced to INDUSTRYTILE_NOANIM on allocation', () => {
    const reg = scanIndustryTileSpecs([act0Tile(1, 1, 0, 0x08, 5)], getTileSub({ 5: baseIndustryTileSubstitute() }));
    const spec = reg.get(0)!;
    expect(spec.animProduction).toBe(INDUSTRYTILE_NOANIM);
    expect(spec.animNext).toBe(INDUSTRYTILE_NOANIM);
  });

  it('subs_id === 0xFF is rejected exactly like any id >= NEW_INDUSTRYTILEOFFSET — no disable-in-place branch', () => {
    const reg = scanIndustryTileSpecs([act0Tile(1, 1, 0, 0x08, 0xff)], getTileSub({}));
    expect(reg.get(0)).toBeNull();
  });

  it('subs_id >= NEW_INDUSTRYTILEOFFSET is rejected', () => {
    const reg = scanIndustryTileSpecs([act0Tile(1, 1, 0, 0x08, 200)], getTileSub({ 200: baseIndustryTileSubstitute() }));
    expect(reg.get(0)).toBeNull();
  });

  it('a later prop 0x08 for an already-allocated id is a no-op', () => {
    const subA = { ...baseIndustryTileSubstitute(), landShapeFlags: 1 };
    const subB = { ...baseIndustryTileSubstitute(), landShapeFlags: 99 };
    const reg = scanIndustryTileSpecs([act0Tile(2, 1, 0, 0x08, 1, 0x08, 2)], getTileSub({ 1: subA, 2: subB }));
    expect(reg.get(0)!.landShapeFlags).toBe(1);
  });

  it('getSubstitute returning null rejects the allocation', () => {
    const reg = scanIndustryTileSpecs([act0Tile(1, 1, 0, 0x08, 7)], getTileSub({}));
    expect(reg.get(0)).toBeNull();
  });
});

describe('N5 industry-tiles every property (act0_industries.cpp:72-202)', () => {
  // Same numProps-counts-property-entries caveat as the industries section
  // above; withId is for exactly one property beyond 0x08, withProps takes
  // one array per property entry via separate records.
  const withId = (...propBytes: number[]) => {
    const reg = scanIndustryTileSpecs([act0Tile(2, 1, 0, 0x08, 9, ...propBytes)], getTileSub({ 9: baseIndustryTileSubstitute() }));
    return reg.get(0)!;
  };
  const withProps = (...props: number[][]) => {
    const reg = scanIndustryTileSpecs(
      [act0Tile(1, 1, 0, 0x08, 9), ...props.map((bytes) => act0Tile(1, 1, 0, ...bytes))],
      getTileSub({ 9: baseIndustryTileSubstitute() }),
    );
    return reg.get(0)!;
  };

  it('0x09 override id (byte)', () => expect(withId(0x09, 0x2a).overrideId).toBe(0x2a));

  it('0x0A/0x0B/0x0C classic acceptance — cargo byte + acceptance byte, clamped unsigned [0,16]', () => {
    const spec = withProps([0x0a, 5, 20], [0x0b, 6, 200]); // slot 0: acc 20 clamps to 16; slot 1: acc 200 clamps to 16
    expect(spec.acceptsCargo[0]).toBe(5);
    expect(spec.acceptance[0]).toBe(16);
    expect(spec.acceptsCargo[1]).toBe(6);
    expect(spec.acceptance[1]).toBe(16);
  });

  it('0x0D land shape flags (byte)', () => expect(withId(0x0d, 0x07).landShapeFlags).toBe(0x07));

  it('0x0E callback mask (byte)', () => expect(withId(0x0e, IndustryTileCallbackMask.ShapeCheck).callbackMask).toBe(IndustryTileCallbackMask.ShapeCheck));

  it('0x0F animation frames + status, packed as two bytes', () => {
    const spec = withId(0x0f, 5, 1);
    expect(spec.animationFrames).toBe(5);
    expect(spec.animationStatus).toBe(AnimationStatus.Looping);
  });

  it('0x10 animation speed clamped to [1,16]', () => {
    expect(withId(0x10, 0).animationSpeed).toBe(1);
    expect(withId(0x10, 30).animationSpeed).toBe(16);
    expect(withId(0x10, 8).animationSpeed).toBe(8);
  });

  it('0x11 animation triggers (byte)', () => expect(withId(0x11, 0x03).animationTriggers).toBe(0x03));

  it('0x12 special flags (byte)', () => expect(withId(0x12, IndustryTileSpecialFlag.AcceptsAllCargo).specialFlags).toBe(IndustryTileSpecialFlag.AcceptsAllCargo));

  it('0x13 variable-length acceptance — SIGNED int8, unclamped (spec 83 §6)', () => {
    const spec = withId(0x13, 2, 1, 0x100 - 20, 2, 30); // cargo=1 acc=-20 (unclamped, NOT clamped to -16); cargo=2 acc=30
    expect(spec.acceptsCargo[0]).toBe(1);
    expect(spec.acceptance[0]).toBe(-20);
    expect(spec.acceptsCargo[1]).toBe(2);
    expect(spec.acceptance[1]).toBe(30);
  });

  it('0x13 fills slots beyond n with INVALID_CARGO / 0', () => {
    const spec = withId(0x13, 1, 5, 10);
    expect(spec.acceptsCargo[1]).toBe(0xff);
    expect(spec.acceptance[1]).toBe(0);
  });

  it('0x14 is a badge list, NOT a ground-sprite word — width consumed, nothing stored', () => {
    const spec = withId(0x14, 0x02, 0x00, 0xaa, 0xaa, 0xbb, 0xbb);
    expect(spec).not.toBeNull();
    expect((spec as unknown as { groundSprite?: unknown }).groundSprite).toBeUndefined();
  });
});

describe('N5 industry-tiles ignore-property table — prop 0x14 gap (spec 83 §2.2, genuine upstream bug)', () => {
  it('0x14 on an unallocated id is treated as unknown and bails the scan (no ignore-case exists)', () => {
    const reg = scanIndustryTileSpecs([act0Tile(1, 1, 0, 0x14, 0x01, 0x00, 0xaa, 0xaa)], getTileSub({}));
    expect(reg.get(0)).toBeNull();
  });

  it('every other implemented prop (0x09-0x13) DOES have a matching ignore-case', () => {
    const reg = scanIndustryTileSpecs([act0Tile(
      5, 1, 0, // numProps=5: 0x09, 0x0a, 0x0d, 0x13, 0x08 (all target the same id 0)
      0x09, 1, // targets unallocated id 0 — ignored
      0x0a, 1, 2, // ignored
      0x0d, 1, // ignored
      0x13, 0x01, 5, 10, // ignored (count-prefixed)
      0x08, 9, // finally allocates id 0 — only reaches the right byte if every prior width was correct
    )], getTileSub({ 9: baseIndustryTileSubstitute() }));
    expect(reg.get(0)).not.toBeNull();
    expect(reg.get(0)!.substituteId).toBe(9);
  });
});

describe('N5 industry-tiles id-range bound + record hygiene (mirrors N2/N3/N4)', () => {
  it('rejects last > NUM_INDUSTRYTILES_PER_GRF outright', () => {
    const reg = scanIndustryTileSpecs([
      { data: new Uint8Array([0x00, GSF_INDUSTRYTILES, 1, 2, 0xfe, 9, 9]), isRealSprite: false },
    ], getTileSub({ 9: baseIndustryTileSubstitute() }));
    expect(reg.get(254)).toBeNull();
  });

  it('ignores records for other features, real sprites, and empty records', () => {
    const reg = scanIndustryTileSpecs([
      { data: new Uint8Array([0x00, 0x0a, 1, 1, 0, 0x08, 9]), isRealSprite: false },
      { data: new Uint8Array([0]), isRealSprite: true },
      { data: new Uint8Array([]), isRealSprite: false },
    ], getTileSub({ 9: baseIndustryTileSubstitute() }));
    expect(reg.get(0)).toBeNull();
  });
});

describe('N5 IndustryTileSpecRegistry basics', () => {
  it('get() returns null for an untouched id', () => {
    expect(new IndustryTileSpecRegistry().get(0)).toBeNull();
  });

  it('allocate() is idempotent for the same id', () => {
    const reg = new IndustryTileSpecRegistry();
    const s1 = reg.allocate(0, 9, baseIndustryTileSubstitute());
    const s2 = reg.allocate(0, 3, { ...baseIndustryTileSubstitute(), landShapeFlags: 99 });
    expect(s1).toBe(s2);
    expect(s2.landShapeFlags).toBe(0);
  });
});

describe('N5 industry-tiles decodeOffsetSigned — used throughout (spec 83 §9, unlike industries\' split)', () => {
  it('decodes small positive nibbles as-is, rebases nibbles >= 8', () => {
    expect(decodeTileOffsetSigned(0x21)).toEqual([1, 2]);
    expect(decodeTileOffsetSigned(0xf8)).toEqual([-8, -1]);
  });
});

describe('N5 industryTileVariable (newgrf_industrytiles.cpp:62-103)', () => {
  it('0x40/0x44 gate on isIndustryTile (own MP_INDUSTRY check, not a general tile-validity flag)', () => {
    const q = { ...baseIndustryTileQuery(), isIndustryTile: false, constructionStage: 2, animationFrame: 9 };
    expect(industryTileVariable(q, 0x40, 0)).toEqual({ value: 0, available: true });
    expect(industryTileVariable(q, 0x44, 0)).toEqual({ value: 0, available: true });
    const q2 = { ...q, isIndustryTile: true };
    expect(industryTileVariable(q2, 0x40, 0)).toEqual({ value: 2, available: true });
    expect(industryTileVariable(q2, 0x44, 0)).toEqual({ value: 9, available: true });
  });

  it('0x41/0x42/0x43 are unconditional (no isIndustryTile gate)', () => {
    const q = { ...baseIndustryTileQuery(), isIndustryTile: false, terrainType: 3, townZone: 4, relativePosition: 0xabcd };
    expect(industryTileVariable(q, 0x41, 0)).toEqual({ value: 3, available: true });
    expect(industryTileVariable(q, 0x42, 0)).toEqual({ value: 4, available: true });
    expect(industryTileVariable(q, 0x43, 0)).toEqual({ value: 0xabcd, available: true });
  });

  it('0x60 with parameter 0 queries this tile itself (dx=0, dy=0), bypassing offset decode', () => {
    const seen: [number, number][] = [];
    const q = { ...baseIndustryTileQuery(), nearbyTileInfo: (dx: number, dy: number) => { seen.push([dx, dy]); return 0; } };
    industryTileVariable(q, 0x60, 0);
    expect(seen).toEqual([[0, 0]]);
  });

  it('0x60 with a nonzero parameter decodes a signed offset', () => {
    const seen: [number, number][] = [];
    const q = { ...baseIndustryTileQuery(), nearbyTileInfo: (dx: number, dy: number) => { seen.push([dx, dy]); return 0; } };
    industryTileVariable(q, 0x60, 0xf1);
    expect(seen).toEqual([[1, -1]]);
  });

  it('0x61 animation frame at a nearby (signed-decoded) offset', () => {
    const seen: [number, number][] = [];
    const q = { ...baseIndustryTileQuery(), nearbyAnimationFrame: (dx: number, dy: number) => { seen.push([dx, dy]); return 7; } };
    expect(industryTileVariable(q, 0x61, 0x21)).toEqual({ value: 7, available: true });
    expect(seen).toEqual([[1, 2]]);
  });

  it('0x62 industry-tile id at a nearby (signed-decoded) offset', () => {
    const seen: [number, number][] = [];
    const q = { ...baseIndustryTileQuery(), nearbyTileId: (dx: number, dy: number) => { seen.push([dx, dy]); return 55; } };
    expect(industryTileVariable(q, 0x62, 0x21)).toEqual({ value: 55, available: true });
    expect(seen).toEqual([[1, 2]]);
  });

  it('0x7A (badges) is unavailable', () => {
    expect(industryTileVariable(baseIndustryTileQuery(), 0x7a, 0)).toEqual({ value: 0xffffffff, available: false });
  });

  it('an unhandled variable is unavailable and reads UINT_MAX', () => {
    expect(industryTileVariable(baseIndustryTileQuery(), 0x50, 0)).toEqual({ value: 0xffffffff, available: false });
  });
});
