/**
 * V6b — per-station-type catchment radii (station_cmd.cpp CA_* constants). Opt-in
 * (`perTypeCatchmentEnabled`): docks reach 5 tiles, bus/truck 3, air 5, rail 4.
 * Off by default ⇒ the hashed industry-cargo path uses the flat CA_TRAIN and is
 * byte-identical.
 */

import { describe, expect, it } from 'vitest';
import { Simulation } from '../../src/sim/simulation';
import { saveGame, loadGame } from '../../src/sim/save';
import {
  catchmentRadiusForType,
  CA_TRAIN,
  CA_BUS,
  CA_TRUCK,
  CA_DOCK,
  CA_AIR,
} from '../../src/sim/station';
import { airportCatchment } from '../../src/sim/data/airports';

describe('V6b catchment radii', () => {
  it('maps each station-tile type to its CA_* radius', () => {
    expect(catchmentRadiusForType(1)).toBe(CA_AIR); // airport
    expect(catchmentRadiusForType(3)).toBe(CA_TRUCK); // truck
    expect(catchmentRadiusForType(4)).toBe(CA_BUS); // bus
    expect(catchmentRadiusForType(5)).toBe(CA_DOCK); // dock
    expect(catchmentRadiusForType(0)).toBe(CA_TRAIN); // rail / default
    expect(CA_DOCK).toBeGreaterThan(CA_TRAIN);
    expect(CA_BUS).toBeLessThan(CA_TRAIN);
  });

  it('airport catchment varies per spec (small < intl, clamped ≤10)', () => {
    // Q1 (spec 93 §4): International is id 4 now, and there are ten types.
    expect(airportCatchment(0)).toBe(4); // Small
    expect(airportCatchment(4)).toBe(8); // International
    expect(airportCatchment(4)).toBeGreaterThan(airportCatchment(0));
    // The intercontinental's raw catchment is 10 — the clamp's exact boundary.
    for (let id = 0; id < 10; id++) expect(airportCatchment(id)).toBeLessThanOrEqual(10);
  });

  it('flag-off uses CA_TRAIN; flag-on uses the per-type radius', () => {
    const sim = new Simulation(1);
    const sm = sim.state.stationManager;
    const map = sim.state.map;
    const centre = map.tileXY(20, 20);
    const st = sm.register([centre], CA_DOCK); // a dock (radius 5)
    const at4 = map.tileXY(24, 20); // Chebyshev distance 4
    const at5 = map.tileXY(25, 20); // distance 5

    // flag off → CA_TRAIN = 4: tile at 4 in catchment, 5 out.
    expect(sm.catchmentContains(st, at4)).toBe(true);
    expect(sm.catchmentContains(st, at5)).toBe(false);

    // flag on → the dock's radius 5 reaches the tile at distance 5.
    sm.enablePerTypeCatchment();
    expect(sm.catchmentContains(st, at5)).toBe(true);
  });

  it('round-trips the radius + flag through save', () => {
    const sim = new Simulation(2);
    const sm = sim.state.stationManager;
    sm.enablePerTypeCatchment();
    const st = sm.register([sim.state.map.tileXY(10, 10)], CA_DOCK);

    const loaded = loadGame(saveGame(sim)).state.stationManager;
    expect(loaded.perTypeCatchmentEnabled).toBe(true);
    expect(loaded.stations.get(st.id)!.catchmentRadius).toBe(CA_DOCK);
  });
});
