/**
 * Worldgen perf harness — P1 gate: 1024² generation < 5 s.
 * Run: npx tsx test/perf/gen-bench.ts  (or via vite-node)
 */

import { GameMap } from '../../src/sim/map';
import { Randomizer } from '../../src/sim/random';
import { DEFAULT_TGP, TgpGenerator } from '../../src/sim/tgp';

for (const size of [256, 1024, 4096]) {
  const map = new GameMap(size, size);
  const rng = new Randomizer();
  rng.setSeed(0xdeadbeef);
  const gen = new TgpGenerator(map, { ...DEFAULT_TGP, seed: 0xdeadbeef }, rng);
  const t0 = performance.now();
  gen.generate();
  const ms = performance.now() - t0;
  console.log(`${size}x${size}: ${ms.toFixed(0)} ms`);
}
