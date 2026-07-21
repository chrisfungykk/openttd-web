/**
 * Company economy ledger + live rating/value wiring (P12c). The ledger is
 * observational (out of sim.hash()); replay-determinism is asserted directly.
 * Spec: rating.ts (P12b) + economy.cpp:202-315,677-685.
 */

import { beforeEach, describe, expect, it } from 'vitest';
import { Simulation } from '../../src/sim/simulation';
import { CompanyLedger, MAX_HISTORY_QUARTERS } from '../../src/sim/ledger';
import { ClearGround, makeClear } from '../../src/sim/clear';
import { RailType, Track } from '../../src/sim/rail';
import { resetTrainIds } from '../../src/sim/train';
import { resetRvIds } from '../../src/sim/road';

beforeEach(() => {
  resetTrainIds();
  resetRvIds();
});

describe('CompanyLedger (P12c pure)', () => {
  it('routes signed money into income (+) and expenses (−)', () => {
    const l = new CompanyLedger();
    l.addMoney(100);
    l.addMoney(50);
    l.addMoney(-30);
    expect(l.cur.income).toBe(150);
    expect(l.cur.expenses).toBe(-30);
  });

  it('newQuarter rotates cur into old[0], resets cur, caps numValid at 24', () => {
    const l = new CompanyLedger();
    l.addMoney(70);
    l.addDelivered('coal', 5);
    l.newQuarter();
    expect(l.old[0]!.income).toBe(70);
    expect(l.old[0]!.delivered.coal).toBe(5);
    expect(l.cur.income).toBe(0); // reset
    expect(l.numValid).toBe(1);
    for (let i = 0; i < 30; i++) l.newQuarter();
    expect(l.numValid).toBe(MAX_HISTORY_QUARTERS); // capped
    expect(l.old.length).toBe(MAX_HISTORY_QUARTERS);
  });

  it('incomeMinMax uses net (income+expenses) over the last ≤12 quarters', () => {
    const l = new CompanyLedger();
    // 15 quarters, net = 0..14; only the newest 12 (nets 14..3) count.
    for (let i = 0; i < 15; i++) {
      l.addMoney(i);
      l.newQuarter();
    }
    const { min, max } = l.incomeMinMax();
    expect(max).toBe(14);
    expect(min).toBe(3); // nets 0,1,2 fall outside the 12-quarter window
  });

  it('deliveredSum totals the last ≤4 quarters; cargoVariety is the newest quarter', () => {
    const l = new CompanyLedger();
    for (let i = 0; i < 6; i++) {
      l.addDelivered('coal', 10);
      l.newQuarter();
    }
    expect(l.deliveredSum()).toBe(40); // last 4 quarters × 10
    l.addDelivered('coal', 7);
    l.addDelivered('iron_ore', 3);
    l.newQuarter();
    expect(l.cargoVariety()).toBe(2); // coal + iron_ore in old[0]
    expect(l.incomeMinMax()).toEqual({ min: 0, max: 0 }); // no income booked
  });

  it('empty ledger yields zeroed stats', () => {
    const l = new CompanyLedger();
    expect(l.incomeMinMax()).toEqual({ min: 0, max: 0 });
    expect(l.deliveredSum()).toBe(0);
    expect(l.cargoVariety()).toBe(0);
  });
});

/** Coal loop A→B for the live integration + replay tests. */
function coalLoop(seed = 0x1357): Simulation {
  resetTrainIds();
  const sim = new Simulation(seed, { mapSizeX: 128, mapSizeY: 128 });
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
  s.trainManager.setOrders(1, [
    { type: 'goto_station', tile: stA.stationId! },
    { type: 'goto_station', tile: stB.stationId! },
  ]);
  return sim;
}

describe('live rating + value wiring (P12c)', () => {
  it('a running coal route fills the ledger and produces a bounded rating', () => {
    const sim = coalLoop();
    sim.run(30000); // > 1 game year: quarters rotate, profit rolls
    const s = sim.state;
    expect(s.ledger.numValid).toBeGreaterThan(0); // quarters completed
    expect(s.ledger.deliveredSum()).toBeGreaterThan(0); // coal delivered

    const rating = s.performanceRating();
    expect(rating.total).toBeGreaterThanOrEqual(0);
    expect(rating.total).toBeLessThanOrEqual(1000);
    // Cargo actually moved → the delivered/cargo components score above zero.
    expect(rating.parts.delivered + rating.parts.cargo).toBeGreaterThan(0);

    const value = s.companyValue();
    expect(value).toBeGreaterThanOrEqual(1);
  });

  it('per-vehicle profit rolls at year end and lifts the vehicle score', () => {
    const sim = coalLoop();
    sim.run(30000);
    const train = sim.state.trainManager.trains.get(1)!;
    expect(train.profitLastYear).toBeGreaterThan(0); // rolled from a profitable year
    expect(sim.state.gatherScoreStats().vehicles).toBeGreaterThanOrEqual(1);
  });

  it('ledger is replay-deterministic despite being out of the hash', () => {
    function snapshot(): string {
      const sim = coalLoop(0x2468);
      sim.run(20000);
      const l = sim.state.ledger;
      return JSON.stringify({
        numValid: l.numValid,
        old: l.old.map((e) => ({ i: e.income, x: e.expenses, d: e.delivered })),
        cur: { i: l.cur.income, x: l.cur.expenses, d: l.cur.delivered },
      });
    }
    expect(snapshot()).toBe(snapshot());
  });
});
