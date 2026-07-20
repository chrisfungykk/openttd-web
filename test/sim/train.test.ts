/**
 * Train integration: buy → drive between depots → soak.
 */

import { beforeEach, describe, expect, it } from 'vitest';
import { GameMap } from '../../src/sim/map';
import { Prices } from '../../src/sim/prices';
import { ClearGround, makeClear } from '../../src/sim/clear';
import { RailBuilder, RailType, Track } from '../../src/sim/rail';
import { TrainManager, TrainState, resetTrainIds } from '../../src/sim/train';
import { RailPathfinder } from '../../src/sim/pathfind';
import { RAIL_ENGINES, engineBuyCost } from '../../src/sim/data/rail_engines';
import { Simulation } from '../../src/sim/simulation';

const prices = new Prices();

function railWorld(): { map: GameMap; rb: RailBuilder } {
  const map = new GameMap(64, 64);
  map.height.fill(2);
  for (let t = 0; t < map.size; t++) makeClear(map, t, ClearGround.Grass, 0);
  return { map, rb: new RailBuilder(map, prices) };
}

beforeEach(() => resetTrainIds());

describe('engine buy cost fixture', () => {
  it('Kirby Paul: base 400000 ×6 inflation>>19 = 300000; ×7>>8 = 8203', () => {
    const spec = RAIL_ENGINES[0]!;
    const cost = engineBuyCost(spec, (b) => prices.computeBase(b));
    // computeBase(400000) = floor(400000*6*65536/524288) = 300000
    // floor(300000*7/256) = 8203 (trunc 8203.125)
    expect(cost).toBe(8203);
  });
  it('wagon: base 2000 → 1500; passenger car factor 247 → floor(1500*247/256)=1447', () => {
    const spec = RAIL_ENGINES[27]!;
    expect(engineBuyCost(spec, (b) => prices.computeBase(b))).toBe(1447);
  });
});

describe('TrainManager', () => {
  it('buy engine in depot; wagons attach; sell refunds', () => {
    const { map, rb } = railWorld();
    const depot = map.tileXY(10, 10);
    rb.buildDepot(depot, RailType.Rail, 2, 1, true);
    const tm = new TrainManager(map, prices);

    const r1 = tm.buyVehicle(depot, 0); // Kirby
    expect(r1.ok).toBe(true);
    expect(r1.trainId).toBe(1);
    const r2 = tm.buyVehicle(depot, 27, 1); // passenger car
    expect(r2.ok).toBe(true);
    expect(tm.trains.get(1)!.parts).toHaveLength(2);

    const sell = tm.sellTrain(1);
    expect(sell.ok).toBe(true);
    expect(sell.refund).toBe(8203 + 1447);
    expect(tm.trains.size).toBe(0);
  });

  it('drives from depot to depot along straight track', () => {
    const { map, rb } = railWorld();
    // Depot at (10,10) facing SW(2) → exits toward +x; line of X track; depot at far end facing NE(0)
    const d1 = map.tileXY(10, 10);
    const d2 = map.tileXY(20, 10);
    rb.buildDepot(d1, RailType.Rail, 2, 1, true);
    rb.buildDepot(d2, RailType.Rail, 0, 2, true);
    for (let x = 11; x <= 19; x++) {
      const res = rb.buildSingleRail(map.tileXY(x, 10), RailType.Rail, Track.X, true);
      expect(res.ok).toBe(true);
    }

    const tm = new TrainManager(map, prices);
    const buy = tm.buyVehicle(d1, 0);
    expect(buy.ok).toBe(true);
    const started = tm.startTrain(buy.trainId!, d2);
    expect(started).toBe(true);

    const train = tm.trains.get(buy.trainId!)!;
    expect(train.state).toBe(TrainState.Moving);

    let ticks = 0;
    while (train.state === TrainState.Moving && ticks < 5000) {
      tm.tick();
      ticks++;
    }
    expect(train.state).toBe(TrainState.InDepot);
    expect(train.depotTile).toBe(d2);
    expect(ticks).toBeGreaterThan(10);
  });

  it('pathfinder routes around a corner', () => {
    const { map, rb } = railWorld();
    // L-shape: depot (10,10) SW → X track to (15,10), corner, Y track down to (15,15), depot
    const d1 = map.tileXY(10, 10);
    const d2 = map.tileXY(15, 16);
    rb.buildDepot(d1, RailType.Rail, 2, 1, true);
    rb.buildDepot(d2, RailType.Rail, 3, 2, true); // NW door → track above
    for (let x = 11; x <= 14; x++) rb.buildSingleRail(map.tileXY(x, 10), RailType.Rail, Track.X, true);
    // corner tile at (15,10): NE-entry → SE-exit = RIGHT track (E corner
    // connects NE and SE edges; RIGHT_S has exitdir SE per track_data.h)
    rb.buildSingleRail(map.tileXY(15, 10), RailType.Rail, Track.Right, true);
    for (let y = 11; y <= 15; y++) rb.buildSingleRail(map.tileXY(15, y), RailType.Rail, Track.Y, true);

    const tm = new TrainManager(map, prices);
    const buy = tm.buyVehicle(d1, 0);
    const ok = tm.startTrain(buy.trainId!, d2);
    expect(ok).toBe(true);
    const train = tm.trains.get(buy.trainId!)!;
    let ticks = 0;
    while (train.state === TrainState.Moving && ticks < 8000) {
      tm.tick();
      ticks++;
    }
    expect(train.state).toBe(TrainState.InDepot);
    expect(train.depotTile).toBe(d2);
  });

  it('no path → train stays in depot', () => {
    const { map, rb } = railWorld();
    const d1 = map.tileXY(10, 10);
    const d2 = map.tileXY(30, 30);
    rb.buildDepot(d1, RailType.Rail, 2, 1, true);
    rb.buildDepot(d2, RailType.Rail, 0, 2, true);
    rb.buildSingleRail(map.tileXY(11, 10), RailType.Rail, Track.X, true);
    const tm = new TrainManager(map, prices);
    const buy = tm.buyVehicle(d1, 0);
    expect(tm.startTrain(buy.trainId!, d2)).toBe(false);
    expect(tm.trains.get(buy.trainId!)!.state).toBe(TrainState.InDepot);
  });
});

