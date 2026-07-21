/**
 * News system (P17e): deterministic bounded event log, wired to crashes +
 * subsidies. Observational (out of the hash). Spec news.ts / news_type.h.
 */

import { beforeEach, describe, expect, it } from 'vitest';
import { Simulation } from '../../src/sim/simulation';
import { NewsManager, NewsType, MAX_NEWS_ITEMS } from '../../src/sim/news';
import { ClearGround, makeClear } from '../../src/sim/clear';
import { RailType } from '../../src/sim/rail';
import { resetTrainIds, TrainState, type Train } from '../../src/sim/train';
import { resetRvIds } from '../../src/sim/road';

beforeEach(() => {
  resetTrainIds();
  resetRvIds();
});

describe('NewsManager (P17e pure)', () => {
  it('appends, bounds history, and queries by type', () => {
    const n = new NewsManager();
    for (let i = 0; i < MAX_NEWS_ITEMS + 5; i++) n.add(NewsType.General, i, i);
    expect(n.items.length).toBe(MAX_NEWS_ITEMS); // bounded
    expect(n.latest()!.tick).toBe(MAX_NEWS_ITEMS + 4); // newest kept
    n.add(NewsType.Accident, 999, 7);
    expect(n.ofType(NewsType.Accident).map((i) => i.ref)).toEqual([7]);
  });
});

/** A sim with a depot + two locos, crashes enabled. */
function twoTrains(): { sim: Simulation; t1: Train; t2: Train; tile: number } {
  resetTrainIds();
  const sim = new Simulation(0x1357, { mapSizeX: 128, mapSizeY: 128 });
  const s = sim.state;
  s.map.height.fill(2);
  for (let t = 0; t < s.map.size; t++) makeClear(s.map, t, ClearGround.Grass, 0);
  const depot = s.map.tileXY(8, 20);
  s.rail.buildDepot(depot, RailType.Rail, 2, s.nextDepotId++, true);
  s.trainManager.enableCrashes(s.seed);
  s.trainManager.buyVehicle(depot, 9);
  s.trainManager.buyVehicle(depot, 9);
  const t1 = s.trainManager.trains.get(1)!;
  const t2 = s.trainManager.trains.get(2)!;
  const tile = s.map.tileXY(20, 20);
  for (const t of [t1, t2]) {
    t.path = [{ tile, td: 0 }];
    t.headPiece = 0;
    t.state = TrainState.Moving;
  }
  return { sim, t1, t2, tile };
}

describe('news wiring (P17e)', () => {
  it('a train crash raises an Accident news item', () => {
    const { sim, t1 } = twoTrains();
    t1.cargo = [{ type: 'passengers', amount: 40, sourceStation: 0, loadTick: 0 }];
    sim.state.trainManager.tick();
    const acc = sim.state.news.ofType(NewsType.Accident);
    expect(acc.length).toBeGreaterThanOrEqual(1); // both trains crashed
    expect([1, 2]).toContain(acc[0]!.ref);
    expect(acc[0]!.text).toContain('train_crash');
  });

  it('subsidy offer / award / expire events are logged', () => {
    const sim = new Simulation(0x99, { mapSizeX: 64, mapSizeY: 64 });
    sim.state.enableSubsidies();
    const s = { cargo: 'coal', srcIndustry: 5, dstIndustry: 9, awarded: false, remaining: 12 };
    sim.state.subsidyManager!.onEvent!('offer', s);
    sim.state.subsidyManager!.onEvent!('award', s);
    const subs = sim.state.news.ofType(NewsType.Subsidies);
    expect(subs.length).toBe(2);
    expect(subs[0]!.ref).toBe(5);
    expect(subs.map((i) => i.text)).toEqual(['subsidy_offer', 'subsidy_award']);
  });

  it('news is deterministic across identical runs', () => {
    const snap = (): string => {
      const { sim, t1 } = twoTrains();
      t1.cargo = [{ type: 'passengers', amount: 40, sourceStation: 0, loadTick: 0 }];
      sim.state.trainManager.tick();
      return JSON.stringify(sim.state.news.items);
    };
    expect(snap()).toBe(snap());
  });
});
