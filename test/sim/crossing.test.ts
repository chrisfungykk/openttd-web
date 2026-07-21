/**
 * Level crossings (P9d): crossing tile encoding + an RV holding before a barred
 * crossing. Spec docs/spec/28-level-crossings.md.
 */

import { beforeEach, describe, expect, it } from 'vitest';
import { Simulation } from '../../src/sim/simulation';
import { saveGame, loadGame } from '../../src/sim/save';
import { ClearGround, makeClear } from '../../src/sim/clear';
import {
  RoadBits, isLevelCrossing, isCrossingBarred, setCrossingBarred, getCrossingRoadAxis,
} from '../../src/sim/road';
import { resetTrainIds } from '../../src/sim/train';
import { resetRvIds } from '../../src/sim/road';

beforeEach(() => {
  resetTrainIds();
  resetRvIds();
});

/** Bus route with a level crossing at x=20 on the road line. */
function busWithCrossing(): { sim: Simulation; rvId: number } {
  resetRvIds();
  const sim = new Simulation(0x1357, { mapSizeX: 128, mapSizeY: 128 });
  const s = sim.state;
  s.map.height.fill(2);
  for (let t = 0; t < s.map.size; t++) makeClear(s.map, t, ClearGround.Grass, 0);
  const m = s.map;
  for (let x = 8; x <= 30; x++) s.roadBuilder.build(m.tileXY(x, 20), RoadBits.X, true);
  const depotT = m.tileXY(8, 19);
  s.roadBuilder.buildDepot(depotT, 1, s.nextDepotId++, true);
  s.roadBuilder.build(m.tileXY(8, 20), RoadBits.NW, true);
  sim.commands.submit({ tick: 0, type: 'build_bay_stop', payload: { tile: m.tileXY(10, 20), truck: 0, dir: 0 } });
  sim.commands.submit({ tick: 0, type: 'build_bay_stop', payload: { tile: m.tileXY(28, 20), truck: 0, dir: 0 } });
  sim.commands.submit({ tick: 0, type: 'build_crossing', payload: { tile: m.tileXY(20, 20), axis: 0 } });
  sim.run(1);
  const stops = [...s.stationManager.stations.values()].map((st) => st.id);
  s.cargoGenerators.push({ stationId: stops[0]!, cargo: 'passengers', amountPerDay: 80 });
  sim.commands.submit({ tick: 1, type: 'buy_rv', payload: { depot: depotT, engine: 0 } });
  sim.commands.submit({ tick: 2, type: 'set_rv_stops', payload: { rv: 1, stops: `${stops[0]};${stops[1]}` } });
  return { sim, rvId: 1 };
}

const rvTileX = (sim: Simulation, id: number): number => {
  const rv = sim.state.roadVehicles.vehicles.get(id)!;
  return sim.state.map.tileX(rv.path[rv.pathIdx] ?? 0);
};

describe('level crossings (P9d)', () => {
  it('crossing tile encoding: type, axis, barred toggle', () => {
    const { sim } = busWithCrossing();
    const t = sim.state.map.tileXY(20, 20);
    expect(isLevelCrossing(sim.state.map, t)).toBe(true);
    expect(getCrossingRoadAxis(sim.state.map, t)).toBe(0);
    expect(isCrossingBarred(sim.state.map, t)).toBe(false);
    setCrossingBarred(sim.state.map, t, true);
    expect(isCrossingBarred(sim.state.map, t)).toBe(true);
    setCrossingBarred(sim.state.map, t, false);
    expect(isCrossingBarred(sim.state.map, t)).toBe(false);
  });

  it('an RV crosses an unbarred crossing but holds at a barred one', () => {
    // Unbarred: the bus reaches the far side (x ≥ 20) within the run.
    const open = busWithCrossing();
    let reachedFar = false;
    for (let i = 0; i < 4000 && !reachedFar; i++) {
      open.sim.run(1);
      if (rvTileX(open.sim, 1) >= 20) reachedFar = true;
    }
    expect(reachedFar).toBe(true);

    // Barred: the bus never advances past the crossing at x=20.
    const barred = busWithCrossing();
    setCrossingBarred(barred.sim.state.map, barred.sim.state.map.tileXY(20, 20), true);
    let crossed = false;
    for (let i = 0; i < 4000; i++) {
      barred.sim.run(1);
      if (rvTileX(barred.sim, 1) >= 20) { crossed = true; break; }
    }
    expect(crossed).toBe(false); // held before the barred crossing
  });

  it('crossing tile + barred bit round-trip through save', () => {
    const { sim } = busWithCrossing();
    const t = sim.state.map.tileXY(20, 20);
    setCrossingBarred(sim.state.map, t, true);
    const loaded = loadGame(saveGame(sim));
    expect(isLevelCrossing(loaded.state.map, t)).toBe(true);
    expect(isCrossingBarred(loaded.state.map, t)).toBe(true);
  });
});
