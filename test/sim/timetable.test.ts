/**
 * Timetables + auto-separation (P11e). Opt-in (enableTimetables): default off is
 * byte-identical (covered by the determinism suite). Spec docs/spec/22-timetables.md.
 */

import { beforeEach, describe, expect, it } from 'vitest';
import { Simulation } from '../../src/sim/simulation';
import { ClearGround, makeClear } from '../../src/sim/clear';
import { RailType, Track } from '../../src/sim/rail';
import { resetTrainIds, TrainState, type TrainOrder } from '../../src/sim/train';
import { resetRvIds } from '../../src/sim/road';

beforeEach(() => {
  resetTrainIds();
  resetRvIds();
});

/** Coal loop A→B with per-order overrides; optionally enable timetables. */
function build(
  orderA: Partial<TrainOrder>,
  orderB: Partial<TrainOrder>,
  opts: { timetables?: boolean } = {},
): { sim: Simulation; trainId: number } {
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
  s.rail.buildSingleRail(m.tileXY(9, 20), RailType.Rail, Track.X, true);
  for (let x = 13; x <= 39; x++) s.rail.buildSingleRail(m.tileXY(x, 20), RailType.Rail, Track.X, true);
  s.cargoGenerators.push({ stationId: stA.stationId!, cargo: 'coal', amountPerDay: 100 });
  if (opts.timetables) s.trainManager.enableTimetables();
  sim.commands.submit({ tick: 0, type: 'buy_vehicle', payload: { depot, engine: 9 } });
  sim.commands.submit({ tick: 1, type: 'buy_vehicle', payload: { depot, engine: 29, train: 1 } });
  sim.run(3);
  s.trainManager.setOrders(1, [
    { type: 'goto_station', tile: stA.stationId!, ...orderA },
    { type: 'goto_station', tile: stB.stationId!, ...orderB },
  ]);
  return { sim, trainId: 1 };
}

/** Tick until the train first departs station A (first Loading→Moving), capped. */
function firstDepartTick(sim: Simulation, trainId: number, cap = 4000): number {
  let prev = -1;
  for (let i = 0; i < cap; i++) {
    sim.run(1);
    const t = sim.state.trainManager.trains.get(trainId)!;
    if (prev === TrainState.Loading && t.state === TrainState.Moving) return i;
    prev = t.state;
  }
  return -1;
}

describe('timetables (P11e)', () => {
  it('default off: per-order times are inert and the loop still delivers', () => {
    // Times set but timetables NOT enabled → fields never move, cargo delivers.
    const { sim, trainId } = build({ waitTime: 500 }, { travelTime: 500 });
    const before = sim.state.money;
    sim.run(6000);
    const t = sim.state.trainManager.trains.get(trainId)!;
    expect(t.currentOrderTime).toBe(0);
    expect(t.latenessCounter).toBe(0);
    expect(t.timetableStarted).toBe(false);
    expect(sim.state.money).toBeGreaterThan(before); // still runs the coal route
  });

  it('early hold: a larger wait time delays departure from the first station', () => {
    const small = build({ waitTime: 20 }, {}, { timetables: true });
    const large = build({ waitTime: 300 }, {}, { timetables: true });
    const dSmall = firstDepartTick(small.sim, small.trainId);
    const dLarge = firstDepartTick(large.sim, large.trainId);
    expect(dSmall).toBeGreaterThan(0);
    expect(dLarge).toBeGreaterThan(0);
    // Same route/arrival tick; the extra ~280 wait ticks push departure later.
    expect(dLarge - dSmall).toBeGreaterThanOrEqual(200);
  });

  it('lateness goes negative when a travel leg is timetabled far longer than real', () => {
    // Order B overstates travel → arriving at B is very "early" → lateness < 0.
    const { sim, trainId } = build({}, { travelTime: 100000 }, { timetables: true });
    // Run until the train has reached B at least once (timetable started at A first).
    let reachedB = false;
    for (let i = 0; i < 4000 && !reachedB; i++) {
      sim.run(1);
      const t = sim.state.trainManager.trains.get(trainId)!;
      if (t.timetableStarted && t.latenessCounter < 0) reachedB = true;
    }
    const t = sim.state.trainManager.trains.get(trainId)!;
    expect(t.timetableStarted).toBe(true);
    expect(reachedB).toBe(true);
    expect(t.latenessCounter).toBeLessThan(0);
  });

  it('auto-separation distributes timetable_start across a shared group', () => {
    // Three trains, complete timetable (both legs travel+wait), one depot.
    resetTrainIds();
    const sim = new Simulation(0x2468, { mapSizeX: 128, mapSizeY: 128 });
    const s = sim.state;
    s.map.height.fill(2);
    for (let t = 0; t < s.map.size; t++) makeClear(s.map, t, ClearGround.Grass, 0);
    const depot = s.map.tileXY(8, 20);
    s.rail.buildDepot(depot, RailType.Rail, 2, s.nextDepotId++, true);
    const stA = s.stationManager.build(10, 20, 0, 1, 3, RailType.Rail, true);
    const stB = s.stationManager.build(40, 20, 0, 1, 3, RailType.Rail, true);
    s.trainManager.enableTimetables();
    // Buy three independent engines (each a new train: ids 1,2,3).
    for (let n = 0; n < 3; n++) s.trainManager.buyVehicle(depot, 9);
    const complete: TrainOrder[] = [
      { type: 'goto_station', tile: stA.stationId!, travelTime: 400, waitTime: 100 },
      { type: 'goto_station', tile: stB.stationId!, travelTime: 400, waitTime: 100 },
    ];
    for (const id of [1, 2, 3]) s.trainManager.trains.get(id)!.orders = complete.map((o) => ({ ...o }));

    const ok = s.trainManager.setTimetableStart([1, 2, 3], 1000);
    expect(ok).toBe(true);
    const total = 400 + 100 + 400 + 100; // 1000
    const t1 = s.trainManager.trains.get(1)!;
    const t2 = s.trainManager.trains.get(2)!;
    const t3 = s.trainManager.trains.get(3)!;
    expect(t1.timetableStart).toBe(1000 + Math.trunc((0 * total) / 3));
    expect(t2.timetableStart).toBe(1000 + Math.trunc((1 * total) / 3));
    expect(t3.timetableStart).toBe(1000 + Math.trunc((2 * total) / 3));
    for (const t of [t1, t2, t3]) {
      expect(t.latenessCounter).toBe(0);
      expect(t.timetableStarted).toBe(false);
    }
  });

  it('setTimetableStart rejects an incomplete timetable', () => {
    const { sim } = build({ travelTime: 100 /* B has no times → incomplete */ }, {}, { timetables: true });
    expect(sim.state.trainManager.setTimetableStart([1], 1000)).toBe(false);
    expect(sim.state.trainManager.setTimetableStart([], 1000)).toBe(false); // empty group
  });

  it('replay-deterministic with timetables on (hash-identical over 6000 ticks)', () => {
    function run(): string {
      const { sim } = build(
        { travelTime: 300, waitTime: 80 },
        { travelTime: 300, waitTime: 80 },
        { timetables: true },
      );
      sim.state.trainManager.setTimetableStart([1], 500);
      sim.run(6000);
      return sim.hash();
    }
    expect(run()).toBe(run());
  });
});
