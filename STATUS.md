# STATUS — v1.0.0 (2026-08-03)

**Feature-complete.** Roadmaps v3, v4, v5 and v6 are all executed. RUN Q
(Q0–Q10) drained the deferral tails those runs recorded, added the three
features previously excluded (full localization, scenario editor, multiplayer
completion), made audio audible, and closed the housekeeping debt.

## Gate, re-run at this commit

| Check | Result |
|---|---|
| `npm test` | **3577 passed**, 224 files |
| `npm run determinism` | 3 passed × 3 fresh processes (replay byte-identical) |
| `npm run typecheck` | clean |
| `npm run lint` | clean |
| `npm run build` | ✓ built |
| `npm run qa:screenshots` | 8/8 scenes OK |
| `npm run qa:drivers` | **24 drivers, 309/309 checks** |

## Counts

**147 registered sim commands** · save version 14 · **101 specs** in
`docs/spec/` · 3577 tests across 224 files · **293 string ids**, every
user-facing string in `src/ui` resolving through the table.

## What RUN Q closed

| Phase | Shipped |
|---|---|
| Q0 | STATUS rewrite, roadmap v5/v6 ledgers, test timeouts, CI `qa-drivers` |
| Q1 | NewGRF load boundary, road stops (feature 0x14), override managers, airport renumber (save v13), per-climate rosters, GRF string ids |
| Q2 | Per-tile animation counter + triggers, station register wiring |
| Q3 | GRF houses into town growth, industry behaviours, per-pair multipliers, per-tile layouts |
| Q4 | Shared-order identity across save (v14), refit bounds, `skipTo` remap, ship/aircraft breakdowns + service intervals |
| Q5 | OpenSFX effects (73 samples) and the OpenMSX jukebox catalogue |
| Q6 | Text input, rename dialogs, the console window, signal convert, detail tabs |
| Q7 | Full localization migration — 77 → 293 ids, structural test |
| Q8 | Scenario editor: houses, rivers, start year, scenario save + play-from |
| Q9 | Resync from snapshot, join-in-progress, lobby/chat models |
| Q10 | Gap-doc re-audit (`tools/gap-audit.mjs`), full QA, this release |

## Deferred at v1.0.0, and why

**Externally gated — unverifiable or unlicensed here.** WebGPU node materials,
SSAO/bloom/post-processing, planar reflections, the 512²/4096² map-size flip
(all need a real GPU; CI runs SwiftShader at ~2 fps). Licensed base-set GRF and
GLB model packs. GitHub Pages deploy — the repo is private and `deploy.yml`
stays ready.

**A General MIDI soundfont.** The OpenMSX tracks are notation; hearing them
needs a synth with an instrument bank, and the free banks run 30–140 MB against
OpenMSX's 140 KB. The `MusicSource` seam takes one without touching the jukebox.

**Scoped out by decision.** The New Towns essay's larger mechanics (spec 29).

**Genuinely open, small.** Road waypoints (`CmdBuildRoadWaypoint`), explicit
order-backup clearing, per-company settings; the lobby/chat/client-list
*windows* (Q9 shipped and tested their models); highscore, custom-currency and
textfile-viewer windows; depot drag-reorder; click-to-locate on an error popup;
upstream's two-pass `{G}` gender resolve and `{STRING.case}`, which need
language packs that do not exist yet. `docs/GAP_CODE.md` and
`docs/GAP_SCREENS.md` carry the full ledger, re-audited at this commit by
`node tools/gap-audit.mjs` rather than by claim.

## Provenance

Every ported subsystem cites upstream `file:line` in code comments and has a
`PROVENANCE.md` entry against **OpenTTD 15.3, commit `14ec60f2`**. 101 specs in
`docs/spec/` are canonical for their subsystems — work from the spec, not the
C++.
