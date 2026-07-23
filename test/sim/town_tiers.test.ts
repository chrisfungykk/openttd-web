/**
 * New Towns (T2) — NON-UPSTREAM fan-design tier + service-growth layer. Opt-in,
 * zero RNG (counters only). Flag-off must stay byte-identical; flag-on must be
 * deterministic and actually speed up well-served towns.
 */

import { describe, expect, it } from 'vitest';
import { townTier, TownTier, tierName, serviceGrowthBonus, applyServiceBonus } from '../../src/sim/town_tiers';
import { Simulation } from '../../src/sim';

describe('town tiers (pure)', () => {
  it('maps population to tier at the essay boundaries', () => {
    expect(townTier(0)).toBe(TownTier.Settlement);
    expect(townTier(249)).toBe(TownTier.Settlement);
    expect(townTier(250)).toBe(TownTier.Village);
    expect(townTier(749)).toBe(TownTier.Village);
    expect(townTier(750)).toBe(TownTier.Town);
    expect(townTier(1499)).toBe(TownTier.Town);
    expect(townTier(1500)).toBe(TownTier.City);
    expect(townTier(4999)).toBe(TownTier.City);
    expect(townTier(5000)).toBe(TownTier.Metropolis);
    expect(tierName(300)).toBe('Village');
  });

  it('service bonus is monotonic non-increasing (more service → faster growth)', () => {
    const samples = [0, 5, 30, 100, 500];
    expect(samples.map(serviceGrowthBonus)).toEqual([100, 90, 75, 60, 50]);
    let prev = 101;
    for (const s of samples) {
      const b = serviceGrowthBonus(s);
      expect(b).toBeLessThanOrEqual(prev);
      prev = b;
    }
  });

  it('applyServiceBonus scales a growth-rate counter down', () => {
    expect(applyServiceBonus(1000, 0)).toBe(1000);
    expect(applyServiceBonus(1000, 500)).toBe(500);
  });
});

describe('new towns (integration)', () => {
  const mk = (seed: number, newTowns: boolean): Simulation => {
    const sim = new Simulation(seed, { mapSizeX: 128, mapSizeY: 128 });
    sim.generateWorld();
    sim.state.enableVanillaTowns();
    if (newTowns) sim.state.enableNewTowns();
    sim.state.townManager.generateTowns(8);
    return sim;
  };
  const run = (sim: Simulation, n: number): void => { for (let i = 0; i < n; i++) sim.tick(); };

  it('flag off: service counters stay zero', () => {
    const sim = mk(0x1234, false);
    run(sim, 3000);
    const towns = [...sim.state.townManager.towns.values()];
    expect(towns.every((t) => t.cargoServedThisMonth === 0 && t.cargoServedLastMonth === 0)).toBe(true);
  });

  it('same seed + flag on twice → identical hash (deterministic, zero RNG)', () => {
    const a = mk(0x1234, true);
    const b = mk(0x1234, true);
    run(a, 4000);
    run(b, 4000);
    expect(a.hash()).toBe(b.hash());
  });

  it('well-served towns grow more with New Towns on (and only then)', () => {
    const off = mk(0x99, false);
    const on = mk(0x99, true);
    const serve = (sim: Simulation): void => {
      for (const t of sim.state.townManager.towns.values()) t.cargoServedThisMonth = 500;
    };
    serve(on);
    for (let i = 0; i < 24000; i++) {
      off.tick();
      on.tick();
      if (i % 200 === 0) serve(on); // keep the monthly tally topped up
    }
    const pop = (s: Simulation): number => [...s.state.townManager.towns.values()].reduce((a, t) => a + t.population, 0);
    expect(pop(on)).toBeGreaterThan(pop(off));
  });

  it('save round-trips flag-on and continues hash-identical', async () => {
    const { saveGame, loadGame } = await import('../../src/sim/save');
    const sim = mk(0x77, true);
    run(sim, 3000);
    const loaded = loadGame(saveGame(sim));
    expect(loaded.state.townManager.newTownsEnabled).toBe(true);
    expect(loaded.hash()).toBe(sim.hash());
    run(sim, 2000);
    run(loaded, 2000);
    expect(loaded.hash()).toBe(sim.hash());
    // 3000+2000+2000 ticks + two hashes exceed the 5s default under full-suite
    // thrash on a loaded box (isolated ≈0.8s); raise the cap to de-flake the gate.
  }, 30000);
});
