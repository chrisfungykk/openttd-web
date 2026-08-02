/**
 * Z1 — the Action 0 ignore tables, audited against the real property parsers
 * (spec 92 §3).
 *
 * N4 found that `IgnoreTownHouseProperty` has no case for prop 0x24 (the badge
 * list) even though `TownHouseChangeInfo` handles it; N5 found the structurally
 * identical gap at industry tiles' prop 0x14. Two independent instances
 * suggested the ignore tables are hand-maintained and drift from the parsers
 * they shadow, which is exactly the kind of claim that should be checked
 * mechanically rather than by eye.
 *
 * **The audit's finding: both gaps are upstream's, and both are ported
 * deliberately.** Neither is a porting mistake to fix — "fixing" one would
 * make a GRF that upstream disables load cleanly here, which is a divergence
 * in the direction that matters (a GRF the author never tested silently
 * half-applying). The five upstream ignore tables and their coverage:
 *
 * | table | upstream | badge prop | in ignore table? |
 * |-------|----------|-----------|------------------|
 * | `IgnoreObjectProperty` | act0_objects.cpp:25 | 0x19 | yes |
 * | `IgnoreIndustryProperty` | act0_industries.cpp:210 | 0x29 | yes |
 * | `IgnoreRoadStopProperty` | act0_roadstops.cpp:26 | 0x16 | yes |
 * | `IgnoreTownHouseProperty` | act0_houses.cpp:29 | 0x24 | **no** |
 * | `IgnoreIndustryTileProperty` | act0_industries.cpp:32 | 0x14 | **no** |
 *
 * So three of five cover their badge property and two do not. The consequence
 * is asymmetric and worth stating plainly: a GRF setting a badge list on an
 * *unallocated* house or industry-tile id is disabled, while the same GRF
 * doing it to an object or industry id is not.
 *
 * These tests pin the behaviour so a later "tidy-up" that adds the missing
 * cases has to argue with a test that names the upstream line it contradicts.
 */

import { describe, it, expect } from 'vitest';
import {
  scanHouseSpecs, GSF_HOUSES, AnimationStatus,
  type HouseScanRecord, type HouseSubstituteBase,
} from '../../src/sim/newgrf_houses';
import { scanIndustryTileSpecs, GSF_INDUSTRYTILES, type IndustryTileScanRecord, type IndustryTileSubstituteBase } from '../../src/sim/newgrf_industry_tiles';
import { scanObjectSpecs, GSF_OBJECTS, type ObjectScanRecord } from '../../src/sim/newgrf_objects';
import { scanIndustrySpecs, GSF_INDUSTRIES, type IndustryScanRecord, type IndustrySubstituteBase } from '../../src/sim/newgrf_industries';

const rec = (feature: number, ...bytes: number[]): { data: Uint8Array; isRealSprite: boolean } =>
  ({ data: new Uint8Array([0x00, feature, ...bytes]), isRealSprite: false });

/** An empty badge list: a word count of zero. */
const EMPTY_BADGES = [0x00, 0x00];

const noSubstitute = (): null => null;

describe('Z1 — ignore-table gaps are upstream\'s, and ported deliberately', () => {
  it('houses: prop 0x24 on an unallocated id disables the GRF (act0_houses.cpp:29 has no 0x24 case)', () => {
    const reg = scanHouseSpecs(
      [rec(GSF_HOUSES, 1, 1, 0, 0x24, ...EMPTY_BADGES) as HouseScanRecord],
      noSubstitute as (id: number) => HouseSubstituteBase | null,
    );
    expect(reg.grfDisabled).toBe(true);
  });

  it('industry tiles: prop 0x14 on an unallocated id disables the GRF (act0_industries.cpp:32 has no 0x14 case)', () => {
    const reg = scanIndustryTileSpecs(
      [rec(GSF_INDUSTRYTILES, 1, 1, 0, 0x14, ...EMPTY_BADGES) as IndustryTileScanRecord],
      noSubstitute as (id: number) => IndustryTileSubstituteBase | null,
    );
    expect(reg.grfDisabled).toBe(true);
  });

  it('objects: prop 0x19 on an unallocated id is skipped, because its ignore table HAS the case', () => {
    // The asymmetry is the point — same author, same badge feature, opposite
    // outcome, entirely because of which ignore table got the case.
    const reg = scanObjectSpecs(
      [rec(GSF_OBJECTS, 1, 1, 0, 0x19, ...EMPTY_BADGES) as ObjectScanRecord],
    );
    expect(reg.grfDisabled).toBe(false);
  });

  it('industries: prop 0x29 on an unallocated id is skipped, likewise', () => {
    const reg = scanIndustrySpecs(
      [rec(GSF_INDUSTRIES, 1, 1, 0, 0x29, ...EMPTY_BADGES) as IndustryScanRecord],
      noSubstitute as (id: number) => IndustrySubstituteBase | null,
      0,
    );
    expect(reg.grfDisabled).toBe(false);
  });
});

describe('Z1 — the gap only bites on an UNallocated id', () => {
  it('houses: 0x24 after allocation parses fine — the real parser has the case', () => {
    // `TownHouseChangeInfo` handles 0x24 (act0_houses.cpp:345-347); only the
    // ignore path lacks it. So the same property is fine once the id exists.
    const base: HouseSubstituteBase = {
      buildingFlags: 0, minYear: 0, maxYear: 0, population: 0, mailGeneration: 0,
      cargoAcceptance: [0, 0, 0], cargoTypes: [0, 0, 0], removeRatingDecrease: 0,
      removalCost: 0, buildingNameStringId: 0, buildingAvailability: 0, callbackMask: 0,
      processingTime: 0, probability: 0, extraFlags: 0, animationFrames: 0,
      animationStatus: AnimationStatus.NonLooping, animationSpeed: 0,
      classId: 0, minLifeSpan: 0,
    };
    const reg = scanHouseSpecs(
      [rec(GSF_HOUSES, 2, 1, 0, 0x08, 0x00, 0x24, ...EMPTY_BADGES) as HouseScanRecord],
      (): HouseSubstituteBase | null => base,
    );
    expect(reg.grfDisabled).toBe(false);
    expect(reg.get(0)).not.toBeNull();
  });
});
