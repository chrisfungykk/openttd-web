# STATUS — 2026-08-02

**At `v0.79.0-d12`.** RUN V, RUN U (U1-U8), RUN S (S1-S6), RUN P (P1-P4) and
RUN D (D1-D12) are all shipped, tagged and pushed. The Roadmap v4 phase list is
complete, and so is RUN D — the run that worked through the deferrals those
phases recorded.

## Gate, re-run at this commit

| Check | Result |
|---|---|
| `npm test` | **2326 passed**, 181 files |
| `npm run determinism` | 3 passed (replay byte-identical) |
| `npm run typecheck` | clean |
| `npm run lint` | clean |
| `npm run build` | ✓ built |
| `npm run qa:screenshots` | 8/8 scenes OK |

One-off QA drivers (`tools/qa-*.mjs`, deliberately outside `package.json`):
d1 13/13 · d2 12/12 · d3 14/14 · d4 11/11 · d8 14/14.

## Counts

124 registered sim commands · save version 11 · 76 specs in `docs/spec/` ·
2326 tests.

## Fixed in this verification pass

Two container-v1 sprite-walk defects in `src/sim/newgrf.ts`, both found by
re-reading `spritecache.cpp` rather than the spec:

1. `readRecords` substituted `width * height` when an uncompressed sprite's
   payload was zero. Upstream passes `num - 8` unconditionally
   (`spritecache.cpp:652`) and `SkipSpriteData`'s loop is `while (num > 0)`, so
   a zero payload consumes nothing — the substitution walked into the *next*
   record and desynchronised every sprite id after it, and it disagreed with
   `readV1Sprites`, which reads the same positions.
2. `skipRleData` let an over-long back-reference drive its signed `left`
   negative and exit quietly with a short extent. Upstream's `num` is unsigned,
   so the same input wraps and reads to EOF — a failure. Ours now returns -1.

Both are covered by new oracles in `test/sim/container_v1_d10.test.ts`; the old
code passed neither.

## Docs re-checked against the tree

`docs/GAP_CODE.md`, `docs/GAP_SCREENS.md` and `docs/ROADMAP.md` carried rows
that RUN S/P/D had closed (cargodist "absent", company face/livery/league
"missing", aircraft FTA "deferred", the 66-command tally). All re-verified by
grep against `src/` and updated, with the still-open items listed explicitly
rather than left implied.

## Open, in priority order

1. **NewGRF features beyond vehicles and stations** — houses, industries,
   objects, canals, airports. The Action 0/1/2/3 machinery is general after
   D7-D12; each feature needs its own property table and variable scope.
2. **Untrusted-script sandbox** (P3's deferral).
3. **Register values for advanced station layouts** — D11's walk is right and
   D12 runs it; the values need the action-1-2-3 chain that supplies them.
4. Small command orphans: company shares, `CmdConvertRoad`, the rename family,
   `CmdRemoveRoadStop`, `CmdOpenCloseAirport`, `CmdMoveRailVehicle`,
   `CmdForceTrainProceed`.
5. Localization framework.
6. `.sav` OTTX/lzma + placing imported vehicles/orders.

**Externally gated** (not work we can finish): WebGPU node-materials and the
512²/4096² real-GPU perf pass (owner GPU), real base-set `.grf` + soundfont
assets (licensed), GitHub Pages deploy (repo must be public).
