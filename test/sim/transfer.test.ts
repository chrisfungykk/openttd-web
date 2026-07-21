/**
 * Transfer orders + feeder-share payment (P6c). Naturally inert unless an order
 * sets `transfer` (determinism suite covers the default). Spec docs/spec/24-transfer-feeder.md.
 */

import { beforeEach, describe, expect, it } from 'vitest';
import { Simulation } from '../../src/sim/simulation';
import { saveGame, loadGame } from '../../src/sim/save';
import { ClearGround, makeClear } from '../../src/sim/clear';
import { RailType, Track } from '../../src/sim/rail';
import { resetTrainIds, type TrainOrder } from '../../src/sim/train';
import { resetRvIds } from '../../src/sim/road';

beforeEach(() => {
  resetTrainIds();
  resetRvIds();
});

/** A→B rail with a train; a spare station C exists for distance. coalPerDay feeds A. */
function build(orderB: Partial<TrainOrder>, coalPerDay = 100): {
  sim: Simulation; aId: number; bId: number; cId: number;
} {
  resetTrainIds();
  const sim = new Simulation(0x1357, { mapSizeX: 128, mapSizeY: 128 });
  const s = sim.state;
  s.map.height.fill(2);
  for (let t = 0; t < s.map.size; t++) makeClear(s.map, t, ClearGround.Grass, 0);
  const m = s.map;
  const depot = m.tileXY(8, 20);
  s.rail.buildDepot(depot, RailType.Rail, 2, s.nextDepotId++, true);
  const stA = s.stationManager.build(10, 20, 0, 1, 3, RailType.Rail, true);
  const stB = s.stationManager.build(40, 20, 0, 1, 3, RailType.Rail, true);
  const stC = s.stationManager.build(10, 60, 0, 1, 3, RailType.Rail, true); // distance only
  s.rail.buildSingleRail(m.tileXY(9, 20), RailType.Rail, Track.X, true);
  for (let x = 13; x <= 39; x++) s.rail.buildSingleRail(m.tileXY(x, 20), RailType.Rail, Track.X, true);
  if (coalPerDay > 0) s.cargoGenerators.push({ stationId: stA.stationId!, cargo: 'coal', amountPerDay: coalPerDay });
  sim.commands.submit({ tick: 0, type: 'buy_vehicle', payload: { depot, engine: 9 } });
  sim.commands.submit({ tick: 1, type: 'buy_vehicle', payload: { depot, engine: 29, train: 1 } });
  sim.run(3);
  s.trainManager.setOrders(1, [
    { type: 'goto_station', tile: stA.stationId! },
    { type: 'goto_station', tile: stB.stationId!, ...orderB },
  ]);
  return { sim, aId: stA.stationId!, bId: stB.stationId!, cId: stC.stationId! };
}

const qTotal = (sim: Simulation, sid: number): number =>
  (sim.state.stationManager.stations.get(sid)!.goods.get('coal')!.transferQueue).reduce((s, p) => s + p.amount, 0);
const qFeeder = (sim: Simulation, sid: number): number =>
  (sim.state.stationManager.stations.get(sid)!.goods.get('coal')!.transferQueue).reduce((s, p) => s + p.feederShare, 0);

describe('transfer orders + feeder share (P6c)', () => {
  it('a transfer re-queues cargo at the station and credits feeder profit, no company money', () => {
    const { sim, bId } = build({ transfer: true, noLoad: true });
    const moneyBefore = sim.state.money;
    sim.run(6000);
    const train = sim.state.trainManager.trains.get(1)!;
    expect(qTotal(sim, bId)).toBeGreaterThan(0); // cargo waits at B for onward carriage
    expect(qFeeder(sim, bId)).toBeGreaterThan(0); // with an accumulated feeder share
    expect(train.profitThisYear).toBeGreaterThan(0); // feeder vehicle earns (visual_transfer)
    expect(sim.state.money).toBe(moneyBefore); // no final delivery → no company money
  });

  it('final delivery of transferred cargo pays full route income minus the feeder share', () => {
    // No generator: seed station A with a pre-transferred packet (source = far C).
    const { sim, aId, cId } = build({}, 0);
    const geA = sim.state.stationManager.stations.get(aId)!.goods.get('coal')!;
    geA.transferQueue.push({ amount: 100, source: cId, feederShare: 500, loadTick: 0 });
    const moneyBefore = sim.state.money;
    sim.run(6000);
    const train = sim.state.trainManager.trains.get(1)!;
    const moneyDelta = sim.state.money - moneyBefore;
    expect(moneyDelta).toBeGreaterThan(0); // full route income lands at final delivery
    // Vehicle-shown profit = full income − feeder share already paid upstream.
    expect(train.profitThisYear).toBe(moneyDelta - 500);
  });

  it('transfer queue + cargo feeder share round-trip through save (hash-identical)', () => {
    const { sim } = build({ transfer: true, noLoad: true });
    sim.run(5000);
    const loaded = loadGame(saveGame(sim));
    expect(loaded.hash()).toBe(sim.hash());
    sim.run(2000);
    loaded.run(2000);
    expect(loaded.hash()).toBe(sim.hash());
  });

  it('replay-deterministic with a transfer route', () => {
    function run(): string {
      const { sim } = build({ transfer: true, noLoad: true });
      sim.run(6000);
      return sim.hash();
    }
    expect(run()).toBe(run());
  });
});
