/**
 * V2 — road-vehicle crashes. An RV caught on a level crossing that a train bars
 * is destroyed (RoadVehicle::Crash, roadveh_cmd.cpp:540-553); the wreck runs a
 * timer and is removed (RoadVehIsCrashed, :524-538). Opt-in behind a dedicated
 * crash RNG → default off, fixtures byte-identical.
 */

import { beforeEach, describe, expect, it } from 'vitest';
import { Simulation } from '../../src/sim/simulation';
import { saveGame, loadGame } from '../../src/sim/save';
import { ClearGround, makeClear } from '../../src/sim/clear';
import { RoadBits, RvState, resetRvIds, makeRoadCrossing, setCrossingBarred } from '../../src/sim/road';
import { resetTrainIds } from '../../src/sim/train';
import { NewsType } from '../../src/sim/news';

beforeEach(() => { resetRvIds(); resetTrainIds(); });

function flatSim(seed = 0xc2a5): Simulation {
  const sim = new Simulation(seed, { mapSizeX: 128, mapSizeY: 128 });
  const m = sim.state.map;
  m.height.fill(1);
  for (let t = 0; t < m.size; t++) makeClear(m, t, ClearGround.Grass, 0);
  return sim;
}

function routeRv(sim: Simulation): number {
  const s = sim.state; const m = s.map;
  for (let x = 8; x <= 30; x++) s.roadBuilder.build(m.tileXY(x, 20), RoadBits.X, true);
  const depotT = m.tileXY(8, 19);
  s.roadBuilder.buildDepot(depotT, 1, s.nextDepotId++, true);
  s.roadBuilder.build(m.tileXY(8, 20), RoadBits.NW, true);
  sim.commands.submit({ tick: 0, type: 'build_bay_stop', payload: { tile: m.tileXY(10, 20), truck: 0, dir: 0 } });
  sim.commands.submit({ tick: 0, type: 'build_bay_stop', payload: { tile: m.tileXY(28, 20), truck: 0, dir: 0 } });
  sim.run(1);
  const stops = [...s.stationManager.stations.values()].map((st) => st.id);
  s.cargoGenerators.push({ stationId: stops[0]!, cargo: 'passengers', amountPerDay: 80 });
  sim.commands.submit({ tick: 1, type: 'buy_rv', payload: { depot: depotT, engine: 0 } });
  sim.commands.submit({ tick: 2, type: 'set_rv_stops', payload: { rv: 1, stops: `${stops[0]};${stops[1]}` } });
  sim.run(3);
  return 1;
}

/** Run until the RV is Moving, then return it (or throw). */
function untilMoving(sim: Simulation, id: number) {
  for (let i = 0; i < 5000; i++) {
    const rv = sim.state.roadVehicles.vehicles.get(id)!;
    if (rv.state === RvState.Moving && rv.pathIdx < rv.path.length - 1) return rv;
    sim.tick();
  }
  throw new Error('RV never started moving');
}

describe('V2 road-vehicle crashes', () => {
  it('an RV on a barred level crossing crashes (driver + timer)', () => {
    const sim = flatSim();
    sim.state.enableRvCrashes();
    routeRv(sim);
    const rv = untilMoving(sim, 1);
    // Turn the RV's current tile into a barred level crossing (a train is on it).
    const cur = rv.path[rv.pathIdx]!;
    makeRoadCrossing(sim.state.map, cur, 0);
    setCrossingBarred(sim.state.map, cur, true);
    sim.tick();
    expect(rv.crashed).toBe(true);
    expect(rv.victims).toBeGreaterThanOrEqual(1); // at least the driver
    // Accident news raised.
    expect(sim.state.news.items.some((n) => n.type === NewsType.Accident && (n.text ?? '').startsWith('rv_crash'))).toBe(true);
  });

  it('the wreck is removed after the crash timer', () => {
    const sim = flatSim();
    sim.state.enableRvCrashes();
    routeRv(sim);
    const rv = untilMoving(sim, 1);
    const cur = rv.path[rv.pathIdx]!;
    makeRoadCrossing(sim.state.map, cur, 0);
    setCrossingBarred(sim.state.map, cur, true);
    sim.tick();
    expect(sim.state.roadVehicles.vehicles.has(1)).toBe(true);
    sim.run(2300); // > RV_CRASH_MAX (2220)
    expect(sim.state.roadVehicles.vehicles.has(1)).toBe(false);
  });

  it('default (crashes off) → an RV on a crossing does not crash', () => {
    const sim = flatSim();
    routeRv(sim); // crashes NOT enabled
    const rv = untilMoving(sim, 1);
    const cur = rv.path[rv.pathIdx]!;
    makeRoadCrossing(sim.state.map, cur, 0);
    setCrossingBarred(sim.state.map, cur, true);
    sim.tick();
    expect(rv.crashed).toBe(false);
  });

  it('crash state round-trips through save (hash-identical)', () => {
    const sim = flatSim();
    sim.state.enableRvCrashes();
    routeRv(sim);
    const rv = untilMoving(sim, 1);
    const cur = rv.path[rv.pathIdx]!;
    makeRoadCrossing(sim.state.map, cur, 0);
    setCrossingBarred(sim.state.map, cur, true);
    sim.tick();
    const loaded = loadGame(saveGame(sim));
    expect(loaded.state.roadVehicles.vehicles.get(1)!.crashed).toBe(true);
    expect(loaded.hash()).toBe(sim.hash());
  });

  it('replay-deterministic with crashes enabled', () => {
    const run = (): string => {
      resetRvIds(); resetTrainIds();
      const sim = flatSim();
      sim.state.enableRvCrashes();
      routeRv(sim);
      const rv = untilMoving(sim, 1);
      const cur = rv.path[rv.pathIdx]!;
      makeRoadCrossing(sim.state.map, cur, 0);
      setCrossingBarred(sim.state.map, cur, true);
      sim.run(500);
      return sim.hash();
    };
    expect(run()).toBe(run());
  });
});
