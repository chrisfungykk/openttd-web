/**
 * Autoreplace (P11d): a train visiting a depot swaps engines per the replace map.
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

function lineSim(): Simulation {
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
  sim.commands.submit({ tick: 0, type: 'buy_vehicle', payload: { depot, engine: 9 } });
  sim.commands.submit({ tick: 1, type: 'buy_vehicle', payload: { depot, engine: 29, train: 1 } });
  sim.commands.submit({ tick: 2, type: 'set_orders', payload: { train: 1, orders: `s:${stA.stationId};s:${stB.stationId}` } });
  return sim;
}

describe('autoreplace (P11d)', () => {
  it('swaps the engine when the train visits a depot', () => {
    const sim = lineSim();
    sim.run(300);
    const train = sim.state.trainManager.trains.get(1)!;
    expect(train.parts[0]!.spec.id).toBe(9); // original engine

    sim.state.trainManager.setAutoreplace(9, 0); // replace engine 9 → engine 0
    sim.state.trainManager.setOrders(1, [{ type: 'goto_depot', tile: sim.state.map.tileXY(8, 20) }]);
    for (let i = 0; i < 4000 && train.state !== 0 /* InDepot */; i++) sim.run(1);

    expect(train.state).toBe(0); // InDepot
    expect(train.parts[0]!.spec.id).toBe(0); // engine autoreplaced
    expect(train.parts[1]!.spec.id).toBe(29); // wagon untouched
  });

  it('no replacement rule → the consist is unchanged at the depot', () => {
    const sim = lineSim();
    sim.run(300);
    const train = sim.state.trainManager.trains.get(1)!;
    sim.state.trainManager.setOrders(1, [{ type: 'goto_depot', tile: sim.state.map.tileXY(8, 20) }]);
    for (let i = 0; i < 4000 && train.state !== 0; i++) sim.run(1);
    expect(train.state).toBe(0);
    expect(train.parts[0]!.spec.id).toBe(9); // unchanged
  });
});
