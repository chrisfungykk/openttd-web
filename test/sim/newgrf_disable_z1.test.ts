/**
 * Z1 — the unknown-property policy, reconciled across all eight Action 0
 * feature parsers (spec 92 §1).
 *
 * Three phases recorded the same divergence from three angles and each
 * deferred it rather than changing one feature's behaviour under an unrelated
 * commit: N2 (canals) noted that its "skip the property" reading disagreed
 * with the train path's "disable the GRF"; N4/N5 found the ignore-table gaps
 * that make the disable path reachable in the first place; N6 observed that
 * for airports and airport tiles *every* non-allocator property is a
 * whole-GRF hazard. Upstream's answer is one function
 * (`HandleChangeInfoResult`, newgrf_act0.cpp:112-139): `CIR_UNKNOWN` falls
 * through into `CIR_INVALID_ID` and both call `DisableGrf`, which sets
 * `GCS_DISABLED` on the config (newgrf.cpp:135-157) — nothing that GRF
 * defined is used.
 *
 * These tests assert the *flag*, not the emptiness of the registry: the specs
 * a scan managed to build before it stopped are still there, because throwing
 * them away would lose the diagnostic. What matters is that a caller can tell
 * a partial scan from a complete one, which before Z1 it could not.
 */

import { describe, it, expect } from 'vitest';
import { scanObjectSpecs, GSF_OBJECTS, type ObjectScanRecord } from '../../src/sim/newgrf_objects';
import { scanHouseSpecs, GSF_HOUSES, type HouseScanRecord, type HouseSubstituteBase } from '../../src/sim/newgrf_houses';
import { scanIndustrySpecs, GSF_INDUSTRIES, type IndustryScanRecord, type IndustrySubstituteBase } from '../../src/sim/newgrf_industries';
import { scanIndustryTileSpecs, GSF_INDUSTRYTILES, type IndustryTileScanRecord, type IndustryTileSubstituteBase } from '../../src/sim/newgrf_industry_tiles';
import { scanAirportSpecs, type AirportScanRecord, type AirportSubstituteBase } from '../../src/sim/newgrf_airports';
import { scanAirportTileSpecs, GSF_AIRPORTTILES, type AirportTileScanRecord, type AirportTileSubstituteBase } from '../../src/sim/newgrf_airport_tiles';
import { scanCanalRegistry, GSF_CANALS, type CanalScanRecord } from '../../src/sim/newgrf_canals';
import { scanStationSpecs, stationScanDisabledGrf, type StationScanRecord } from '../../src/sim/newgrf_stations';

/** A property number no feature defines — `default:` in every switch. */
const UNKNOWN_PROP = 0xfe;

const rec = (feature: number, ...bytes: number[]): { data: Uint8Array; isRealSprite: boolean } =>
  ({ data: new Uint8Array([0x00, feature, ...bytes]), isRealSprite: false });

