# STATUS — 2026-08-03

**At `v0.85.0-q0`.** Roadmaps v3, v4 and v5 are fully executed — RUNs V, U, S,
P, D, H, N, K, J and Z all shipped, tagged and pushed. **Roadmap v6 (RUN Q)**
opens here: it drains the deferral tails those runs recorded, plus the three
features previously excluded and now un-excluded (multiplayer UI, full
localization, scenario editor), plus audio assets — targeting a
feature-complete `v1.0.0`.

## Gate, re-run at this commit

| Check | Result |
|---|---|
| `npm test` | **3261 passed**, 212 files |
| `npm run determinism` | 3 passed (replay byte-identical, 2 fresh processes) |
| `npm run typecheck` | clean |
| `npm run lint` | clean |
| `npm run build` | ✓ built |
| `npm run qa:screenshots` | 8/8 scenes OK |

One-off QA drivers live in `tools/qa-*.mjs` and run via `npm run qa:drivers`.

## Counts

143 registered sim commands · save version 12 · 92 specs in `docs/spec/` ·
3261 tests across 212 files · 242 commits.

## Fixed in this pass (Q0)

1. **`STATUS.md` was committed garbage.** Commit `aadd6e1` overwrote the good
   v0.79.1 file with an unresolved `<<<<<<< HEAD` marker wrapping a session
   recap. Rewritten to the gate-table shape, with numbers re-measured rather
   than copied.
2. **`docs/ROADMAP.md` stopped at v4.** Roadmap v5 (RUNs H/N/K/J/Z) existed
   only as PROGRESS entries. Added as a ledger, plus Roadmap v6 = RUN Q.
3. **Eight `test/sim` timeouts under load.** New `vitest.config.ts` sets
   `testTimeout`/`hookTimeout` to 30 s — measured against the slowest observed
   file (`script_sandbox_k8.test.ts`, 8.8 s) and the slowest single case
   (~4 s), so it is ~7× headroom rather than a guess.
4. **CI had no browser-tier job.** `qa:drivers` now runs on `ubuntu-latest`
   headless Chrome, `continue-on-error: true` — SwiftShader can't bless golden
   pixels, so it reports without gating.

## Open, in priority order

The RUN Q phase list (`Q1`–`Q10`) is the priority order. Summarised:

1. **NewGRF load-wiring** (Q1–Q3) — the parsers are general across nine
   features but nothing wires them into live gameplay for houses, industries,
   airports or objects; `grfDisabled` is set and never read; there is no
   per-tile animation counter; registers reach the resolver zero-filled.
2. **Sim orphans** (Q4) — shared-order identity across save/load, refit-order
   cargo bounds, ship/aircraft breakdown settings.
3. **Audio is silent** (Q5) — no `.cat` is fetched, so `AudioBus` has no
   catalogue and the jukebox has no soundfont.
4. **UI orphans** (Q6) — no rename dialogs, no console window, depot/orders/
   vehicle-detail gaps.
5. **Localization** (Q7) — framework exists, ~90% of call sites still hold raw
   literals.
6. **Scenario editor** (Q8) and **multiplayer UI + resync** (Q9).

## Deferred, and why

Unchanged standing exclusions: WebGPU node materials, SSAO/bloom/post-process,
planar reflections, the 512²/4096² map-size flip, licensed base-set GRF and GLB
model packs (all unverifiable on SwiftShader or owner-asset-gated); GitHub
Pages deploy (repo is private, `deploy.yml` stays ready); the New Towns essay's
larger mechanics (spec 29, not selected).
