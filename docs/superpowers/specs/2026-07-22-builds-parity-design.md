# Builds-Parity Run — Design

**Date:** 2026-07-22 · **Repo:** v0.30.2-p13d, 441 tests green
**Source roadmap:** `~/.claude/plans/based-on-the-status-md-modular-pony.md` (grilled, locked decisions)
**Run mode:** multi-phase single run, non-stop; full gate at MAJOR release boundaries only; scope = push U → B → W → T as far as gates allow.

## Problem

Construction is the weakest subsystem. Every build command is single-tile; building is keyboard-only (hover-tile + T/G/B/X/1-4); no mouse building, no build toolbars, no drag, no ghost preview, no cost/error feedback, demolish limited to grass/trees, and ~15 upstream windows are missing. Builds-parity replaces timetables as the active multi-phase run.

## Grounding facts (from architecture exploration)

- **Sim side is ready.** All build commands already exist and dispatch via `sim.commands.submit({ tick, type, payload })` (`src/sim/command.ts:42`). Every builder takes a trailing `execute: boolean`; `execute=false` returns `{ ok, cost, error? }` **without mutating state** — a true dry-run. This is the cost/validity-preview hook. It is *not* on the command-queue layer, so previews call the builder directly on live state; only commits go through `submit`.
- **UI side is greenfield.** `src/ui/toolbar.ts` has zero build buttons. No active-tool / place-mode state machine exists anywhere. There is **no mousedown/click→build handler** — building is keyboard-only, single-tile.
- **Highlight today** = single white `LineLoop` wireframe (`src/render/picking.ts`), one tile, no green/red, no drag-rect.
- **Determinism**: build toolbars are pure UI → add no hashed state → no guard needed. New *sim* mechanics (B/W/T) follow the proven opt-in / naturally-inert + guarded-hash pattern to keep the snapshot byte-identical.
- **QA**: `tools/smoke.mjs` (headless-Chrome CDP) is a boot/JS-error gate; `window.sim`, `window.renderer` are exposed for synthetic-input assertions.
- **Existing 2D-canvas precedent**: the minimap (`toolbar.ts` `renderMinimap`) already paints per-tile pixels via `createImageData`/`putImageData` — the closest analog to the pixel widget engine.

## Locked decisions (from the grilled plan — not re-litigated)

Builds first (timetables → backlog) · full OpenTTD UX (tool-FSM, click+drag, ghost, cost/error, Esc/right-click cancel) · faithful sim-side drag commands · full faithful demolish · stops+join+waypoints+buoys+airport-FSM in scope · road/tram bridges+tunnels, one-way roads, land purchase+signs (rivers/aqueducts deferred) · full window-parity roadmap · **faithful NWidget pixel widget engine (canvas-rendered)**, NOT an html-structure port · **coexist** with existing 6 HTML windows + landing + toolbar · UI-first ordering (engine+toolbars driving existing single-tile commands → mouse-playable immediately; sim depth after, each wiring its button live) · town builds as tail phases.

## Architecture

### 1. Pixel widget engine — `src/ui/pix/` (split for testability)

New canvas overlay: own `<canvas>` above three.js, below the HTML overlay. Ports upstream widget layout semantics (`ref/openttd/src/widget.cpp`, `widget_type.h`, `window.cpp`). Presentation-only; lint rule extends the sim boundary to forbid `src/sim` internal imports from `src/ui/pix` (read state + `commands.submit` only).

**Testability split — the key refinement over the raw plan:** separate pure integer logic (unit-tested) from browser-tier drawing (smoke-tested).

| Module | Kind | Verification |
|---|---|---|
| `pix/layout.ts` | **pure, integer** — NWidgetPart tree → resolved rects (container/leaf fill+resize algorithm) | vitest oracles vs upstream layout math |
| `pix/widget.ts` | widget types (panel/button/label/dropdown/scrollbar/matrix) + NWidgetPart builders | via layout + window tests |
| `pix/window.ts` | window base: stacking, drag, click-routing (hit-test over pure rects) | vitest (hit-test) + smoke |
| `pix/draw.ts` | bevel/palette/sprite drawing to 2D canvas | CDP smoke only |
| `pix/canvas.ts` | `<canvas>` overlay + event capture/dispatch | CDP smoke only |