describe('Z1 — an unknown property disables the whole GRF', () => {
  it('objects', () => {
    // 1 prop, 1 id, first id 0: an unknown property with no allocation first.
    const reg = scanObjectSpecs([rec(GSF_OBJECTS, 1, 1, 0, UNKNOWN_PROP, 0x02) as ObjectScanRecord]);
    expect(reg.grfDisabled).toBe(true);
  });

  it('houses', () => {
    const reg = scanHouseSpecs(
      [rec(GSF_HOUSES, 1, 1, 0, UNKNOWN_PROP, 0x02) as HouseScanRecord],
      (): HouseSubstituteBase | null => null,
    );
    expect(reg.grfDisabled).toBe(true);
  });

  it('industries', () => {
    const reg = scanIndustrySpecs(
      [rec(GSF_INDUSTRIES, 1, 1, 0, UNKNOWN_PROP, 0x02) as IndustryScanRecord],
      (): IndustrySubstituteBase | null => null,
      0,
    );
    expect(reg.grfDisabled).toBe(true);
  });

  it('industry tiles', () => {
    const reg = scanIndustryTileSpecs(
      [rec(GSF_INDUSTRYTILES, 1, 1, 0, UNKNOWN_PROP, 0x02) as IndustryTileScanRecord],
      (): IndustryTileSubstituteBase | null => null,
    );
    expect(reg.grfDisabled).toBe(true);
  });

  it('airports', () => {
    const reg = scanAirportSpecs(
      // Airports need the id allocated first (prop 0x08 with a substitute),
      // since an unallocated id has no ignore table at all — N6's finding.
      [rec(0x0d, 2, 1, 0, 0x08, 0x00, UNKNOWN_PROP, 0x02) as AirportScanRecord],
      (): AirportSubstituteBase | null => ({
        layouts: [], sizeX: 1, sizeY: 1, minYear: 0, maxYear: 0,
        ttdAirportType: 0, catchment: 1, noiseLevel: 0, name: 0, maintenanceCost: 0,
      }),
    );
    expect(reg.grfDisabled).toBe(true);
  });

  it('airport tiles', () => {
    const reg = scanAirportTileSpecs(
      [rec(GSF_AIRPORTTILES, 2, 1, 0, 0x08, 0x00, UNKNOWN_PROP, 0x02) as AirportTileScanRecord],
      (): AirportTileSubstituteBase | null => ({ callbackMask: 0, animationSpecialFlags: 0 }),
    );
    expect(reg.grfDisabled).toBe(true);
  });

  it('canals', () => {
    const reg = scanCanalRegistry([rec(GSF_CANALS, 1, 1, 0, UNKNOWN_PROP, 0x02) as CanalScanRecord]);
    expect(reg.grfDisabled).toBe(true);
  });

  it('stations', () => {
    const specs = scanStationSpecs([rec(0x04, 1, 1, 0, UNKNOWN_PROP, 0x02) as StationScanRecord]);
    expect(stationScanDisabledGrf(specs)).toBe(true);
  });
});

describe('Z1 — a well-formed GRF is not disabled', () => {
  it('objects: a known property leaves the flag clear', () => {
    // prop 0x08 (class label, 4 bytes) then 0x0B (climates, 1 byte).
    const reg = scanObjectSpecs([
      rec(GSF_OBJECTS, 2, 1, 0, 0x08, 0x41, 0x42, 0x43, 0x44, 0x0b, 0x01) as ObjectScanRecord,
    ]);
    expect(reg.grfDisabled).toBe(false);
    expect(reg.get(0)).not.toBeNull();
  });

  it('canals: two known properties leave the flag clear', () => {
    const reg = scanCanalRegistry([rec(GSF_CANALS, 1, 1, 0, 0x08, 0x03) as CanalScanRecord]);
    expect(reg.grfDisabled).toBe(false);
  });

  it('stations: a fresh scan does not inherit an earlier scan\'s verdict', () => {
    // The station flag lives in a WeakSet keyed by the returned map, so a
    // second scan must start clean rather than seeing the first one's state.
    const bad = scanStationSpecs([rec(0x04, 1, 1, 0, UNKNOWN_PROP, 0x02) as StationScanRecord]);
    expect(stationScanDisabledGrf(bad)).toBe(true);
    const good = scanStationSpecs([rec(0x04, 1, 1, 0, 0x0b, 0x01) as StationScanRecord]);
    expect(stationScanDisabledGrf(good)).toBe(false);
    // …and the first verdict still stands; they are independent results.
    expect(stationScanDisabledGrf(bad)).toBe(true);
  });
});

describe('Z1 — CIR_INVALID_ID disables too (the fallthrough)', () => {
  it('canals: an out-of-range id run disables rather than skipping the record', () => {
    // CF_END is 12; asking for ids 10..10+8 runs past it. Upstream's
    // `CIR_UNKNOWN` case falls *through* into `CIR_INVALID_ID`, and both
    // reach `DisableGrf` — so this is not a "skip the record" path.
    const reg = scanCanalRegistry([rec(GSF_CANALS, 1, 8, 10, 0x08, 0x03) as CanalScanRecord]);
    expect(reg.grfDisabled).toBe(true);
  });
});
