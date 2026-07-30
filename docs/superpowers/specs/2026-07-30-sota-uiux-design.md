# SOTA UI/UX vision + roadmap v4 (2026-07-30)

## Context

Sim parity is deep: 946 tests, 84 commands, save v7, GAP_SCREENS v2 = 39 done / 26 partial / 37 missing / 8 out-of-scope of 110 upstream windows. Presentation lags badly: pix windows can't close/resize, no dropdown popups, no rich tooltips, no in-world labels, no vehicle motion cues, retro sprite mode is capped at 6000 `THREE.Sprite` billboards covering only trees+houses, terrain is untextured, the `InstancePool.setColorAt` livery hook is dead code, there's an unreachable dead HTML-window branch, and keyboard tools (1-5/T/G/B/X) bypass the tool FSM entirely.

Grilled 2026-07-30. Goal: full OpenTTD function coverage + SOTA UI/UX, benchmarked against openttd.org/screenshots, documented as a complete roadmap, then start implementing.

## Locked decisions

| # | Decision |
|---|---|
| 1 | **Both visual tiers polished**: retro OpenGFX-sprite iso mode (DEFAULT on landing) + styled-3D under iso lock. Modern toggle available both on the landing screen and in-game. |
| 2 | Scope: full UI parity + NewGRF local-file/params UI + GS host (goals/story/league/config + one built-in TS tutorial) + ALL remaining sim residuals (cargodist, aircraft FTA, bankruptcy/buyout, timetable-edit, `.sav` slice 2, generic objects, ship depots, convert-rail/road). |
| 3 | Excluded: multiplayer lobby/chat UI, audio/music UI, full Squirrel VM, accessibility pass. |
| 4 | UX: **modernize freely** — capability parity with upstream, not literal layout parity. Transit-console theme throughout (`src/ui/theme.ts`). |
| 5 | SOTA planks: command palette + remappable hotkeys, touch + responsive input, onboarding/rich tooltips/UX niceties. |
| 6 | Priority order: visual identity first → windows/UX → sim completion → NewGRF → GS/tutorial. |
| 7 | Spec depth: execution-ready phase cards for ALL phases go into `ROADMAP.md` now. Full `docs/spec/NN` docs are written just-in-time per phase — pre-written only for this session's first phase (V1a → `docs/spec/39-retro-renderer.md`). |
| 8 | QA method: 5-8 curated benchmark scenes mirroring iconic openttd.org gallery shots; `gstack /browse` headless screenshot QA every phase. |
| 9 | This session: docs (this file + ROADMAP/DESIGN_SPEC/GAP_SCREENS/GAP_CODE/README) + implement RUN V phase **V1a**, then the normal phase-protocol STOP gate. |

## Dual-tier visual identity

Two presentation tiers, both first-class, switchable at any time (landing screen + in-game toggle):

1. **Retro tier** (DEFAULT): classic OpenGFX 2D pixel-art sprites as camera-facing billboards in the 3D world, DOS palette, company-colour (2CC) remap, nearest-filtering. This is the tier that reads as "OpenTTD" against the openttd.org screenshot gallery.
2. **Modern/3D tier**: the existing low-poly PBR Three.js models, textured terrain, lighting/shadow passes (G0-G3 track).

Both tiers share the same iso-locked orbit camera (`src/render/camera.ts`), the same sim, and the same window/UI layer — only the world-geometry renderer swaps.

## UX philosophy

**Modernize freely.** Upstream's 1995-era win32-widget layout is not sacred; the sim's behavior and capability set is. Concretely:

- Window system 2.0 (close/resize/pin/drag, dropdown popups, rich tooltips) replaces upstream's fixed-chrome `NWidget` behavior, while every *feature* (every `WID_*` the widget-enum audit found) still gets a home.
- A command palette (Ctrl+K) and a real hotkey registry are additions upstream doesn't have — SOTA planks, not parity requirements.
- Touch/responsive input is additive; upstream has none.
- Transit-console dark theme (`theme.ts`) stays the single design language across both visual tiers and all windows — no per-window bespoke styling.

## SOTA planks (RUN U + tail of RUN V)

- **Command palette**: Ctrl+K, fuzzy-searches every command/window/tool, wired to the same dispatch the toolbar/hotkeys use.
- **Hotkey registry**: wires the already-present but unwired `menubar_model.hotkeyFor`, supports F-key upstream parity, remappable + persisted (localStorage), and retires the keyboard-tool bypass (1-5/T/G/B/X) into the real tool FSM so keyboard and mouse tool-entry are the same code path.
- **Touch + responsive**: pointer events on the pix canvas and camera (pinch-zoom, drag-build), menubar overflow, tablet-width layout.
- **Onboarding**: empty states + contextual rich tooltips; closes with the RUN P built-in tutorial script.

## QA benchmark method

- 5-8 saved game scenes chosen to mirror iconic openttd.org/screenshots compositions (mixed rail junction, town + industry cluster, coastal dock + canal, mountain pass, night/season variant if graphics passes support it).
- Each RUN V phase gate includes a `gstack /browse` headless screenshot pass against the relevant benchmark scene(s), saved to a benchmark folder for before/after comparison.
- Screenshot QA is in addition to, not instead of, `typecheck · lint · test · determinism · build`.

## Roadmap structure

Four RUNs, ~24 phases — full phase-card table lives in `docs/ROADMAP.md` under "Roadmap v4". Summary:

- **RUN V** (visual identity): retro atlas/instancing core, full retro sprite coverage (track/vehicles/industries), in-world labels, effects/motion, terrain/climate polish, transparency toolbar + benchmark harness.
- **RUN U** (window/UX SOTA): window system 2.0, command palette + hotkeys, build pickers, vehicle windows, settings tree, extra viewports/graphs, news presentation + onboarding, touch/responsive.
- **RUN S** (sim completion): cargodist, linkgraph UI, aircraft FTA wiring, bankruptcy/buyout, timetable editing, small orphan commands.
- **RUN P** (pillars): NewGRF management UI + sprite pipeline, GS host wiring, built-in tutorial.

Endstate: gallery-comparable retro screenshots, SOTA modern UX, GAP_SCREENS "missing" column reduced to MP/audio/OSK-only, GAP_CODE backlog empty.

## This session's execution

Docs (this file, `ROADMAP.md` v4 prepend, `DESIGN_SPEC.md` rewrite, `GAP_SCREENS.md`/`GAP_CODE.md` cross-ref appends, `README.md` refresh, `docs/spec/39-retro-renderer.md`) then implement phase **V1a** (retro renderer core: sprite atlas + instanced quads, DOS-palette exact, company-colour remap, iso-camera + retro default on landing, landing mode toggle). Gate: typecheck/lint/test/determinism/build + `/browse` QA, PROGRESS entry, commit + push + tag `v0.42.0-v1a`, STOP for review.
