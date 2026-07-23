/**
 * UI-I5 cont — start/stop for road vehicles, ships and aircraft (VS_STOPPED),
 * plus road-vehicle clone. Command-created ⇒ the determinism corpus is
 * byte-identical (the stopped flag is never set in the corpus).
 */

import { describe, expect, it, beforeEach } from 'vitest';
import { Simulation } from '../../src/sim/simulation';
import { RoadVehicle, RvState, makeRoadDepot, resetRvIds } from '../../src/sim/road';
import { Ship, Aircraft, VState, resetWaterAirIds } from '../../src/sim/watervehicles';
import { ROAD_ENGINES } from '../../src/sim/data/road_engines';
import { SHIP_ENGINES, AIRCRAFT_ENGINES } from '../../src/sim/data/water_air_engines';

beforeEach(() => { resetRvIds(); resetWaterAirIds(); });

describe('UI-I5 cont road-vehicle actions', () => {
  it('start/stop halts a moving RV and the tick skips it', () => {
    const sim = new Simulation(1);
    const rv = new RoadVehicle(ROAD_ENGINES[0]!, 0);
    rv.state = RvState.Moving;
    rv.path = [10, 11];
    rv.progress = 5;
    sim.state.roadVehicles.vehicles.set(rv.id, rv);

    expect(sim.state.roadVehicles.startStop(rv.id)).toBe(true);
    expect(rv.stopped).toBe(true);
    const before = rv.progress;
    sim.state.roadVehicles.tick();
    expect(rv.progress).toBe(before); // never advanced

    sim.state.roadVehicles.startStop(rv.id);
    expect(rv.stopped).toBe(false);
  });

  it('clone buys the same engine in the home depot + copies stops', () => {
    const sim = new Simulation(1);
    const depot = sim.state.map.tileXY(4, 4);
    makeRoadDepot(sim.state.map, depot, 1, 0);
    const rm = sim.state.roadVehicles;
    const b = rm.buy(depot, ROAD_ENGINES[0]!.id);
    const src = rm.vehicles.get(b.rvId!)!;
    src.stops = [2, 3];
    const res = rm.cloneRv(src.id);
    expect(res.ok).toBe(true);
    const clone = rm.vehicles.get(res.rvId!)!;
    expect(clone.id).not.toBe(src.id);
    expect(clone.spec.id).toBe(src.spec.id);
    expect(clone.stops).toEqual([2, 3]);
  });
});

describe('UI-I5 cont ship + aircraft start/stop', () => {
  it('halts a ship and an aircraft (tick skips them)', () => {
    const sim = new Simulation(1);
    const wa = sim.state.waterAir;
    const sh = new Ship(SHIP_ENGINES[0]!, 0);
    sh.state = VState.Moving; sh.path = [10, 11, 12]; sh.progress = 7;
    wa.ships.set(sh.id, sh);
    const ac = new Aircraft(AIRCRAFT_ENGINES[0]!, 5);
    ac.state = VState.Cruising; ac.cruiseProgress = 3; ac.cruiseLength = 100;
    wa.aircraft.set(ac.id, ac);

    expect(wa.startStopShip(sh.id)).toBe(true);
    expect(wa.startStopAircraft(ac.id)).toBe(true);
    const shp = sh.progress;
    const acp = ac.cruiseProgress;
    wa.tick();
    expect(sh.progress).toBe(shp); // ship halted
    expect(ac.cruiseProgress).toBe(acp); // aircraft halted
  });
});
