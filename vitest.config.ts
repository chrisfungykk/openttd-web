import { defineConfig } from 'vitest/config';

// Vitest's default `testTimeout` is 5000 ms. Eight sim tests sit close enough
// to that ceiling that they fail intermittently when the suite runs under load
// (CI runners, or a local run competing with a dev server) — the H1 note
// recorded them as pre-existing flakes rather than regressions.
//
// The headroom below is measured, not guessed. At v0.84.0 the slowest *file*
// wall-clocks are:
//
//   test/sim/script_sandbox_k8.test.ts   8836 ms   (whole file, ~30 cases)
//   test/sim/random.test.ts              4994 ms
//   test/sim/save_subsystems.test.ts     3779 ms
//   test/sim/climate.test.ts             3412 ms
//
// The worst *single* case inside those is a QuickJS sandbox spin-up plus a
// bounded-fuel run, and a 4096²-scale RNG sweep — both a little over 4 s on a
// quiet machine. 30 s is ~7× the observed worst case, which absorbs a loaded
// runner without turning a genuine hang into a 30 s stall for every future
// test. `hookTimeout` matches: the same files build worlds in `beforeAll`.
export default defineConfig({
  test: {
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
