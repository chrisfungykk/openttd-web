/**
 * Stations, payment oracle fixtures, first profit loop.
 */

import { beforeEach, describe, expect, it } from 'vitest';
import { Simulation } from '../../src/sim/simulation';
import { ClearGround, makeClear } from '../../src/sim/clear';
import { RailType, Track } from '../../src/sim/rail';
import { TrainState, resetTrainIds } from '../../src/sim/train';
import { CARGO_SPECS, transportedGoodsIncome } from '../../src/sim/data/cargo';
import { TileType } from '../../src/sim/map';

beforeEach(() => resetTrainIds());

describe('transportedGoodsIncome (economy.cpp:965-1025 oracle fixtures)', () => {
  it('coal, fast transit: full time factor 255', () => {
    // coal td1=7 td2=255; transit 0 → over1=0 over2=0 → tf=255
    // income = (dist*255*num) * 5916 >> 21
    const coal = CARGO_SPECS['coal']!;
    const dist = 100;
    const num = 40;
    const expected = Math.floor((dist * 255 * num * 5916) / 2097152);
    expect(transportedGoodsIncome(num, dist, 0, coal)).toBe(expected);
    expect(expected).toBe(2877); // hand: 100*255*40*5916 = 6034320000... /2^21 = 2877 (trunc)
  });

  it('coal, slow transit: linear decay slope 1', () => {
    // transit 50: over1=43, td2=255 > 224 → over_max = -224 + 43 = -181 ≤ 0
    // tf = max(255 - 43 - 0, 31) = 212
    const coal = CARGO_SPECS['coal']!;
    const v = transportedGoodsIncome(10, 50, 50, coal);
    expect(v).toBe(Math.floor((50 * 212 * 10 * 5916) / 2097152));
  });

  it('passengers, moderate transit: slope 2 region', () => {
    // pax td1=0 td2=24; transit 30: over1=30, over2=6
    // td2(24) ≤ 224 → over_max = -224 + 2*30 - 24 = -188 ≤ 0
    // tf = max(255 - 30 - 6, 31) = 219
    const pax = CARGO_SPECS['passengers']!;
    const v = transportedGoodsIncome(100, 80, 30, pax);
    expect(v).toBe(Math.floor((80 * 219 * 100 * 3185) / 2097152));
  });

  it('valuables, very slow: asymptotic branch', () => {
    // valuables td1=1 td2=32; transit 300: over_max = -224 + 2*299 - 32 = 342 > 0
    // tf = max(2*31*256/(342+32), 1) = max(trunc(15872/374),1) = 42 (fixed-point 4 bits)
    // income = (dist*42*num)*7509 >> 25
    const val = CARGO_SPECS['valuables']!;
    const v = transportedGoodsIncome(20, 150, 300, val);
    expect(v).toBe(Math.floor((150 * 42 * 20 * 7509) / 33554432));
  });

  it('income monotonically decreases with transit time', () => {
    const goods = CARGO_SPECS['goods']!;
    let prev = Infinity;
    for (const t of [0, 5, 10, 20, 40, 80, 160]) {
      const v = transportedGoodsIncome(50, 200, t, goods);
      expect(v).toBeLessThanOrEqual(prev);
      prev = v;
    }
  });
});

