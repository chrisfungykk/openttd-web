/**
 * Breakdowns wired into trains (P4c): opt-in, dedicated RNG, replay-deterministic.
 */

import { beforeEach, describe, expect, it } from 'vitest';
import { Simulation } from '../../src/sim/simulation';
import { ClearGround, makeClear } from '../../src/sim/clear';
import { RailType, Track } from '../../src/sim/rail';
import { resetTrainIds } from '../../src/sim/train';
import { resetRvIds } from '../../src/sim/road';

beforeEach(() => {
  resetTrainIds();
  resetRvIds();
});

/** Flat map with a two-station rail loop and a train on orders. */
function loopSim(enableBreakdowns: boolean): Simulation {
  const sim = new Simulation(0x1357, { mapSizeX: 128, mapSizeY: 128 });
  const s = sim.state;
  s.map.height.fill(2);
  for (let t = 0; t < s.map.size; t++) makeClear(s.map, t, ClearGround.Grass, 0);
  const m = s.map;
  const depot = m.tileXY(8, 20);
  s.rail.buildDepot(depot, RailType.Rail, 2, s.nextDepotId++, true);
  const stA = s.stationManager.build(10, 20, 0, 1, 3, RailType.Rail, true);
  const stB = s.stationManager.build(40, 20, 0, 1, 3, RailType.Rail, true);
  s.rail.buildSingleRail(m.tileXY(9, 20), RailType.Rail, Track.X, true);
  for (let x = 13; x <= 39; x++) s.rail.buildSingleRail(m.tileXY(x, 20), RailType.Rail, Track.X, true);
  if (enableBreakdowns) s.trainManager.enableBreakdowns(s.seed);
  sim.commands.submit({ tick: 0, type: 'buy_vehicle', payload: { depot, engine: 9 } });
  sim.commands.submit({ tick: 1, type: 'buy_vehicle', payload: { depot, engine: 29, train: 1 } });
  sim.commands.submit({ tick: 200, type: 'set_orders', payload: { train: 1, orders: `s:${stA.stationId};s:${stB.stationId}` } });
  return sim;
}

describe('breakdowns wired into trains (P4c)', () => {
  it('default: no breakdown state, existing behaviour unchanged', () => {
    const sim = loopSim(false);
    sim.run(2000);
    const train = [...sim.state.trainManager.trains.values()][0]!;
    expect(train.breakdown).toBeNull();
  });

  it('a low-reliability train breaks down and stops', () => {
    const sim = loopSim(true);
    sim.run(300);
    const train = [...sim.state.trainManager.trains.values()][0]!;
    expect(train.breakdown).not.toBeNull();
    train.breakdown!.reliability = 0; // force frequent failures
    let sawStopped = false;
    for (let i = 0; i < 4000 && !sawStopped; i++) {
      sim.run(1);
      if (train.breakdownFlag && train.speed.curSpeed === 0) sawStopped = true;
    }
    expect(sawStopped).toBe(true);
    expect(train.breakdown!.breakdownsSinceService).toBeGreaterThan(0);
  });

  it('replay-deterministic with breakdowns enabled', () => {
    const run = (): string => {
      resetTrainIds();
      resetRvIds();
      const sim = loopSim(true);
      sim.run(6000);
      return sim.hash();
    };
    expect(run()).toBe(run());
  });

  it('servicing at a depot clears the breakdown counter', () => {
    const sim = loopSim(true);
    sim.run(300);
    const train = [...sim.state.trainManager.trains.values()][0]!;
    train.breakdown!.breakdownsSinceService = 5;
    // Redirect to the depot and run until it arrives + is serviced.
    sim.state.trainManager.setOrders(train.id, [{ type: 'goto_depot', tile: sim.state.map.tileXY(8, 20) }]);
    for (let i = 0; i < 4000 && train.state !== 0 /* InDepot */; i++) sim.run(1);
    expect(train.state).toBe(0); // InDepot
    expect(train.breakdown!.breakdownsSinceService).toBe(0);
  });
});
