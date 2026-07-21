/**
 * Breakdowns wired into road vehicles (P4e): opt-in, dedicated RNG, replay-
 * deterministic. Reuses the P4b breakdown engine.
 */

import { beforeEach, describe, expect, it } from 'vitest';
import { Simulation } from '../../src/sim/simulation';
import { saveGame, loadGame } from '../../src/sim/save';
import { ClearGround, makeClear } from '../../src/sim/clear';
import { RoadBits, RvState } from '../../src/sim/road';
import { resetTrainIds } from '../../src/sim/train';
import { resetRvIds } from '../../src/sim/road';

beforeEach(() => {
  resetTrainIds();
  resetRvIds();
});

/** Bus route between two bay stops, optionally with breakdowns on. */
function busSim(enableBreakdowns: boolean): Simulation {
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
  sim.run(1);
  const stops = [...s.stationManager.stations.values()].map((st) => st.id);
  s.cargoGenerators.push({ stationId: stops[0]!, cargo: 'passengers', amountPerDay: 80 });
  if (enableBreakdowns) s.roadVehicles.enableBreakdowns(s.seed);
  sim.commands.submit({ tick: 1, type: 'buy_rv', payload: { depot: depotT, engine: 0 } });
  sim.commands.submit({ tick: 2, type: 'set_rv_stops', payload: { rv: 1, stops: `${stops[0]};${stops[1]}` } });
  return sim;
}

describe('road-vehicle breakdowns (P4e)', () => {
  it('default: no breakdown state, behaviour unchanged', () => {
    const sim = busSim(false);
    sim.run(2000);
    expect(sim.state.roadVehicles.vehicles.get(1)!.breakdown).toBeNull();
  });

  it('a low-reliability road vehicle breaks down and stops', () => {
    const sim = busSim(true);
    sim.run(300);
    const rv = sim.state.roadVehicles.vehicles.get(1)!;
    expect(rv.breakdown).not.toBeNull();
    rv.breakdown!.reliability = 0; // force frequent failures
    let sawStopped = false;
    for (let i = 0; i < 5000 && !sawStopped; i++) {
      sim.run(1);
      if (rv.breakdownFlag && rv.curSpeed === 0 && rv.state === RvState.Moving) sawStopped = true;
    }
    expect(sawStopped).toBe(true);
    expect(rv.breakdown!.breakdownsSinceService).toBeGreaterThan(0);
  });

  it('servicing resets the breakdown counter', () => {
    const sim = busSim(true);
    sim.run(300);
    const rv = sim.state.roadVehicles.vehicles.get(1)!;
    rv.breakdown!.breakdownsSinceService = 5;
    sim.state.roadVehicles.serviceVehicle(1);
    expect(rv.breakdown!.breakdownsSinceService).toBe(0);
  });

  it('replay-deterministic with RV breakdowns enabled', () => {
    const run = (): string => {
      const sim = busSim(true);
      sim.run(6000);
      return sim.hash();
    };
    expect(run()).toBe(run());
  });

  it('RV breakdown state round-trips through save + continues hash-identical', () => {
    const sim = busSim(true);
    sim.run(4000);
    const loaded = loadGame(saveGame(sim));
    expect(loaded.state.roadVehicles.breakdownsEnabled).toBe(true);
    expect(loaded.state.roadVehicles.vehicles.get(1)!.breakdown).toEqual(
      sim.state.roadVehicles.vehicles.get(1)!.breakdown,
    );
    expect(loaded.hash()).toBe(sim.hash());
    sim.run(3000);
    loaded.run(3000);
    expect(loaded.hash()).toBe(sim.hash());
  });
});