Draw style: procedural classic bevels + palette first; OpenGFX interface sprites where cheap. Demo window proves parity (spec `docs/spec/30-widgets.md`).

### 2. Tool-state machine — `src/app/tools/` (geometry split out)

| Module | Kind | Verification |
|---|---|---|
| `tools/place.ts` | **pure, integer** — `ViewportPlaceMethod` (point / line-drag / rect-drag) → set of covered tiles (upstream drag-tile enumeration) | vitest oracles |
| `tools/tool.ts` | active-tool enum + FSM (idle→placing→drag→commit/cancel), Esc/right-click cancel | smoke |
| `tools/ghost.ts` | multi-tile colored ghost (green `--go`, red `--red`), cost/validity from builder `execute=false` | smoke |

Wires into `main.ts` pick state (`picked`/`pendingPick`) + a **new mousedown/click→commit handler**. Cost preview + error window reuse the `execute=false` dry-run; red error window renders on the pixel engine. Spec `docs/spec/31-build-tools.md`.

### 3. Build toolbars (on the pixel engine, driving existing commands)

Rail (autorail + 4 pieces, depot orientation, signal selector 6 types+oneway, station picker platforms×length, bridge/tunnel) · Road/tram (pieces+depot+bay stop) · Landscape (terraform up/down/level + tree window + dynamite) · Water (canal/lock/dock/buoy placeholder) · Air (airport picker). Each button dispatches an existing single-tile command until the matching B-phase deepens it.

### 4. Sim depth (Track B) + windows (Track W) + town builds (Track T)

Each new sim mechanic ships with its toolbar button wired live and follows opt-in / naturally-inert + guarded-hash. Phase list and provenance per the source roadmap; per-phase specs written at implementation time (`docs/spec/NN-*.md`, upstream `file:line` cites).

## Coexistence

Existing 6 HTML `WindowManager` windows + landing + HTML toolbar are untouched. Build toolbars + new windows render on the pixel engine. HTML overlay uses `pointer-events` islands already; the pixel canvas sits below it and above three.js — event layers stack cleanly.

## Testing strategy

- **Pure modules → vitest oracles**: `layout.ts`, `place.ts`, every B/W/T builder (cost + tile-state fixtures from upstream-derived values).
- **Determinism**: `npm run determinism` snapshot stays byte-identical (opt-in/inert guards; drag command = one replay-log entry).
- **Browser-tier** (`draw`/`canvas`/DOM wiring): upgrade `tools/smoke.mjs` into an interaction harness — synthetic toolbar click → synthetic mouse place → assert `window.sim.state` tile changed + zero JS errors.
- **MAJOR-boundary gate**: `typecheck && lint && test && determinism && build` + CDP interaction pass → PROGRESS.md → commit + tag (`v0.31.x-*`) + push.

## Phase ordering

Doc-restructure (first commit) → **Track U** U2a (widget engine) → U2b (tool-FSM + main toolbar) → U2c (rail toolbar) → U2d (road/landscape/water/air toolbars) → **checkpoint: game fully mouse-buildable** → **Track B** B1 drag-build → B2 generic demolish → B3 drive-through+oneway → B4 join/waypoints/buoys → B5 road bridges/tunnels → B6 land purchase+signs → B7 airports+FSM → **Track W** W1–W6 windows → **Track T** T5–T7 town builds. Stop honestly at the first broken gate or genuine budget exhaustion.

## Out of scope

Rivers/aqueducts, RV/ship/aircraft timetables, localization framework, real `.grf`/MIDI assets, WebGPU node-material migration, Pages deploy (owner/asset-gated).