describe('station build + profit loop', () => {
  function flatSim(): Simulation {
    const sim = new Simulation(0x6666, { mapSizeX: 128, mapSizeY: 128 });
    const s = sim.state;
    s.map.height.fill(2);
    for (let t = 0; t < s.map.size; t++) makeClear(s.map, t, ClearGround.Grass, 0);
    return sim;
  }

  it('builds a 1x3 station with exact cost', () => {
    const sim = flatSim();
    const s = sim.state;
    const res = s.stationManager.build(10, 10, 0, 1, 3, RailType.Rail, true);
    expect(res.ok).toBe(true);
    // per tile: 200→150 + 180→135 = 285; bare grass clear free; ×3 tiles
    expect(res.cost).toBe(3 * (150 + 135));
    expect(s.map.getTileType(s.map.tileXY(10, 10))).toBe(TileType.Station);
    expect(s.map.getTileType(s.map.tileXY(12, 10))).toBe(TileType.Station);
  });

  it('FIRST PROFIT LOOP: coal from A to B earns money', () => {
    const sim = flatSim();
    const s = sim.state;
    const m = s.map;

    // Line: depot at (8,20), station A (10..12,20), track, station B (40..42,20)
    const depot = m.tileXY(8, 20);
    s.rail.buildDepot(depot, RailType.Rail, 2, s.nextDepotId++, true);
    const stA = s.stationManager.build(10, 20, 0, 1, 3, RailType.Rail, true);
    const stB = s.stationManager.build(40, 20, 0, 1, 3, RailType.Rail, true);
    expect(stA.ok && stB.ok).toBe(true);
    for (let x = 9; x <= 9; x++) s.rail.buildSingleRail(m.tileXY(x, 20), RailType.Rail, Track.X, true);
    for (let x = 13; x <= 39; x++) {
      expect(s.rail.buildSingleRail(m.tileXY(x, 20), RailType.Rail, Track.X, true).ok).toBe(true);
    }

    // Cargo: station A receives 100 coal/day
    s.cargoGenerators.push({ stationId: stA.stationId!, cargo: 'coal', amountPerDay: 100 });

    // Train: engine + 3 coal trucks
    sim.commands.submit({ tick: 0, type: 'buy_vehicle', payload: { depot, engine: 9 } });
    for (let i = 0; i < 3; i++) {
      sim.commands.submit({ tick: 1, type: 'buy_vehicle', payload: { depot, engine: 29, train: 1 } });
    }
    sim.commands.submit({
      tick: 200, // let some coal accumulate
      type: 'set_orders',
      payload: { train: 1, orders: `s:${stA.stationId};s:${stB.stationId}` },
    });

    const moneyBefore = s.money;
    sim.run(20000);

    const train = s.trainManager.trains.get(1)!;
    expect([TrainState.Moving, TrainState.Loading]).toContain(train.state);
    // Profit: income from deliveries exceeded nothing-spent-after-start
    expect(s.money).toBeGreaterThan(moneyBefore);
  });

  it('profit loop is replay-deterministic', () => {
    const run = (): string => {
      resetTrainIds();
      const sim = flatSim();
      const s = sim.state;
      const m = s.map;
      const depot = m.tileXY(8, 20);
      s.rail.buildDepot(depot, RailType.Rail, 2, s.nextDepotId++, true);
      const stA = s.stationManager.build(10, 20, 0, 1, 3, RailType.Rail, true);
      const stB = s.stationManager.build(40, 20, 0, 1, 3, RailType.Rail, true);
      for (let x = 13; x <= 39; x++) s.rail.buildSingleRail(m.tileXY(x, 20), RailType.Rail, Track.X, true);
      s.cargoGenerators.push({ stationId: stA.stationId!, cargo: 'coal', amountPerDay: 100 });
      sim.commands.submit({ tick: 0, type: 'buy_vehicle', payload: { depot, engine: 9 } });
      sim.commands.submit({ tick: 1, type: 'buy_vehicle', payload: { depot, engine: 29, train: 1 } });
      sim.commands.submit({ tick: 200, type: 'set_orders', payload: { train: 1, orders: `s:${stA.stationId};s:${stB.stationId}` } });
      sim.run(8000);
      return sim.hash();
    };
    const a = run();
    const b = run();
    expect(a).toBe(b);
    expect(a).toMatchSnapshot();
  });

  it('station ratings move with service quality', () => {
    const sim = flatSim();
    const s = sim.state;
    const stA = s.stationManager.build(10, 20, 0, 1, 3, RailType.Rail, true);
    const station = s.stationManager.stations.get(stA.stationId!)!;
    s.cargoGenerators.push({ stationId: stA.stationId!, cargo: 'coal', amountPerDay: 200 });
    // No train ever picks up: rating decays from initial after cargo appears
    sim.run(20000);
    const ge = station.goods.get('coal')!;
    expect(ge.hasRating).toBe(true);
    expect(ge.rating).toBeLessThan(175); // decayed from INITIAL (no pickups)
  });

  it('loan commands work within limits', () => {
    const sim = flatSim();
    const s = sim.state;
    expect(s.money).toBe(100000);
    expect(s.loan).toBe(100000);
    sim.commands.submit({ tick: 0, type: 'increase_loan', payload: {} });
    sim.run(1);
    expect(s.money).toBe(110000);
    expect(s.loan).toBe(110000);
    sim.commands.submit({ tick: 1, type: 'repay_loan', payload: {} });
    sim.run(1);
    expect(s.loan).toBe(100000);
  });
});
