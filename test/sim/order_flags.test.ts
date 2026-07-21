/**
 * Order load/unload flags (P6b): full-load, no-load, no-unload wired into the
 * train load cycle. Defaults (undefined) leave behaviour identical.
 */

import { beforeEach, describe, expect, it } from 'vitest';
import { Simulation } from '../../src/sim/simulation';
import { ClearGround, makeClear } from '../../src/sim/clear';
import { RailType, Track } from '../../src/sim/rail';
import { resetTrainIds, type TrainOrder } from '../../src/sim/train';
import { resetRvIds } from '../../src/sim/road';

beforeEach(() => {
  resetTrainIds();
  resetRvIds();
});

interface Built {
  sim: Simulation;
  trainId: number;
  capacity: number;
}

/** Coal loop: station A (fed coal) → station B, with the given per-order flags. */
function build(orderA: Partial<TrainOrder>, orderB: Partial<TrainOrder>, coalPerDay = 100): Built {
  resetTrainIds(); // each build gets its own sim; keep the train id at 1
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
  s.cargoGenerators.push({ stationId: stA.stationId!, cargo: 'coal', amountPerDay: coalPerDay });
  sim.commands.submit({ tick: 0, type: 'buy_vehicle', payload: { depot, engine: 9 } });
  sim.commands.submit({ tick: 1, type: 'buy_vehicle', payload: { depot, engine: 29, train: 1 } });
  sim.run(3); // build the consist
  const train = sim.state.trainManager.trains.get(1)!;
  const capacity = train.parts.reduce((sum, p) => sum + (p.spec.cargo === 'coal' ? p.spec.capacity : 0), 0);
  sim.state.trainManager.setOrders(1, [
    { type: 'goto_station', tile: stA.stationId!, ...orderA },
    { type: 'goto_station', tile: stB.stationId!, ...orderB },
  ]);
  return { sim, trainId: 1, capacity };
}

describe('order load/unload flags (P6b)', () => {
  it('sanity: the coal wagon has capacity and a plain loop delivers (baseline)', () => {
    const { sim, capacity } = build({}, {});
    expect(capacity).toBeGreaterThan(0);
    const before = sim.state.money;
    sim.run(6000);
    expect(sim.state.money).toBeGreaterThan(before); // coal delivered → income
  });

  it('no-load: the train never picks cargo up at the source', () => {
    const { sim, trainId } = build({ noLoad: true }, {});
    const baseline = build({}, {});
    sim.run(6000);
    baseline.sim.run(6000);
    const train = sim.state.trainManager.trains.get(trainId)!;
    expect(train.cargo.reduce((s, c) => s + c.amount, 0)).toBe(0); // nothing ever loaded
    expect(sim.state.money).toBeLessThan(baseline.sim.state.money); // no deliveries
  });

  it('no-unload: the train keeps its cargo at the destination', () => {
    const { sim, trainId } = build({}, { noUnload: true });
    const baseline = build({}, {});
    sim.run(6000);
    baseline.sim.run(6000);
    const train = sim.state.trainManager.trains.get(trainId)!;
    expect(train.cargo.reduce((s, c) => s + c.amount, 0)).toBeGreaterThan(0); // still carrying
    expect(sim.state.money).toBeLessThan(baseline.sim.state.money); // never delivered
  });

  it('full-load: never travels partially loaded, and does fill', () => {
    // A full-load train must be full whenever it is en route carrying cargo.
    const { sim, trainId, capacity } = build({ fullLoad: true }, {}, 8);
    let everFull = false;
    let sawPartialEnRoute = false;
    for (let i = 0; i < 9000; i++) {
      sim.run(1);
      const t = sim.state.trainManager.trains.get(trainId)!;
      const load = t.cargo.reduce((s, c) => s + c.amount, 0);
      if (t.state === 1 /* Moving */ && load > 0) {
        if (load === capacity) everFull = true;
        else sawPartialEnRoute = true;
      }
    }
    expect(everFull).toBe(true); // it does fill and depart
    expect(sawPartialEnRoute).toBe(false); // and never leaves partially loaded
  });
});
