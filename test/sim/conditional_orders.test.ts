/**
 * Conditional orders (P11c): an order that evaluates a comparator on the train's
 * state and jumps to another order (order_type.h OT_CONDITIONAL).
 */

import { beforeEach, describe, expect, it } from 'vitest';
import { Simulation } from '../../src/sim/simulation';
import { ClearGround, makeClear } from '../../src/sim/clear';
import { RailType, Track } from '../../src/sim/rail';
import { resetTrainIds, type Train, type TrainOrder } from '../../src/sim/train';
import { resetRvIds } from '../../src/sim/road';

beforeEach(() => {
  resetTrainIds();
  resetRvIds();
});

/** Flat map, a depot, and a bought engine+coal-wagon train sitting in the depot. */
function depotTrain(): { sim: Simulation; train: Train } {
  const sim = new Simulation(0x1357, { mapSizeX: 64, mapSizeY: 64 });
  const s = sim.state;
  s.map.height.fill(2);
  for (let t = 0; t < s.map.size; t++) makeClear(s.map, t, ClearGround.Grass, 0);
  const depot = s.map.tileXY(10, 10);
  s.rail.buildDepot(depot, RailType.Rail, 2, s.nextDepotId++, true);
  sim.commands.submit({ tick: 0, type: 'buy_vehicle', payload: { depot, engine: 9 } });
  sim.commands.submit({ tick: 1, type: 'buy_vehicle', payload: { depot, engine: 29, train: 1 } });
  sim.run(3);
  return { sim, train: sim.state.trainManager.trains.get(1)! };
}

const cond = (o: Partial<TrainOrder>): TrainOrder => ({ type: 'conditional', tile: 0, ...o });
const stop = (tile: number): TrainOrder => ({ type: 'goto_station', tile });

describe('conditional orders (P11c)', () => {
  it('unconditionally jumps to skipTo', () => {
    const { sim, train } = depotTrain();
    sim.state.trainManager.setOrders(train.id, [
      cond({ condVariable: 'unconditionally', skipTo: 2 }),
      stop(5),
      stop(9),
    ]);
    expect(train.currentOrder).toBe(2); // jumped straight past order 1
  });

  it('advances to the next order when the condition is false', () => {
    const { sim, train } = depotTrain();
    // Empty train: load% = 0, so "load% > 50" is false → fall through to order 1.
    sim.state.trainManager.setOrders(train.id, [
      cond({ condVariable: 'load_percentage', condOp: 'gt', condValue: 50, skipTo: 3 }),
      stop(5),
      stop(9),
      stop(1),
    ]);
    expect(train.currentOrder).toBe(1);
  });

  it('jumps when a load-percentage condition holds', () => {
    const { sim, train } = depotTrain();
    // Fill the train so load% = 100 > 50 → jump to order 3.
    const cap = train.parts.reduce((s, p) => s + (p.spec.cargo === 'coal' ? p.spec.capacity : 0), 0);
    train.cargo.push({ type: 'coal', amount: cap, sourceStation: 99, loadTick: 0 });
    sim.state.trainManager.setOrders(train.id, [
      cond({ condVariable: 'load_percentage', condOp: 'gt', condValue: 50, skipTo: 3 }),
      stop(5),
      stop(9),
      stop(1),
    ]);
    expect(train.currentOrder).toBe(3);
  });

  it('a bounded guard prevents an all-conditional cycle from hanging', () => {
    const { sim, train } = depotTrain();
    sim.state.trainManager.setOrders(train.id, [
      cond({ condVariable: 'load_percentage', condOp: 'gt', condValue: 50, skipTo: 1 }),
      cond({ condVariable: 'load_percentage', condOp: 'gt', condValue: 50, skipTo: 0 }),
    ]);
    // Empty train → both false → advance around and stop at the guard, no infinite loop.
    expect(train.currentOrder).toBeGreaterThanOrEqual(0);
  });

  it('a transparent (unconditionally) conditional between stations still delivers', () => {
    // A coal loop A→B with a no-op conditional inserted keeps hauling + earning.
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
    s.cargoGenerators.push({ stationId: stA.stationId!, cargo: 'coal', amountPerDay: 100 });
    sim.commands.submit({ tick: 0, type: 'buy_vehicle', payload: { depot, engine: 9 } });
    sim.commands.submit({ tick: 1, type: 'buy_vehicle', payload: { depot, engine: 29, train: 1 } });
    sim.run(3);
    const before = s.money;
    s.trainManager.setOrders(1, [
      stop(stA.stationId!),
      cond({ condVariable: 'unconditionally', skipTo: 2 }), // no-op jump to the next order
      stop(stB.stationId!),
    ]);
    sim.run(6000);
    expect(s.money).toBeGreaterThan(before); // coal still delivered despite the conditional
  });
});