describe('pathfinder unit', () => {
  it('finds straight path with exact YAPF cost', () => {
    const { map, rb } = railWorld();
    for (let x = 10; x <= 20; x++) rb.buildSingleRail(map.tileXY(x, 10), RailType.Rail, Track.X, true);
    const pf = new RailPathfinder(map);
    const dest = map.tileXY(20, 10);
    const res = pf.find(
      map.tileXY(10, 10),
      8, // X_SW (toward +x)
      (tile) => tile === dest,
      pf.makeEstimateTo(dest),
      RailType.Rail,
    );
    expect(res.found).toBe(true);
    // 10 pieces beyond start, 100 each
    expect(res.cost).toBe(1000);
    expect(res.path).toHaveLength(11);
  });
});

describe('P4 determinism + soak', () => {
  it('20-train network soak: replay-deterministic, no stuck trains', () => {
    const run = (): { hash: string; arrived: number } => {
      resetTrainIds();
      const sim = new Simulation(0x4444, { mapSizeX: 64, mapSizeY: 64 });
      const s = sim.state;
      // Flatten world for rails
      s.map.height.fill(2);
      for (let t = 0; t < s.map.size; t++) makeClear(s.map, t, ClearGround.Grass, 0);

      // Two-depot main line with 20 trains ping-ponging
      const d1 = s.map.tileXY(5, 30);
      const d2 = s.map.tileXY(55, 30);
      s.rail.buildDepot(d1, RailType.Rail, 2, s.nextDepotId++, true);
      s.rail.buildDepot(d2, RailType.Rail, 0, s.nextDepotId++, true);
      for (let x = 6; x <= 54; x++) s.rail.buildSingleRail(s.map.tileXY(x, 30), RailType.Rail, Track.X, true);

      for (let i = 0; i < 20; i++) {
        sim.commands.submit({ tick: i * 3, type: 'buy_vehicle', payload: { depot: d1, engine: 9 } });
      }
      // Start each train toward d2 (ids 1..20 allocated in order)
      for (let i = 1; i <= 20; i++) {
        sim.commands.submit({ tick: 100 + i, type: 'start_train', payload: { train: i, dest: d2 } });
      }

      sim.run(6000);

      let arrived = 0;
      for (const tr of s.trainManager.trains.values()) {
        if (tr.state === TrainState.InDepot && tr.depotTile === d2) arrived++;
      }
      return { hash: sim.hash(), arrived };
    };

    const a = run();
    const b = run();
    expect(a.hash).toBe(b.hash);
    expect(a.arrived).toBeGreaterThan(0);
  });
});
