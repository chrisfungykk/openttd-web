/**
 * Vanilla-towns completeness (T1) — city distinction, growth-speed setting, and
 * house modernization. All opt-in behind `enableVanillaTowns`; the flag-off path
 * must stay byte-identical (the pinned determinism snapshot enforces that
 * globally — here we check the flag-on path is itself deterministic + correct).
 */

import { describe, expect, it } from 'vitest';
import { Simulation } from '../../src/sim';
import { TileType } from '../../src/sim/map';

function newWorld(seed: number, opts: { vanilla?: boolean; growthSpeed?: number; towns?: number } = {}): Simulation {
  const sim = new Simulation(seed, { mapSizeX: 128, mapSizeY: 128 });
  sim.generateWorld();
  if (opts.vanilla) sim.state.enableVanillaTowns(opts.growthSpeed ?? 2);
  sim.state.townManager.generateTowns(opts.towns ?? 12);
  return sim;
}

function run(sim: Simulation, ticks: number): void {
  for (let i = 0; i < ticks; i++) sim.tick();
}

describe('vanilla towns (T1)', () => {
  it('flag off: no cities, no rebuild countdown', () => {
    const sim = newWorld(0xa11ce);
    const towns = [...sim.state.townManager.towns.values()];
    expect(towns.length).toBeGreaterThan(0);
    expect(towns.every((t) => !t.isCity)).toBe(true);
    expect(towns.every((t) => t.timeUntilRebuild === 0)).toBe(true);
  });

  it('same seed + flag on twice → identical hash (deterministic)', () => {
    const a = newWorld(0xbeef, { vanilla: true });
    const b = newWorld(0xbeef, { vanilla: true });
    run(a, 4000);
    run(b, 4000);
    expect(a.hash()).toBe(b.hash());
  });

  it('produces a reproducible mix of cities and normal towns', () => {
    const a = newWorld(0xc0ffee, { vanilla: true, towns: 16 });
    const b = newWorld(0xc0ffee, { vanilla: true, towns: 16 });
    const citiesA = [...a.state.townManager.towns.values()].filter((t) => t.isCity).length;
    const citiesB = [...b.state.townManager.towns.values()].filter((t) => t.isCity).length;
    const total = a.state.townManager.towns.size;
    expect(citiesA).toBe(citiesB); // reproducible
    expect(citiesA).toBeGreaterThan(0); // ~1 in 4 → at least one among 16
    expect(citiesA).toBeLessThan(total); // and not all
  });

  it('growth-speed is monotonic: a faster setting yields a smaller (faster) growth rate', () => {
    const slow = newWorld(0xd00d, { vanilla: true, growthSpeed: 1 });
    const fast = newWorld(0xd00d, { vanilla: true, growthSpeed: 4 });
    // Same seed + placement (growthSpeed only changes the growth-rate shift), so
    // the matching town grows strictly faster at the higher setting.
    const s0 = [...slow.state.townManager.towns.values()][0]!;
    const f0 = [...fast.state.townManager.towns.values()][0]!;
    expect(f0.xy).toBe(s0.xy); // identical placement
    expect(f0.growthRate).toBeLessThan(s0.growthRate);
  });

  it('house modernization keeps the numHouses bookkeeping consistent', () => {
    const sim = newWorld(0xf00d, { vanilla: true });
    run(sim, 20000); // long enough for several rebuild countdowns to fire
    const map = sim.state.map;
    let houseTiles = 0;
    for (let t = 0; t < map.size; t++) if (map.getTileType(t) === TileType.House) houseTiles++;
    const sumNumHouses = [...sim.state.townManager.towns.values()].reduce((a, t) => a + t.numHouses, 0);
    // R3 (spec 102 §2.2): a multi-tile house is *one* house on up to four
    // tiles, so tiles ≥ houses. This was an equality only because multi-tile
    // placement was gated off and nothing but 1x1s could be built. The
    // bookkeeping claim the test is really making — that modernization never
    // leaks or double-counts — is that the two stay in a fixed relationship,
    // and the upper bound is four tiles per house.
    expect(houseTiles).toBeGreaterThanOrEqual(sumNumHouses);
    expect(houseTiles).toBeLessThanOrEqual(sumNumHouses * 4);
  });

  it('save round-trips flag-on and continues hash-identical', async () => {
    const { saveGame, loadGame } = await import('../../src/sim/save');
    const sim = newWorld(0x5eed, { vanilla: true, growthSpeed: 3 });
    run(sim, 3000);
    const saved = saveGame(sim);
    const loaded = loadGame(saved);
    expect(loaded.state.townManager.vanillaTownsEnabled).toBe(true);
    expect(loaded.state.townManager.growthSpeed).toBe(3);
    expect(loaded.hash()).toBe(sim.hash());
    run(sim, 3000);
    run(loaded, 3000);
    expect(loaded.hash()).toBe(sim.hash()); // continued run stays identical
  }, 30_000); // 9000 vanilla-growth ticks: generous timeout so full-suite thrash on a slow box can't flake it

  it('a flag-off save loads with the vanilla-towns flag off', async () => {
    const { saveGame, loadGame } = await import('../../src/sim/save');
    const sim = newWorld(0x0ff);
    run(sim, 500);
    const loaded = loadGame(saveGame(sim));
    expect(loaded.state.townManager.vanillaTownsEnabled).toBe(false);
    expect(loaded.hash()).toBe(sim.hash());
  });
});
