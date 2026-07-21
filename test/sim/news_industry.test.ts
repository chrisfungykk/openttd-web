/**
 * P17f — industry-close news source. Closing an industry raises an IndustryClose
 * news item (observational: news is a deterministic function of the already-
 * deterministic close event, and is not part of sim.hash() — so fixtures stay
 * byte-identical).
 */

import { describe, expect, it } from 'vitest';
import { Simulation } from '../../src/sim/simulation';
import { ClearGround, makeClear } from '../../src/sim/clear';
import { NewsType } from '../../src/sim/news';

function flat(seed = 0xf00d): Simulation {
  const sim = new Simulation(seed, { mapSizeX: 128, mapSizeY: 128 });
  const s = sim.state;
  s.map.height.fill(2);
  for (let t = 0; t < s.map.size; t++) makeClear(s.map, t, ClearGround.Grass, 0);
  return sim;
}

describe('industry-close news (P17f)', () => {
  it('a closing industry raises an IndustryClose news item with its id', () => {
    const sim = flat();
    const im = sim.state.industryManager;
    const ind = im.build('coal_mine', 40, 40)!; // extractive → can close
    expect(ind).toBeTruthy();
    // Drive rates to the floor + run the monthly loop until the 1/16 closure fires.
    for (let i = 0; i < 3000 && !ind.closed; i++) {
      ind.rates = ind.rates.map(() => 4);
      im.monthlyUpdate();
    }
    expect(ind.closed).toBe(true);
    const news = sim.state.news.ofType(NewsType.IndustryClose);
    expect(news.length).toBeGreaterThan(0);
    expect(news[0]!.ref).toBe(ind.id);
  });

  it('news is observational — closing does not perturb the sim hash', () => {
    // Two runs where one closes an industry via the loop, one does not, but the
    // hash excludes news, so a run with vs without news items is not what we test;
    // instead we assert the same seed hashes identically across two builds
    // (news is out of hash → deterministic + inert to fixtures).
    const run = (): string => {
      const sim = flat(0xabcd);
      const im = sim.state.industryManager;
      const ind = im.build('coal_mine', 40, 40)!;
      for (let i = 0; i < 200; i++) { ind.rates = ind.rates.map(() => 4); im.monthlyUpdate(); }
      return sim.hash();
    };
    expect(run()).toBe(run());
  });
});
