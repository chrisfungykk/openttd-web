/**
 * 512² sim soak (R1 512-re-enable gate, part 1 — the automated, headless half).
 *
 * Generates a full 512² world and runs 5 game-years of ticks, reporting average
 * and p95 ms/tick. This measures the deterministic sim cost only (no rendering —
 * the render/GPU half of the 512 gate needs a real GPU and is checked on-device,
 * since headless SwiftShader runs at ~2 fps). Reported, not CI-asserted.
 *
 * Run: npx tsx test/perf/sim-soak-512.ts
 */

import { Simulation, DAY_TICKS } from '../../src/sim';

const SIZE = 512;
const YEARS = 5;
const DAYS = YEARS * 365;

const sim = new Simulation(0xc0ffee, { mapSizeX: SIZE, mapSizeY: SIZE, landscape: 'temperate' });

const g0 = performance.now();
sim.generateWorld();
sim.state.townManager.generateTowns(Math.max(2, SIZE >> 6));
sim.state.industryManager.generate(Math.max(4, SIZE >> 5));
const genMs = performance.now() - g0;

const dayMs: number[] = [];
let worstTick = 0;
const t0 = performance.now();
for (let d = 0; d < DAYS; d++) {
  const d0 = performance.now();
  for (let i = 0; i < DAY_TICKS; i++) {
    const s0 = performance.now();
    sim.tick();
    const s = performance.now() - s0;
    if (s > worstTick) worstTick = s;
  }
  dayMs.push(performance.now() - d0);
}
const totalMs = performance.now() - t0;
const totalTicks = DAYS * DAY_TICKS;

dayMs.sort((a, b) => a - b);
const p95Day = dayMs[Math.floor(dayMs.length * 0.95)]!;

console.log(`512² sim soak — ${YEARS} game-years (${totalTicks.toLocaleString()} ticks)`);
console.log(`  worldgen:      ${genMs.toFixed(0)} ms`);
console.log(`  avg ms/tick:   ${(totalMs / totalTicks).toFixed(4)}`);
console.log(`  avg ms/day:    ${(totalMs / DAYS).toFixed(2)}`);
console.log(`  p95 ms/day:    ${p95Day.toFixed(2)}`);
console.log(`  worst 1 tick:  ${worstTick.toFixed(2)} ms`);
console.log(`  total:         ${(totalMs / 1000).toFixed(1)} s`);
