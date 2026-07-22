# Builds-Parity — Track U (mouse-buildable) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task (inline, main agent — the run mandates "major implementation in main agent"). Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the game fully mouse-buildable — a faithful NWidget pixel widget engine, a viewport tool-state machine with ghost preview + cost/error feedback, and rail/road/landscape/water/air build toolbars driving the existing single-tile commands.

**Architecture:** New canvas overlay `src/ui/pix/` renders upstream widget layout (pure `layout.ts` unit-tested; browser-tier `draw.ts`/`canvas.ts`). New `src/app/tools/` holds the tool FSM with pure tile-geometry (`place.ts`) split out for unit tests; ghost + cost preview reuse the sim's `execute=false` builder dry-run. Toolbars submit existing commands via `sim.commands.submit`. Coexists with the current HTML toolbar/windows.

**Tech Stack:** TypeScript 5.8 strict, Vite 7, vitest 3, eslint 9 flat config, Three.js (`three/webgpu`), 2D Canvas API. Upstream `ref/openttd` @ `14ec60f2` (pinned 15.3).

## Global Constraints

- Determinism: `src/sim` untouched by Track U (pure UI). No new hashed state → determinism snapshot MUST stay byte-identical. Verify with `npm run determinism`.
- Provenance: all ported layout/widget semantics come from `ref/openttd` (`widget.cpp`, `widget_type.h`, `window.cpp`), cited `file:line` in spec `docs/spec/30-widgets.md` and code comments. Never port from memory (rule #2).
- Boundary: `src/ui/pix/` is presentation-only — may read sim state + call `sim.commands.submit`, may NOT import `src/sim` internals. Lint-enforced.
- Number discipline: uint32 via `>>>0`/`Math.imul`; integer-only layout math.
- Method per phase: locate (cavecrew-investigator on `ref/`) → spec w/ file:line → implement (main agent) → vitest oracles (pure) + CDP smoke (browser) → gate → PROGRESS.md → commit + tag + push.
- Commands: `npm test` · `npm run determinism` · `npm run typecheck` · `npm run lint` · `npm run build` · CDP smoke `node tools/smoke.mjs`.
- Coexistence: existing `src/ui/toolbar.ts`, `src/ui/windows.ts`, `src/ui/landing.ts` stay. New UI on the pixel engine.

---

## Phase U2a — Pixel widget engine core

**Deliverable:** a demo window rendered on the new canvas engine (panel + buttons + label + scrollbar) that opens, drags, and routes clicks, with the layout algorithm unit-tested against upstream fixtures.

### Task U2a.1: Locate upstream widget layout + write spec 30-widgets.md

**Files:**
- Create: `docs/spec/30-widgets.md`
- Modify: `PROVENANCE.md` (add widget-engine entry)

**Interfaces:**
- Produces: canonical layout algorithm + constants used by all later U2a tasks (fill/resize/min-size rules, `WidgetType` set, bevel palette indices, `WWT_*` → our widget enum mapping).

- [ ] **Step 1:** Dispatch `caveman:cavecrew-investigator` to locate in `ref/openttd/src/`: the NWidget layout algorithm (`widget.cpp` — `NWidgetBase::AssignSizePosition`, `NWidgetContainer`/`NWidgetHorizontal`/`NWidgetVertical` `SetupSmallestSize`/`AssignSizePosition`, fill/resize step math), widget types + flags (`widget_type.h` — `WidgetType` enum, `NWidgetPart`, `NWID_*`, `WWT_*`), bevel/frame drawing (`widget.cpp` `DrawFrameRect`/`DrawInset`, colour shade indices), and click hit-testing/window base (`window.cpp` — `Window::FindWidgetFromPt`, nested widget tree). Return `file:line` table.
- [ ] **Step 2:** Write `docs/spec/30-widgets.md`: NWidgetPart tree grammar, the smallest-size + assign-size-position algorithm (min/fill/resize per axis), widget-type enum we support (panel, inset/frame, text button, image button, label, dropdown, scrollbar, matrix), bevel draw rules (light/dark shade offsets), hit-test rule. Every rule cites upstream `file:line`. This spec is canonical thereafter.
- [ ] **Step 3:** Add PROVENANCE.md entry: subsystem "Pixel widget engine (U2a)", upstream files, pinned commit `14ec60f2`.
- [ ] **Step 4: Commit.**
```bash
git add docs/spec/30-widgets.md PROVENANCE.md
git commit -m "spec: 30-widgets — NWidget layout + draw semantics (U2a)"
```

### Task U2a.2: Pure layout module `pix/layout.ts` + oracle tests

**Files:**
- Create: `src/ui/pix/types.ts` (widget enums + NWidgetPart types)
- Create: `src/ui/pix/layout.ts` (pure layout algorithm)
- Test: `test/ui/pix/layout.test.ts`

**Interfaces:**
- Produces:
  - `type WidgetType = 'panel'|'inset'|'textbtn'|'imgbtn'|'label'|'dropdown'|'scrollbar'|'matrix'|'hcontainer'|'vcontainer'|'spacer'` (`types.ts`)
  - `interface NWidgetPart { type: WidgetType; id?: number; minWidth?: number; minHeight?: number; fill?: {x:0|1;y:0|1}; resize?: {x:0|1;y:0|1}; pad?: [number,number,number,number]; children?: NWidgetPart[]; text?: string }`
  - `interface ResolvedWidget { id?: number; type: WidgetType; x: number; y: number; w: number; h: number; text?: string }`
  - `function computeSmallestSize(root: NWidgetPart): {w:number;h:number}` — pure
  - `function assignLayout(root: NWidgetPart, x:number, y:number, w:number, h:number): ResolvedWidget[]` — pure; flattens tree to positioned leaves per upstream fill/resize distribution.

- [ ] **Step 1: Write failing tests** (`test/ui/pix/layout.test.ts`) encoding upstream-derived expected geometry:
```typescript
import { describe, it, expect } from 'vitest';
import { computeSmallestSize, assignLayout } from '../../../src/ui/pix/layout';
import type { NWidgetPart } from '../../../src/ui/pix/types';

const vbox: NWidgetPart = {
  type: 'vcontainer',
  children: [
    { type: 'label', minWidth: 100, minHeight: 14, text: 'Title' },
    { type: 'textbtn', id: 1, minWidth: 60, minHeight: 12, fill: { x: 1, y: 0 } },
  ],
};

describe('layout smallest size', () => {
  it('vertical container stacks heights, max width', () => {
    expect(computeSmallestSize(vbox)).toEqual({ w: 100, h: 26 });
  });
});

describe('layout assign', () => {
  it('fill:x=1 button widens to container width; y stacks', () => {
    const r = assignLayout(vbox, 0, 0, 120, 26);
    const btn = r.find((w) => w.id === 1)!;
    expect(btn).toMatchObject({ x: 0, y: 14, w: 120, h: 12 });
  });
  it('non-fill leaf keeps its min width', () => {
    const r = assignLayout(vbox, 0, 0, 120, 26);
    const label = r.find((w) => w.type === 'label')!;
    expect(label.w).toBe(100);
  });
});
```
- [ ] **Step 2: Run to verify fail:** `npm test -- test/ui/pix/layout.test.ts` → FAIL (module not found).
- [ ] **Step 3: Implement** `src/ui/pix/types.ts` then `src/ui/pix/layout.ts` per `docs/spec/30-widgets.md`: `computeSmallestSize` recurses children (h-container sums widths / max heights; v-container sums heights / max widths; leaf = its min), `assignLayout` distributes slack to `fill` children and positions leaves, integer-only. Cite spec sections in comments.
- [ ] **Step 4: Run to verify pass:** `npm test -- test/ui/pix/layout.test.ts` → PASS.
- [ ] **Step 5: Commit.** `git add src/ui/pix/types.ts src/ui/pix/layout.ts test/ui/pix/layout.test.ts && git commit -m "feat(pix): pure NWidget layout algorithm + oracles (U2a)"`

### Task U2a.3: Canvas overlay + draw primitives (`pix/canvas.ts`, `pix/draw.ts`)

**Files:**
- Create: `src/ui/pix/draw.ts` (bevel/frame/text/palette to a `CanvasRenderingContext2D`)
- Create: `src/ui/pix/canvas.ts` (overlay `<canvas>` + resize + event capture)
- Modify: `src/app/main.ts` (mount the pix canvas between three.js canvas and HTML overlay)

**Interfaces:**
- Consumes: `ResolvedWidget[]` from `layout.ts`.
- Produces:
  - `function drawBevel(ctx, x,y,w,h, sunken:boolean, colour:number): void`
  - `function drawText(ctx, x,y, text, colour?): void`
  - `class PixCanvas { constructor(parent: HTMLElement); readonly ctx: CanvasRenderingContext2D; onPointer(cb:(ev:{type:'down'|'up'|'move';x:number;y:number;button:number})=>void): void; clear(): void; resize(): void }`

- [ ] **Step 1:** Implement `draw.ts`: classic bevel = light top/left + dark bottom/right shade offsets from the palette indices in spec 30. `drawText` uses IBM Plex Mono at the theme size.
- [ ] **Step 2:** Implement `canvas.ts`: create `<canvas id="ui-pix">` positioned `absolute; inset:0; z-index:21` (above three.js, below HTML overlay `z-index:22`), `pointer-events:none` by default; forward `mousedown/mousemove/mouseup` at pixel coords only when a window claims the point (set per-frame hit region). DPR-aware sizing.
- [ ] **Step 3:** Mount in `main.ts` `startGame` right after the renderer canvas; expose `window.pix` for QA.
- [ ] **Step 4: Verify build:** `npm run typecheck && npm run build` → green. (Browser-tier draw verified via smoke in U2a.5.)
- [ ] **Step 5: Commit.** `git add src/ui/pix/draw.ts src/ui/pix/canvas.ts src/app/main.ts && git commit -m "feat(pix): canvas overlay + bevel/text draw primitives (U2a)"`

### Task U2a.4: Widget + window base (`pix/widget.ts`, `pix/window.ts`) + demo window

**Files:**
- Create: `src/ui/pix/widget.ts` (NWidgetPart builder helpers + per-type render)
- Create: `src/ui/pix/window.ts` (`PixWindow` base: layout, draw, hit-route, drag, stack)
- Create: `src/ui/pix/demo.ts` (demo window proving parity)
- Test: `test/ui/pix/window.test.ts` (pure hit-test)

**Interfaces:**
- Consumes: `layout.ts`, `draw.ts`, `PixCanvas`.
- Produces:
  - builder helpers `panel()/vbox()/hbox()/label()/textBtn(id,text)/scrollbar(id)` returning `NWidgetPart`
  - `class PixWindow { constructor(root: NWidgetPart, opts:{title:string;x:number;y:number}); draw(ctx): void; hitTest(px:number,py:number): number|undefined; onClick(id:number, cb:()=>void): void; moveTo(x,y): void }`
  - `function openDemoWindow(pix: PixCanvas): PixWindow`

- [ ] **Step 1: Write failing test** (`test/ui/pix/window.test.ts`): build a `PixWindow`, assert `hitTest` returns the correct widget id for a point inside a button and `undefined` outside the window. (Pure — constructs layout, no canvas.)
```typescript
import { describe, it, expect } from 'vitest';
import { PixWindow } from '../../../src/ui/pix/window';
import { vbox, textBtn, label } from '../../../src/ui/pix/widget';

it('hitTest maps point to widget id', () => {
  const w = new PixWindow(vbox([label('Hi'), textBtn(7, 'OK')]), { title: 'T', x: 0, y: 0 });
  const b = w.widgetRect(7)!;
  expect(w.hitTest(b.x + 2, b.y + 2)).toBe(7);
  expect(w.hitTest(-5, -5)).toBeUndefined();
});
```
- [ ] **Step 2: Run to verify fail:** `npm test -- test/ui/pix/window.test.ts` → FAIL.
- [ ] **Step 3: Implement** `widget.ts` builders + `window.ts` (`PixWindow` runs `computeSmallestSize`→`assignLayout` on construct, stores `ResolvedWidget[]`, `widgetRect(id)`, `hitTest` scans rects, `draw` renders title-bar + each widget via `draw.ts`, drag moves origin and re-runs `assignLayout`). Add `demo.ts`.
- [ ] **Step 4: Run to verify pass:** `npm test -- test/ui/pix/window.test.ts` → PASS.
- [ ] **Step 5: Commit.** `git add src/ui/pix/widget.ts src/ui/pix/window.ts src/ui/pix/demo.ts test/ui/pix/window.test.ts && git commit -m "feat(pix): widget/window base + demo window (U2a)"`

### Task U2a.5: Lint boundary + CDP smoke + phase gate

**Files:**
- Modify: `eslint.config.js` (extend sim-boundary rule to forbid `src/sim` internal imports from `src/ui/pix`)
- Modify: `tools/smoke.mjs` (open demo window, assert it rendered, zero JS errors)
- Modify: `PROGRESS.md` (U2a entry + gate checklist)

- [ ] **Step 1:** Extend `eslint.config.js`: `src/ui/pix/**` may import from `src/sim` only via the public `index.ts` surface (`commands`, read-only state types); ban deep `src/sim/*` imports. Run `npm run lint` → green.
- [ ] **Step 2:** In `tools/smoke.mjs`, after worldgen, `Runtime.evaluate` `window.pix.__openDemo()` (expose a hook), assert the pix canvas has non-zero drawn pixels / the window object exists, capture screenshot.
- [ ] **Step 3: Full gate:** `npm run typecheck && npm run lint && npm test && npm run determinism && npm run build` → all green; determinism snapshot byte-identical. Then dev server + `node tools/smoke.mjs` → exit 0.
- [ ] **Step 4:** Update PROGRESS.md with U2a entry + gate checklist ticked.
- [ ] **Step 5: Commit + tag + push.**
```bash
git add -A && git commit -m "feat(pix): U2a pixel widget engine core — demo window parity"
git tag v0.31.0-u2a
git push && git push --tags
```

---

## Phase U2b — Tool-state machine + main toolbar (on the engine)

**Deliverable:** viewport tool FSM (point/line-drag/rect-drag ghosts, cost estimate, error window) + main toolbar rebuilt on the pixel engine with the OpenTTD button set; existing HTML windows still open behind their buttons.

### Task U2b.1: Locate ViewportPlaceMethod + write spec 31-build-tools.md
- [ ] Dispatch `caveman:cavecrew-investigator`: `ref/openttd/src/viewport.cpp` (`VpStartPlaceSizing`, `VpSelectTilesWithMethod`, `ViewportPlaceMethod` `VPM_*`), `tilehighlight_type.h`, drag-tile enumeration + `HT_*` highlight modes. Write `docs/spec/31-build-tools.md` (place methods → covered-tile set, ghost colour rule, cost-estimate flow). PROVENANCE entry. Commit.

### Task U2b.2: Pure place-geometry `src/app/tools/place.ts` + oracles
- [ ] **Files:** Create `src/app/tools/place.ts`, Test `test/app/tools/place.test.ts`.
- [ ] **Produces:** `type PlaceMethod = 'point'|'lineX'|'lineY'|'lineAuto'|'rect'`; `function tilesForDrag(method: PlaceMethod, x0:number,y0:number, x1:number,y1:number): {x:number;y:number}[]` — pure, integer, mirrors upstream selection (rect = inclusive box; lineAuto picks the longer axis; diagonal handling per spec 31).
- [ ] Write failing tests (rect 2×3 = 6 tiles ordered; lineX from (2,5)→(6,5) = 5 tiles; single point = 1 tile), verify fail, implement per spec, verify pass, commit.

### Task U2b.3: Tool FSM + ghost layer + cost/error
- [ ] **Files:** Create `src/app/tools/tool.ts` (active-tool enum + FSM: `setTool(kind, opts)`, `onPointerDown/Move/Up`, Esc/right-click cancel), `src/app/tools/ghost.ts` (multi-tile colored ghost mesh sibling to `picker.highlight`; green `--go`/red `--red` from validity). Modify `src/app/main.ts` to add the mousedown/move/up→FSM handlers and a per-move dry-run: call the matching builder `execute=false` on `sim.state` for cost + validity; commit on pointer-up via `sim.commands.submit`. Error → red pixel-engine window.
- [ ] Verify `npm run typecheck && npm run build`; commit.

### Task U2b.4: Main toolbar on the pixel engine + gate
- [ ] **Files:** Create `src/ui/pix/toolbar_main.ts` — main toolbar (pause/speed already exist in HTML; here add the OpenTTD build-menu button set: rail/road/water/air/landscape openers + existing-window openers that still show HTML bodies). Wire buttons to `toolFSM.setTool(...)` / open toolbar windows.
- [ ] Coexist: keep HTML `toolbar.ts`; new build group lives on pix. (Decision at execution: mirror HTML controls onto pix or keep HTML top bar + pix build bar below it — pick per on-device look.)
- [ ] **Gate:** typecheck/lint/test/determinism/build + smoke (click a build-menu button → tool active; synthetic point-place terraform → assert `window.sim.state` tile height changed). PROGRESS.md. Commit + tag `v0.31.1-u2b` + push.

---

## Phase U2c — Rail toolbar

**Deliverable:** rail toolbar window (autorail + 4 track pieces, depot orientation picker, signal selector 6 types + oneway, station picker platforms×length, bridge/tunnel buttons) driving existing single-tile commands.

- [ ] **U2c.1:** cavecrew-investigator: `ref/openttd/src/rail_gui.cpp` (`BuildRailToolbarWindow`, widget set, autorail piece selection, depot/station/signal picker widgets). Append to spec 31 (rail-toolbar section). PROVENANCE note.
- [ ] **U2c.2:** Create `src/ui/pix/toolbar_rail.ts` on `PixWindow`: piece buttons set `toolFSM.setTool('rail', {track})`; depot button → `setTool('rail_depot', {dir})` with a 4-way orientation sub-picker; signal button → `setTool('signal', {sigtype, oneway})` with a 6-type selector; station button → `setTool('station', {axis, platforms, length})` with spin controls; bridge/tunnel buttons. Each commits the existing command (`build_rail`/`build_rail_depot`/`build_signal`/`build_station`/`build_bridge`/`build_tunnel`).
- [ ] **U2c.3:** Gate: typecheck/lint/test/determinism/build + smoke (open rail toolbar, place a track piece by synthetic click, assert rail tile set). PROGRESS.md. Commit + tag `v0.31.2-u2c` + push.

---

## Phase U2d — Road / landscape / water / air toolbars

**Deliverable:** remaining four toolbars → game fully mouse-buildable. **Checkpoint: MAJOR release + on-device QA.**

- [ ] **U2d.1:** cavecrew-investigator: `road_gui.cpp`, `terraform_gui.cpp`, `dock_gui.cpp` (water), `airport_gui.cpp` toolbar widget sets. Append to spec 31.
- [ ] **U2d.2:** Create `src/ui/pix/toolbar_road.ts` (road/tram pieces + depot orientation + bay stop; drives `build_road`/`build_tram`/`build_road_depot`/`build_bay_stop`).
- [ ] **U2d.3:** Create `src/ui/pix/toolbar_land.ts` (terraform up/down/level + tree window opener + dynamite/clear button; drives `terraform`/`level_land`/`plant_tree`/`clear_land`).
- [ ] **U2d.4:** Create `src/ui/pix/toolbar_water.ts` (canal/lock/dock + buoy placeholder; drives `build_canal`/`build_lock`/`build_dock`) and `src/ui/pix/toolbar_air.ts` (airport picker → `build_airport`).
- [ ] **U2d.5:** **MAJOR gate:** full `npm run typecheck && npm run lint && npm test && npm run determinism && npm run build` + CDP interaction smoke covering rail/road/terraform/water/air placement (assert tile-state deltas + zero JS errors). Update PROGRESS.md + STATUS.md ("game fully mouse-buildable"). Commit + tag `v0.31.3-u2d` + push. On-device QA note.

---

## Next sub-plans (written when reached, same method)

- **Track B (sim depth):** B1 drag-build commands (`CmdBuildRailroadTrack`/`CmdBuildLongRoad`/signal-drag, per-tile skip, single cost) → B2 generic `CmdLandscapeClear` demolish (per-tile-type, refunds, houses w/ rating+permission, area drag; industries protected) → B3 drive-through stops + one-way roads → B4 station join/spread + waypoints + buoys → B5 road/tram bridges+tunnels → B6 land purchase + signs → B7 airport layouts + FSM depth. Each: opt-in/guarded-hash, vitest oracles, wires its toolbar button live, ships with its own `docs/spec/NN-*.md` additions + PROVENANCE entry. **B-track gets its own plan doc `2026-07-22-builds-parity-track-b.md`.**
- **Track W (windows):** W1 news ticker → W2 settings/load/save-naming → W3 graphs + league → W4 subsidies + company (build HQ) → W5 minimap modes + extra viewports → W6 land-info/transparency/help. Own plan doc.
- **Track T (town builds):** T5 4 road layouts → T6 multi-tile houses → T7 town bridges. Own plan doc.

## Doc-restructure (run's first commit, before U2a code)

1. `docs/ROADMAP.md` — mark builds-parity as the active run with the track/phase tables; move RV timetables + remaining items to a backlog section.
2. `STATUS.md` — replace with this run's status summary.
3. `PROGRESS.md` — new run header.

## Self-Review notes

- **Spec coverage:** U2a–U2d cover the plan's Track U rows verbatim; B/W/T rows are carried into named next-sub-plan bullets (decomposition, not omission). Doc-restructure task present.
- **Placeholder scan:** pure-module tasks (U2a.2, U2a.4, U2b.2) carry real test + interface code; spec-derived layout/geometry code is intentionally sourced from the per-phase spec at implementation time per project rule #2 (spec is canonical) — not a placeholder but the project's mandated workflow.
- **Type consistency:** `computeSmallestSize`/`assignLayout`/`ResolvedWidget`/`PixWindow`/`tilesForDrag`/`PlaceMethod`/`toolFSM.setTool` names used consistently across tasks.
