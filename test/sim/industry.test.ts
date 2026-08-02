/**
 * Industries + economy: production, chains, inflation, calendar.
 */

import { beforeEach, describe, expect, it } from 'vitest';
import { Simulation } from '../../src/sim/simulation';
import { ClearGround, makeClear } from '../../src/sim/clear';
import { Economy, isIndustryTile } from '../../src/sim/industry';
import { INDUSTRY_SPECS } from '../../src/sim/data/industries';
import { resolveCargo, type Landscape } from '../../src/sim/data/cargo';
import { RailType } from '../../src/sim/rail';
import { resetTrainIds } from '../../src/sim/train';
import { resetRvIds } from '../../src/sim/road';

beforeEach(() => {
  resetTrainIds();
  resetRvIds();
});

function flatSim(seed = 0xaaaa): Simulation {
  const sim = new Simulation(seed, { mapSizeX: 128, mapSizeY: 128 });
  const s = sim.state;
  s.map.height.fill(2);
  for (let t = 0; t < s.map.size; t++) makeClear(s.map, t, ClearGround.Grass, 0);
  return sim;
}

describe('Economy (economy.cpp:706-736 inflation fixtures)', () => {
  it('monthly inflation follows exact formula', () => {
    const e = new Economy();
    // inflAmount=2: after 1 month: 65536 + floor(65536*2*54/65536) = 65536+108 = 65644
    e.addInflation();
    expect(e.inflationPrices).toBe(65644);
    expect(e.inflationPayment).toBe(65536 + 54); // pr amount 1 → +54
    // second month compounds
    e.addInflation();
    expect(e.inflationPrices).toBe(65644 + Math.floor((65644 * 2 * 54) / 65536));
  });

  it('calendar advances day/month/year at DAY_TICKS cadence', () => {
    const e = new Economy();
    let months = 0;
    let years = 0;
    // 74 ticks/day × 30 days × 12 months = 26640 ticks/year
    for (let i = 0; i < 74 * 30 * 12; i++) {
      const ev = e.tick();
      if (ev.newMonth) months++;
      if (ev.newYear) years++;
    }
    expect(months).toBe(12);
    expect(years).toBe(1);
    expect(e.year).toBe(1971);
  });
});

describe('IndustryManager', () => {
  it('builds coal mine footprint on clear flat land', () => {
    const sim = flatSim();
    const s = sim.state;
    const ind = s.industryManager.build('coal_mine', 30, 30);
    expect(ind).not.toBeNull();
    expect(isIndustryTile(s.map, s.map.tileXY(30, 30))).toBe(true);
    expect(isIndustryTile(s.map, s.map.tileXY(33, 33))).toBe(true);
  });

  it('coal mine produces into a station catchment every 256 ticks', () => {
    const sim = flatSim();
    const s = sim.state;
    s.industryManager.build('coal_mine', 30, 30);
    const res = s.stationManager.build(35, 30, 0, 1, 3, RailType.Rail, true);
    expect(res.ok).toBe(true);
    const st = s.stationManager.stations.get(res.stationId!)!;
    sim.run(3000);
    expect(st.goods.get('coal')!.waiting).toBeGreaterThan(0);
  });

  it('monthly production changes move rates within clamps', () => {
    const sim = flatSim();
    const s = sim.state;
    const ind = s.industryManager.build('coal_mine', 30, 30)!;
    // Run 3 game months (74*30*3 ticks)
    sim.run(74 * 30 * 3 + 10);
    expect(ind.rates[0]!).toBeGreaterThanOrEqual(4);
    expect(ind.rates[0]!).toBeLessThanOrEqual(255);
  });

  it('worldgen placement is deterministic', () => {
    const run = (): string => {
      resetTrainIds();
      resetRvIds();
      const sim = flatSim(0xbbbb);
      sim.state.industryManager.generate(8);
      sim.run(1000);
      return sim.hash();
    };
    expect(run()).toBe(run());
  });

  it('inflation raises computed prices over years', () => {
    const sim = flatSim();
    const s = sim.state;
    const before = s.prices.get('terraform');
    // 2 game years of monthly inflation
    sim.run(74 * 30 * 12 * 2 + 50);
    const after = s.prices.get('terraform');
    expect(after).toBeGreaterThan(before);
  });

  it('acceptCargo converts input 1:1 into a processing industry output (capped)', () => {
    const sim = flatSim();
    const saw = sim.state.industryManager.build('sawmill', 40, 40)!;
    expect(saw.acceptCargo(0, 50)).toBe(50); // 50 wood → 50 goods (mult 256/256)
    expect(saw.waiting[0]).toBe(50);
    saw.acceptCargo(0, 0xffff);
    expect(saw.waiting[0]).toBe(0xffff); // uint16 cap
  });

  it('blackhole industry (power station) sinks input without producing', () => {
    const sim = flatSim();
    const power = sim.state.industryManager.build('power_station', 30, 30)!;
    expect(power.acceptCargo(0, 100)).toBe(0);
    expect(power.waiting.length).toBe(0); // produces nothing
  });

  it('delivered input flows through a processing industry to output goods', () => {
    const sim = flatSim();
    const s = sim.state;
    const saw = s.industryManager.build('sawmill', 30, 30)!;
    const res = s.stationManager.build(35, 30, 0, 1, 3, RailType.Rail, true);
    expect(res.ok).toBe(true);
    const st = s.stationManager.stations.get(res.stationId!)!;
    const goodsIdx = saw.spec.produces.findIndex((p) => p.cargo === 'goods');

    // Deliver wood into the destination catchment → sawmill converts to goods.
    s.industryManager.deliverCargo(res.stationId!, 'wood', 100);
    expect(saw.waiting[goodsIdx]).toBe(100);

    // The 256-tick produce cycle moves the goods out to the covering station.
    sim.run(300);
    expect(st.goods.get('goods')!.waiting).toBeGreaterThan(0);
  });

  it('all specs have valid produce/accept cargo ids', () => {
    // N1 (spec 79 §1): a spec may name a cargo by *role* (`mixed:grain`) where
    // which one it is depends on the climate, so validity is "resolves in some
    // climate" rather than "is a literal temperate cargo". Every temperate
    // industry still resolves to the original eleven, which the next case pins.
    const climates: Landscape[] = ['temperate', 'arctic', 'tropic', 'toyland'];
    const resolvesSomewhere = (id: string): boolean =>
      climates.some((c) => resolveCargo(id, c) !== null);
    for (const spec of INDUSTRY_SPECS) {
      for (const p of spec.produces) expect(resolvesSomewhere(p.cargo), `${spec.id}:${p.cargo}`).toBe(true);
      for (const a of spec.accepts) expect(resolvesSomewhere(a), `${spec.id}:${a}`).toBe(true);
    }
  });

  it('every temperate industry still resolves to the original eleven cargoes', () => {
    const validCargo = new Set(['passengers', 'coal', 'mail', 'oil', 'livestock',
      'goods', 'grain', 'wood', 'iron_ore', 'steel', 'valuables']);
    for (const spec of INDUSTRY_SPECS) {
      if ((spec.appearCreation[0] ?? 0) === 0) continue; // not a temperate industry
      for (const p of spec.produces) {
        const c = resolveCargo(p.cargo, 'temperate');
        expect(c !== null && validCargo.has(c), `${spec.id}:${p.cargo}`).toBe(true);
      }
      for (const a of spec.accepts) {
        const c = resolveCargo(a, 'temperate');
        expect(c !== null && validCargo.has(c), `${spec.id}:${a}`).toBe(true);
      }
    }
  });
});
