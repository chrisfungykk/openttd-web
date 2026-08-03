# Progress

## RUN: Implement the v0.39 gap backlogs — V / U / W (active, started 2026-07-25)

Fed by the v2 gap docs from RUN v0.39: `docs/GAP_CODE.md` backlog row 2
(vehicle-management commands — "densest individually-shippable cluster") and
`docs/GAP_SCREENS.md` backlog rows 1–5 + 6/9/10 (the secondary features on
done-at-core-only windows). Per-phase 5-gate + commit + tag `v0.40.x`.

### V — Vehicle-management commands (2026-07-25, tag v0.40.0-pV)

GAP_CODE v2 backlog **row 2** delivered: the ~10-command management cluster, ported
from upstream bodies into a new spec + pure module + per-manager methods + commands.

- `docs/spec/35-vehicle-management.md` (new) — full port spec with `file:line`
  citations: CmdRenameVehicle (`vehicle_cmd.cpp:1078`), CmdChangeServiceInt (`:1116`)
  + `GetServiceIntervalClamped` (`order_cmd.cpp:1865`) + `CompanyServiceInterval`
  (`company_cmd.cpp:1280`) + the DEF/MIN/MAX servint constants (`order_func.h:29-45`),
  CmdMassStartStopVehicle (`:666`), CmdDepotSellAllVehicles (`:700`),
  CmdReverseTrainDirection (`train_cmd.cpp:2076`), CmdTurnRoadVeh (`roadveh_cmd.cpp:362`),
  CmdRefitVehicle (`:493`) + `RefitVehicle` (`:362`) + `GetRefitCost` (`:305`) +
  the `CalculateRefitMasks` default class tables (`newgrf.cpp:647-770`) + cargo
  classes (`cargo_const.h:57-86`).
- `src/sim/vehicle_manage.ts` (new, pure + integer-only) — `isValidVehicleName`
  (code-point length cap 32 + uniqueness), `serviceIntervalClamped` /
  `changeServiceInterval` (custom values **rejected** not clamped; non-custom
  installs the per-type company default 150/150/360/100 d), `refitMask` (the full
  aircraft / ferry / tanker / cargo-ship / train-engine / wagon-or-road class
  tables incl. the `ctt_exclude_mask` rule that leaves original wagons+RVs
  refittable only to their own default cargo), `refitCost` / `refitCostFactor`
  (`(price*factor)>>10`, train factor doubled; stock roster `refit_cost` 0 ⇒ free).
- **TrainManager**: `renameTrain` · `setServiceInterval` · `refitTrain` (whole
  consist, depot-only, empties cargo) · `reverseTrain` (crashed/broken-down
  guards + the realistic-accel deferred flip via a new `reversing` flag applied in
  `moveTrain`) · `massStartStop` (depot + list modes) · `depotSellAll`.
- **RoadVehicleManager**: `renameRv` · `setServiceInterval` · `refitRv` ·
  `turnRv` (all upstream reject conditions incl. one-way tiles + wormholes; arms
  `reverseCtr = 180`, applied by a new tick countdown → `applyTurn`) ·
  `massStartStop` · `depotSellAll`. `RoadVehicle.cargoType` getter routes
  load/unload through the refit override.
- **WaterAirManager**: `renameShip` / `renameAircraft` · ship + aircraft
  `setServiceInterval` · `refitShip` · `massStartStopShips` / `…Aircraft`.
- `src/sim/commands/vehicle_manage.ts` (new) — 7 commands, kind-routed:
  `vehicle_rename`, `vehicle_service_int`, `vehicle_mass_start_stop`,
  `depot_sell_all`, `train_reverse`, `rv_turn`, `vehicle_refit`. Command surface
  66 → **73**.
- **Determinism**: every new field is hashed only when it differs from default
  (`hashVehicleManage` + the `reversing` / `reverseCtr` / per-part `refitCargo`
  guards), so the pinned corpus is byte-identical — proven by a replay test that
  shows two sims diverge only *after* a rename and re-converge when both issue it.

**Gate**: typecheck · lint · **748 tests** (+35 pV oracles) · determinism 3/3
byte-identical · build green.

### U — Screen-gap top tier: rows 1–5 (2026-07-25, tag v0.40.1-pU)

GAP_SCREENS v2 backlog **rows 1–5** — the secondary features on done-at-core-only
windows that v1's name-match method could not see. All presentation-layer or
read-only-sim ⇒ determinism byte-identical by construction.

- **Row 1 — catchment highlight** (`WID_SV_CATCHMENT`, `station_gui.cpp:1435`).
  `src/ui/catchment.ts` (new, pure): `catchmentRect` = the exact
  `Station::GetCatchmentRect` port (`station.cpp:366-381` — tile bbox grown by the
  per-type radius, clamped to `Map::MaxX/Y`), `catchmentTiles`, `toggleCatchment`
  (single `_viewport_highlight_station`, re-click clears). `src/render/catchment.ts`
  (new): translucent per-tile quad overlay laid on the terrain. Station view gained
  a **Catchment** action button.
- **Row 2 — servicing-interval control** (`WID_VD_INCREASE/DECREASE_SERVICING_INTERVAL`,
  `vehicle_gui.cpp:2711-2733`). `vehicle_details.ts` gained `serviceIntervalStep`
  (±10, ±5 with ctrl), `nextServiceInterval` (clamped; null ⇒ upstream's early-out),
  `serviceIntervalLine`, `serviceIntervalDropdownIndex`. Wired as **Serv −/+**
  buttons on the train pane, posting the pV `vehicle_service_int` command.
- **Row 3 — vehicle-list sort/group/filter** (`WID_VL_*`). `src/ui/vehicle_list_sort.ts`
  (new, pure): all **13** upstream sort criteria in dropdown order
  (`vehicle_gui.cpp:98-111`, bodies `:1434-1552`) each with the
  `VehicleNumberSorter` tie-break, sort-order reversal, `GroupBy` NONE/SHARED_ORDERS
  (`vehicle_gui_base.h:69`), cargo filter, plus line-flattening + click→vehicle
  mapping. `window_list.ts` gained a `controls` header row; the Fleet window now
  carries Sort / Asc-Desc / Group / Cargo buttons.
- **Row 4 — graph timeframe picker** (`WID_GRAPH_SCALE_MATRIX`). `src/ui/graph_scale.ts`
  (new, pure): the three calendar scales (`graph_gui.cpp:204-208`) with
  months-per-point 1/3/12 derived from the nested `HistoryRange` divisions
  (`history_type.hpp:34-37`), gap-aware `rescaleSeries` (24-point cap, partial
  oldest bucket, all-gap bucket stays a gap), `xLabelIncrement`, `scaleAvailable`
  (masked ranges). Every graph window gained a scale-cycle button.
- **Row 5 — smallmap legend + labels** (`WID_SM_LEGEND` / `ENABLE_ALL` /
  `DISABLE_ALL` / `TOGGLETOWNNAME` / `SHOW_HEIGHT`). `minimap_modes.ts` gained
  per-mode `legendFor` tables (mirroring `smallmap_gui.cpp:84-157`),
  `setAllShown` / `toggleLegendRow` / `isolateLegendRow` (ctrl-click isolate,
  click-again restore) and `minimapColorFiltered` (a hidden row dims its tiles).
  The minimap window renders clickable swatch rows, Show-all / Hide-all, and
  town-name / height overlay toggles.

**Gate**: typecheck · lint · **796 tests** (+48 pU oracles) · determinism 3/3
byte-identical · build green.

### W — Depot bulk · infrastructure · refit pane (2026-07-25, tag v0.40.2-pW)

GAP_SCREENS v2 backlog **rows 6, 9, 10** — the three windows the pV command
surface unblocked. New spec `docs/spec/36-depot-infrastructure-refit.md`.

- **Row 6 — depot window** (`WID_D_*`, `depot_widget.h:14-33`).
  `src/ui/depot_model.ts` (new, pure): `depotContents` (the `IsChainInDepot`
  filter), `depotButtons` (sell / sell-all / start-all / stop-all / clone /
  rename enable states, following upstream's `Stopped != do_start` rule),
  `depotRows`, `depotVehicleAt`. `src/ui/pix/window_depot.ts` (new) renders the
  matrix + action rows; every button enqueues an existing command
  (`sell_train`, pV `depot_sell_all` / `vehicle_mass_start_stop{tile}`,
  `vehicle_clone`). Full `WID_D_*` coverage table in the spec, with autoreplace
  and sell-chain recorded as the two remaining gaps.
- **Row 9 — company infrastructure** (`WID_CI_LIST`, `company_gui.cpp:1596-1682`).
  `src/sim/infrastructure.ts` (new, read-only + integer-only): `intSqrt` (the
  exact `core/math_func.cpp:42-62` bitwise root **with round-to-nearest**), all
  six maintenance formulas — rail `>>11`, signals `>>8`, road/tram `>>12`, water
  `>>6`, stations `>>7`, airports `>>3` — with the `PR_INFRASTRUCTURE_*` bases
  (`pricebase.h:77-81`) and the rail 8/12/16/24 + road 16 / tram 24 multipliers;
  `countInfrastructure` (map walk, per-track-bit counting) and
  `infrastructureRows` (upstream's section order, zero-count skipping, summed
  total). Wired as a **Windows ▸ Infrastructure** list window.
- **Row 10 — vehicle refit pane** (`WID_VR_*`, `vehicle_widget.h:35-45`).
  `src/ui/refit_pane.ts` (new, pure): `refitOptions` over the sim's refit mask
  with the `WID_VR_INFO` query-cost preview (`vehicle_gui.cpp:1006-1013` — the
  same `refitCost` pipeline the command applies, so the preview cannot disagree
  with the result), `refitInfoLine`, `moveRefitSelection`. Opened from the depot
  window's **Refit** button; REFIT posts the pV `vehicle_refit` command.
- Menubar gained **Infrastructure** + **Depots** entries (with icons); the
  hook-exhaustiveness oracle updated to match.

**Gate**: typecheck · lint · **831 tests** (+35 pW oracles) · determinism 3/3
byte-identical · build green.

**RUN v0.40 complete** — V (vehicle-management commands) + U (screen-gap rows
1–5) + W (rows 6/9/10). Both v2 backlogs' top tiers are now delivered: GAP_CODE
row 2 struck, GAP_SCREENS rows 1–6/9/10 struck.

## RUN: Menubar redesign (M) → Deep screen gap (S) → Deep code gap (F) (done 2026-07-25)

Plan `~/.claude/plans/i-had-a-initial-magical-willow.md`: modern graphical redesign of the Phase-C menubar, then rewrite both gap docs from real upstream body evidence (screen = per-window WID feature inventory; code = function-level). Per-phase 5-gate + commit + tag `v0.39.x`; final STOP (no auto-continue into implementing found gaps).

### M — Menubar modern visual redesign (2026-07-25, tag v0.39.0-pM)

Presentation-only; pure model + keyboard nav unchanged, so the 10 `menubar_model` oracles stay green (model gained one optional `icon?` field).

- `src/ui/menubar_model.ts` — `MenuItem`/`Menu` gain optional `icon?: string` (pure data, no DOM). All items + menu heads tagged with icon ids; ids/hooks unchanged → hook-exhaustiveness oracle unaffected.
- `src/ui/menubar_icons.ts` (new) — zero-dep inline-SVG glyph map (24 viewBox, `currentColor`, 1.8 stroke): per-menu heads (build/windows/view/game) + per-item glyphs; `iconSvg(id)` (unknown → '' fallback) + `chevronSvg()`.
- `src/ui/menubar.ts` — brand signal-dot mark at far left; heads render `[icon] label [chevron]`; item rows render `[icon-slot] label …spacer… hotkey-chip`; pause/speed as SVG glyphs; segmented control group; speed exposes `data-speed`.
- `src/ui/theme.ts` — real redesign: 40px bar, `blur(16px) saturate(1.4)` glass + `#11161dcc`, hairline border + soft shadow; pill hover heads with accent-underline on open + rotating chevron; dropdowns radius-10, detached 4px, blur, `winpop` pop, 30px icon rows, bordered mono hotkey chips, inset separators; joined segmented pause/speed group, paused pulses amber, active speed tints green.

**Gate**: typecheck · lint · **713 tests** (menubar oracles green) · determinism 3/3 (UI-only, no `src/sim` touch) · build green.

### S — Deep screen-level gap analysis, full sweep (2026-07-25, tag v0.39.1-pS)

Rewrote `docs/GAP_SCREENS.md` → **v2, feature (widget) granularity** from real `*_gui.cpp` body evidence (v1 was `WC_` name-match only). All 60 upstream `*_gui.cpp` skeleton-extracted by 3 parallel `cavecrew-investigator` subagents (sonnet, ~20 files each; the run's only subagent use, CLAUDE.md-sanctioned narrow ref/ location): per window the `WID_*` widget enum members (= the feature list, cited `widgets/*_widget.h`) + notable OnClick/dropdown/hotkey behaviours. Main agent joined against our inventory + PROGRESS.

- Per **done/partial** window → feature checklist (`feature | upstream WID/behaviour | ours | ✓/~/✗`); **missing** windows → upstream feature list recorded as spec seed.
- Key finding: several v1-**done** windows are done-at-core-only, missing secondary features (catchment highlight, servicing-interval, refit-in-order, graph timeframe picker, smallmap legend toggle, vehicle-list sort/group/filter) — now **backlog v2 top tier** (rows 1–5, cheapest determinism-safe wins, invisible to v1's name-only method).
- Backlog re-ranked (22 rows); delivered pD/pM rows struck; no v1 missing/out-of-scope assessment flipped.

**Gate**: docs-only — typecheck · lint · **713 tests** · determinism 3/3 · build green (tree unchanged).

### F — Deep code-level gap analysis, function level (2026-07-25, tag v0.39.2-pF)

Rewrote `docs/GAP_CODE.md` → **v2, command/function granularity** (v1 was directory file-count only). Grep-only, no subagents, no body reads beyond signatures.

- **Command surface**: grepped all upstream `CommandCost Cmd…` + tuple-returning `> Cmd…(` (~130 player commands) vs our `registerCommand('…')` (66). Full parity table per `*_cmd.cpp` subsystem (`upstream Cmd | our command | ✓/~/✗`). In-scope tally ~48 ✓ · ~10 ~ · ~37 ✗.
- **v1 corrections found**: **canals/locks are PRESENT** (P7c `water.ts` build_canal/build_lock; v1 said absent → water row 50→75, removed from absence list); objects none→25 (HQ via build_hq). All other v1 rows held.
- Whole-subsystem absences recorded with upstream command lists as spec seeds: groups (8), autoreplace (3), objects (2), goal/story (14), league (5).
- Re-ranked code backlog (11 rows); densest shippable cluster = **vehicle-management commands** (rename/refit/service-int/mass/reverse/turn/convert, ~10 cmds) — cheap, unblocks depot + vehicle-detail UI.
- Struck delivered detail-panes item in ONEOFF_BACKLOG.md.

**Gate**: docs-only — typecheck · lint · **713 tests** · determinism 3/3 · build green (tree unchanged).

**RUN v0.39 complete** — M (menubar redesign) + S (screen gap v2) + F (code gap v2). STOP gate: no auto-continue into implementing found gaps (next run, fed by the v2 backlogs).

---

## RUN: Gap analysis (A/B) → Menubar (C) → Top-gap fixes (D) (2026-07-24)

Plan `~/.claude/plans/i-had-a-initial-declarative-cocke.md`: merge the parallel UI systems into one modern top menu bar, backed by two gap-analysis docs (screen-level + code-level vs OpenTTD 15.3), then knock out ranked quick-win fixes. Ordering A→B→C→D; per-phase gate + commit + tag `v0.38.x`.

### A — Screen-level gap analysis (2026-07-24, tag v0.38.0-pA)

`docs/GAP_SCREENS.md`: all 110 upstream `WC_*` window classes vs our UI inventory, grouped by area (`WC id | upstream gui | ours | status | notes`). Summary: ~33 done · ~30 partial · ~39 missing (MP/NewGRF/AI-GS/goals dominate) · ~8 out-of-scope. Quick-win candidates identified for D (graph legend, vehicle detail panes, message history, payment-rates graph). Docs-only; 5-gate green (690 tests).

### B — Code-level gap analysis (2026-07-24, tag v0.38.1-pB)

`docs/GAP_CODE.md`: subsystem diff off PROVENANCE (91 rows) vs upstream `src/` counts (`subsystem | upstream files | our files | ported % | key missing | fidelity`). Sim-core parity high (50-full); whole-subsystem absences flagged (cargodist/linkgraph, autoreplace, vehicle groups, bankruptcy/buyout, canals, generic objects, .sav slice 2, aircraft-tick FTA). Intentional substitutions noted (Three.js/QuickJS/A*/own-save). Ranked code backlog for future phases. Docs-only; 5-gate green.

### C — Unified top menu bar (2026-07-24, tag v0.38.2-pC)

Two floating pix strips (`toolbar_build`, `toolbar_windows`) + the HTML console strip collapse into one HTML dropdown menubar (Build / Windows / View / Game + left-side pause/speed direct controls).

- `src/ui/menubar_model.ts` (new, pure/DOM-free) — `MenuItem/Menu/MenubarState` + `buildMenubarModel`, `toggleMenu`, `closeAll`, `keyNav` (arrows cycle+skip separators, ←→ switch menu, Home/End, Enter/Space activate+close, Escape), `hotkeyFor`. The vitest seam.
- `src/ui/menubar.ts` (new, DOM) — renders the model, click-outside close, ARIA (`role=menu`/`aria-haspopup`/`aria-expanded`), activate-id → hooks lookup (throws on a missing hook), pause/speed buttons delegating to the Toolbar via `onControlsChange`.
- `src/ui/theme.ts` — `.ottd-menubar/.ottd-mb-menu/.ottd-menu/.ottd-menuitem/.ottd-menusep/.open` from existing tokens.
- `src/ui/toolbar.ts` — **absorbed**: `buildToolbar()` removed; class is now the status-bar + HTML-window host; `togglePause`/`cycleSpeed` public + callback-driven; dormant HTML openers (`openFinances`/`openMinimap`/…) made public/reachable.
- `src/app/main.ts` — one `MenubarHooks` record (verbatim union of the old build/windows/camera/session closures); the two pix-strip calls deleted.
- Deleted `toolbar_build.ts`, `toolbar_windows.ts`, and the unreferenced `window_fleetlist.ts`, `window_townview.ts`.
- 10 oracles (`test/ui/menubar_model.test.ts`): id-uniqueness + hook-exhaustiveness, toggle/mutual-exclusion, arrow open/cycle/wrap/skip-sep, ←→ switch, Enter activate+close, separator no-op, Escape, Home/End, hotkey resolve.

**Gate**: typecheck · lint · **700 tests** (+10) · determinism byte-identical (3/3; UI-only, no `src/sim` touch) · build green.

### D — Ranked backlog + quick wins (2026-07-24, tags v0.38.3-pD1 … v0.38.6-pD4)

Ranked impact×effort backlog appended to both gap docs; four quick-win gap-fixes shipped, each gated+committed+tagged. All UI-only / read-only-sim → determinism byte-identical throughout.

- **pD1 (v0.38.3)** — chart legend click-to-exclude (`WC_GRAPH_LEGEND` done). Shared `chartGeometry`/`legendRects` pure fns; `drawChart` honours a hidden-labels set (skip plot, strike legend, rescale axis); `window_graph` captures widget-local legend rects + toggles a persistent hidden set on click. +4 oracles.
- **pD2 (v0.38.4)** — RV/ship/aircraft detail panes (`WC_VEHICLE_DETAILS` done). `simpleVehicleDetailLines` + per-kind `openVehDetails` dispatcher; fleet rows open the matching pane for every kind; Start/Stop (+Clone for road) via existing kind-dispatched commands. +3 oracles.
- **pD3 (v0.38.5)** — message/news history window (`WC_MESSAGE_HISTORY` done). Scrollable live list (`openListWindow`) over the news archive, newest-first; row click reopens the item text. Pure `newsHistoryRows`/`newsItemText`. +3 oracles.
- **pD4 (v0.38.6)** — cargo payment-rates graph (`WC_PAYMENT_RATES` done). `paymentRateSeries` samples `GetTransportedGoodsIncome(10, 20, j*4+4)` × 20 steps/cargo (graph_gui.cpp:1391-1404) via the existing chart widget; free legend-exclude from pD1. +3 oracles incl. hand-computed formula points.

Closeout: struck the closed rows in `GAP_SCREENS.md` (7 rows advanced to done incl. the pC menubar) + `ONEOFF_BACKLOG.md`. **Gate (each pD)**: typecheck · lint · test (690→**713**) · determinism 3/3 byte-identical · build green.

---

## RUN: UI-Interactivity → Graphics-SOTA → Sim-Depth Mega-Run (2026-07-23)

Plan `~/.claude/plans/most-of-the-functions-transient-simon.md`: the parity debt is no longer *more windows* but that the windows aren't *alive*. Three tracks sequenced — **UI-I** (window interactivity: live refresh, reachability, scroll, order editing, vehicle actions) → **G6** (SOTA graphics: water v2, streetlights, landscape richness, vehicle silhouettes) → **V6** (sim depth: aircraft FTA integration, per-station catchment, small-parity sweep). Per-phase gate; determinism byte-identical (all new sim behaviour opt-in-flagged / command-created).

### UI-I1 — Live windows (refresh model) (2026-07-23, tag v0.37.0-uii1)

Every pix window used to snapshot sim state at construction and repaint stale leaves. Now open windows re-read their data source on the game-day boundary and rebuild their leaves — OTTD's `OnPaint`/`OnInvalidateData` model (windows re-read state each draw tick).

- `src/ui/pix/window.ts` — `PixWindow` gains a `refresh?: () => void` hook (set by the opener) + `applyContent(root, postDraw?)` (replace the content tree + optional chart pass, re-layout in place: position preserved, size recomputed). `PixWindowManager.refresh()` runs every open window's hook (skips closed).
- Converted the dynamic windows to a **provider closure** instead of one-shot rows: fleet list, station view, industry view, town directory, orders, vehicle details all take `() => string[]`; company-stats + the standalone graph windows take a data provider (`{rows?,series,xLabels}`) that rebuilds the chart series too (graphs grow live). `src/app/main.ts` openers pass the closures; the frame loop calls `pixMgr.refresh()` beside `toolbar.refresh()` at the day boundary (`main.ts` day-boundary block).
- 4 oracles (`test/ui/window_refresh.test.ts`): provider re-called on refresh rebuilds leaves from fresh data; unchanged provider → identical leaves (no churn); a growing provider grows the window in place (x/y preserved); `manager.refresh()` drives every open window + skips closed ones.

**Gate**: typecheck clean · lint clean · **620 tests** (+4) · determinism byte-identical (3/3; UI-only, no `src/sim` touch) · build green.

### UI-I2 — Reachability: toolbar buttons + click-object→window (2026-07-23, tag v0.37.1-uii2)

9 of 15 windows were console-only (`__open*` hooks) — a player couldn't open them. Now the object-list / graph windows are on the toolbar, viewport clicks open the matching object window, and details↔orders cross-link.

- `src/ui/pix/toolbar_windows.ts` — the Windows toolbar gains two rows: **Fleet · Towns · Stations** and **Industries · Co Stats · Graphs** (Graphs opens both the Operating-Profit + Delivered-Cargo windows). `src/app/main.ts` wires the six hooks to the existing openers (lazily via the `__open*` globals, which resolve by click time).
- `src/app/object_pick.ts` (new, pure) — `pickKindForTileType` (TileType→station/town/industry/null) + `objectAtTile(map, tile)` reading the id the sim stores in `m2` (`getStationId` / `getHouseTownId` / industry id). The viewport `mousedown` handler, when **no tool is active**, resolves the picked tile and opens that station / town / industry window (`main.ts`).
- Per-**id** window keying: station / industry / orders / vehicle-details windows now key `openOnce` by resolved object id (`stationview:${id}` …), so clicking a *different* object opens its own window instead of deduping to the first.
- Cross-nav: the vehicle-details window gains an **Orders** button and the orders window a **Details** button (`window_vehicledetails.ts` / `window_orders.ts` take an optional `WindowAction[]`, rendered as a button row, handlers registered once and surviving live-refresh since ids are stable).
- 5 oracles (`test/ui/object_pick.test.ts`): type→kind mapping; station/town/industry tile → correct id; terrain → null.

**Gate**: typecheck clean · lint clean · **625 tests** (+5) · determinism byte-identical (3/3; `object_pick` imports sim read-only, no `src/sim` mutation) · build green.

**Deferred (UI-I2 continuation)**: fleet-row click → details (needs UI-I3 per-row hit-testing, next phase); directory-row click → per-object view + camera centre (same); a proper per-town view window (click-through opens the directory for now).

### UI-I3 — Scroll + list rows (2026-07-23, tag v0.37.2-uii3)

The `scrollbar` widget was decorative — long lists grew the window unbounded, no scroll, no row interaction. Now there's a functional scrollbar (wheel + thumb drag) and per-row hit-testing, closing the UI-I2 fleet-row deferral.

- `src/ui/pix/scroll.ts` (new, pure) — the OTTD Scrollbar model (widget.cpp): `maxScroll`/`clampScroll`/`scrollByRows`, `wheelDeltaToRows`, `visibleRange`, `rowFromY` (GetScrolledRowFromWidget — row = click/rowH + pos, null past count), `thumbMetrics` (slider size ∝ cap/count, position ∝ pos/max, `MIN_THUMB` grip) and `posFromThumbY` (drag inverse).
- Engine: `PixCanvas` forwards `wheel` over claimed regions (`onWheel`); `PixWindow` gains `onWheel`, `onClickAt(id, localX, localY)` (row hit-test) and `onDrag(id, localY)` (thumb); `PixWindowManager` routes wheel to the hovered window, starts a widget-drag on press over a drag widget, and passes widget-local coords to click handlers.
- `src/ui/pix/window_list.ts` (new) — generic `openListWindow(provider, {title,rowH,visibleRows,onRowClick})`: a fixed-height matrix panel + scrollbar, `postDraw` clips + draws the visible page and the thumb; wheel/drag move `pos`, a panel click resolves the item via `rowFromY`. Live-refreshed (UI-I1): re-reads rows + re-clamps `pos`, no relayout.
- `src/app/main.ts` — the Fleet window switches to `openListWindow` (12 visible rows, scrollable); a **row click opens that train's details pane** (the UI-I2 deferral), dispatched via a parallel `{kind,id}` entry list.
- 9 oracles: `test/ui/scroll.test.ts` (7 — clamp/wheel/visible-range/row-from-click/thumb-geometry/drag-inverse) + `test/ui/window_list.test.ts` (2 — wheel-then-click reports the offset item; a click past the last item is ignored).

**Gate**: typecheck clean · lint clean · **634 tests** (+9) · determinism byte-identical (3/3; UI-only, no `src/sim` touch) · build green.

**Deferred (UI-I3 continuation)**: converting the town / station / industry list windows to `openListWindow` (fleet is the exemplar); directory-row → camera-centre; keyboard paging (Home/End/PgUp/PgDn); horizontal scroll. `window_fleetlist.ts` is now superseded by `window_list.ts` (kept, unreferenced).

### UI-I4 — Order editing (2026-07-23, tag v0.37.3-uii4)

The biggest playability item: OTTD's core loop is editing orders. Adds the order-edit command layer (over the existing `TrainOrder` model) and makes the orders window interactive. Spec `docs/spec/22 §Order editing`.

- `src/sim/orders_edit.ts` (new, pure/integer/no-RNG) — the index-preserving edits of order_cmd.cpp: `insertOrder`/`deleteOrder`/`moveOrder`/`setOrderFlag`/`skipToOrder`, each fixing up the two dangling references — the vehicle's `currentOrder` cursor **and** every conditional order's `skipTo` target — exactly as upstream fixes `cur_real_order_index` + the OrderList targets across shared vehicles (insert shifts ≥ point up; delete shifts down + resets a target == deleted; move remaps via `remapIndex`; flags full↔noLoad / noUnload↔transfer mutually exclusive).
- `src/sim/commands/orders.ts` (new) — `order_insert` / `order_delete` / `order_move` / `order_set_flags` / `order_skip_to` command fronts, registered in `simulation.ts`. **Command-created ⇒ determinism corpus byte-identical** (they only run when a player edits).
- `src/ui/pix/window_orders.ts` — now interactive: a scrollable, selectable order list (row-click select + highlight, wheel scroll) with **Delete · Up · Down · Skip** and the **Full / NoLoad / NoUnld / Xfer** flag toggles. Sim-free (flags pass as strings); `src/app/main.ts` wires each button to a `submitCmd('order_*')` for the train, edits appearing on the next day-boundary live refresh (UI-I1).
- 8 oracles (`test/sim/orders_edit_v.test.ts`): insert/delete/move cursor + conditional-target fix-ups; delete-wrap; flag mutual exclusion + non-station reject; skip clamp; **replay-deterministic command stream** (identical edits → identical order state); out-of-range edit is a safe no-op.

**Gate**: typecheck clean · lint clean · **642 tests** (+8) · determinism byte-identical (3/3; order commands opt-in, corpus untouched) · build green.

**Deferred (UI-I4 continuation)**: insert-stop via a viewport station pick (window offers select/delete/move/skip/flag; `order_insert` already carries a tile programmatically); conditional-order variable/comparator editing in-window; the same editor for road/ship/aircraft stop lists; timetable-edit pane.

### UI-I5 — Vehicle actions + settings-as-commands (2026-07-23, tag v0.37.4-uii5) — **Track UI-I COMPLETE**

Adds the vehicle-action commands and closes the settings-window desync-risk bypass (it mutated `GameState` directly, outside the command stream).

- `src/sim/train.ts` — `TrainManager.startStop` (CmdStartStopVehicle: a moving train halts → `TrainState.Stopped`, skipped by the tick loop; a stopped train resumes; an in-depot train with orders is released via `exitDepot`), `sendToDepot` (CmdSendToDepot subset: inject a goto_depot order for the home depot as the current order, conditional-target fix-up via the shared `insertOrder`), `cloneTrain` (CmdCloneVehicle subset: rebuild the consist in the home depot — MultiHead pairs collapsed to one buy — + deep-copy the order list; returns the total cost).
- `src/sim/commands/train.ts` — `vehicle_start_stop` / `vehicle_send_to_depot` / `vehicle_clone` command fronts (clone charges via `state.spend`).
- `src/sim/commands/settings.ts` (new) — `set_setting {key,value}` toggles the opt-in flags (`breakdowns` / `airportFsm` / `townBuilds`, + the town 2×2 layout) through the command stream; `src/ui/pix/windows_w.ts` settings toggles now `submit('set_setting', …)` (reading the current flag to compute the toggle) instead of mutating `state` — fixing the windows_w.ts:89-101 bypass. Registered in `simulation.ts`.
- `src/app/main.ts` — the vehicle-details window gains **Start/Stop · Depot · Clone** buttons (beside the Orders cross-nav), each enqueuing a command; the settings openers pass `submit: submitCmd`.
- 5 oracles (`test/sim/vehicle_actions_v.test.ts`): start/stop halts (speed→0) + resumes; a stopped train isn't advanced by the tick loop; send-to-depot injects the goto_depot current order (original shifted); clone copies consist ids + orders (deep copy, cost > 0); `set_setting` toggles all three flags replay-deterministically.

**Gate**: typecheck clean · lint clean · **647 tests** (+5) · determinism byte-identical (3/3; all new commands opt-in, corpus untouched) · build green.

**Track UI-I COMPLETE** (I1 live windows · I2 reachability · I3 scroll/rows · I4 order editing · I5 vehicle actions + settings-as-commands). Windows are now alive, reachable, scrollable, and edit orders/vehicles through the command stream. Next track: **G6** (SOTA graphics).

**Deferred (UI-I5 continuation)**: start/stop + depot + clone for road/ship/aircraft (train-only here); immediate re-path on send-to-depot (diverts at the next order-decision point now); clone-with-refit; the settings window reading back the live flag state as a checkbox (toggles fire-and-forget now).

## Track G6 — SOTA graphics (ship-blind, guarded) (started 2026-07-23)

### G6a — Water v2: shore foam + guarded reflectivity (2026-07-23, tag v0.37.5-g6a)

Water gains a foam band along shorelines and a glassier reflective read. Presentation-only → zero `src/sim` touch.

- `src/render/water.ts` — pure `isShoreTile` / `shoreTiles` (a water tile is shore iff an in-bounds orthogonal neighbour is land; map-edge void does not foam) drive an instanced foam layer (bright animated white TSL band, one quad per shore tile, just above the surface). The water material gains a **guarded reflectivity boost** (`reflectionsEnabled` default on → roughness 0.08 / metalness 0.55 / stronger glints; off → the original matte ripple), the GTAO-style guard for the owner-GPU planar-reflection pass (deferred).
- 4 oracles (`test/render/water_shore.test.ts`): touching-land water is shore, interior water isn't; land is never shore; map-edge void doesn't foam; `shoreTiles` enumerates a pond's 8-tile ring (centre excluded).

**Gate**: typecheck clean · lint clean · **651 tests** (+4) · determinism byte-identical (3/3; render-only) · build green. Visual is owner-GPU-verified (SwiftShader can't eyeball reflections/foam).

**Deferred (G6a continuation, owner-GPU)**: the real render-target planar reflection (TSL `reflector` node) + refraction; per-shore-direction foam orientation (uniform band now); wave-height displacement.

### G6b — Streetlight posts + per-window emissive bands (2026-07-23, tag v0.37.6-g6b)

Real instanced lamp posts along town road edges + house windows that glow as bands rather than the whole building tinting. Presentation-only.

- `src/render/road.ts` — pure `lampPostPlacements(map)` (a Normal road tile on the road-network *edge* — a non-road/void orthogonal neighbour — gets one lamp at the verge corner, deterministic N,E,S,W scan; fully-surrounded road gets none). `RoadRenderer.rebuild` instances a pole (dark box) + an emissive bulb per placement; `setNight` brightens the bulbs (`0.1 + factor·1.1`) alongside the road glow.
- `src/render/houses.ts` — the house material gains a procedural `emissiveMap` (`windowEmissiveMap`: an 8×8 grid of bright warm window cells on dark mullions, tiled 2×3), so the night emissive reads as lit windows; `setNight` scales emissive to `factor·0.5`.
- 3 oracles (`test/render/lamp_posts.test.ts`): one lamp per edge road tile placed off-centre; a fully-surrounded tile gets none (ring of 8 around it does); non-road tiles never place a lamp.

**Gate**: typecheck clean · lint clean · **654 tests** (+3) · determinism byte-identical (3/3; render-only) · build green. Visual owner-GPU-verified.

**Deferred (G6b continuation)**: per-lamp orientation toward the road (upright now); warm point-light halos (emissive-only now); seasonal/per-house-type window density.

### G6c — Landscape richness: snow blend + distinct river/rocks/fields (2026-07-23, tag v0.37.7-g6c)

The terrain palette gains a soft snow-line transition (replacing G3b's hard band) and distinct colours for river water and rocks/fields ground. Presentation-only.

- `src/render/terrain.ts` — `landBand` now **lerps** rock→snow over the `SNOW_BLEND`(=3) height levels below the snow line (`lerpRGB`) instead of a hard cut; desert never snows. New pure `waterColor(WaterClass)` — **river reads green-teal**, distinct from canal (dull teal) and sea (blue) — and `clearGroundColor(ClearGround)` — bare-grey **rocks**, tan **fields**, olive **rough**, grass falls through to the height band. `tileColor` routes water via `getWaterClass` and Clear tiles via `getClearGround`.
- 5 oracles (`test/render/terrain_richness.test.ts`): snow full at/above the line + base at the blend start; monotone blend across the band; tropic never snows; river/canal/sea three distinct colours (river greener than sea); rocks/fields/rough distinct + grass null.

**Gate**: typecheck clean · lint clean · **659 tests** (+5) · determinism byte-identical (3/3; render-only) · build green. Visual owner-GPU-verified.

**Deferred (G6c continuation)**: distinct river/rock/field *geometry* (colour-only now — river z-flow displacement, raised rock facets, furrowed field rows); sand→snow transition on beaches; desert heat-haze.

### G6d — Vehicle silhouettes (2026-07-23, tag v0.37.8-g6d) — **Track G6 COMPLETE**

Per-type procedural hulls refined over the G-P3 boxes into recognisable shapes. Presentation-only.

- `src/render/vehicle_models.ts` (new) — shared, testable builders: **ship** (hull + tapered bow + bridge + funnel + mast), **plane** (fuselage + nose + swept wings + tailplane + fin + two engines), **bus/truck/tram** (body/cab + detail + wheels). Each exposes its `*Parts()` primitive list (part count testable) and a merged single-draw-call geometry.
- `src/render/watercraft.ts` / `aircraft.ts` / `road.ts` now build their instanced bodies from the shared builders (dropping the inline box lists).
- 3 oracles (`test/render/vehicle_models.test.ts`): expected part counts per type; every silhouette is multi-part (not a plain box); the merged geometry preserves the summed part vertex count (one draw call).

**Gate**: typecheck clean · lint clean · **662 tests** (+3) · determinism byte-identical (3/3; render-only) · build green. Visual owner-GPU-verified.

**Track G6 COMPLETE** (G6a water v2 · G6b streetlights/window-bands · G6c landscape richness · G6d vehicle silhouettes). Next track: **V6** (sim depth).

**Deferred (G6d continuation)**: per-engine-spec livery/size (one silhouette per class now); train-car silhouettes (trains still use their P3 model); prop/rotor spin + wake foam.

## Track V6 — Sim depth (started 2026-07-23)

### V6a — Aircraft FTA integration (runway-block contention) (2026-07-23, tag v0.37.9-v6a)

Wires the V3 FTA block engine into the aircraft tick: takeoff/landing now serialise on the shared runway block through the real `AirportBlocks` reservation. Opt-in (`airportFtaEnabled`, default off) → determinism corpus byte-identical. Spec `docs/spec/32 §V6a`.

- `src/sim/watervehicles.ts` — `enableAirportFta()` + a per-station `AirportBlocks` map; `acquireRunway`/`releaseRunway` reserve/free `BLOCK_AIRPORT_BUSY`. Under the flag, the TakingOff + Landing cases gate on the block model (a busy runway makes the other plane wait/circle) instead of the `runwayBusy` single-holder map. Each plane carries `ftaHeld`; `rebuildAirportReservations()` re-reserves blocks from the planes on load.
- Guarded state: `ftaHeld` hashed only when `airportFtaEnabled` (`simulation.ts`) → pinned-hash fixtures unchanged; `airportFtaEnabled` + per-plane `ftaHeld` persisted in save (`watervehicles.ts` manager state + `save.ts` aircraft record, `?? -1` / `?? false` back-compat) with the reservation rebuilt on restore.
- 4 oracles (`test/sim/airport_fta_v6.test.ts`): two planes serialise on AIRPORT_BUSY (one advances, the other blocked); flag-off leaves `ftaHeld` untouched (legacy runwayBusy path); replay-deterministic with the flag on; save round-trip preserves the held block + the rebuilt reservation still blocks a third plane.

**Gate**: typecheck clean · lint clean · **666 tests** (+4) · determinism byte-identical (3/3; flag-guarded hash — pinned snapshot unchanged) · build green.

**Deferred (V6a continuation)**: full node-by-node taxi (per-terminal blocks + the movement-position tables → renderer taxi paths); per-airport-type FTA graph selection (runway-contention subset uses the shared block for all types now).

### V6b — Per-station-type catchment radii (2026-07-23, tag v0.37.10-v6b)

Catchment was a flat CA_TRAIN(4) for every station; now it varies by type (station_cmd.cpp CA_*). Opt-in (`perTypeCatchmentEnabled`, default off) since it touches the hashed industry-cargo path → flag-off byte-identical.

- `src/sim/station.ts` — `CA_BUS`/`CA_TRUCK`(3), `CA_DOCK`(5), `CA_AIR`(5) constants + pure `catchmentRadiusForType(stationType)`; `Station.catchmentRadius` (default CA_TRAIN); `StationManager.perTypeCatchmentEnabled` + `enablePerTypeCatchment()`. `register(tiles, catchmentRadius?)` stores the radius; `catchmentContains` uses the per-type radius **only when the flag is on**, else the flat CA_TRAIN.
- `src/sim/watervehicles.ts` — dock registers with `CA_DOCK`, airport with `CA_AIR`.
- Save: per-station `catchmentRadius` + the `perTypeCatchmentEnabled` flag persisted (`?? CA_TRAIN` / off-default back-compat).
- 3 oracles (`test/sim/catchment_v6.test.ts`): type→radius mapping (dock > rail > bus); flag-off uses CA_TRAIN (tile at 5 out), flag-on reaches the dock's 5; radius + flag round-trip through save.

**Gate**: typecheck clean · lint clean · **669 tests** (+3) · determinism byte-identical (3/3; flag-off uses CA_TRAIN → hashed cargo path unchanged) · build green.

**Deferred (V6b continuation)**: per-airport-spec air catchment (single CA_AIR now); bus/truck bay-stop catchment (bay stops don't register a Station entity in our model yet); the non-square building-catchment mask (Chebyshev box now).

### V6c — Small-parity sweep: ship lock z-transit (2026-07-23, tag v0.37.11-v6c) — **Track V6 + MEGA-RUN COMPLETE**

Closes the sweep with the ship lock z-transit (a ship visibly rises/falls one height step through a lock). Presentation-only → zero `src/sim` touch.

- `src/render/watercraft.ts` — pure `lockTransitY(part, frac, stepH)`: lower end 0, upper end `stepH`, the middle tile ramps between them by the ship's fractional progress; `ShipRenderer.update` lifts the hull by it on lock tiles (`isLock`/`getLockPart`).
- 2 oracles (`test/render/lock_transit.test.ts`): lower/upper/middle heights + the mid-ramp; monotone ramp + out-of-range clamp.
- **Already-done V6c items**: house-demolition rating (`clearHouseTile` already applies `HOUSE_REMOVE_RATING_DECREASE` + the authority-refusal check, town_cmd.cpp) — no change needed. Pre-signal pathfinder penalties left deferred (our A* has no signal-cost model; adding one risks the hashed train-path corpus — a dedicated guarded phase).

**Gate**: typecheck clean · lint clean · **671 tests** (+2) · determinism byte-identical (3/3; render-only) · build green.

**Track V6 COMPLETE** (V6a aircraft FTA runway contention · V6b per-type catchment · V6c ship lock z-transit + house-rating already-done).

### One-off closeout — deferred-item sweep (2026-07-23, tag v0.37.12-oneoff)

Audited every open **Deferred** note across PROGRESS + ROADMAP, implemented the two cleanest unblocked one-offs, and consolidated the rest into `docs/ONEOFF_BACKLOG.md` (categorised: unblocked one-offs with sizes + recommended order · owner-GPU/asset/deploy blocked · large infra).

- **Town Directory → scrollable + row→camera-centre** (`src/app/main.ts`): the directory now uses `openListWindow`; a row click `cam.centerOn(town.xy)`. Closes the UI-I2/UI-I3 directory-row deferrals. `window_townview.ts` superseded by `window_list.ts`.
- **Minimap view-box overlay** (`src/ui/minimap_modes.ts` + `toolbar.ts`): pure `minimapViewRect` (camera footprint → clamped minimap-pixel rect) drives a white "current view" frame in `renderMinimap` via a `getViewBox` hook (camera target + zoom-distance span). Closes the UI1 viewport-rectangle deferral (snapshot on open; live per-frame redraw is a documented follow-on).
- 3 oracles (`test/ui/minimap_modes.test.ts`, 13 total): centred view rect; over-map clamps to the full canvas; corner view clips at the edge.

**Gate**: typecheck clean · lint clean · **674 tests** (+3) · determinism byte-identical (3/3; UI-only, no `src/sim` touch) · build green.

**Plan**: `docs/ONEOFF_BACKLOG.md` — 14 unblocked one-offs (UI/graphics/sim-depth, each with an existing pure-logic seam + oracle path), the owner-gated set (GPU/assets/deploy), and the large-infra items that aren't single-session.

### Deferred-item sweep — one-off run (2026-07-23, tags v0.37.13 … v0.37.22-oneoff11)

Worked the `docs/ONEOFF_BACKLOG.md` unblocked set to exhaustion — **12 one-offs shipped**, each per-phase gated + committed + tagged + pushed:

- **UI**: minimap live view-box + drag-scroll (v13) · settings live flag read-back (v13) · UI4 income/value/performance graphs + ledger history rings (v14) · per-town authority window + station directory (v15) · order insert-stop via viewport pick + insert-conditional (v16) · start/stop for road/ship/aircraft + RV clone (v17).
- **Graphics** (render-only, ship-blind): lamp orientation + halos + train-car silhouettes (v18) · rock/field/river detail geometry + beach→grass blend (v19).
- **Sim** (opt-in-flagged / dedicated-RNG / guarded): per-airport-spec catchment (v20) · dynamic industry opening + IndustryOpen news (v21) · pre-signal pathfinder penalty (v22).

**Tally**: 671 → **690 tests** (+19). Determinism byte-identical throughout — the pinned replay snapshot never moved (new sim behaviour is opt-in-flagged, command-created, or uses a dedicated RNG off the shared stream; the pre-signal penalty returns 0 without pre-signals).

**Consciously NOT force-implemented** (documented in ONEOFF_BACKLOG with rationale): aircraft full node-by-node taxi (**L** — needs the `airport_movement.h` position tables transcribed for 7 airports; a dedicated data-entry phase); bay-stop Station registration (guarded hashed-cargo change); real planar water reflection + 1024²+/CSM/WebGPU-fps + real `.grf`/MIDI assets + Pages deploy (**owner-GPU / owner-assets / owner-deploy** — unverifiable on SwiftShader / licensed / repo-visibility). The guard scaffolding (`reflectionsEnabled`, `SIZES`/`DISABLED_SIZES`, `deploy.yml`) is in place for the owner to flip on-device.

## MEGA-RUN COMPLETE (UI-I → G6 → V6), 2026-07-23

All three tracks of `~/.claude/plans/most-of-the-functions-transient-simon.md` shipped, per-phase gated (typecheck · lint · vitest · determinism 3/3 · build), committed, tagged `v0.37.0-uii1` … `v0.37.11-v6c`, pushed:

- **UI-I** (window interactivity): I1 live-refresh windows · I2 toolbar reachability + click-object→window · I3 functional scrollbar + list-row hit-testing · I4 order editing (commands + interactive window) · I5 vehicle actions + settings-as-commands.
- **G6** (SOTA graphics, ship-blind): G6a water v2 (shore foam + guarded reflectivity) · G6b streetlights + per-window emissive bands · G6c landscape richness (snow blend + river/rocks/fields) · G6d vehicle silhouettes.
- **V6** (sim depth): V6a aircraft FTA runway-block contention · V6b per-station-type catchment · V6c ship lock z-transit.

**Tally**: 620 → **671 tests** (+55 across 11 phases). Determinism byte-identical throughout (every new sim behaviour opt-in-flagged / command-created / guarded-hash; the pinned replay snapshot never moved). New sim commands (`order_*`, `vehicle_*`, `set_setting`) + opt-in flags (`airportFtaEnabled`, `perTypeCatchmentEnabled`) all default-off. Graphics visual pass is owner-GPU-deferred (SwiftShader can't eyeball). MAJOR STOP gate for review.

## RUN: Full-Parity Mega-Run (active, started 2026-07-22)

Plan `~/.claude/plans/most-of-the-functions-mossy-quokka.md`: Track E (Persistence/editor) → V (Vehicle-parity sim) → G (SOTA graphics) → UI (window parity). Non-stop within a track; git-tracked at each phase. Determinism byte-identical throughout (all new state opt-in/command-created/guarded-hash).

## Track UI — Full window parity (started 2026-07-23)

### UI4 (slice 5) — Standalone economy graph windows (2026-07-23, tag v0.36.13-ui4e)

Adds the standalone graph windows OTTD's "Graphs" menu opens (graph_gui.cpp) — Operating Profit + Delivered Cargo — as their own dated, legended charts, so the UI4 widget now serves multiple economy series, not just the company panel.

- `src/ui/pix/window_graph.ts` (new) — a generic `openGraph(title, series, xLabels?, format?)` window over the shared `drawChart` widget (labels + x-axis date ticks + legend enabled), so every menu graph is the same widget with a different ledger series. Empty series → a "(no data yet)" placeholder (no panel).
- `src/app/main.ts` — `__openProfitGraph` (quarter net = income + expenses, reversed to a left→right timeline) + `__openCargoGraph` (total delivered units per quarter), each with the same current-month − N-quarters x-axis start as the company chart. `tools/smoke.mjs` opens both in the smoke pass.
- No new pure logic (reuses the vitest-covered `chart.ts` coord/date model) → gate = typecheck/lint/build + determinism, matching the sibling sim-free window slices.

**Gate**: typecheck clean · lint clean · **616 tests** (unchanged; presentation-only) · determinism byte-identical (3/3; UI-only, no `src/sim` touch) · build green.

**Deferred (UI4 continuation)**: the Income / Company-Value / Performance-History graphs (same widget, ledger series already available); dataset highlight/exclude toggles + the interactive company-selection legend panel.

### UI2 (slice 3) — Vehicle details pane (2026-07-23, tag v0.36.12-ui2c)

Closes the documented UI2 "details pane" deferral: a window showing a train's age / running cost / weight-power-speed / profit / reliability / per-cargo capacity — the "details" tab of OTTD's vehicle window.

- `src/ui/vehicle_details.ts` (new, pure — no sim runtime) — `vehicleDetailLines(VehicleDetail)`: the detail rows in OTTD draw order — age+max-age + running cost/yr (vehicle_gui.cpp:2587-2591), weight/power/max-speed (:2601, train original-accel), profit this/last year (:2620), reliability + breakdowns-since-service (:2633), then the total-capacity header + per-cargo rows (train_gui.cpp:446,458). Negative profit keeps a red-money minus; no capacity → an explicit placeholder. Faithful subset (realistic-accel max-TE, feeder-share footer, freight multiplier documented out).
- `src/ui/pix/window_vehicledetails.ts` (new) — sim-free pix window over the pre-formatted lines (pix no-sim-internals boundary; the app formats).
- `src/app/main.ts` — `__openVehicleDetails(id?)` builds the snapshot for the first train: age from `(tick − buildTick)/(DAY_TICKS·365)`, `baseLife` max age, `engineRunningCost` summed over the consist (via `prices.computeBase`), consist cache weight/power/maxSpeed, reliability from the breakdown state (0xffff→%), and the per-cargo capacity totals. `tools/smoke.mjs` opens it in the smoke pass.
- 4 oracles (`test/ui/vehicle_details.test.ts`): the rows in draw order; negative profit keeps the minus; empty capacity → placeholder + length; capacity rows track the cargo list.

**Gate**: typecheck clean · lint clean · **616 tests** (+4) · determinism byte-identical (3/3; UI-only, no `src/sim` touch) · build green (CDP smoke unreliable on this SwiftShader box — window is pattern-identical to the smoke-verified sibling windows).

**Deferred (UI2 continuation)**: the interactive order editing (add/insert/delete/reorder stops, toggle load-unload/non-stop/depot flags, set conditional jumps, timetable pane); clone / start-stop / send-to-depot actions; per-type filtering + sort; the road/ship/aircraft detail variants (articulated-RV / ship / aircraft capacity lines).

### UI4 (slice 4) — Chart x-axis date ticks + multi-series legend (2026-07-23, tag v0.36.11-ui4d)

Finishes the UI4 graph-chrome deferrals: the company chart now carries a dated x-axis (quarter ticks) and a colour-swatch legend, so a multi-series overlay reads as named, dated curves — not an unlabelled shape.

- `src/ui/pix/chart.ts` — new pure `xAxisLabels(numVertLines, startMonth, startYear, increment=3)` (graph_gui.cpp:498-521 BaseGraphWindow::DrawGraph date loop: month/year start at the members set in UpdateStatistics :866-882, then `month += month_increment; if (month >= 12) { month -= 12; year++; }`; finance graphs use increment 3 = one quarter, :219) + `formatChartDate`/`MONTH_ABBR` (compact "Mon Year"). `ChartSeries` gains an optional `label` (the GraphLegendWindow company name, :66-82). `drawChart` gains `xLabels` + `legend` opts: it reserves a bottom gutter (date row + one legend row per named series), draws the date ticks (thinned to ~1/48px so they never collide) under each grid column, and a swatch+name legend beneath.
- `src/ui/pix/window_companystats.ts` — enables `xLabels` (when supplied) + `legend` (when any series is labelled); the chart panel grows 96→120px for the new gutters.
- `src/app/main.ts` — `__openCompanyStats` labels the net series ("Company net") and derives the leftmost x-tick date from the current game month minus `net.length` quarters (`s.economy.year/.month`), stepping one quarter per column.
- 4 oracles added (`test/ui/chart.test.ts`, 18 total): `formatChartDate` month-wrap; `xAxisLabels` n+1 quarterly ticks with year roll-over + exact 3-month spacing; default-increment quarterly sequence.

**Gate**: typecheck clean · lint clean · **612 tests** (+3) · determinism byte-identical (3/3; UI-only, no `src/sim` touch) · build green.

**Deferred (UI4 continuation)**: the operating-profit / delivered-cargo / performance-history graphs as their own windows (same widget, different series); dataset highlight/exclude toggles (the GraphLegendWindow click-to-exclude); the company-selection panel as an interactive window.

### UI4 (slice 3) — Chart y-axis value labels (2026-07-23, tag v0.36.10-ui4c)

Adds the y-axis value scale to the UI4b line chart — the graph now reads quantitatively, not just as a shape.

- `src/ui/pix/chart.ts` — new pure `yAxisLabels(interval, numHoriLines)` (graph_gui.cpp:471-489: `num_hori_lines + 1` ticks, `interval.highest` at the top stepping down by `(highest−lowest)/num_hori_lines`) + `formatChartValue` (compact `k`/`M` suffixes). `drawChart` gains a `labels` option: it reserves a fixed left gutter, draws each tick value right-aligned against its grid row, and shifts the plotted data rect right by the gutter so the curve never overlaps the scale.
- `src/ui/pix/window_companystats.ts` — enables `{ labels: true }` on the company chart.
- 2 oracles added (`test/ui/chart.test.ts`, 11 total): `yAxisLabels` count/top/bottom + uniform descending step; `formatChartValue` k/M compaction.

**Gate**: typecheck clean · lint clean · **609 tests** (+2) · determinism byte-identical (3/3; UI-only) · build green. **Drive-by**: de-flaked `test/sim/town_tiers.test.ts` "save round-trips … hash-identical" — a 7000-tick + double-hash test that intermittently timed out at ~5.08s against the 5s default under full-suite thrash (isolated ≈0.8s); bumped its cap to 30s (matches the repo's prior load-flake de-flaking of `random.test.ts` / `editor.test.ts`).

**Deferred (UI4 continuation)**: x-axis quarter/date tick labels; multi-series overlay + a colour legend (company-selection panel); the operating-profit / delivered-cargo / performance-history graphs as their own windows (same widget, different series).

### UI2 (slice 2) — Vehicle orders window (2026-07-23, tag v0.36.9-ui2b)

Opens the documented "biggest playability gap": a window that lists the ordered stops a vehicle follows, with faithful order-line wording (order_gui.cpp).

- `src/ui/order_format.ts` (new, pure — type-only `TrainOrder` import, no sim runtime) — `orderLabel` / `orderCargoSuffix` / `orderCondClause` / `orderLines`: the go-to-station / go-to-depot(Service) / conditional heads (order_gui.cpp:120-152), the load/unload combined suffix — full-load / no-load / transfer / no-unload and their pairings (:37-100), and the conditional comparator clause with 1-based jump targets (:169-176). Faithful subset (full-load-any / forced-unload / refit / non-stop variants are outside our order model — documented).
- `src/ui/pix/window_orders.ts` (new) — sim-free pix window over the pre-formatted lines (honours the pix no-sim-internals boundary; the app does the formatting).
- `src/app/main.ts` — `__openOrders(id?)` formats the target train's `orders` via `orderLines` (defaults to the first train); `tools/smoke.mjs` opens it in the smoke pass.
- 8 oracles (`test/ui/order_format.test.ts`): plain station (no suffix); full-load / no-load; transfer / no-unload; combined transfer+load; depot service head; conditional comparator+value clause (1-based target); unconditional + boolean forms; `orderLines` empty-placeholder + numbered lines.

**Gate**: typecheck clean · lint clean · **607 tests** (+8) · determinism byte-identical (3/3; UI-only, no `src/sim` touch) · build green (CDP smoke unreliable on this SwiftShader box — window is pattern-identical to the smoke-verified sibling windows).

**Deferred (UI2 continuation)**: the interactive editing — add / insert / delete / reorder stops, toggle the load-unload / non-stop / depot-service flags, set conditional jumps, and the timetable pane; skip-to-order / goto buttons; the same list for road/ship/aircraft (they share the timetable engine but carry a simpler order model); a vehicle **details** pane (cargo capacity / age / reliability / running cost).

### UI1 (slice 2) — Minimap click-to-scroll (2026-07-23, tag v0.36.8-ui1b)

Closes the UI1 continuation: clicking the minimap now **centres the main viewport** on that tile — the smallmap scroll-to behaviour (smallmap_gui.cpp `SmallMapWindow::OnClick` → `ScrollMainWindowToTile`).

- `src/ui/minimap_modes.ts` — new pure `minimapClickToTile(offsetX, offsetY, dispW, dispH, mapW, mapH)`: inverse-projects a click on the CSS-stretched minimap canvas (via `getBoundingClientRect` fractions, so it's independent of the canvas's intrinsic pixel size) back to a clamped map tile. Integer math → unit-testable.
- `src/ui/toolbar.ts` — `renderMinimap` adds a `click` listener (crosshair cursor) that runs `minimapClickToTile` and fires a new `onMinimapClick(tileX, tileY)` hook.
- `src/app/main.ts` — wires `onMinimapClick` to `cam.centerOn(tx, ty)` (tile == world unit, matching the initial `centerOn(mapSize/2, mapSize/2)` framing); keeps the current zoom.
- 5 oracles (`test/ui/minimap_modes.test.ts`, 10 total): centre click → centre tile; top-left → (0,0); far-corner/overshoot clamps to the last tile; per-axis independent mapping for a non-square map + stretch; degenerate zero-size display → tile 0.

**Gate**: typecheck clean · lint clean · **599 tests** (+5) · determinism byte-identical (3/3; UI-only, no `src/sim` touch) · build green.

**Deferred (UI1 continuation)**: a viewport-rectangle overlay on the minimap (the white box showing the current view); drag-to-scroll (continuous) as well as click; extra detached viewport windows; the linkstats overlay drawing actual cargo-flow lines.

### UI4 (slice 2) — Pix line-chart widget (2026-07-23, tag v0.36.7-ui4b)

Closes the UI4 follow-on: the **plotted-curve graph** the OTTD finance/economy windows draw. The company-stats window now tops its figures with a line chart of the company's quarter-net (income + expenses) history — the data OTTD's Income graph plots.

- `src/ui/pix/chart.ts` (new, pure, no `src/sim` import — respects the pix lint boundary) — the coordinate model ported faithfully from graph_gui.cpp: `valuesInterval` (:272-340, y-axis range from the data extremes, 10%-padded, snapped to grid rows), `numHoriLinesFor` (:390-393), `chartLayout` (:405-419, xSep/ySep snap + zero-line `xAxisOffset`), `datapointY` (:592, value→pixel), `datasetPoints` (:556-608, x start + right-align of short series). Plus a browser-tier `drawChart` renderer (grid, y-axis, zero line, per-series polyline+dots). Documented simplifications: the y-label/date-label rect insets are the caller's gutter; the int64 `reduce_range` overflow split is dropped (JS numbers exact to 2^53, ADR-0003).
- `src/ui/pix/window.ts` — `PixWindow` gains an optional `postDraw` hook (run after the widget leaves) so a window can paint a custom pass (the chart) into a reserved panel's rect.
- `src/ui/pix/window_companystats.ts` — reserves a chart panel + wires `drawChart` over the app-supplied series (empty series → no panel, unchanged text-only window).
- `src/app/main.ts` — `__openCompanyStats` builds the series from `ledger.old` (net per completed quarter, reversed to an oldest→newest timeline).
- 9 oracles (`test/ui/chart.test.ts`): grid-line count base 8 / grows above 160px; empty data → symmetric ±grid; all-positive → lowest 0; symmetric ± → zero-centred; layout snaps + zero line at the foot for +only data; `datapointY` max→top / min→bottom / 0→zero-line and monotone (higher value ⇒ smaller y); `datasetPoints` right-aligns a short series + preserves null gaps + full-width starts at column 0.

**Gate**: typecheck clean · lint clean · **594 tests** (+9) · determinism byte-identical (3/3; UI-only, no `src/sim` touch) · build green. **Drive-by**: fixed a pre-existing typecheck break in `src/render/postfx.ts:50` (G4's GTAO `scenePassColor.mul(aoPass)` cast — OperatorNode → TextureNode — now bridged through `unknown`; the repo `typecheck` gate had been red since G4/G5).

**Deferred (UI4 continuation)**: multi-series overlay + a legend (company-selection panel, graph_gui.cpp:120-150); y-axis value labels + x-axis quarter/date ticks; the operating-profit / delivered-cargo / performance-history graphs as their own windows (same widget, different series); dataset highlight/exclude toggles.

### UI1 — Minimap view-modes (2026-07-23, tag v0.36.6-ui1)

The minimap gains the **7 smallmap view-modes** (smallmap_gui.cpp): contour · vehicles · industry · routes · vegetation · owner · links, with a click-to-cycle selector. Closes the long-standing W5 deferral.

- `src/ui/minimap_modes.ts` (new) — a **pure** `minimapColor(map, tile, mode)` (integer → RGB) implementing each mode's colour rule + `MinimapMode` enum + names. Vitest-testable independent of the canvas.
- `src/ui/toolbar.ts` — `renderMinimap` now drives its pixel colours from `minimapColor(this.minimapMode)` and adds a mode-cycle button that re-renders.
- 5 oracles (`test/ui/minimap_modes.test.ts`): 7 modes exposed; water is blue in every mode; vegetation→trees green / industry→industry orange; routes highlights transport over dim land; owner colours by tile owner deterministically (distinct hues, stable).

**Gate**: typecheck clean · lint clean · **581 tests** (+5) · determinism byte-identical (UI-only, no `src/sim` touch) · build green.

**Deferred (UI1 continuation)**: click-to-scroll the main viewport from the minimap; extra viewport windows; the linkstats overlay drawing actual cargo-flow lines (currently colour-coded like routes).

### UI4 (slice 1) — Company league / graph figures (2026-07-23, tag v0.36.5-ui4)

UI4 opener (graph_gui.cpp): performance rating (/1000), company value, cash/loan, and the current-quarter income/expenses/delivered — the figures the graph windows plot. Sim-free pix window; the pix line-chart widget (plotted curves) is the follow-on. `src/ui/pix/window_companystats.ts` + `__openCompanyStats` hook. Gate: typecheck/lint/build clean (CDP smoke unreliable on this box; pattern-identical to smoke-verified siblings).

### UI3 (slice 3) — Industry view window (2026-07-23, tag v0.36.4-ui3c)

Industry view (industry_gui.cpp): production (per-cargo waiting + rate) + accepted cargo + closed flag. Completes the object-view trio (town · station · industry). Sim-free pix pattern; gate = typecheck/lint/build clean (CDP smoke unreliable on this SwiftShader box; window pattern-identical to the smoke-verified siblings). `src/ui/pix/window_industryview.ts` + `__openIndustryView` hook.

### UI2 (slice 1) — Fleet / vehicle-list window (2026-07-23, tag v0.36.3-ui2)

Opens UI2 (the biggest playability gap) with the cross-type vehicle list (vehicle_gui.cpp): every train / road vehicle / ship / aircraft with id, type, state, profit + a CRASHED flag. Same sim-free pix pattern.

- `src/ui/pix/window_fleetlist.ts` (new) — pure pix window over pre-computed rows.
- `src/app/main.ts` — `__openFleet` walks all four vehicle managers and builds the rows in the app layer.
- `tools/smoke.mjs` — opens the fleet list in the smoke pass.

**Gate**: typecheck clean · lint clean · **576 tests** (UI presentation) · determinism byte-identical (no `src/sim` touch) · build green · CDP smoke (see gate note).

**Deferred (UI2 backlog)**: per-type filtering + sort; vehicle **details** pane (cargo/age/reliability/profit graph); the **orders window** (add/remove/reorder stops, full-load/unload/transfer flags, timetable pane) — the largest remaining playability piece; clone/start-stop/send-to-depot actions.

### UI3 (slice 2) — Station view window (2026-07-23, tag v0.36.2-ui3b)

Station view (station_gui.cpp): waiting cargo + acceptance rating per cargo type. Same sim-free pix pattern.

- `src/ui/pix/window_stationview.ts` (new) — pure pix window over pre-computed rows.
- `src/app/main.ts` — `__openStationView(sid?)` computes per-cargo rows (waiting amount + rating %) in the app layer; defaults to the first station.
- `tools/smoke.mjs` — opens the station view in the smoke pass.

**Gate**: typecheck clean · lint clean · **570 tests** · determinism byte-identical (no `src/sim` touch) · build green · CDP smoke 0 JS errors.

### UI3 (slice 1) — Town Directory window (2026-07-23, tag v0.36.1-ui3)

The Town Directory (town_gui.cpp): every town by population — city star, house count, growth state. Presentation-only, same sim-free pix pattern as UI5.

- `src/ui/pix/window_townview.ts` (new) — pure pix window over pre-computed rows.
- `src/app/main.ts` — `__openTownView` QA hook computes the per-town rows (sorted by population, city ★, houses, growing/stable) in the app layer.
- `tools/smoke.mjs` — opens the Town Directory in the smoke pass.

**Gate**: typecheck clean · lint clean · **570 tests** (UI presentation) · determinism byte-identical (no `src/sim` touch) · build green · CDP smoke 0 JS errors.

**Deferred (UI3 continuation)**: per-town view with authority actions (fund/advertise/bribe) + rating bars; station view (waiting cargo + ratings); industry view (production/accepted); click-through from the directory.

### UI5 (slice 1) — Land Info window (2026-07-23, tag v0.36.0-ui5)

Opens Track UI with the Land Area Information window (misc_gui.cpp `ShowLandInfo`): a snapshot of a tile's type/height/owner + land-purchase claim. Presentation-only.

- `src/ui/pix/window_landinfo.ts` (new) — a pure pix window over pre-computed fact strings (sim-free, respecting the `src/ui/pix` no-sim-internals lint boundary).
- `src/app/main.ts` — `__openLandInfo(tile?)` QA hook computes the tile facts (type name, height, owner, land claim) in the app layer and opens the window (defaults to the map centre).
- `tools/smoke.mjs` — opens the Land Info window in the standard smoke pass (must not throw).

**Gate**: typecheck clean · lint clean (pix boundary honoured — window takes strings, app computes them) · **570 tests** (UI presentation, unchanged) · determinism byte-identical (no `src/sim` touch) · build green · CDP smoke 0 JS errors (Land Info window opened).

**Deferred (Track UI backlog, documented)**: UI1 minimap 7 view-modes + click-to-scroll; UI2 fleet windows (vehicle list / details / **orders window** — the biggest playability gap); UI3 object-view windows (depot/station/town/industry); UI4 graphs + league; UI5 remainder (transparency options, message/news settings, window snap, localisation skeleton).

## Track G — SOTA graphics (started 2026-07-23)

### G1 (slice 1) — Enable 512² maps (2026-07-23, tag v0.35.4-g1)

Flips `DISABLED_SIZES` to enable **512² maps** — unblocked by the R1 perf pass (per-day full-map scans → buildVersion-gated rebuilds, 0.017 ms/tick sim soak) + a real GPU now being available. `src/ui/landing.ts`: `DISABLED_SIZES` emptied, 512² selectable. Config-only: 585 tests + determinism unchanged, build green. **4096² + CSM cascades stay owner-GPU-gated** (a later G1 budget pass; SwiftShader can't measure fps).

### G5 (slice 1) — Retro per-spec sprite mapping (2026-07-23, tag v0.35.5-g5)

Retro mode now keys each billboard to the tile's **actual spec** — the tree sprite follows the tree species, the house sprite follows the house-spec id — instead of the tile position modulo. A given species always renders its own OpenGFX sprite. Presentation-only.

- `src/render/retro.ts` — `TREE_SPRITES[getTreeType(t) % …]` / `HOUSE_SPRITES[getHouseType(t) % …]` using the G-P4-identified sprite-id tables; no new assets.
- Gate: typecheck clean · lint clean · **585 tests** (render-only) · determinism byte-identical (no `src/sim` touch) · build green. Visual verified via the retro toggle (`R`) on-device (owner — SwiftShader smoke unreliable).

**Deferred (G5 continuation)**: per-industry sprite ids + vehicle sprite billboards (need the OpenGFX contact-sheet identification run, `tools/contact.ts`); seasonal/climate sprite sets (arctic/tropic/toyland GRFs fetched but their sprite ids not yet mapped); instanced sprite-atlas (per-tile `THREE.Sprite` cap).

### G4 (slice 1) — GTAO ambient occlusion (2026-07-23, tag v0.35.3-g4)

Adds the GTAO ambient-occlusion node to the post-fx chain — crevices/contacts darken — the AO item deferred from G-P5. Presentation-only.

- `src/render/postfx.ts` — imports `ao` (three GTAONode), composites `sceneColor.mul(ao(depth, normal, camera))` **before** bloom, **fully guarded**: if the backend's scene pass lacks depth/normal or the AO node fails to construct, it degrades to bloom-only (and the whole chain stays default-off, so the base `render(scene,camera)` path is always correct). `aoAvailable` flag reports the outcome.
- Gate: typecheck clean · lint clean · **585 tests** (render-only, unchanged) · determinism byte-identical (no `src/sim` touch) · build green (GTAO node imports + bundles). **Visual is owner-GPU-verified** — SwiftShader (~2 fps headless) can't eyeball AO, same as G-P1 bloom.

**Deferred (owner-GPU)**: on-device GTAO strength/radius tuning + fps impact; SSAO fallback for the WebGL2 path; the `DISABLED_SIZES` 512²/4096² flip + CSM cascades (G1, real-GPU only).

### G3b — Climate terrain bands: snow-line + desert (2026-07-23, tag v0.35.2-g3b)

Terrain colour now varies by climate — arctic drops the snow line, tropic paints sandy desert lowlands — the landscape-richness item from G3. Presentation-only.

- `src/render/terrain.ts` — pure `climateBands(landscape)` (arctic snowLine 6 / tropic desert / temperate 12) + `landBand(minH, cfg)` (height→RGB with the snow cap + desert bands); `tileColor` + `TerrainRenderer(map, landscape)` thread the climate through. `src/app/main.ts` passes `sim.state.landscape`.
- 4 oracles (`test/render/terrain_climate.test.ts`): arctic snow line < temperate; arctic snow-caps a mid height temperate still renders as rock; tropic paints sandy (red>green) lowlands; temperate lowland stays green.

**Gate**: typecheck clean · lint clean · **585 tests** (+4) · determinism byte-identical (render-only) · build green.

**Deferred (G3 continuation)**: rivers/rocks/farm-field distinct tile geometry; the sand→snow **transition blend** (hard band now); desert heat-haze.

### G3 (slice 1) — Rail catenary for electrified track (2026-07-23, tag v0.35.1-g3)

Electrified plain rail (`RailType.Electric`) now carries overhead catenary — masts + contact wires — the first of Track G's landscape-richness set. Presentation-only → zero `src/sim` touch.

- `src/render/rail.ts` — a merged catenary structure (two 0.42-high masts + two contact wires, vertex-coloured via `models.box`/`merge`), instanced **once per Electric plain-rail tile** through the existing `add()` instanced-mesh path; non-electric track is untouched (no matrices emitted → the mesh is skipped). Rebuilt with the rest of the rail layer on `buildVersion` change.

**Gate**: typecheck clean · lint clean · **570 tests** (render-only, unchanged) · determinism byte-identical (no `src/sim` touch) · build green · CDP smoke 0 JS errors.

**Deferred (G3 continuation, documented)**: rivers/rocks/farm-field tile visuals; snow-line + desert transitions per climate; catenary droop curve + pull-off wires (straight contact wire now); per-tile mast dedup at junctions.

### G2 (slice 1) — Night window-lights + streetlights (2026-07-23, tag v0.35.0-g2)

Houses and roads now glow warmly as night falls, keyed to the G-P5 `DayNightCycle` — the first of Track G's water+night work. Presentation-only → zero `src/sim` touch, tests + determinism byte-identical.

- `src/render/sky.ts` — `DayNightCycle.nightFactor` (0 day → 1 night), derived from the sun intensity.
- `src/render/houses.ts` — the shared house material gains a warm emissive (`0xffcc66`); `setNight(f)` scales `emissiveIntensity` to `f·0.28` (subtle window-glow read).
- `src/render/road.ts` — road surface gains a warm emissive (`0xffdd99`); `setNight(f)` → `f·0.12` (streetlight approximation).
- `src/app/main.ts` — the frame loop drives `houseRenderer.setNight` / `roadRenderer.setNight` from `dayNight.nightFactor` each tick.

**Gate**: typecheck clean · lint clean · **570 tests** (render-only, unchanged) · determinism byte-identical (no `src/sim` touch) · build green · CDP smoke 0 JS errors.

**Deferred (G2 continuation, documented)**: TSL water planar reflections/refraction + shore-foam band (needs render-target reflection passes); per-window emissive bands (whole-building tint now); per-streetlight post geometry along road edges (surface glow now).

## Track V — Vehicle-parity sim (started 2026-07-23)

### V3d — Airport FTA tables: international — **all 7 airports done** (2026-07-23, tag v0.34.8-v3d)

The last + largest layout. **All 7 upstream airport finite-state graphs are now transcribed** (country · commuter · city · metropolitan · heliport · helidepot · international).

- `src/sim/data/airport_fta.ts` — `INTERNATIONAL_FTA` (airport_movement.h:587-647, 53 states): 6 terminals, 2 helipads, **dual hangar** (TermGroup1 + TermGroup2 with Hangar2Area), and the enter/exit taxi-group blocks (TermGroup2Enter1/2, TermGroup2Exit1/2). New block + heading constants (Term4/5/6, TermGroup1/2, TG2 enter/exit).
- 1 oracle added (`test/sim/airport_fta_v3.test.ts`, 11 total): all **seven** graphs structurally valid; international resolves a TERM1 arrival (TermGroup1 → state 4, reserves Term1).
- Determinism-safe: pure unreferenced module → corpus byte-identical.

**Gate**: typecheck clean · lint clean · **576 tests** · determinism byte-identical (3/3) · build green.

**V3 airport-FSM data COMPLETE** (7/7 FTA graphs + block/heading enums + engine + validator). Remaining V3 work = wire the engine into the aircraft tick + port the movement-position tables to the renderer (inert in our taxi-less FSM until then — documented in spec 32 §V3).

### V3c — Airport FTA tables: metropolitan + heliport + helidepot (2026-07-23, tag v0.34.7-v3c)

Three more layouts — **6 of the 7** airports now have their full FTA graph (country · commuter · city · metropolitan · heliport · helidepot). Only the (huge) international remains.

- `src/sim/data/airport_fta.ts` — `METROPOLITAN_FTA` (airport_movement.h:548-581, split runway-in/out via RunwayIn=AirportBusy + RunwayOut blocks), `HELIPORT_FTA` (:746-757, helicopter-only, single pad) and `HELIDEPOT_FTA` (:765-788, heli + hangar, pre-helipad buffer) transcribed verbatim; new block `Hangar2Area`. `validateFta` now accepts HELITAKEOFF (heli-only airports have no plane TAKEOFF).
- 3 oracles added (`test/sim/airport_fta_v3.test.ts`, 10 total): all six graphs structurally valid; heliport reserves its pad (Helipad1); helidepot routes a landing heli through the pre-helipad buffer.
- Determinism-safe: still an unreferenced pure module → corpus byte-identical.

**Gate**: typecheck clean · lint clean · **575 tests** · determinism byte-identical (3/3) · build green.

**Deferred**: the international FTA (52 states, TermGroup1/2 + Hangar2 dual-hangar — the largest layout, `r()`-transcribable in a follow-on); the aircraft-tick integration (inert until the full movement-position model, per spec 32 §V3).

### V3b — Airport FTA tables: commuter + city (2026-07-23, tag v0.34.6-v3b)

Extends the V3 FTA engine to two more layouts — **3 of the 7** airports now have their full finite-state graph (country + commuter + city). Pure module, vitest-gated.

- `src/sim/data/airport_fta.ts` — the block enum grows to the full set (Term3, Helipad1/2, RunwayOut, Taxiway, OutWay, InWay, AirportEntrance, PreHelipad); `AHeading` gains TERM3/HELIPAD1/HELIPAD2. `COMMUTER_FTA` (airport_movement.h:456-501, 3 terminals + 2 helipads + heli approach/takeoff) and `CITY_FTA` (:507-542, large 3-terminal single-runway) transcribed verbatim via a compact `r()` row builder. `validateFta` checks every `next` targets a defined state (catches transcription typos) + the FLYING/TAKEOFF entry states exist.
- 3 oracles added (`test/sim/airport_fta_v3.test.ts`, 7 total): all three graphs structurally valid; commuter routes to Term3 via the taxiway (reserves Term3); city serialises its runway via AirportBusy (a landing plane blocks while another holds it on takeoff).
- Determinism-safe: still an unreferenced pure module → corpus byte-identical.

**Gate**: typecheck clean · lint clean · **573 tests** (+3) · determinism byte-identical (3/3) · build green.

**Deferred**: metropolitan / international / heliport / helidepot FTAs (4 of 7 remain — same `r()` transcription); the aircraft-tick integration (inert in our taxi-less FSM until the full movement-position model lands — documented in spec 32 §V3).

### V3 — Airport taxi-node FSM: country FTA engine + spec (2026-07-23, tag v0.34.5-v3)

Lands the faithful airport finite-state-machine model (the plan's Large phase) as **spec + a tested FTA contention engine** for the country airfield — the real runway/terminal contention that replaces the B7 capacity approximation.

- Spec `docs/spec/32-airports.md §V3` — the movement-state + block enums (airport.h:61-130), the country airfield's full FTA graph (airport_movement.h:424-451), and the block-reservation contention model, all `file:line`-cited; the slice order for the remaining 6 layouts.
- `src/sim/data/airport_fta.ts` (new, pure/integer/no-RNG) — `COUNTRY_FTA` (22-node graph transcribed verbatim), `AirportBlocks` (reserved-block bitset), `ftaRow` (single-row-unconditional vs multi-row heading/TO_ALL match, aircraft_cmd.cpp:1846-1865), and `ftaAdvance` (reserve-or-wait: a plane advances only if the move's block is free, reserving it and releasing the one it held). The shared `AirportBusy` block is the country airport's contention.
- 4 oracles (`test/sim/airport_fta_v3.test.ts`): heading-specific rows beat the TO_ALL fallback; hangar→terminal reserves Term1; full hangar→takeoff→air path (0→1→6→7→8→9→0, all blocks released airborne); **AirportBusy serialises two planes** — a landing plane holds at the runway threshold (pos 11) while another is taking off, then proceeds once the block frees.
- **Determinism-safe by construction**: a standalone module, not yet referenced by the aircraft tick or hash → the corpus is byte-identical.

**Gate**: typecheck clean · lint clean · **570 tests** (+4) · determinism byte-identical (3/3; unreferenced module) · build green.

**Track V COMPLETE** (V1 · V1b · V2 · V4 · V5 · V3-engine). Remaining V3 follow-on (documented): wire the FTA engine into the aircraft tick (replace the parked→cruise FSM with node-by-node taxiing + per-terminal blocks), port the other 6 airport FTAs, and wire the movement-data node positions to the renderer — a dedicated session per the spec's slice order.

### V5 — Small-parity sweep: town-road-removal rating (2026-07-23, tag v0.34.4-v5)

Closes the T3 town-road-removal deferral: removing a **town-owned** road (owner 0) now costs the nearest town local-authority rating. Opt-in behind vanilla towns → flag-off byte-identical.

- `src/sim/commands/road.ts` — `remove_road` reads the tile's road owner before removal; on a successful town-road removal it applies `applyConstructionRating(tile, dec, RATING_ROAD_MINIMUM)`. New pure `roadRemovalRating` (road_cmd.cpp:282-300): `dec` = `RATING_ROAD_DOWN_STEP_INNER` (−50) when the removed bits disconnect a through road (`KillFirstBit(n)≠0 && n&remove`), else `RATING_ROAD_DOWN_STEP_EDGE` (−18); `n` = neighbour-connected directions.
- Determinism-safe: `applyConstructionRating` no-ops unless `vanillaTownsEnabled`, and the owner/rating computation is pure (no mutation) otherwise.
- 4 oracles (`test/sim/road_removal_rating_v5.test.ts`): inner penalty (−50, middle of a 3-tile through road); edge penalty (−18, dead-end); **flag-off → no rating entry**; a player-owned road (owner 1) removal leaves the town rating untouched.

**Gate**: typecheck clean · lint clean · **566 tests** (+4) · determinism byte-identical (3/3; vanilla-guarded) · build green.

**Track V status**: V1 (RV timetables) · V1b (ship+aircraft timetables) · V2 (RV crashes) · V4 (pre-signals) · V5 (road-removal rating) shipped. **V3 (airport taxi-node FSM — port of `airport_movement.h` movement tables + AirportFTA for the 7 layouts, a Large phase) remains** the last Track-V item, documented for a dedicated session.

**Deferred within V5 (documented)**: per-station-type catchment radii (bus 3/dock 5) — touches the hashed industry-cargo path, needs an opt-in guard to stay byte-identical; ship lock z-transit + ship/aircraft depot-service routing (movement refinements).

### V4 — Pre-signals (entry / exit / combo) (2026-07-23, tag v0.34.3-v4)

Gives entry/combo signals their faithful follow-set semantics (signal.cpp) instead of the block-signal stand-in: an entry (or combo) signal is green **iff at least one exit/combo signal in the block it faces is green** — not its own segment occupancy. Signal GUI already exposes the type buttons.

- `src/sim/signals.ts` — `BlockSignalUpdater.updateAll` split into two passes: pass 1 evaluates block + exit signals by segment-free (unchanged); entry/combo are collected and resolved in **pass 2**, a bounded fixpoint that reads the exit/combo states at the far boundary of the block ahead (new `exitGreenAhead` flood, stopping at signal boundaries). Combo chains propagate through the fixpoint. PBS untouched (reservation-driven).
- **Byte-identical guarantee**: only entry/combo-typed signal trackdirs get the new treatment; a map with none makes pass 2 a no-op → determinism corpus unchanged (empirically confirmed 3/3).
- 4 oracles (`test/sim/presignals_v4.test.ts`): entry follows a green exit (block free); entry goes red when the exit ahead is red (train beyond it, **not** the entry's own segment); **combo chain** entry→combo→exit propagates green and red; a plain block signal is unaffected (regression guard).

**Gate**: typecheck clean · lint clean · **562 tests** (+4) · determinism byte-identical (3/3; entry/combo-only change, no fixture uses them) · build green.

**Deferred (documented)**: the incremental UpdateSignalsInBuffer buffer (we do a global sweep — behaviour-equal); pre-signal-aware pathfinding penalties; two-way-entry / one-way exit edge encodings beyond the type field.

### V2 — Road-vehicle crashes (2026-07-23, tag v0.34.2-v2)

An RV caught on a level crossing that a train bars is destroyed, then removed after a wreck timer — the iconic level-crossing crash. Opt-in behind a dedicated crash RNG → default off, fixtures byte-identical.

- `src/sim/road.ts` — `RoadVehicle` gains `crashed`/`crashCtr`/`victims`. `RoadVehicleManager.enableCrashes(seed)` (dedicated RNG `gameSeed ^ 0x00c2a5b0`, off the shared stream). Tick loop: a crashed RV runs `crashCtr++` and is removed at `RV_CRASH_MAX=2220` (RoadVehIsCrashed, roadveh_cmd.cpp:524-538); a moving RV whose current tile is a **barred level crossing** crashes (train hit it), and one on a water tile crashes flooded (`crashCtr=2000`, roadveh_cmd.cpp:551). `crashRv`: victims = `RandomRange(cargo+1) + 1` driver (RoadVehicle::Crash, :540-553), cargo lost, `onCrash` news hook.
- `src/sim/state.ts` — `enableRvCrashes()` + the `onCrash` → `NewsType.Accident` (`rv_crash:<victims>`) wire, parity with train/aircraft crashes.
- Hash: RV crash state guarded on `crashesEnabled`. Save: per-RV crash fields + manager crash seed/RNG folded into `RoadVehManagerState`.
- 5 oracles (`test/sim/crash_rv.test.ts`): barred-crossing crash (driver + Accident news); wreck removed past the timer; **default-off → no crash**; crash round-trips through save (hash-identical); replay-deterministic with crashes on.

**Gate**: typecheck clean · lint clean · **558 tests** (+5) · determinism byte-identical (3/3; crashes opt-in, guarded hash) · build green.

**Deferred (documented)**: ship crashes (ships don't collide in our routing — needs disaster/ship-collision infra); the train-side reservation that bars a crossing over an RV (we trigger off the existing barred state — faithful effect); explosion/rubble render stages; the drive-through-stop leave-on-crash detail.

### V1b — Ship + aircraft timetables (2026-07-23, tag v0.34.1-v1b) — **V1 three-manager goal complete**

Extends the V1 shared engine to the remaining two vehicle types, so all four managers (train/RV/ship/aircraft) now run the P11e timetable model.

- `src/sim/watervehicles.ts` — `Ship` + `Aircraft` gain the timetable fields; `WaterAirManager.enableTimetables()` + `setShipTimetable`/`setAircraftTimetable` + `setShipTimetableStart`/`setAircraftTimetableStart` (auto-separation). Ship tick: per-tick timer, `ttUpdate(true)` on arrival (Moving→AtStop), departure hold in `shipLoadUnload`. Aircraft tick: per-tick timer, `ttUpdate(true)` on the Landing→AtStop transition, departure hold in `planeLoadUnload` before advancing the stop. Opt-in — off by default.
- Hash: ship + aircraft timetable state guarded on `timetablesEnabled` → default byte-identical. Save: per-vehicle timetable fields + `timetablesEnabled` in `WaterAirManagerState`.
- 4 oracles added (`test/sim/timetable_v1.test.ts`, 13 total): ship timetable replay-deterministic + save round-trip (hash-identical); aircraft timetable replay-deterministic; **aircraft auto-separation staggers two planes** (offsets 0/120 for a 240-tick cycle).

**Gate**: typecheck clean · lint clean · **553 tests** (+4) · determinism byte-identical (3/3; opt-in guarded hash) · build green.

### V1 — Shared timetable engine + road-vehicle timetables (2026-07-23, tag v0.34.0-v1)

Extends the P11e train timetable model (spec 22) to stops-based vehicles via a **shared engine**, wired into road vehicles first (ships/aircraft are the mechanical follow-on — same engine).

- `src/sim/timetable.ts` (new, pure/integer/no-RNG) — `ttTotalDuration`, `ttUpdate` (UpdateVehicleTimetable, timetable_cmd.cpp:469-575), `ttWaitRemaining` (departure gate), `ttSetStart` (auto-separation, timetable_cmd.cpp:377-405) over a generic `TtVehicle` (per-stop `travelTimes`/`waitTimes` aligned to `stops`, + the four running counters).
- `src/sim/road.ts` — `RoadVehicle` gains the timetable fields; `RoadVehicleManager.enableTimetables()` / `setTimetable(id, travel, wait)` / `setTimetableStart(ids, tick)`. Tick loop: per-tick `currentOrderTime++`, `ttUpdate(true)` on arrival (Moving→AtStop), and a **departure hold** at each stop until the timetabled wait (minus banked lateness) elapses, then `ttUpdate(false)`. Opt-in — off by default.
- Hash: RV timetable state hashed only when `timetablesEnabled` (guarded) → default runs byte-identical. Save: per-RV timetable fields + manager flag folded into the existing records (inert when off).
- 9 oracles (`test/sim/timetable_v1.test.ts`): engine purity (duration/null, start-seeded lateness, slow/fast leg lateness banking, wait-remaining vs lateness, 3-vehicle auto-separation stagger); RV functional (timetable starts + legs complete without hanging); **replay-deterministic with timetables on**; **flag-off byte-identical**; timetable round-trips through save (hash-identical).

**Gate**: typecheck clean · lint clean · **549 tests** (+9) · determinism byte-identical (3/3; timetables opt-in, guarded hash) · build green. Sim phase → vitest-gated. Ship + aircraft timetables (same engine) = the next V-track item.

### E1 — Save-completeness sweep (2026-07-22, tag v0.33.0-e1)

Audited `src/sim/save.ts` v5 for every post-v5 field a save silently dropped; folded them into a new **v6** with `?? default` back-compat (MIN_SAVE_VERSION stays 4 → old saves still load).

- `src/sim/signs.ts` — `SignManager.serialize/restore` (signs list + `nextId` allocator) and `LandManager.serialize/restore` (`[tile, company]` pairs).
- `src/sim/watervehicles.ts` — `WaterAirManagerState` gains `airportType` (`[stationId, type]` pairs) + `airportFsmDepthEnabled`; serialize/restore wired (pre-v6 → empty map / flag off).
- `src/sim/save.ts` — v6: persists `signs`, `land`, `hqTile`, per-town `layout`, manager `townBuildsEnabled`; load restores each with defaults for pre-v6 saves (empty signs/land, `hqTile` null, `airportType` {}, `layout` 0, flags off).
- 6 oracles (`test/sim/save_e1.test.ts`): signs (text/owner/allocator continuity), owned land per-company, hqTile (+null default), airport type + FSM flag, town layout + townBuildsEnabled, and a **populated save stays hash-identical** after round-trip + 1000-tick run.

**Gate**: typecheck clean · lint clean · **524 tests** (+6) · **determinism byte-identical** (3/3; all new fields command-created/opt-in — replay corpus untouched) · build green. Sim/persistence phase → vitest-gated.

### E4 — Upstream `.sav` importer, slice 1 (2026-07-22, tag v0.33.3-e4) — **Track E COMPLETE**

Reads a modern OpenTTD savegame far enough to reconstruct a **viewable, runnable map** + towns; counts industries/companies. Spec `docs/spec/34-sav-import.md`.

- `src/sim/sav_import.ts` (new, pure/DOM-free) — `parseSav`: OTTN/OTTZ container (fflate `inflateSync` for zlib; OTTX/lzma → slice 2), chunk stream (RIFF length + gamma-framed CH_TABLE/CH_ARRAY), the `SlReadSimpleGamma` variable-length int, and the **self-describing table header** (type+key fields + nested struct sub-headers) so records decode with no compiled descriptor. `importSav`: MAPS dims → `Simulation`; the ten map RIFF arrays (MAPT/MAPH/MAPO/MAP2/M3LO/M3HI/MAP5/MAPE/MAP7/MAP8) → `GameMap` 1:1 (tile type is the high nibble — matches our layout, tile_map.h:99); CITY → towns (xy/population/name).
- `src/app/main.ts` — the load flow sniffs the `OTT` magic → routes upstream saves to `importSav`, ours to `loadGame`.
- 6 oracles (`test/sim/sav_import.test.ts`): a **hand-encoded OTTN fixture** (built byte-for-byte to the wire spec, independent of the decoder) → container/version parse, MAPS dims via the self-describing header, OTTX rejected, map size+tile-type+height import, town import, and the imported sim **runs deterministically**.

**Gate**: typecheck clean · lint clean · **540 tests** (+6) · determinism byte-identical (importer is a new load path; nothing in the replay corpus touched) · build green. Drive-by: refactored `waterair.test.ts` "runway mutual exclusion" from 30k in-loop `expect()` calls to a single aggregated post-loop assertion (same invariant; the matcher overhead — not the ticks — was flaking it near the 5s default on a loaded box).

**Deferred (slice 2, documented)**: OTTX/lzma; station/vehicle/order/depot chunks; industry + company placement (type→spec map + company model); pre-table (<SLV 295) old formats; NewGRF label remap + afterload fix-ups.

**Track E COMPLETE** (E1 save-completeness · E2 world-gen+heightmap · E3 scenario editor · E4 .sav import). MAJOR STOP gate for review before Track V.

### E3 — Scenario editor (2026-07-22, tag v0.33.2-e3)

Editor mode runs as **no company** (OWNER_NONE): construction is free and towns/industries are placed by hand. Off by default → normal play + the determinism corpus untouched.

- `src/sim/state.ts` — `editorMode` flag + `spend(cost)` helper (deducts money unless in editor mode). All 42 `state.money -= cost` build/purchase sites across `src/sim/commands/*` routed through `spend()` (behaviour-identical in normal play; free in editor). Income (`+=`) untouched.
- `src/sim/commands/editor.ts` (new) — `set_editor_mode {on}`, `place_town {tile}` (CmdFoundTown), `place_industry {specId,x,y}` (CmdBuildIndustry) over the existing `foundTown`/`industryManager.build` APIs.
- `src/sim/save.ts` — v6 persists `editorMode` (off default for pre-v6).
- `src/ui/pix/toolbar_editor.ts` (new) + `toolbar_build.ts` "Editor" opener + `main.ts` wiring (`__openEditor`): toggle editor, place town, place industry (spec cycle over 10 types), free raise/lower/level/clear/trees.
- 5 oracles (`test/sim/editor.test.ts`): editor clear/terraform free vs normal charges; `place_town` founds a town; `place_industry` builds; `set_editor_mode` toggles; `editorMode` round-trips through save.

**Gate**: typecheck clean · lint clean · **534 tests** (+5) · determinism byte-identical (3/3; spend() identical in normal play, editor opt-in) · build green · CDP smoke 0 JS errors (editor toolbar opens). Drive-by: bumped the pre-existing flaky `random.test.ts` "long runs" perf test's self-imposed 20s cap → 60s (it ran 18.8s and flaked under full-suite thrash on this box; RNG untouched — raw loop is 11ms, the cost is 300k vitest `expect()` calls).

### E2 — World-gen params + PNG heightmap import (2026-07-22, tag v0.33.1-e2)

Landing world-gen GUI now exposes the TGP terrain/sea/smoothness params, and a PNG heightmap can drive the map in place of noise. The heightmap→height conversion is a **pure, DOM-free** sim fn (the app decodes the PNG via canvas → 0..255 grey array → sim).

- `src/sim/heightmap.ts` (new) — `applyHeightmap(map, grey, imgW, imgH, {heightmapHeight, freeformEdges})`: faithful `GreyscaleToMapHeights` (heightmap.cpp:307-390) — CCW rotation, freeform-edge void borders, `num_div=16384` integer nearest-neighbour resample + centring pad, `grey>0 → 1+(grey-1)*H/255` height scaling — then the same z=0 sea/shore flood TGP runs (water_cmd.cpp:1324-1352). Consumes no RNG.
- `src/sim/simulation.ts` — `generateFromHeightmap(grey, w, h, opts, numTowns, numIndustries)` mirrors `generateWorld` but builds from the imported image.
- `src/ui/landing.ts` — terrain/sea/smoothness selects + an "Import heightmap" PNG picker; `decodeHeightmap(file)` uses an offscreen canvas (luminance `0.299R+0.587G+0.114B`, ≤1024/side downsample) — the only DOM touch, sim stays pure. `NewGameConfig` carries the params + decoded grey.
- `src/app/main.ts` — boot drives TGP with the chosen params, or `generateFromHeightmap` when a heightmap is present.
- 6 oracles (`test/sim/heightmap.test.ts`): grey 0→sea, 128→scaled mid, 255→max; black image floods all-sea; pure-fn (same grey → identical heights); **world-gen determinism per seed** (same seed → identical hash, different seed → different).

**Gate**: typecheck clean · lint clean · **529 tests** (+5) · determinism byte-identical (3/3; heightmap is new/opt-path, generateWorld unchanged) · build green · CDP smoke 0 JS errors (landing renders + boots, canvas true, pixWindows:14, drawCalls 79).

## RUN: Builds-Parity (started 2026-07-22, COMPLETE)

Goal: make the game **mouse-buildable** (pixel widget engine + tool-FSM + build toolbars), then deepen build sim (Track B), windows (Track W), town builds (Track T). Design `docs/superpowers/specs/2026-07-22-builds-parity-design.md`; plan `docs/superpowers/plans/2026-07-22-builds-parity-track-u.md`; roadmap `docs/ROADMAP.md` §Roadmap v3. Non-stop multi-phase; full gate at MAJOR release boundaries. Phases appended below as they land.

### T7 — Town growth bridges (2026-07-22, tag v0.32.3-t7) — **builds-parity run COMPLETE**

Closes the last builds-parity deferral: towns now build road bridges across water during growth. Faithful subset of `GrowTownWithBridge` (town_cmd.cpp:1312-1389; call site town_cmd.cpp:1731 — tried before a normal road extend). **Opt-in behind `townBuildsEnabled`, default off → growth + determinism byte-identical.** Spec `docs/spec/10-towns.md §Track T (T7)`.

- `src/sim/town.ts` — `TownManager` lazily builds its own `TunnelBridgeBuilder(map, prices, new Terraformer(map, prices))`. New `tryGrowBridge(t, near, dx, dy)`: when the growth walk reaches a flat-clear **shore** tile (`nt` clear + next tile in-dir is water), probe the water gap in the walk direction — max span `= min(floor(population/1000) + 5, 11)` (`TOWN_BRIDGE_LENGTH_CAP=11`, base 5; town_cmd.cpp:1334-1336), require ≥1 water tile (reject `bridge_length==1`, line 1358) and a flat-clear far landing, then `buildRoadBridge(near, far, type=0, isTram=false, execute)`. Wired into `growTown` right before the road-extend branch (matches upstream ordering). The bridge type is the first-admissible (Wooden — any length, always available), a **deterministic** stand-in for the `RandomRange(MAX_BRIDGES-1)` roll (town_cmd.cpp:1377-1386), so the opt-in path draws **no** RNG and stays replay-identical.
- 4 sim oracles (`test/sim/town_t.test.ts`): bridges a 3-tile water channel (near/far become linked road bridge heads, span stays water); the population-scaled length cap (pop 0 → accepts span 5, rejects span 6); guards (no water beyond → false, occupied far head → false); **gated off by default — growth beside water builds zero bridges** (off path never reaches `tryGrowBridge`).

**Gate**: typecheck clean · lint clean · **518 tests** (+4) · **determinism byte-identical (flag-off growth unchanged — `npm run determinism` 3/3, guarded-hash: bridge path opt-in)** · build green. Sim phase → vitest-gated. **Builds-parity run (U → B → W → T) now fully complete — only W5 minimap view-modes (render-layer, browser-tier) remains, tracked in ROADMAP.**

**Deferred (documented)**: rail + one-way-road crossings (water only); sloped near heads for longer bridges (`max_bridge_length` branch — flat shore only); random bridge-type roll (first-admissible Wooden instead); parallel-bridge redundancy scan + `CanRoadContinueIntoNextTile` layout check (town_cmd.cpp:1363-1375); `GrowTownWithTunnel` (town_cmd.cpp:1401-1458).

### B3 — Drive-through stops + one-way roads (2026-07-22, tag v0.31.6-b3)

- `src/sim/road.ts` — `makeDriveThroughStop`/`isDriveThroughStop`/`getDriveThroughAxis` (gfx 4+axis), `isRoadStop` (bay ∪ drive-through), `getDisallowedRoadDirections`/`setDisallowedRoadDirections` (m5[4:5]), `oneWayBlocks`. RV route BFS now: passes through drive-through stops (along their axis), skips edges leaving a tile against its one-way restriction.
- `src/sim/commands/road.ts` — `build_drive_through_stop {tile,truck,axis}`, `toggle_road_oneway {tile}` (cycle none→SB→NB→both→none).
- `app/tools/actions.ts` + `ui/pix/toolbar_road.ts` — drive-through (bus/truck + axis) + one-way tools/buttons.
- 7 sim oracles (`test/sim/road_b3.test.ts`): DRD store/toggle/mask, drive-through encoding, **functional RV route respects one-way (blocks/allows) + routes through a drive-through stop**.

**Gate**: typecheck clean · lint clean · **492 tests** (+7) · determinism byte-identical (DRD defaults 0 on every road; new commands + drive-through encoding inert) · build green. Sim phase → vitest-gated.

### B4 — Station join + spread + waypoints + buoys (2026-07-22, tag v0.31.7-b4)

- `src/sim/station.ts` — `build()` auto-joins an adjacent same-owner rail station (`findAdjacentRailStation`) + enforces `STATION_SPREAD` (12) bbox (`withinSpread`). `makeRailWaypoint`/`makeBuoy` encodings (StationType.RailWaypoint/Buoy) + `isRailWaypoint`/`isBuoy`/`getStationType`; `buildRailWaypoint`/`buildBuoy` + a `waypoints` map (orderable id pool).
- `src/sim/commands/station.ts` — `build_rail_waypoint`, `build_buoy`.
- `app/tools/actions.ts` + toolbars — waypoint (rail) + buoy (water) tools; the water toolbar Buoy button is now live.
- 7 sim oracles (`test/sim/station_b4.test.ts`): join → shared id + combined tiles, non-adjacent stays separate, spread rejects 1×13 / allows 1×12, waypoint on/off rail, buoy on/off water.

**Gate**: typecheck clean · lint clean · **499 tests** (+7) · determinism byte-identical (new encodings/commands inert; existing station tests unaffected by join) · build green. Sim phase → vitest-gated. (Routing *via* waypoints/buoys = later order-integration refinement.)

### B5 — Road/tram bridges + tunnels (2026-07-22, tag v0.31.8-b5)

- `src/sim/tunnelbridge.ts` — refactored rail `buildTunnel`/`buildBridge` into shared `tunnelCore`/`bridgeCore` (carriageway-cost fn + head-maker); rail wrappers unchanged (20/20 rail tests pass). New `buildRoadTunnel`/`buildRoadBridge`, `makeRoadTunnel`/`makeRoadBridgeRamp` (TransportType.Road, tram flag m3[0]), `getTransportType`/`isRoadTunnelBridge`/`getOtherTunnelBridgeEnd`. Cost = buildRoad carriageway + BRIDGE_SPECS tier price.
- `src/sim/road.ts` — RV route BFS: road tunnel/bridge heads passable + head-to-head jump across the span.
- `commands/road.ts` — `build_road_tunnel`/`build_road_bridge`; `actions.ts` + road toolbar — Bridge/Tunnel + Type-cycle (12 tiers).
- 4 sim oracles (`test/sim/road_b5.test.ts`): road bridge heads (transport=Road), other-end link, tunnel-refused-on-flat, **RV routes across a road bridge**.

**Gate**: typecheck clean · lint clean · **503 tests** (+4) · determinism byte-identical (refactor behaviour-preserving; new road paths inert) · build green. Sim phase → vitest-gated.

### B6 — Land purchase + signs (2026-07-22, tag v0.31.9-b6)

- `src/sim/signs.ts` — `SignManager` (place/rename/remove/list) + `LandManager` (purchase/sell/isOwned, per-company). Attached to `GameState` (`signs`, `land`).
- `commands/signs.ts` — place_sign/rename_sign/remove_sign, buy_land/sell_land.
- `app/tools/actions.ts` — `sign` (point) + `buy_land` (rect) tools; `ui/pix/window_signs.ts` sign-list window; landscape toolbar Sign / Buy land / Sign list buttons.
- 5 sim oracles (`test/sim/signs.test.ts`): sign place/rename/remove/list, land purchase/double-block/owner-sell, commands (place_sign, buy_land charge, sell_land refund).

**Gate**: typecheck clean · lint clean · **508 tests** (+5) · determinism byte-identical (new state command-created, inert) · build green. Sim phase → vitest-gated. Save/load of signs+land = persistence follow-up.

### B7 — Airport layouts + FSM depth (2026-07-22, tag v0.32.0-b7) — **Track B COMPLETE**

- `src/sim/data/airports.ts` — 7 airport layout specs (Small/City/Metropolitan/International/Commuter/Heliport/Helidepot: footprint + terminals + helipads) + `airportCapacity`.
- `src/sim/watervehicles.ts` — `buildAirport(x,y,type)` builds the type's W×H footprint + records type (`airportType`); type 0 = original Small (existing `build_airport {x,y}` unchanged). **Opt-in `airportFsmDepthEnabled`**: a landing plane parks only if a terminal is free, else circles → airport congestion. `aircraftAt(sid)` for the hangar view.
- `commands/waterair.ts` build_airport gains `type`; `ui/pix/toolbar_air.ts` type picker; `ui/pix/window_hangar.ts` hangar list.
- 3 sim oracles (`test/sim/airports_b7.test.ts`): each type's footprint + recorded type, capacity values, **terminal gate caps concurrent parking** (3 planes → capacity-1 heliport → ≤1 parked).

**Gate**: typecheck clean · lint clean · **511 tests** (+3) · determinism byte-identical (FSM depth opt-in off by default; buildAirport type defaults to Small) · build green. Sim phase → vitest-gated. Full airport_movement.h taxi-node tables remain deferred (capacity effect modelled).

---

### Track T — town builds (2026-07-22, tag v0.32.2-t)

Opt-in (`TownManager.townBuildsEnabled`, default off → growth + determinism byte-identical).

- **T5 road layouts** — `Town.layout` (0 original / 2 2×2 / 3 3×3); growth extends roads only on grid lines (`onGridLine`) when enabled.
- **T6 multi-tile houses** — `houseFootprintTiles` + `tryBuildHouse` places 1×2/2×1/2×2 house footprints (all clear+flat = one house) when enabled; off path is 1×1-only.
- **T7 growth bridges — deferred** (needs `TunnelBridgeBuilder` in `TownManager`; road-bridge builder itself is in B5).
- Settings window gains a "Town builds" toggle (sets 2×2 layout on all towns).
- 3 sim oracles (`test/sim/town_t.test.ts`): 2×2 grid roads, `houseFootprintTiles` geometry, multi-tile gated-off-by-default.

**Gate**: typecheck clean · lint clean · **514 tests** (+3) · **determinism byte-identical (zero churn — flag-off growth unchanged)** · build green. Sim phase → vitest-gated.

---

### Track W — parity windows (2026-07-22, tag v0.32.1-w)

Pixel-engine windows + a "Windows" toolbar. W1 News (`NewsManager.items`) · W2 Settings (toggle opt-in flags + save) · W3 Finances (`CompanyLedger` quarterly income/expenses + min/max + cash/loan) · W4 Subsidies (offers/awards) + Company (cash/loan/HQ + **Build HQ** tool, `build_hq`/`hqTile`) · W6 Help (hotkeys). `ui/pix/windows_w.ts`, `toolbar_windows.ts`, spec `docs/spec/33-windows.md`.

**W5 deferred** — minimap view-modes (contour/vehicles/industry/routes/vegetation/owner) + click-to-scroll + extra viewports need render-layer work (base HTML minimap already renders); tracked in ROADMAP.

**Gate (UI)**: typecheck clean · lint clean · **511 tests** (windows are presentation) · determinism byte-identical (`build_hq` inert, `hqTile` null default) · build green · CDP smoke 0 JS errors — all 6 windows opened (`pixWindows:14`).

---

## Track B COMPLETE (2026-07-22, v0.31.4-b1 … v0.32.0-b7)

All 7 sim-build-depth phases shipped, each gated + tagged + pushed, determinism byte-identical throughout: B1 drag-build lines · B2 generic demolish · B3 drive-through stops + one-way roads · B4 station join + spread + waypoints + buoys · B5 road/tram bridges + tunnels · B6 land purchase + signs · B7 airport layouts + FSM depth. **511 tests.** Next: Track W (windows W1–W6), Track T (town builds T5–T7).

---

### U2a — Pixel widget engine core (2026-07-22, tag v0.31.0-u2a)

Faithful NWidget pixel engine as a canvas overlay `src/ui/pix/` (above three.js, below HTML windows), ported from `ref/openttd` widget.cpp/widget_type.h/window_gui.h (spec `docs/spec/30-widgets.md`, PROVENANCE entry). **Testability split**: pure integer layout is vitest-tested, browser-tier drawing is smoke-tested.

- `pix/layout.ts` — pure `computeSmallestSize` + `assignLayout` (sum/max + padding, even fill distribution w/ trailing integer remainder). 8 oracle tests.
- `pix/types.ts` — `WidgetType`, `NWidgetPart`, `ResolvedWidget`, `WD` (WidgetDimensions.unscaled verbatim).
- `pix/draw.ts` — `drawBevel` (raised/lowered/inset shade rule from DrawFrameRect) + `drawText`; procedural palette shades.
- `pix/canvas.ts` — `PixCanvas` overlay (DPR-aware, per-move pointer-events toggle so clicks fall through except over windows).
- `pix/widget.ts` — NWidgetPart builders (`vbox/hbox/label/textBtn/inset/scrollbar/...`) + `renderWidget`.
- `pix/window.ts` — `PixWindow` (layout → caption bar + bevel body, `hitTest` per IsInsideBS, title drag) + `PixWindowManager` (stack/raise/route). 4 hit-test oracle tests.
- `pix/demo.ts` — demo window (parity proof + `window.pix.__openDemo()` QA hook).
- Lint boundary extended: `src/ui/pix` may not import sim internals.
- Wired into `main.ts`: canvas mounted, manager drawn each frame.
- **Drive-by fix**: `render/postfx.ts` used `THREE.RenderPipeline`, absent in the installed three 0.178 (it's `PostProcessing`), which was aborting `startGame` at tick 0 and breaking `npm run build` repo-wide. Now resolves either class + degrades gracefully. Restores full runtime (smoke: drawCalls 0→78) and unblocks the build gate.

**Gate**: typecheck clean · lint clean · **453 tests** (+12 pix oracles) · determinism byte-identical (zero churn — pure UI) · build green · CDP smoke 0 JS errors (`pixCanvas:true`, `pixWindows:1`, tick 554, drawCalls 78).

### U2b — Tool-state machine + build toolbar (2026-07-22, tag v0.31.1-u2b)

Viewport build tools: point/line/rect placement with a green/red ghost, dry-run cost estimate, and an error window on failure — ported from `viewport.cpp` place methods (spec `docs/spec/31-build-tools.md`, PROVENANCE). Wires the existing single-tile commands live (terraform/level/clear now; rail/road/water/air openers in U2c/U2d).

- `app/tools/place.ts` — pure `tilesForDrag` (point/lineX/lineY/lineAuto/rect, row-major). 8 oracle tests.
- `app/tools/actions.ts` — tool→(dry-run estimate, commit command) registry over `execute=false` builders; per-tile + whole-rect shapes.
- `app/tools/tool.ts` — `ToolController` FSM (setTool/pointer down·move·up/cancel), Esc + right-click cancel, running cost, error surfacing.
- `app/tools/ghost.ts` — translucent multi-tile ghost mesh (green `--go` / red `--red`) at terrain height.
- `ui/pix/toolbar_build.ts` — build toolbar on the pixel engine (Rse/Lwr/Lvl/Clr + Rail/Road/Watr/Air openers); `ui/pix/dialog.ts` error window.
- `main.ts` wiring: ghost in scene, floating cost label, pointer→FSM (mousedown/up/contextmenu/Escape), `window.tools` + `window.__toolTest` QA hooks.
- `camera.ts`: `panEnabled` flag so an active tool owns left-drag (no pan-vs-build conflict).

**Gate**: typecheck clean · lint clean · **461 tests** (+8 place oracles) · determinism byte-identical (app/UI only) · build green · CDP smoke 0 JS errors — `toolActive:"terraform"`, **`terraformDelta:1`** (terraform driven through the FSM raised the tile), `pixWindows:2`.

### U2c — Rail toolbar (2026-07-22, tag v0.31.2-u2c)

Rail construction toolbar on the pixel engine, driving the existing single-tile rail commands via the tool FSM.

- `ui/pix/toolbar_rail.ts` — track pieces (Track 0..5) + remove, depot orientation (4 dirs), signals (block/path + one-way toggle), station presets (1×1/1×3/2×4 + axis toggle), bridge/tunnel.
- `app/tools/actions.ts` — added rail / rail_remove / rail_depot / signal / signal_remove / station (whole-command) / tunnel (single-tile) / bridge (line-drag, endpoints via `toTile`) actions over `buildSingleRail`/`removeSingleRail`/`buildDepot`/`signals.build`/`stationManager.build`/`tunnelBridge.buildTunnel`·`buildBridge` (all `execute=false` for estimate). `rectCommand` now receives a `toTile` converter.
- `main.ts` — Build-toolbar "Rail" button opens the rail toolbar (deduped); `window.__openRail` QA hook.
- UI wiring over existing commands — no new sim port (no PROVENANCE entry); covered by spec `docs/spec/31-build-tools.md` §5.

**Gate**: typecheck clean · lint clean · **469 tests** (+8 action-payload oracles) · determinism byte-identical (app/UI only) · build green · CDP smoke 0 JS errors — rail built through the FSM (`railTypeBefore:0 → railTypeAfter:1`, Clear→Railway), `toolActive:"rail"`. (One flaky non-repro perf-test blip under concurrent load; clean on re-run.)

### U2d — Road / landscape / water / air toolbars — **game fully mouse-buildable** (2026-07-22, tag v0.31.3-u2d) — MAJOR RELEASE

The remaining four construction toolbars on the pixel engine. The build bar is now five construction-toolbar openers (Land / Rail / Road / Water / Air). **Checkpoint reached: the game is fully mouse-buildable** — rail, road, terraform, water, air all placeable by mouse through the tool FSM.

- `ui/pix/toolbar_road.ts` — road/tram/remove, depot orientation (4), bus/truck stops + dir.
- `ui/pix/toolbar_land.ts` — raise/lower/level/trees/dynamite.
- `ui/pix/toolbar_water.ts` — canal/lock/dock + buoy placeholder (orderable buoys → B4).
- `ui/pix/toolbar_air.ts` — airport (layouts + FSM depth → B7).
- `ui/pix/toolbar_build.ts` — rebuilt as five openers.
- `app/tools/actions.ts` — road/road_remove/tram/road_depot/bay_stop/tree/canal/lock/dock/airport actions (canal/lock/road have `execute=false` estimates; dock/airport/bay_stop/tree are commit-only — no dry-run path upstream). Road bits default 15 (4-way) — valid on flat tiles; sloped tiles need the matching single-axis straight (documented limitation until drag/autoroad in B-track).
- `main.ts` — five deduped openers + `window.__openLand/__openRoad/__openWater/__openAir` QA hooks.

**Gate (MAJOR)**: typecheck clean · lint clean · **476 tests** (+7 action oracles) · determinism byte-identical (app/UI only, zero snapshot churn across all of Track U) · build green · CDP smoke 0 JS errors — **rail built (Clear→Railway) AND road built (Clear→Road) through the FSM**, all four sub-toolbars opened (`pixWindows:7`), terraform delta 1. Tagged + pushed.

---

## Track B — sim build depth

### B1 — Faithful drag-build commands (2026-07-22, tag v0.31.4-b1)

Single-command drag builds over the existing single-tile builders (rail_cmd.cpp/road_cmd.cpp line-walk + skip-and-succeed-if-any). Spec `docs/spec/31-build-tools.md §7`, PROVENANCE.

- `src/sim/commands/drag.ts` — `build_rail_line` / `remove_rail_line` / `build_long_road` (`tram:1`) / `remove_long_road` / `build_signal_line`, plus exported pure `straightLineTiles`. Straight X/Y lines, per-tile piece by axis, single accumulated cost, skip already-built, succeed if any placed. New command types, inert unless dragged.
- `app/tools/actions.ts` — rail/rail_remove/road/road_remove/tram/signal converted to `lineAuto` drag actions (`rectCommand` emits the line command; `rectEstimate` walks the line dry-running for the ghost). `lineEstimate` helper.
- `main.ts` — `window.__dragTest` QA hook.
- 5 sim oracle tests (`test/sim/drag.test.ts`): line build (single cost = N×), skip-already-built stays free, remove line, road line; `straightLineTiles` axis pick.

**Gate**: typecheck clean · lint clean · **481 tests** (+5 drag oracles) · determinism byte-identical (new commands inert, zero snapshot churn) · build green · CDP smoke 0 JS errors — **`b1RailCount:4`** (a 4-tile rail drag built all 4 tiles in one command), single-tile rail/road still build.

### B2 — Generic demolish (CmdLandscapeClear) (2026-07-22, tag v0.31.5-b2)

`demolish` command dispatching a single-tile clear by tile type, ported from `landscape.cpp` `CmdLandscapeClear` + the per-type `ClearTile_*` procs. Spec `docs/spec/31-build-tools.md §8`, PROVENANCE.

- `src/sim/commands/demolish.ts` — dispatch: Clear/Trees (grass cost / tree clear + rating), Railway (remove every present track, refund), Road (remove present bits, refund), House (permission + penalty), **Industry PROTECTED** (no-op); station/water/tunnel-bridge left to their own tools.
- `src/sim/town.ts` — `clearHouseTile(tile, company)`: local-authority **refuses** when the company's rating with the nearest town is below the removal penalty, else demolishes + drops the rating by it. Rating applied via `changeTownRating` directly (command-driven, determinism-safe — not the `vanillaTownsEnabled`-gated path). New constants `RATING_HOUSE_REMOVED`/`HOUSE_REMOVE_RATING_DECREASE`.
- `app/tools/actions.ts` — the demolish tool (Clr/Dynamite) now emits `demolish` (rect drag = area demolish).
- 4 sim oracles (`test/sim/demolish.test.ts`): rail refund-clear, road clear, grass (free), house permission (refuse-when-low-rating → demolish-when-good + penalty applied).

**Gate**: typecheck clean · lint clean · **485 tests** (+4 demolish oracles) · determinism byte-identical (new command inert, zero snapshot churn) · build green · CDP smoke 0 JS errors — **`b2Demolished:true`** (demolish cleared a built rail tile).

---

## This session's reach (2026-07-22)

Delivered the plan's stated realistic reach — **Track U (U2a–U2d) + B1–B2** — all gated, tagged (`v0.31.0-u2a` … `v0.31.5-b2`), determinism byte-identical throughout. Plus a drive-by fix of a pre-existing repo-wide breakage (`postfx.ts`/`three` 0.178 `RenderPipeline`→`PostProcessing`) that had been aborting `startGame` + breaking `npm run build`. Remaining Track B (B3–B7), Track W (windows), Track T (town builds) stay in `docs/ROADMAP.md §Roadmap v3` for subsequent sessions.

---

## Previous run

Current phase: **Graphics re-port run COMPLETE (plan `i-have-a-graphical-encapsulated-meteor.md`, all 5
phases G-P1…G-P5 shipped + gated + tagged 2026-07-22). 412 tests green, zero determinism-snapshot churn
across the whole run (every phase is presentation-only — no `src/sim` touch).** The renderer is now on the
2026 SOTA stack (WebGPU/TSL + WebGL2 fallback, soft shadows, bloom), every sim entity has a distinct
procedural model + smoke particles, a real freely-licensed OpenGFX retro sprite mode, and day-night +
seasons + animated water + zoom-to-cursor + LOD polish. Remaining graphics work is owner-GPU-gated only:
real-adapter WebGPU fps + the 512²/4096² `DISABLED_SIZES` flip + CSM cascades (all need a real GPU, not this
box's ~2 fps SwiftShader). **G-P5 (polish + scale) shipped 2026-07-22.** G-P4 (retro sprite-billboard mode)
shipped 2026-07-22 — wired the previously-dead sprite pipeline to
**real freely-licensed OpenGFX** assets: `tools/fetch-assets.mjs` fetches the OpenGFX 8.0 base set,
`render/grf_assets.ts` parses the container-v2 data section (framing verified empirically) and decodes
sprites by global TTD number via the P14 `decodeSprite`, and `render/retro.ts` renders trees + town
buildings as nearest-filtered DOS-palette sprite billboards behind a toggle (key `R`) that hides the 3D
tree/house layers. On-device smoke: retro toggle swaps 3D trees for authentic OpenGFX sprites, zero JS
errors. 409 tests green, zero determinism churn (render-only). G-P3 (art pass — per-type models) shipped
2026-07-22 — a procedural low-poly model library
(`render/models.ts`, merged vertex-coloured geometry, no external assets), per-industry-type models
(11 types: cooling towers / chimneys / headframe / silo / derricks / flare…), five house archetypes
(church/monument/cottage/townhouse/tower), bus/truck/tram + engine/wagon + ship/aircraft silhouettes, and
an instanced industry smoke-plume particle system. On-device smoke: **70 draw calls, 2.06M tris, zero JS
errors**; every industry type visually distinct with rising smoke. 409 tests green, zero determinism churn
(render-only). G-P2 (missing-entity coverage) shipped 2026-07-22 — ships + aircraft renderers wired into the frame loop
(previously fully simulated but never drawn), dock/airport/buoy/lock structure geometry (docks & airports
no longer misrender as rail decks — rail.ts now guards to stationType RAIL=0), tram rails (m3 bits),
level-crossing road+rail strips + barrier posts, distinct teal canal water. Every sim entity class now has
a renderer. QA `coverageDemo()` (key `6`) plants one of each at map centre; headless-Chrome smoke confirms
ship + 2 aircraft + dock + 2 airports + lock + canal + tram/crossing all render, zero JS errors. 409 tests
green, zero determinism churn (render-only). G-P1 (WebGPU/TSL pipeline migration) shipped 2026-07-21 — three r178→r185, `WebGPURenderer`
(WebGL2 fallback via `forceWebGL`), all `MeshStandardMaterial`→`MeshStandardNodeMaterial`,
camera-following directional-sun shadow maps, gradient equirect sky, `RenderPipeline` bloom post-fx
(toggle `O`, default off). 409 tests green, zero determinism churn (render-only). On-device (headless
Chrome/SwiftShader CDP smoke, `tools/smoke.mjs`): landing + game boot, 3D scene + sky render, bloom
compiles on the WebGL2 backend, zero JS errors. Real-GPU WebGPU/shadow/bloom fps owner-gated (SwiftShader
~2 fps). Prior: Camera/perf/towns run (v0.20.x→v0.21.x, 4 STOP-gated phases). C1 (camera: bounded zoom + free-orbit/90° snap rotation + 512² disabled) + R1 (perf/memory: rail+road GPU-leak fix, buildVersion-gated rebuilds replacing the per-day full-map scans, InstancePool buffer right-sizing, picking throttle, accumulator clamp, HOUSE_BY_ID, terrain Uint16, Perf HUD) shipped 2026-07-21 — 395 tests green, zero determinism-snapshot churn. 512 sim soak: 0.017 ms/tick (sim was never the bottleneck; render causes fixed); real-GPU fps flip owner-gated so 512 stays disabled. T1 (towns vanilla completeness) + T2+D1 (New Towns opt-in fan-design layer — tiers + cargo-service growth, zero RNG + roadmap v2 + README refresh + version 0.21.1) shipped 2026-07-21. **Camera/perf/towns run COMPLETE (all 4 phases C1/R1/T1/T2 gated + pushed + tagged): 409 tests green, zero determinism-snapshot churn.** Remaining backlog consolidated in docs/ROADMAP.md v2 (owner-gated: real-GPU 512²/WebGPU, real .grf/MIDI assets, Pages deploy; + unblocked sim/UI depth). Prior: Missing-mechanics + UI run — 382 tests, all green. U1 landing + in-game UI redesign (transit-console theme, OpenTTD layout, on-device verified). Mechanics run shipped 13 phases: P9d level crossings, P8b trams (infrastructure), P7c canals + locks, P17e news system, P4e road-vehicle breakdowns, P10b town local authority (rating + actions), P13c save RV/ship/aircraft (real bug fix), P6c transfer/feeder orders, P11f autorenew-on-age, P4d train crashes/collisions, P13b save-state completeness, P12c rating live-wiring, P11e timetables + auto-separation. Entire named-mechanics + breadth backlog now cleared; remaining deferrals are asset/GPU/deploy-gated or documented sub-refinements. Shipped 12+ phases: timetables (P11e), autoreplace (P11d), GRF save/load (P14i), sprite resolver (P14j), WebGPU verify+fix (P18c), desync detection (P16c), industry processing chains (P9b), breakdown engine + train wiring (P4b/P4c), performance rating + value (P12b), order flags (P6b), subsidies (P9c), conditional orders (P11c). Only non-GPU blockers = real .grf/MIDI assets + deploy (owner). Remaining mechanics backlog: timetables + auto-separation, autoreplace/autorenew, P12c rating live-wiring (needs quarterly economy ledger), breakdowns for RVs/ships/aircraft, transfer/feeder orders, save-state for opt-in subsystems (breakdowns/subsidies/disasters), + breadth (trams, canals/locks, vehicle crashes, town-authority actions, news, level crossings). GPU/asset/deploy items unchanged (three/webgpu migration, 4096² perf, live sprite billboards, MIDI, Pages deploy).**

## Session summary (2026-07-20 full-implementation run)

Phases P0–P13 fully implemented with gates green; P14 sub-phase (a) shipped
(GRF container v1/v2 parsing + Action 08/00/inventory). All 152 tests green,
every phase tagged and CI-verified on GitHub.

**Remaining work (P15–P18 + NewGRF wiring), scoped and unblocked:**
- NewGRF wiring: three.js billboard render consuming decoded sprites, Action 1/2/3 sprite-group linkage + real per-feature variable bindings, non-train Action 0 feature tables, new-engine creation, GRF-selection config so the (tested) override/VM/decoder layers affect live play
- P15: quickjs-wasm script sandbox + AI/GS API surface
- P16: Node dedicated server (src/sim is already headless + hash-verified deterministic — the hard prerequisite is done), WebSocket lockstep
- P17: OpenSFX .cat parser + WebAudio, OpenMSX soundfont MIDI, disasters, cheats, console
- P18: WebGPU pass, post-processing, PWA, perf tuning at 4096², public deploy (deploy.yml ready; **blocked on repo being private — Pages needs a public repo**, owner decision)

## Phase log

### P13d — Vehicle id-allocator bump on load (2026-07-22)

Small correctness fix closing a P13c deferral (surfaced concretely by the T4 acceptance tests: the vehicle
id counters are module-global). On load the allocators must resume past the loaded max, or a vehicle bought
after loading in a fresh session reuses an existing id.

- `src/sim/{train,road,watervehicles}.ts`: `bumpTrainIds` / `bumpRvIds` / `bumpWaterAirIds(minShip,minPlane)`
  — set each counter to `max(current, minNext)`.
- `src/sim/save.ts`: after reconstructing all vehicles, `loadGame` bumps each allocator to `maxLoadedId + 1`.
- Tests `test/sim/save_id_bump.test.ts` (4): a ship/aircraft bought after a fresh-session load gets a fresh
  id (not the loaded one); a **regression guard** (two ships id 1,2 → post-load allocator at 3, no reuse);
  load stays hash-identical (the bump only touches the allocator, not sim state).

**Gate checklist**
- [x] Allocators bumped past the loaded max on load; post-load buys never collide
- [x] Load hash-identical (allocator is not part of sim.hash()); 441 tests; typecheck + lint + build green

### P17f — Industry-close news source (2026-07-22)

Small backlog phase closing a P17e deferral. An industry closure now raises an `IndustryClose` news item.
**Observational** — news is a deterministic function of the (already deterministic) close event and is not
part of `sim.hash()`, so fixtures stay byte-identical (437 tests, +2).

- `src/sim/industry.ts`: `IndustryManager.onClose?` hook, fired in `close()`.
- `src/sim/state.ts`: wired to `news.add(NewsType.IndustryClose, tick, ind.id, ...)`.
- Tests `test/sim/news_industry.test.ts` (2): a closing coal mine raises an `IndustryClose` item carrying
  its id; news is out of the hash (same-seed builds hash identically).

**Gate checklist**
- [x] Industry close → `IndustryClose` news; observational (out of hash) → fixtures byte-identical
- [x] typecheck + lint + build green; 437 tests

**Deferred (documented)**: dynamic industry *opening* news (industries only generate at boot — no monthly
new-industry appearance yet); vehicle-getting-old, new-engine, and town-milestone news sources; the browser
news-ticker UI + localisation from type+ref.

### P4g — Aircraft crashes (opt-in) (2026-07-22)

Fourth sim-depth backlog phase. Adds the iconic plane-crash mechanic, mirroring the train-crash wiring
(P4d) and building on the P4f water/air breakdown infra. The crash *probability + victim* math is an exact
port (from the `ref/openttd` clone); only the trigger point is our simplified FSM (rolled on landing, not
the full FTA controller). **Default off → determinism fixtures byte-identical** (435 tests, +5).

- `src/sim/watervehicles.ts`: `Aircraft` gains `crashed`/`crashCtr`/`victims`.
  `WaterAirManager.enableAircraftCrashes(seed)` (dedicated crash RNG `gameSeed ^ 0x000a1c5a`, off the shared
  stream). **`maybeCrashAircraft`** rolled when a plane lands — `MaybeCrashAirplane` (aircraft_cmd.cpp:1384):
  `prob = (0x4000 << plane_crashes(2)) / 1500 = 43`; crash iff `GB(rng,0,22) ≤ prob`. **`crashAircraft`**:
  `victims = RandomRange(pax+1)` (Vehicle::Crash, vehicle.cpp), destroys pax+mail cargo,
  `ModifyStationRatingAround(−160, 30)` (station_cmd), fires the `onAircraftCrash` news hook.
  **`handleCrashedAircraft`** advances `crashCtr += 3`/tick and removes the plane past `AIRCRAFT_CRASH_MAX`
  (10000, aircraft_cmd.cpp:1223).
- Hash: crash state guarded on `crashesEnabled`. Save: per-aircraft `crashed`/`crashCtr`/`victims` +
  `waterAirMeta` crash seed/RNG (fold into v5, `?? 0`/off defaults). `state.ts`: `enableAircraftCrashes()`
  + the crash → `NewsType.Accident` news wire (parity with train crashes).
- Tests `test/sim/crash_aircraft.test.ts` (5): default no crash; **seed `0xa1c00` crashes on the first
  landing** (found by searching the crash-RNG roll → deterministic crash path); cargo cleared + removed
  after the rubble timer; replay-deterministic; **crash state round-trips through save + continues
  hash-identical**.

**Gate checklist**
- [x] MaybeCrashAirplane probability + `RandomRange(pax+1)` victims + station-rating hit + removal — exact
- [x] Dedicated crash RNG off the main stream; replay-deterministic; crash → Accident news
- [x] Default off → fixtures byte-identical; state hashed(guarded) + saved (435 green)
- [x] typecheck + lint + build green; zero determinism-snapshot churn

**Deferred (documented)**: ship + road-vehicle crashes (train + aircraft done); the flooded-crash variant
(`crashed_counter=9000`); short-strip + fast-plane elevated `prob=3276` (single airport type, no
ShortStrip flag / AircraftSpec subtype yet); helicopter rotor states; the explosion/rubble render stages;
`no_jetcrash` difficulty gate. RV/ship/aircraft **timetables** remain the next vehicle-parity item.

### T4 — Towns item 4: house cargo-acceptance income gate (2026-07-22)

Third sim-depth backlog phase. Closes the last T1 town deferral: delivering town cargo (passengers/mail/
goods) to a station now pays **only if that station's catchment accepts it** — the `UpdateStationAcceptance`
≥8 threshold. Faithful port from the `ref/openttd` @ `14ec60f2` clone. **Opt-in behind vanilla towns →
determinism fixtures byte-identical** (430 tests, +6).

- `src/sim/state.ts`: `stationAcceptsTownCargo(stationId, cargo)` — sums each catchment house tile's
  `cargo_acceptance` for the cargo and returns `Σ ≥ 8` (station_cmd.cpp:634 + AddAcceptedCargoOfHouse,
  town_cmd.cpp:843; per-house accept from `HouseSpec.accept{Passengers,Mail,Goods}`), early-outing at the
  threshold. Catchment box radius `CA_TRAIN`(4) (bus/truck 3 / dock 5 = documented refinement). The
  `deliver` hook zeroes income for a town cargo whose destination doesn't accept it — guarded on
  `vanillaTownsEnabled` so default play is unchanged.
- Tests `test/sim/town_acceptance.test.ts` (6): the `≥8` boundary (two 4-accept houses vs one; a single
  8-accept office meets it exactly); houses outside the catchment radius don't count; **vanilla-on delivery
  to an accepting dest out-earns a non-accepting one**; **flag-off pays a non-accepting delivery, flag-on
  gates it to 0** (isolating the gate); replay-deterministic with the gate on.

**Gate checklist**
- [x] Catchment house-acceptance sum ≥ 8 (exact threshold + per-house accept values)
- [x] Town-cargo delivery income gated on destination acceptance; opt-in (vanilla) → fixtures byte-identical
- [x] typecheck + lint + build green; **430 tests, zero determinism-snapshot churn**; flag-on replay-deterministic

**Note**: found + documented a pre-existing test-harness gotcha — `buy_vehicle`/`buy_rv` are queued commands
that read a *global* vehicle-id counter, so an A/B test must build **and run** each sim to completion before
building the next (interleaving build corrupts the shared counter). Not a sim bug (single-sim replay is
deterministic); the acceptance tests build+run sequentially.

**Deferred (documented)**: per-station-type catchment radius (CA_TRAIN used for all); industry-input
acceptance already handled separately (deliverCargo); unaccepted cargo still records the cargodist link +
ledger delivery (income gated, physical arrival kept — a minor approximation); the `always_accepted`/NewGRF
house callback acceptance path. Towns subsystem items 1–5 now all shipped.

### T3 — Towns item 5: construction-driven rating deltas (2026-07-22)

Second sim-depth backlog phase. Closes the T1 item-5 deferral: building/clearing near a town now changes
its local-authority rating (the mechanic that gates what you can build once a town dislikes you). Faithful
port — the pinned `ref/openttd` @ `14ec60f2` was cloned to read the exact `ChangeTownRating` call sites.
**Opt-in behind vanilla towns → determinism fixtures byte-identical** (424 tests, +6).

- `src/sim/town_authority.ts`: added the clamp bounds `RATING_TREE_MAXIMUM=220`,
  `RATING_TREE_MINIMUM`/`RATING_HOUSE_MINIMUM=RATING_MINIMUM`, `RATING_TUNNEL_BRIDGE_MINIMUM=0`,
  `RATING_ROAD_MINIMUM=-100`, `DIST_LOCAL_AUTHORITY=20` (town_type.h:49-74, settings_type.h:545).
- `src/sim/town.ts`: `applyConstructionRating(tile, add, max)` — `ClosestTownFromTile` (nearest town within
  `DIST_LOCAL_AUTHORITY` Manhattan) + the P10b one-sided `changeTownRating` clamp (town_cmd.cpp:4040). A
  no-op unless `vanillaTownsEnabled`.
- Wired at the exact upstream sites: **plant a tree** → `+RATING_TREE_UP_STEP` cap 220 (tree_cmd.cpp:591);
  **clear a tree** → `RATING_TREE_DOWN_STEP` (tree_cmd.cpp:724); **build tunnel/bridge** →
  `+RATING_TUNNEL_BRIDGE_UP_STEP` cap `RATING_MAXIMUM` (tunnelbridge_cmd.cpp:444) — in
  `commands/landscape.ts` + `commands/rail.ts`.
- Tests `test/sim/town_construction_rating.test.ts` (6): flag-off creates **no rating entry** (byte-identical);
  the **tree cap** (planting at rating 500 > 220 is a no-op — the faithful one-sided clamp); clearing lowers
  −35; once rating drops below 220, planting raises +7; the **single-town radius gate** (a far tile changes
  nothing, an adjacent tile does); replay-deterministic with construction rating on.

**Gate checklist**
- [x] `ChangeTownRating` at tree-plant/clear + tunnel/bridge sites, exact deltas + one-sided clamp bounds
- [x] `ClosestTownFromTile` within `DIST_LOCAL_AUTHORITY`; nearest-town hit-test
- [x] Opt-in (vanilla) → default fixtures byte-identical; flag-on replay-deterministic (424 green)
- [x] typecheck + lint + build green; zero determinism-snapshot churn

**Deferred (documented)**: **house-demolition** rating (`−removeRatingDecrease`, RATING_HOUSE_MINIMUM,
town_cmd.cpp:743 — our `clear_land` doesn't demolish houses) and **town-owned-road removal** rating
(edge/inner `RATING_ROAD_DOWN_STEP`, road_cmd.cpp:300 — needs the GetTownRadiusGroup edge/inner test);
multi-town tunnel/bridge influence (applies to the single nearest town, not every affected town); station
construction has no upstream rating delta (the T1 note's "station" was imprecise). Item 4 (house
cargo-acceptance income gate) remains the next town item.

### P4f — Ship + aircraft breakdowns (opt-in) (2026-07-22)

First phase of the post-graphics sim-depth backlog (ROADMAP v2: "breakdowns/timetables/crashes for
RVs/ships/aircraft — train-complete"). Brings water/air vehicles to breakdown parity with trains (P4c) and
road vehicles (P4e), reusing the shared P4b breakdown engine. **Default off → determinism fixtures +
pinned hashes byte-identical** (418 tests, +6).

- `src/sim/watervehicles.ts`: `Ship` + `Aircraft` gain `breakdown`/`breakdownFlag`.
  `WaterAirManager.enableBreakdowns(seed)` (dedicated salted RNG `gameSeed ^ 0x0057a1e2`, off the shared
  stream) inits every vehicle; pure per-engine reliability params cached per kind+id
  (`DEFAULT_WA_BASE_LIFE=8`y, decay 20 — specs carry no lifelength, like RVs). **Ships get the +0x6666
  reliability bonus** (vehicle.cpp ship breakdown bonus) → hardier than aircraft. The daily
  `checkVehicleBreakdown` roll + `handleBreakdown` **hold a moving ship** (curSpeed→0) and **freeze a
  cruising aircraft** mid-air until the delay expires; `serviceShip`/`serviceAircraft` reset.
  `Simulation` ages engines via `waterAir.gameMonths` monthly.
- Hash: ship/aircraft breakdown state hashed only when enabled (guarded). Save: `waterAirMeta`
  (manager flags + seed/tick/months **and the live breakdown-RNG state**) + per-vehicle breakdown folded
  into the existing v5 ship/aircraft records; missing → `?? null`/off defaults (back-compatible).
- Tests `test/sim/breakdown_waterair.test.ts` (6): default no state; enabling inits + ship bonus
  (`reliability > 0x6000`); a forced-low-reliability ship breaks down + stops; servicing resets;
  **replay-deterministic** with breakdowns on; **breakdown state round-trips through save + continues
  hash-identical** over 3000 more ticks.

**Gate checklist**
- [x] Ships + aircraft age, break down, and hold/freeze; ships get the reliability bonus
- [x] Dedicated RNG off the main stream; replay-deterministic with breakdowns enabled
- [x] Default off → fixtures + pinned hashes byte-identical; state hashed(guarded) + saved (418 green)
- [x] typecheck + lint + build green; zero determinism-snapshot churn

**Deferred (documented)**: RV/ship/aircraft **timetables** + **crashes** (train-only so far — the next
backlog items); ship/aircraft depot-service routing (they don't visit hangars/depots in the loop);
breakdown smoke/sound/news for water+air; exact per-engine base_life/decay tables (defaults used).

### G-P5 — Polish + scale: day-night, seasons, water, zoom-to-cursor, LOD (2026-07-22)

Final phase of the graphics re-port run. Presentation-only — zero `src/sim` changes; **412 tests** (409 +
3 new `computeZoomShift` cases), zero determinism-snapshot churn.

- **`src/render/sky.ts`** (new) — `DayNightCycle`: a wall-clock-driven (150 s) cycle interpolating
  keyframes (midnight → dawn → noon → dusk) for the sun direction/colour/intensity, ambient + hemisphere
  colours, and a regenerated equirectangular sky-gradient texture + fog. Advanced from render dt so it moves
  smoothly regardless of game speed/pause. Plus `seasonTint(month)` — terrain gets a near-white multiply
  tint (winter cool → autumn warm) and foliage an absolute canopy colour (summer green → autumn orange →
  winter frost).
- **`src/app/main.ts`** — the sun now takes its direction/colour from the cycle (shadows swing through the
  day), lights + sky + fog update per frame (sky texture ≤4 Hz), and terrain/tree season tints follow
  `sim.state.economy.month`. **LOD**: far zoom-out (`distance > mapSize·0.85`) hides the tree layer + smoke
  plumes (sub-pixel noise) for scale. Retro-mode tree/house visibility moved into the loop (via a `retroOn`
  flag) so it composes with LOD.
- **`src/render/camera.ts`** — **zoom-to-cursor**: the wheel now raycasts the ground point under the cursor
  and glides the pan target toward it while zooming in (via the pure, unit-tested `computeZoomShift`), so
  the cursor point stays fixed — clamped to the map extent.
- **`src/render/water.ts`** (new) — `WaterRenderer`: one instanced horizontal quad per water tile with a
  **TSL** node material — two crossing world-space sine waves (`time` node) mix deep↔shallow blue + low
  specular glints on the crests. Animates on the GPU (transpiles to GLSL on the WebGL2 fallback), one draw
  call, sitting just above the baked terrain water so land still occludes it. Rebuilt on canal changes.

**Gate checklist**
- [x] Day-night cycle (sun/ambient/sky/fog) + seasonal terrain + foliage tint by month
- [x] Zoom-to-cursor (pure `computeZoomShift` unit-tested) + distance LOD for trees/smoke
- [x] Animated TSL water; composes with retro mode
- [x] typecheck + lint + build green; **412 tests, zero determinism-snapshot churn** (render-only)
- [x] On-device (headless Chrome/SwiftShader CDP): day-night lighting + winter season tint + animated water
      all render on the WebGL2 backend, **zero JS errors**, 78 draw calls

**Deferred (owner-GPU-gated / documented)**: real-adapter WebGPU (WGSL) fps + the 512²/4096²
`DISABLED_SIZES` flip + CSM/`TileShadowNode` cascades (all need a real GPU — SwiftShader is ~2 fps headless);
water reflections/refraction + shore foam geometry (shimmer + glints only); night-time window/streetlight
emissives; per-instance company livery visible only under multi-company/MP.

### G-P4 — Retro sprite-billboard mode with real OpenGFX assets (2026-07-22)

Fourth phase of the graphics re-port run. The plan marked this asset-gated; owner chose to fetch the
**freely-licensed OpenGFX** base set (GPLv2, OpenTTD's default graphics — not the copyrighted original TTD
set) rather than wait for owner assets. Wires the previously-dead `sprite.ts` / `sprite_billboard.ts`
pipeline to live sprites. Presentation-only — zero `src/sim` changes, 409 tests + determinism byte-identical.

- **`tools/fetch-assets.mjs`** (new) — downloads OpenGFX 8.0 (`opengfx-8.0-all.zip`), unzips (fflate) +
  untars (minimal built-in extractor), writes `ogfx1_base.grf` (+ extra/license) to
  `public/assets/opengfx/`. Gitignored (GPL-compatible but binary — same policy as `ref/`); run once after
  clone. Idempotent.
- **`src/render/grf_assets.ts`** (new) — `GrfAssets`: parses the container-v2 file (info section →
  Action-0x0A global-sprite map when present; OpenGFX is a sequential base-set replacement so the
  data-section id **is** the classic TTD sprite number → direct-id fallback). Data-section framing
  (`[u32 id][u32 size][info][zoom][h][w][xoff][yoff][data]`, 10-byte inner mini-header) verified empirically
  (`tools/grfprobe.ts`). Decodes lazily by global number via the P14 `decodeSprite` + caches; `isIndexed`
  routes 8bpp palette sprites through the DOS palette.
- **`src/render/sprite_billboard.ts`** (wired) — retargeted to `three/webgpu`; `spriteTexture` builds a
  nearest-filtered `DataTexture` (crisp pixel art).
- **`src/render/retro.ts`** (new) — `RetroRenderer`: builds sprite billboards for tree + town-building tiles
  from identified OpenGFX sprite ids (grown temperate trees 1582/1589/… + building sprites, found via
  `tools/contact.ts` montages), shared `SpriteMaterial` per sprite id, a per-mode tile cap (6000) with tree
  striding on big maps. Lazy-built on first enable.
- **`src/app/main.ts`** — async best-effort `loadGrfAssets` on boot; toggle `R` shows the retro layer + hides
  the 3D tree/house groups (and back). A failed fetch just leaves retro mode unavailable.
- **`tools/grfprobe.ts` / `tools/contact.ts`** (new, dev-only) — the container-format prober + the
  sprite-id contact-sheet montage (PNG via fflate) used to reverse-engineer the framing and identify sprites.

**Gate checklist**
- [x] OpenGFX fetched + parsed (container v2), real sprites decode by global TTD number
- [x] Dead `sprite.ts`/`sprite_billboard.ts` pipeline wired to live assets; DOS palette + nearest filter
- [x] Retro toggle (`R`) swaps 3D trees/houses for OpenGFX sprite billboards; graceful when assets absent
- [x] typecheck + lint + build green; **409 tests, zero determinism-snapshot churn** (render-only)
- [x] On-device (headless Chrome/SwiftShader CDP): retro mode renders authentic OpenGFX tree sprites, **zero
      JS errors**

**Deferred (documented → G-P5+)**: per-house-spec + per-industry + vehicle sprite mapping (trees + generic
buildings for now); ground/terrain sprites (billboards suit objects, not iso ground tiles); instanced/atlas
billboards (THREE.Sprite per tile, capped — batching is a perf upgrade); seasonal + climate sprite sets
(`ogfxc_arctic`/`ogfxh_tropical`/`ogfxt_toyland` fetched but unused); animated sprites; committing/serving
assets for deploy (fetch-script only).

### G-P3 — Art pass: per-type procedural models + smoke particles (2026-07-22)

Third phase of the graphics re-port run. Kills the placeholder-cube look: every entity class gets a
distinct low-poly silhouette. Presentation-only — zero `src/sim` changes, 409 tests + determinism
byte-identical. **70 draw calls / 2.06M triangles** on the coverage scene (heavy instancing keeps calls
flat); on-device smoke zero JS errors.

- **`src/render/models.ts`** (new) — a procedural geometry library: `box`/`cyl`/`cone`/`roof` primitives
  (base-at-y, vertex-painted) + `merge` (`BufferGeometryUtils.mergeGeometries`) so a whole multi-part,
  multi-colour model is one `BufferGeometry` drawn under a single vertex-colour material — one instanced
  draw call per model. No external asset packs (Kenney/Quaternius deferred): everything generated, works
  offline on any backend.
- **`src/render/industries.ts`** (new) — one model per industry `spec.id` (coal/iron headframe + winding
  wheel, power-station cooling towers + chimney, factory hall + twin chimneys, sawmill + log pile, forest
  conifer cluster, oil refinery tanks + distillation column + flare, steel-mill blast furnace, farm barn +
  domed silo, oil-well derricks, bank portico). Same-type industries batch into one InstancedMesh. Replaces
  the single shared box in houses.ts (farm = factory = mine → each distinct).
- **`src/render/houses.ts`** (rewritten) — five archetype silhouettes bucketed from the house spec
  (church + spire, monument/park, cottage + pitched roof, townhouse, tower block) instead of two flat
  boxes; industries removed (now in industries.ts).
- **Vehicle silhouettes** — `trains.ts` loco (hood + cab + roof + chimney) + wagon; `road.ts` bus (window
  band) / truck (cab + freight box) / tram (body + pantograph), routed by `spec.cargo`/`spec.tram` into
  three pools; `watercraft.ts` ship (hull + bridge + funnel); `aircraft.ts` plane (fuselage + swept wings +
  tail fin). `InstancePool` gained a `setColorAt` per-instance tint hook (company-livery ready for MP;
  single-company colours baked into geometry for now).
- **`src/render/particles.ts`** (new) — `ParticleRenderer`: an instanced low-poly-sphere smoke/steam plume
  rising from each producing industry with a chimney/cooling tower (7 puffs/emitter, staggered phase,
  grow-then-fade), one draw call for all plumes, animated from wall-clock dt. Wired into the frame loop.
- **`src/app/main.ts`** — constructs the industry + particle renderers; `coverageDemo()` (key `6`) extended
  to flatten+build a row of industries (power station / factory / farm / refinery) and spawn a bus, truck,
  and tram so the art pass is visible in one screenshot. Exposes `window.renderer` for the draw-call probe.

**Gate checklist**
- [x] Per-industry-type models (11) + 5 house archetypes — no shared placeholder box for any class
- [x] Bus/truck/tram + loco/wagon + ship/aircraft silhouettes; per-instance tint hook
- [x] Industry smoke/steam particle system (instanced, animated), wired into the loop
- [x] typecheck + lint + build green; **409 tests, zero determinism-snapshot churn** (render-only)
- [x] On-device (headless Chrome/SwiftShader CDP): all industry types distinct + smoke plumes; **70 draw
      calls, 2.06M tris, zero JS errors**

**Deferred (documented → G-P5)**: external GLB asset packs (Kenney/Quaternius) as an alternate art mode;
per-instance company livery (infra done, needs multi-company/MP to be visible); BatchedMesh multi-geometry
batching (per-type InstancedMesh is fine at these counts); LOD for distant houses/trees; animated cranes /
lock water / windsocks; smoke for breakdowns (industry plumes only for now).

### G-P2 — Missing-entity coverage (ships, aircraft, docks, airports, trams, crossings, canals, locks) (2026-07-22)

Second phase of the graphics re-port run. Every entity the sim already models but the renderer either never
drew or drew wrong now has correct geometry. Presentation-only — zero `src/sim` changes, 409 tests +
determinism byte-identical.

- **`src/render/watercraft.ts`** (new) — `ShipRenderer`: ships BFS-route over water tiles, so a moving ship
  interpolates along its tile path (progress/TILE_COST, exactly like a road vehicle); a stopped ship sits at
  its current path tile. Hull = low-poly box floating at water level. Wired into the frame loop `update()`.
- **`src/render/aircraft.ts`** (new) — `AircraftRenderer`: position resolved from the parked→takeoff→cruise→
  landing FSM — parked at the airport station's sign tile, climbing on takeoff, interpolated between airport
  tiles at cruise altitude, descending on landing. Wired into the frame loop.
- **`src/render/stations.ts`** (new) — `StationStructureRenderer`: dock (quay slab + crane), airport (tarmac
  slab + control tower on the gfx-0 origin tile), buoy (marker cone), and **lock gates** (stone walls on
  water_map lock tiles) — keyed off `stationTypeAt` / `isLock`. Rebuilt on change like rail/road.
- **`src/render/rail.ts`** — the `TileType.Station` branch now guards `stationTypeAt === RAIL(0)`, so docks,
  airports, buoys, and bay stops (all `TileType.Station`) stop misrendering as rail platform decks (the
  original bug: one generic Station branch drew a rail deck + track for every station subtype).
- **`src/render/road.ts`** — **tram rails** (`getTramBits`, m3 bits) drawn as thin steel rails in the road
  slots; **level crossings** (`isLevelCrossing`) drawn as a full road strip + a perpendicular rail strip +
  two barrier posts (red/emissive when barred, pale when open) — previously a visual hole (road renderer
  returned `RoadBits.None` for crossing tiles, rail renderer skipped `TileType.Road`).
- **`src/render/terrain.ts`** — canal + lock water tiles (`isCanal`/`isLock`) get a distinct teal-green from
  open sea, so man-made channels read as channels.
- **`src/app/main.ts`** — constructs + adds the three new renderers, rebuilds the station structures on the
  `pendingRebuilds` path, and calls `shipRenderer.update()` / `aircraftRenderer.update()` each frame. New QA
  `coverageDemo()` (key `6`, also `window.coverageDemo`) plants one of every G-P2 entity at map centre and
  zooms in — a debug-only visual gate (mutates map arrays directly, never runs in determinism tests).
- **`tools/smoke.mjs`** — extended: after boot, triggers `coverageDemo()` and captures two angles.

**Gate checklist**
- [x] Ships + aircraft drawn + wired into the frame loop (the two biggest coverage gaps)
- [x] Dock/airport/buoy/lock structures; rail.ts guards to rail-type stations (dock/airport misrender fixed)
- [x] Tram rails + level crossings (road + rail + barriers); distinct canal water
- [x] typecheck + lint + build green; **409 tests, zero determinism-snapshot churn** (render-only)
- [x] On-device (headless Chrome/SwiftShader CDP smoke, two angles): ship + 2 aircraft + dock + 2 airports +
      lock + canal + tram/crossing all render, **zero JS errors**

**Deferred (documented → G-P3 art pass)**: per-type silhouettes (box placeholders now — real ship/plane/
per-industry/per-house models, vehicle liveries by company colour); dock loading cranes animating; airport
runway markings + windsock + full per-type airport layouts; canal **bank edging geometry** (distinct colour
only for now); lock water-level animation; smoke/wake particles; the `6` demo placing on arbitrary terrain
via real build commands rather than direct centre-tile writes.

### G-P1 — WebGPU/TSL pipeline migration (2026-07-21)

First phase of the graphics re-port run (plan `i-have-a-graphical-encapsulated-meteor.md`). Presentation-
layer only — zero `src/sim` changes, so all determinism fixtures + pinned hashes are byte-identical
(409 tests, unchanged). Moves the renderer onto the 2026 SOTA stack so all later visual work is built once
on the new pipeline.

- **three r178 → r185.1** (`package.json`; `npm install`). Verified `three/webgpu` imports node-safe and
  re-exports core + `WebGPURenderer` + node materials + `RenderPipeline`, so a single
  `import * as THREE from 'three/webgpu'` replaces `'three'` across every render/app file — no
  dual-three-instance hazard, and the test-imported files (`instances.ts`, `camera.ts`) stay node-safe.
- **`src/render/backend.ts`** — `createRenderer()` is now async, returns `{ renderer, backend }`. It builds a
  `WebGPURenderer` and drives `forceWebGL` off the existing truthful `resolveBackend()` probe, so a
  false-positive `navigator.gpu` (headless, no adapter) correctly renders on the WebGL2 backend (GLSL). The
  renderer compiles TSL node materials to WGSL on a real adapter and to GLSL otherwise — so shadows +
  post-fx run on this box's SwiftShader too. `renderer.shadowMap` enabled (`PCFSoftShadowMap`). Pure
  detection/pixel-ratio fns unchanged (backend unit tests still green).
- **Node materials** — every `MeshStandardMaterial` → `MeshStandardNodeMaterial` (terrain vertex-color +
  flat-shading, houses/trees/trains/road/rail instanced pools, rail signals' emissive). Drop-in (same
  constructor params). `InstancePool` gained cast/receive-shadow flags that survive pool reallocation;
  rail/road instanced meshes + terrain chunks set cast/receive directly.
- **`src/app/main.ts`** — awaits the async renderer; **camera-following directional sun** (2048² shadow
  map, ±44-unit ortho frustum tracking `cam.target` each frame → crisp nearby shadows without a
  whole-map map; CSM/TileShadowNode deferred to G-P5); **gradient equirectangular sky** (2×256 canvas
  texture, zenith→horizon) replacing the flat clear color, fog retinted to the horizon haze; hemisphere
  fill light. Perf HUD reads WebGPU-shaped `info.render.drawCalls` (per-frame) + shows the live backend +
  post-fx state.
- **`src/render/postfx.ts`** (new) — `RenderPipeline` (r185 rename of `PostProcessing`) with a scene `pass`
  → `bloom` node on emissive/bright pixels. **Toggle `O`, default off** so the base
  `renderer.render(scene, camera)` path always produces a correct image if the node graph fails to compile
  on a backend. MSAA AA is always on via `antialias: true`; GTAO deferred to G-P5.
- **`tools/smoke.mjs`** (new) — headless-Chrome CDP smoke (SwiftShader WebGL2 = this box's fallback path):
  launches the app, clicks into a new game, toggles bloom, probes the live sim + canvas, screenshots,
  and fails on any console error / uncaught exception. The reusable on-device gate now that gstack
  `/browse` isn't wired. (`tools/smoke.png` gitignored.)

**Gate checklist**
- [x] `WebGPURenderer` (WebGL2 fallback via `forceWebGL`) — one `three/webgpu` bundle, no dual-instance
- [x] All materials → node materials; shadows (cast/receive) on every layer; gradient sky; fog kept
- [x] `RenderPipeline` bloom post-fx scaffold, toggleable (`O`), default off; MSAA on
- [x] typecheck + lint + build green; **409 tests, zero determinism-snapshot churn** (render-only)
- [x] On-device (headless Chrome/SwiftShader CDP): landing + game boot, 3D scene + sky render, bloom
      compiles on the WebGL2 backend, **zero JS errors** (only benign "No available adapters" fallback)

**Deferred (documented → G-P5)**: real-adapter WebGPU (WGSL) + crisp-shadow + bloom fps verification
(owner GPU — SwiftShader ~2 fps headless); CSM / `TileShadowNode` cascades for whole-map sun shadows;
GTAO ambient occlusion; day-night/season TSL sun-angle uniforms + water shader; LOD; toolbar/HUD buttons
for the post-fx toggles (hotkey `O` + HUD readout only for now). Missing-entity coverage (ships, aircraft,
docks/airports, trams, level crossings, canals, per-type industry/house models) is **G-P2/G-P3**, not this
phase.

### T2+D1 — "New Towns" opt-in layer + roadmap v2 (2026-07-21)

Final phase of the camera/perf/towns run. A small, clearly non-vanilla town-enhancement layer (opt-in,
separate from T1) + documentation reconciliation.

**T2 — New Towns (experimental fan design, `newTownsEnabled`, default OFF, zero RNG).**
- `src/sim/town_tiers.ts` (NON-UPSTREAM, energetic2 wiki essay) — pure integer fns: `townTier(pop)`
  (settlement <250 / village <750 / town <1500 / city <5000 / metropolis) + `serviceGrowthBonus(served)`
  staged multiplier (100→50%) + `applyServiceBonus`.
- `town.ts`: per-town `cargoServedThisMonth/LastMonth` (credited in `deliverToStation`, rolled over in
  `authorityMonthly`); `computeGrowthRate` multiplies the final rate by the service bonus when enabled —
  well-served towns grow up to 2× faster, composing with the T1 model. **Zero RNG** (deterministic
  counters).
- Hash: both counters guarded on `newTownsEnabled`. Save: folded into v5 (per-town counters + a top-level
  flag, `?? 0`/off defaults). `landing.ts` checkbox "New Towns (experimental fan design)" →
  `NewGameConfig.newTowns` → `boot()` `enableNewTowns()` before generateTowns. `toolbar.ts` Towns window
  gains a **Tier** column (+ a T1 "city" badge) when enabled.
- Docs: `docs/spec/29-new-towns.md` (fan-design banner + essay link + deviations) + PROVENANCE row marked
  **non-upstream origin**.
- Tests: `test/sim/town_tiers.test.ts` (7) — tier boundaries (249/250, 749/750, 1499/1500, 4999/5000),
  bonus table, flag-off counters zero, same-seed hash-identical, **well-served towns grow more only when
  enabled**, save round-trip flag-on continues hash-identical.

**D1 — docs/roadmap v2.**
- `docs/ROADMAP.md` v2: reconciles P0–P18 with reality (all substantially shipped) + a consolidated
  backlog grouped by subsystem (graphics/GPU, assets, deploy, sim depth, persistence, UI, MP) with S/M/L
  sizes + blockers (owner-GPU / owner-assets / owner-deploy vs unblocked).
- `README.md`: replaced the stale "Phase 0 — Not yet a game" with the current playable reality (controls
  incl. the new camera + perf HUD, 402→409 tests, determinism, dev commands, GPLv2 + upstream pin).
- `package.json` 0.0.1 → 0.21.1.
- Also stabilized a pre-existing flaky test (`random.test.ts` "uint32 range" — 300k `expect()` calls
  occasionally exceeded the 5 s default under parallel load; added a 20 s per-test timeout).

**Gate checklist**
- [x] `town_tiers.ts` pure (tiers + service bonus) + service counters wired (zero RNG), composes with T1
- [x] Landing checkbox → `newTownsEnabled` → tier column; guarded hash + save v5 round-trip
- [x] Roadmap v2 + README refresh + version bump
- [x] typecheck + lint + build green; **409 tests, zero determinism-snapshot churn**
- [x] On-device (`/browse`): New Towns checkbox → new game boots `newTownsEnabled` true (vanilla also on),
      canvas renders, zero JS errors

**Deferred (documented → roadmap v2)**: the essay's larger mechanics (assimilation, territory claiming,
industry centers, HQ warehouses) — non-upstream, out of scope; per-tier building sets; tier/service
feedback on town ratings.

### T1 — Towns: vanilla completeness (opt-in `vanillaTownsEnabled`) (2026-07-21)

Third phase of the camera/perf/towns run. Faithful OpenTTD town gaps behind one opt-in flag (default
OFF → determinism fixtures byte-identical; boot() enables it for new games **before** generateTowns so
cities exist at worldgen). All extra randomness draws from a dedicated salted `townExtRng`
(`gameSeed ^ 0x704e5f43`) off the shared stream; new state is hashed only when the flag is on and
round-trips through **save v5**. Upstream formulas located by two `caveman:cavecrew-investigator` runs
(town_cmd.cpp growth/city/replacement + station acceptance); spec `docs/spec/10-towns.md` + PROVENANCE.

- **City distinction (item 1)** — `Town.isCity` (town.h:150 `larger_town`), rolled `Chance16(1, larger_towns=4)`
  on `townExtRng` at `foundTown` (1-in-4 towns). A city seeds `initial_city_size`×2 the houses
  (24 vs 12 grows) and its growth-rate counter is halved (`if larger_town m/=2`, town_cmd.cpp:3854) —
  cities grow bigger and twice as fast.
- **Growth-speed setting (item 2)** — `computeGrowthRate` now shifts `m` by `growthSpeed − 1`
  (economy.town_growth_rate 0..4, GetNormalGrowthRate town_cmd.cpp:3836-3857). The default (2) is a
  `>> 1` shift, byte-identical to the pre-T1 hardcoded value; higher settings grow faster (verified
  monotonic).
- **House modernization (item 3)** — `houseTileLoop` runs a per-town rebuild countdown (`timeUntilRebuild`,
  reset `GB(r,16,8)+192` → 192..447); at 0 it demolishes a house and, if `GB(r,24,8) >= 12` (~95.3%),
  rebuilds via `tryBuildHouse` — which filters `minYear <= currentYear`, so towns modernize into newer
  house specs as the calendar advances (TileLoop_Town, town_cmd.cpp:663-683). Dedicated RNG, strictly
  after the shared-stream pax/mail draws. New `demolishHouse` credits `numHouses`/`population` back +
  bumps the R1 render counter.
- **Save v5** — `SAVE_VERSION 4→5`; loader accepts v4+v5 (`MIN_SAVE_VERSION`). `townMeta`
  {growthSpeed, extRngState} + per-town `isCity`/`timeUntilRebuild`; v4 saves load flag-off via
  `?? default`. The dedicated RNG *state* (not just the seed) round-trips.
- **Hash** — per-town `isCity`/`timeUntilRebuild` + manager `growthSpeed`/`townExtRng` state guarded on
  the flag (style `simulation.ts` authority guard).
- Tests: `test/sim/town_vanilla.test.ts` — flag-off (no cities/countdown), same-seed-twice hash-identical,
  reproducible city/normal mix, growth-speed monotonic, **modernization keeps `Σ numHouses == map house
  tiles`**, save round-trip flag-on continues hash-identical, flag-off save loads flag-off. **402 tests**
  (395 + 7), **zero determinism-snapshot churn**.

**Gate checklist**
- [x] Cities (larger_towns roll, initial-size ×2, growth ×2) + growth-speed 0..4 (default = pre-T1) exact
- [x] House modernization (per-town rebuild countdown → demolish + rebuild newer spec) — bookkeeping invariant
- [x] Dedicated `townExtRng`, guarded hash, save v5 (v4 loads flag-off), RNG state round-trips
- [x] typecheck + lint + build green; 402 tests; zero determinism churn
- [x] On-device (`/browse`): new game boots with `vanillaTownsEnabled` true, cities present (2 of 4 towns),
      canvas renders, zero JS errors

**Deferred (documented, T1 cut line + roadmap)**: **item 4** house cargo-acceptance consumer (station
`UpdateStationAcceptance` sum ≥ 8 threshold, catchment radii CA_TRAIN 4/BUS·TRUCK 3/DOCK 5, gating
town-cargo income on acceptance — formula captured in the spec from investigator B); **item 5**
construction rating deltas (nearestTown + changeTownRating from clear/tree/station/bridge commands);
per-tile house-age + `minimum_life`/`CanDeleteHouse` gates (no per-tile age tracking); the `growthSpeed 0
= no-growth` separate gate (default 2); multi-tile houses + the 4 town road layouts.

### R1 — Perf & memory: leak fix, incremental rebuilds, buffer right-sizing, HUD (2026-07-21)

Second phase of the camera/perf/towns run. Fixes the stutter-grows-over-time + high-RAM root causes.
**Determinism: zero snapshot churn** — the one sim-side field (`TownManager.buildVersion`) is a render
dirty-counter, never hashed/saved; `HOUSE_BY_ID` returns the same spec as the `.find` it replaces.

- **GPU leak fix (R1.2)** — `render/rail.ts` + `render/road.ts` `rebuild()` created fresh
  `BoxGeometry`+`MeshStandardMaterial` **every game day** and removed the old meshes without
  `dispose()` — an unbounded leak (the "stutter grows over time" cause). Geometry + materials are now
  hoisted to ctor caches; `rebuild()` only creates lightweight `InstancedMesh` wrappers and disposes the
  previous ones (`group.remove(m); m.dispose()`). `renderer.info.memory.geometries` now stays flat.
- **Version-gated rebuilds (R1.1)** — the old per-day block rebuilt trees+houses+roads with three full
  O(map) scans **every game day** (far worse at fast-forward — the 512 lag + high CPU). Replaced with:
  a `TownManager.buildVersion` counter (bumped when town growth builds a house or a road) gates
  house+road rebuilds to actual change; trees rebuild on a ≥1 s wall-clock throttle (they change
  continuously via the tile loop); windows refresh on the day boundary. User builds still rebuild via the
  existing `pendingRebuilds` path. (The plan's threaded `RenderCounters` object + terrain dirty-list were
  simplified to a single self-field counter — identical outcome, far fewer touch points; terrain heights
  only change through user commands, already on `pendingRebuilds`.)
- **Buffer right-sizing (R1.3)** — new `render/instances.ts` `InstancePool` (+ `nextPow2`): a growable
  `InstancedMesh` that starts small and grows to `nextPow2(ceil(n×1.25))`, sharing geo/mat and disposing
  the old buffer. Retrofitted trees (200k×2 → start 4096), houses (100k×3 → start 1024/512), trains
  (4096 → 256), road vehicles (4096 → 256). Boot instance RAM drops from ~45 MB fixed to actual usage
  (tiny on a 64² map).
- **Picking throttle (R1.5)** — `main.ts` mousemove now only records the cursor; the CPU raycast runs at
  most **once per frame** in `loop()` (was every mousemove event).
- **Accumulator clamp (R1.7)** — the tick backlog is capped at ~256 ticks so a GC/tab-switch pause can't
  queue a 512-tick catch-up stall.
- **HOUSE_BY_ID (R1.6)** — `data/houses.ts` first-occurrence id→spec map replaces the O(110)
  `HOUSE_SPECS.find` on the render + `town.houseTileLoop` hot paths.
- **Terrain (R1.4)** — chunk index buffer `Uint32Array`→`Uint16Array` (a chunk has ≤16384 verts < 65536).
  Dropping `computeVertexNormals()` is **deferred** (needs an on-device real-GPU visual check).
- **Perf HUD (R1.8)** — new `ui/perf_hud.ts`: fps, sim ms + render ms, draw calls / triangles,
  `renderer.info.memory` geometries+textures, JS heap (guarded), entity counts; ≤4 Hz; toolbar 📊 button
  + `P` hotkey.
- Tests: `test/render/instances.test.ts` (nextPow2 + pool growth), `test/sim/houses_data.test.ts`
  (HOUSE_BY_ID unique + agrees-with-find). **395 passing** (387 + 8).

**512² re-enable gate** — split per the plan (headless SwiftShader is unusable for real-GPU fps):
- Automated sim soak (`test/perf/sim-soak-512.ts`, `npx tsx`): 512², 5 game-years (135,050 ticks) →
  **worldgen 138 ms, avg 0.0173 ms/tick, avg 1.28 ms/day, p95 1.69 ms/day, worst tick 1.66 ms, 2.3 s
  total**. **Finding: the sim was never the 512 bottleneck** — it handles 512² trivially; the lag was
  purely render-side (leak + per-day full rebuilds + over-allocation), all fixed here.
- Real-GPU on-device fps checklist (≥30 fps sustained / heap growth <10% / flat geometries): **owner
  hardware-gated** — cannot be measured on this machine's SwiftShader (~2 fps headless). **512 therefore
  stays disabled** in `DISABLED_SIZES` pending the owner's real-GPU check; flip it by removing 512 from
  that set once verified.

**Gate checklist**
- [x] Rail/road GPU leak fixed (cached geo/mat + dispose wrappers) — geometries count flat across days
- [x] Per-day full rebuilds replaced by buildVersion-gated houses/roads + ≥1 s tree throttle
- [x] InstancePool right-sizing (trees/houses/trains/RVs) — boot RAM tracks usage
- [x] Picking ≤1 raycast/frame; accumulator clamp; HOUSE_BY_ID; terrain Uint16
- [x] Perf HUD live (toolbar + P) — on-device HUD-VISIBLE, zero JS errors
- [x] typecheck + lint + build green; **395 tests, zero determinism-snapshot churn**
- [x] 512 sim soak numbers recorded; real-GPU flip owner-gated (512 stays disabled)

**Deferred (documented)**: real-GPU 512 fps verification + the actual `DISABLED_SIZES` flip (owner
hardware); dropping terrain vertex normals (on-device visual check); per-instance incremental rebuilds
(whole-layer rebuild on change is fine at these counts); zoom-to-cursor; Uint8 vertex colors; map-derived
pool caps (pow2+1.25 headroom used); industry open/close render dirty-bump (industries currently only
change at boot).

### C1 — Camera: bounded zoom, free-orbit + 90° snap rotation, 512 disable (2026-07-21)

First phase of the 4-phase camera/perf/towns run (plan: bound-the-zoom…). Presentation-layer only —
zero `src/sim` changes, so all determinism fixtures + pinned hashes are byte-identical.

- `src/render/camera.ts` (`OrbitIsoCamera`): **drag mapping** now middle-mouse / right-mouse / Ctrl+left
  → orbit (middle-button `preventDefault()` kills the Windows autoscroll), plain left → pan. The
  `&& !isoLocked` rotate blocker is gone; any manual orbit drops iso lock. **90° snap rotation**
  `snapRotate(dir)` eases the azimuth (~200 ms exponential in `tick()`) to the next point on the
  `45° + k·90°` iso grid via the pure, unit-tested `nearestSnapAzimuth(current, dir)` (stable across the
  2π wrap). **Bounds**: `setLimits(minD, maxD, maxX, maxZ)` replaces the fixed 10/3000 zoom clamp; pan
  `target` clamped to `[0, maxX]×[0, maxZ]` (map extent) in `panScreen`/`centerOn`; pitch clamped to
  `[0.15, π/2−0.05]` in `update()` on every path so the camera never dips under the map.
- `src/app/main.ts`: `cam.setLimits(8, mapSize*1.6, mapSize, mapSize)` after camera creation; toolbar
  hooks `onRotateCW`/`onRotateCCW`/`onIsoReset` wired to `cam.snapRotate(±1)` / `cam.toggleIso()`.
- `src/ui/toolbar.ts`: new camera button group (⟲ rotate-left Q · ◇ reset-to-iso I · ⟳ rotate-right E)
  between the subsystem-windows group and the session group.
- `src/ui/landing.ts`: `DISABLED_SIZES = {512}` — the 512² option renders disabled with a "(perf)"
  suffix and the start handler falls back to 256; controls hint gains **Q/E** rotate. (512 re-enabled by
  the R1 perf gate.)
- Docs: DESIGN_SPEC.md Camera section rewritten to the final model.
- Tests: new `test/render/camera.test.ts` — 5 pure `nearestSnapAzimuth` cases (exact iso step, every
  grid reading, mid-drag snap, grid invariant, 2π-wrap stability). **387 passing** (382 + 5).

**Gate checklist**
- [x] Bounded zoom (8 … 1.6× map), pan clamped to map extent, pitch clamped on all paths
- [x] Free orbit (middle / right / Ctrl+left) + 90° snap rotation (Q/E + toolbar), eased; I resets iso
- [x] 512² disabled on landing with a "(perf)" note + 256 fallback
- [x] typecheck + lint + build green; 387 tests (zero sim-snapshot churn — presentation-only)
- [x] On-device (`/browse`): landing renders with 512 grayed + zero console errors; in-game canvas
      renders; toolbar shows the ⟲ ◇ ⟳ camera group. (Rotation smoothness not measurable at 2 fps
      SwiftShader — proven by the snap-math unit tests instead.)

**Deferred (documented)**: zoom-to-cursor (wheel currently zooms toward target), per-instance incremental
render rebuilds + the 512 re-enable (both R1), rotation of the tile-picker highlight readout, touch/pinch
gestures, configurable invert-drag.

### U1 — Landing + in-game UI redesign ("transit-console") (2026-07-21)

- New design system `src/ui/theme.ts`: a single injected stylesheet + Google Fonts (Chakra Petch display /
  IBM Plex Mono data / IBM Plex Sans body), design tokens (deep-slate base, railway-signal accents —
  signal-green/amber/red), and semantic component classes (toolbar, status bar, windows, tables, badges,
  meters, buttons) replacing the old inline styles.
- `src/ui/landing.ts`: a start screen (New Game — seed + randomise, map size, landscape; Load save; Quick
  start) with an animated isometric-grid backdrop + staggered entrance. Resolves a `StartConfig` back to
  the app.
- `src/ui/toolbar.ts` rewritten to OpenTTD's layout — a top main toolbar (pause / fast-forward speed
  cycle / subsystem windows / save / menu, grouped, glass, tooltips, active-state) **and a bottom status
  bar** (date · money colour-coded · running/paused chip · company · fps). Windows enriched: finances now
  shows company value + a 0–1000 performance meter (P12b/c), stations show rating meters, vehicles show
  state badges. `src/ui/windows.ts` restyled (icon titles, pop-in animation, clamped drag).
- `src/app/main.ts` refactored: landing first → `boot(cfg)` builds (or loads) the world behind a loading
  veil → `startGame` runs the render loop with the toolbar driving **pause / 1×/2×/4× speed**; Space =
  pause, ☰ = back to menu, ⭳/Ctrl+S = save.
- On-device QA (gstack `/browse`, headless): landing + in-game both render, fonts load, Finances/Vehicles/
  Map windows open, sim runs (date advances, money live), **zero JS errors** (only benign WebGL ReadPixels
  picking warnings). Screenshots captured. Typecheck + lint + 382 tests + build green.

**Gate checklist**
- [x] Landing screen (new-game config + load + quick start), modern transit-console aesthetic
- [x] OpenTTD-layout top toolbar + bottom status bar + refined draggable windows
- [x] Pause / fast-forward wired; live date/money/perf; on-device verified, no JS errors
- [x] Typecheck + lint + build green; 382 sim tests unaffected

**Deferred (documented)**: in-toolbar build tools (rail/road/water still keyboard-driven), monochrome icon
set (emoji glyphs used), window resize handles + snapping, settings panel, news ticker UI, localisation,
real-GPU fps (SwiftShader shows 2 fps headless).

### P9d — Level crossings (road ↔ rail) (2026-07-21)

- `src/sim/road.ts`: level-crossing tile encoding (road_map.h) — `isLevelCrossing`, `isCrossingBarred`
  (m5 bit 5), `setCrossingBarred`, `getCrossingRoadAxis` (m5 bit 0), `makeRoadCrossing`. The RV route BFS
  now treats a crossing as passable road (previously excluded), so RVs route across an unbarred crossing;
  in `move`, an RV **holds** before entering a barred crossing (`curSpeed=0`, no advance — roadveh_cmd.cpp:999).
  `src/sim/commands/road.ts`: deterministic `build_crossing` command.
- Tests: 382 passing (3 new: crossing encoding (type/axis/barred toggle); **an RV crosses an unbarred
  crossing but holds indefinitely at a barred one**; crossing tile + barred bit round-trip through save).

**Gate checklist**
- [x] Crossing tile encoding + barred/axis bits exact
- [x] RVs route across an open crossing; hold at a barred one
- [x] Inert by default → fixtures byte-identical; tiles round-trip via map arrays (382 green; det+build green)

**Deferred (documented)**: trains driving onto crossing tiles + live auto-barring
(CheckLevelCrossing/MaybeBarCrossingWithSound — our train pathfinder runs on pure rail tiles and does not
yet traverse a road-crossing tile, so barring is driven by the setCrossingBarred API rather than live train
presence), RV-on-occupied-crossing crash, crossing auto-creation when road is built over rail, PBS
reservation + sound.

### P8b — Trams (tram-track infrastructure) (2026-07-21)

- **Finding**: base OpenTTD ships **no default tram vehicles** — all 88 `_orig_road_vehicle_info` entries
  are ROADTYPE_ROAD; trams are NewGRF-provided (road_type.h). So the faithful default-game port is the
  tram-track infrastructure; tram vehicles arrive via the P14 NewGRF stack (asset-gated).
- `src/sim/road.ts`: `RoadType` enum (Road/Tram), tram bits in **m3[0:3]** independent of road bits in
  m5[0:3] (road_map.h:112) — `getTramBits`/`hasTramTrack`. `RoadBuilder.buildTram` (clear land → tram-only
  road tile; existing road tile → OR tram bits in, keeping road bits) + `tramPieceCost` (ELRL multiplier
  16 vs road 8 → ×2). `src/sim/commands/road.ts`: `build_tram` command. `RoadEngineSpec.tram?` flag
  (EngineMiscFlag::RoadIsTram) so a NewGRF tram engine is recognised.
- Tests: 379 passing (4 new: build_tram → tram-only road tile + cost; **road + tram bits coexist on one
  tile independently**; tram costs 2× road; tram tiles round-trip through save hash-identical).

**Gate checklist**
- [x] Tram bits (m3) independent of road bits (m5); a tile can hold both
- [x] buildTram on clear land + existing road; ELRL 2× cost; deterministic command
- [x] Inert by default → fixtures byte-identical; tiles round-trip via map arrays (379 green; det+build green)

**Deferred (documented)**: default trams (none exist upstream — NewGRF-provided), tram vehicle pathfinding +
in-place reversal, exact ELRL cost/maintenance multiplier table, catenary/no-houses roadtype flags,
road↔tram conversion, tram owner-bit accounting.

### P7c — Canals + locks (2026-07-21)

- `src/sim/water.ts`: canal + lock tile encoding (water_map.h) — `WaterClass` (m1[5:6]), `WaterTileType`
  (m5[4:7]), `LockPart` (m5[2:3]) + accessors (`isCanal`/`isLock`/`getLockPart`/`getLockDirection`),
  `makeCanal`/`makeLockTile`. `WaterBuilder.buildCanal` (clearable tile → Canal water, cost
  PR_BUILD_CANAL=5000) and `buildLock` (inclined middle tile + `lower=t−delta`/`upper=t+delta` flanks along
  a DiagDirection, cost PR_BUILD_LOCK=7500). Canal + lock tiles are `TileType.Water`, so the existing ship
  BFS routes over them. `src/sim/commands/water.ts`: deterministic `build_canal` / `build_lock` commands.
- Tests: 375 passing (4 new: build_canal → navigable Canal tile + cost charged; lock encoding round-trips
  part+direction; **buildLock rejects a flat middle, writes a 3-tile Middle/Lower/Upper structure on an
  incline**; canal tiles round-trip through save hash-identical via the map arrays).

**Gate checklist**
- [x] Canal/lock tile encoding (WaterClass/WaterTileType/LockPart) exact
- [x] buildCanal (navigable) + buildLock (3-tile ramp) with upstream costs
- [x] Deterministic commands; inert by default → fixtures byte-identical (375 green; det+build green)

**Deferred (documented)**: ship z up/down lock transit (ShipMoveUpDownOnLock — our ships don't track z on
water), aqueducts (water bridges), canal/lock removal + clear costs, river generation, coast/flat-edge
rules, GetInclinedSlopeDirection inference (explicit dir passed), infrastructure-cost accounting.

### P17e — News system (deterministic event log) (2026-07-21)

- `src/sim/news.ts`: `NewsType` enum (order matching news_type.h:29-46), `NewsItem` (type/tick/ref/text),
  `NewsManager` — bounded (`MAX_NEWS_ITEMS=30`) append + `latest`/`ofType` queries. Observational (out of
  `sim.hash()`, a deterministic function of already-deterministic events → fixtures byte-identical).
  Wired into events that already fire deterministically: a train crash (P4d) raises `Accident` via a new
  `TrainHooks.onCrash`; subsidy offer/award/expire (P9c) raise `Subsidies` via a new `SubsidyManager.onEvent`
  callback. `GameState.news` holds the log.
- Tests: 371 passing (4 new: append + bound + query; **a train crash raises an Accident item**; subsidy
  offer/award events logged with the right ref/text; news deterministic across identical runs).

**Gate checklist**
- [x] NewsType enum + bounded log + queries
- [x] Crash → Accident, subsidy offer/award/expire → Subsidies (deterministic)
- [x] Observational (out of hash) → fixtures byte-identical; deterministic (371 green; det+build green)

**Deferred (documented)**: more sources (industry open/close, vehicle-old advice, new-engine, town
milestones, acceptance changes), the browser news ticker/UI + localisation from type+ref, news in save,
news importance/duration + auto-expiry policy.

### P4e — Road-vehicle breakdowns (opt-in) (2026-07-21)

- `src/sim/road.ts`: the P4b breakdown engine wired into road vehicles, mirroring the P4c train wiring.
  `RoadVehicle` gains `breakdown`/`breakdownFlag`. `RoadVehicleManager.enableBreakdowns(seed)` (default
  **off** → fixtures byte-identical); dedicated RNG off the main stream; pure per-engine reliability params
  (`DEFAULT_RV_BASE_LIFE=8`y since RoadEngineSpec has no lifelength — documented, like the train
  decay-speed default). The daily `checkVehicleBreakdown` roll + `handleBreakdown` stop a broken RV until
  its delay expires; `serviceVehicle(id)` resets. `Simulation` ages RV engines via `roadVehicles.gameMonths`
  monthly. Breakdown state hashed only when enabled (guarded) + round-trips in save (`roadVehMeta` +
  per-RV state + the live breakdown RNG).
- Tests: 367 passing (5 new: default no state; a forced-low-reliability RV breaks down + stops; servicing
  resets; **replay-deterministic with RV breakdowns on**; **breakdown state round-trips through save +
  continues hash-identical**). Extends the P4c-deferred RV breakdowns.

**Gate checklist**
- [x] RVs age, break down, and stop; servicing resets — dedicated RNG off the main stream
- [x] Replay-deterministic with RV breakdowns enabled
- [x] Default off → fixtures + pinned hashes byte-identical; state hashed(guarded) + saved (367 green)

**Deferred (documented)**: ship (+0x6666 reliability bonus is in the core) + aircraft breakdowns, exact
per-engine RV base_life/decay_speed (defaults used), RV depot-service routing (RVs don't visit depots in
the loop), breakdown smoke/sound/news.

### P10b — Town local authority: rating + actions (2026-07-21)

- `src/sim/town_authority.ts`: rating constants + thresholds + deltas (town_type.h:33-78), `TownAction`
  enum + `_town_action_costs` [2,4,9,35,48,53,117,175] (town_cmd.cpp:3397), `clampTownRating` (the
  one-sided clamp, town_cmd.cpp:4040), `isActionAvailable` (GetMaskOfTownActions gates). `src/sim/town.ts`:
  `Town` gains `ratings`/`unwanted`/`statues`/`exclusiveCounter`/`exclusivity`/`roadBuildMonths` (lazy →
  guarded out of the hash). `TownManager` — `getRating` (default 500), `changeTownRating`, `townActionCost`
  (price(PR_TOWN_ACTION=1000000)×factor>>8), `availableActions`, `doTownAction` (advertise S/M/L →
  `modifyStationRatingAround`, road-rebuild, statue, fund-buildings, buy-rights + exclusivity, **bribe** via
  Chance16(1,14) on the shared RNG), `authorityMonthly` decay. `src/sim/station.ts`:
  `modifyStationRatingAround` (bump rated goods within Manhattan radius, station_cmd.cpp). `src/sim/commands/
  town.ts`: `town_action` command (affordability-gated, cost charged) wired into the deterministic queue.
- Tests: 362 passing (6 new: one-sided clamp; default rating + action gates; advertise bumps station
  ratings + charges cost via the command; statue/fund/buy-rights apply + monthly-decay; bribe success(+200)/
  caught(−50) deterministic; authority state round-trips through save). Authority state hashed only once set.

**Gate checklist**
- [x] Rating one-sided clamp + thresholds + action-cost table exact
- [x] All 8 actions (advertise/road-rebuild/statue/fund/buy-rights/bribe) + rating/affordability gates
- [x] Command-driven + deterministic bribe RNG; monthly counter decay
- [x] Inert by default → fixtures byte-identical; state hashed(guarded) + saved (362 green; det+build green)

**Deferred (documented)**: automatic rating deltas from construction (tree/road/station/bridge build+clear
via a nearest-town hit-test), rating decay over time, exclusive-rights blocking rival pickups, statue tile
object, unwanted/bribe cooldown gating, road-reconstruction + fund-buildings growth visuals.

### P13c — Save road vehicles / ships / aircraft (2026-07-21)

- `src/sim/save.ts` (**SAVE_VERSION 3→4**): fixes a real correctness bug — road vehicles, ships, and
  aircraft were in `sim.hash()` but **not** serialized, so a save/load dropped every non-train vehicle
  and the loaded game diverged from a non-saved run. Now each is fully serialized (engineId + state +
  path/position + cargo + stops + per-type fields) and reconstructed on load from `ROAD_ENGINES` /
  `SHIP_ENGINES` / `AIRCRAFT_ENGINES` by id (mirrors the train restore: construct, override id, restore
  fields, insert into the manager map). Backward compatible (missing arrays → `?? []`).
- Tests: 356 passing (2 new: a bus + a ship + an aircraft in one game **round-trip and continue
  hash-identical over 4000 ticks**; a road vehicle preserves its exact per-vehicle state).

**Gate checklist**
- [x] Road vehicles / ships / aircraft serialized + reconstructed by engine id
- [x] Round-trip + continued-run hash-identical with all three vehicle types live
- [x] Backward-compatible load; determinism + build green (356 green)

**Deferred (documented)**: id-allocator bump on load (mirrors the pre-existing train behaviour — new
vehicles after a mid-session load could in theory reuse ids), runway-busy map (rebuilt from vehicle
state), RV/ship/aircraft breakdowns + timetables + crashes (train-only so far).

### P6c — Transfer orders + feeder-share payment (2026-07-21)

- `src/sim/train.ts`: `TrainOrder` gains `transfer` (OUFB_TRANSFER, order_type.h:67); cargo aboard gains
  `feederShare`. On a transfer unload (economy.cpp:1235) the vehicle is credited
  `tp = trunc((legIncome(source→here) − feederShare)×75/100)` to `profitThisYear` (visual_transfer, **no
  company money**) and the batch is re-queued at the station with `feederShare += tp`, its source +
  original loadTick preserved. On a final delivery (economy.cpp:1217) the company gets the full route
  income and the vehicle shows `income − feederShare` (visual_profit). Loads draw from the station's
  transfer queue first, keeping provenance. `FEEDER_PAYMENT_SHARE = 75` (economy_settings.ini:207).
- `src/sim/station.ts`: `GoodsEntry.transferQueue` (`TransferPacket[]` — amount/source/feederShare/
  loadTick); `src/sim/state.ts`: `takeCargo` drains the transfer queue first, new `transferValue`
  (raw leg income, no side effects) + `transferCargo` (enqueue) hooks. Transfer queue hashed only when
  non-empty (guarded) + round-trips in save; cargo `feederShare` rides the train serialization.
- Tests: 354 passing (4 new: a transfer re-queues cargo + credits feeder profit with **no company
  money**; **final delivery pays full route income and the vehicle profit = money delta − feeder share**
  (exact invariant); transfer queue + feeder share round-trip through save hash-identical; replay-
  deterministic transfer route). Closes the P6b transfer/feeder deferral.

**Gate checklist**
- [x] Transfer credits feeder profit (75%) + re-queues cargo with provenance; no company money
- [x] Final delivery pays full route income; vehicle profit = income − accumulated feeder share
- [x] Loads prefer the transfer queue; transfers inert by default (354 green; det + build green)
- [x] Transfer queue + feeder share hashed (guarded) + save round-trip continues hash-identical

**Deferred (documented)**: true source_xy tile distance (station-id Manhattan used, as elsewhere),
forced-Unload flag, transfer-and-take-cargo ordering nuances, explicit RV/ship/aircraft transfer tests
(the shared cargo hook already lets them consume transferred cargo), packet merge/aging.

### P11f — Autorenew on age (opt-in) (2026-07-21)

- `src/sim/train.ts`: `TrainManager.enableAutorenew(months)` (default **off**) + `needsAutorenew(train)`
  — exact `NeedsAutorenewing` (vehicle.cpp:156-170): `enabled && age − max_age ≥ engine_renew_months×30`
  (internal months convention: negative = renew before max_age). `max_age = baseLife×366` days
  (engine.cpp:445); age = `(tick − buildTick)/DAY_TICKS` (vehicle.cpp:1412). `applyAutorenewInDepot`
  runs on a depot arrival after autoreplace: resets `buildTick` (age→0) and, when breakdowns are on,
  refreshes reliability (a renewed vehicle is fresh). Autoreplace now also resets `buildTick` on an
  engine swap. Flags round-trip through save (`trainMeta`). Closes the P11d autorenew-on-age deferral.
- Tests: 350 passing (4 new: NeedsAutorenewing gates on flag + age; negative-months renews earlier
  (360-day window); **an ancient train reaching a depot is renewed → age reset + no longer needs
  renewing**; settings round-trip through save).

**Gate checklist**
- [x] NeedsAutorenewing (enabled + age vs max_age vs months×30) exact
- [x] Depot-visit renewal resets age + refreshes reliability
- [x] Default off → fixtures byte-identical; settings persist (350 green; det + build green)

**Deferred (documented)**: renewal cost = new − depreciated-old (needs the per-vehicle depreciation
model — nets ~0 here), `engine_renew_money` affordability gate, getting-old/very-old news, autorenew
for RVs/ships/aircraft, per-vehicle-age reliability decay (breakdowns use global engine months).

### P4d — Train crashes / collisions (opt-in) (2026-07-21)

- `src/sim/train.ts`: opt-in crash mechanic (spec docs/spec/23-crashes.md). `Train` gains `crashCtr`
  (crash_anim_pos) + `victims`. `TrainManager.enableCrashes(seed)` (default **off** → fixtures
  byte-identical). When on, `detectCollisions` (run first in tick) crashes any two distinct non-crashed
  trains sharing a tile — a tile-granularity approximation of CheckTrainCollision (train_cmd.cpp:3219;
  we have no pixel x/y/z). `crashTrain` sets crashCtr=1, state=Crashed, zeroes speed, **destroys cargo**,
  unreserves the block, and counts `victims = 2 crew + RandomRange(passengers+1)` via a dedicated crash
  RNG off the main stream (train_cmd.cpp:3142, vehicle.cpp:291). `handleCrashedTrain` advances the
  animation and, past `CRASH_ANIM_MAX`=4440, removes one wagon every 32 ticks; the emptied train is
  deleted (train_cmd.cpp:3771). Crash state hashes only when enabled (guarded) and round-trips through
  save (per-train crashCtr/victims + the crash RNG state in `trainMeta`).
- Tests: 346 passing (5 new: two trains on a tile both crash + cargo destroyed + crew/pax victim bounds;
  default-off overlapping trains never crash; a crashed train is removed after the animation; victims
  deterministic across identical runs; **crash state round-trips through save + continues hash-identical**).

**Gate checklist**
- [x] Same-tile collision crashes both trains; cargo destroyed, block freed, victims counted
- [x] Crash animation + wagon-by-wagon removal + train deletion at CRASH_ANIM_MAX
- [x] Dedicated crash RNG (off main stream) → deterministic victims; default off byte-identical
- [x] Crash state hashed (guarded) + save round-trip continues hash-identical (346 green; det+build green)

**Deferred (documented)**: pixel-precise collision geometry (min_diff/z-height test), flooded-crash
variant (crash_anim_pos=4000), explosion/spin render stages (4/200/240), level-crossing road-vehicle
crashes, crash news + station-rating penalty, `no_jetcrash`/reduced-crash difficulty, RV/ship/aircraft
crashes.

### P13b — Save-state for opt-in + observational subsystems (2026-07-21)

- `src/sim/save.ts` (**SAVE_VERSION 2→3**): persists subsystems that previously reset on load. Per-train
  serialization gains the timetable state (P11e: currentOrderTime/latenessCounter/timetableStart/
  timetableStarted), profit (P12c: profitThisYear/profitLastYear/buildTick), and breakdown (P4c:
  breakdown/breakdownFlag). New top-level chunks: `trainMeta` (manager opt-in flags + breakdown
  seed/bdTick/gameMonths **and the live breakdown-RNG state** — critical: the daily-roll RNG advances,
  so seed alone would diverge), `ledger` (quarterly economy history, verbatim), `subsidies` (offers +
  dedicated RNG state, only when enabled). Load restores trainMeta before trains (seed set first),
  per-vehicle fields, ledger, and re-creates the subsidy manager then restores it.
- `src/sim/train.ts`: `TrainManager.serializeState`/`restoreState` (+`TrainManagerState`) capture the
  manager flags + breakdown seed/tick/months + the lazy `_bdRng` state. `src/sim/subsidy.ts`:
  `SubsidyManager.serialize`/`restore` (offers + Randomizer state).
- Tests: 341 passing (5 new: timetable state round-trips + continued play hash-identical; breakdown
  RNG+per-train state round-trip → **continued daily rolls identical**; ledger quarterly history +
  rating preserved; subsidy offers+RNG round-trip → continued play identical; **all three subsystems
  on together → full round-trip stays hash-identical over 6000 continued ticks**). The acid test proves
  every sim-affecting bit round-trips.

**Gate checklist**
- [x] Per-vehicle timetable/profit/breakdown + manager flags + ledger + subsidies persisted
- [x] Breakdown + subsidy dedicated-RNG live state round-trips (not just the seed)
- [x] Continued-run hash-identical after load with all opt-in subsystems enabled
- [x] Existing v2 fixtures still pass; determinism + build green (341 green)

**Deferred (documented)**: road-vehicle / ship / aircraft persistence (they are hashed but still not
saved — a distinct pre-existing gap, next), disaster manager (not wired into GameState), cheats/console
state, upstream-compatible .sav format, save-version upgrade path from v2 payloads.

### P12c — Rating live-wiring (quarterly economy ledger) (2026-07-21)

- `src/sim/ledger.ts`: `CompanyLedger` — the quarterly income/expense/delivery history that feeds the
  P12b rating/value formulas. `cur`/`old[24]` `EconomyEntry` ring + `numValid` (company_base.h:24-30,
  117-119; MAX_HISTORY_QUARTERS=24). `addMoney` routes revenue(+)→income / cost(−)→expenses
  (economy.cpp:296,303); `addDelivered` banks cargo units (economy.cpp:1112); `newQuarter` rotates
  (unshift cur→old[0], reset, cap numValid — economy.cpp:677-685). Score reads exact: `incomeMinMax`
  = min/max net over ≤12 quarters (economy.cpp:250), `deliveredSum` over ≤4 (economy.cpp:261),
  `cargoVariety` = distinct in old[0] (economy.cpp:272).
- `src/sim/train.ts`: per-vehicle `profitThisYear`/`profitLastYear` (raw money) + `buildTick`;
  delivery income accrues to the delivering train; `rollProfitYear` copies this→last + resets
  (vehicle.cpp:3025). `src/sim/state.ts`: `ledger` field; deliver hook records delivered, all
  `onIncome` hooks bank into the ledger; `gatherScoreStats` assembles the live `ScoreStats`
  (vehicles = profitable trains, minProfit over 2yr+ trains, stations = live count, money/loan live),
  `performanceRating()` + `companyValue()` expose the running numbers. `src/sim/simulation.ts`:
  quarterly rotation on months 0/3/6/9, `rollProfitYear` at year end. The ledger is **observational**
  (not in sim.hash()) → determinism + pinned snapshot byte-identical; replay verified directly.
- Tests: 336 passing (8 new: money routing, quarter rotation + numValid cap, min/max over 12 quarters,
  delivered-sum over 4 + cargo variety, empty-ledger zeros; **live coal route fills the ledger →
  bounded rating + companyValue ≥ 1**; **profit rolls at year end → vehicle score ≥ 1**; ledger
  replay-deterministic out of the hash). Closes the P12b deferral.

**Gate checklist**
- [x] Quarterly ledger (income/expenses/delivered) + rotation + numValid cap exact
- [x] Score reads (12-quarter min/max income, 4-quarter delivered, newest-quarter variety) exact
- [x] Per-vehicle profit-this/last-year roll + live performanceRating()/companyValue() exposed
- [x] Observational (out of hash) → determinism + pinned snapshot byte-identical (336 green; det+build green)

**Deferred (documented)**: RV/ship/aircraft per-vehicle profit into the vehicle/min-profit components,
exact per-vehicle depreciated value (current build cost used for companyValue), station "serviced in
last 20 days" facility count (live station count used), ledger in save/load (P13b), HQ/league wiring.

### P11e — Timetables + auto-separation (2026-07-21)

- `src/sim/train.ts`: opt-in timetable mechanic (spec docs/spec/22-timetables.md). `TrainOrder` gains
  `travelTime` / `waitTime` (order_base.h:53-54; present ⇒ timetabled). `Train` gains `currentOrderTime`
  / `latenessCounter` (signed) / `timetableStart` / `timetableStarted` (base_consist.h:37-39,22).
  `TrainManager.enableTimetables()` turns it on (default **off** → determinism fixtures byte-identical).
  When on: `currentOrderTime++` each tick on an active order (train_cmd.cpp:4124); `updateVehicleTimetable`
  (timetable_cmd.cpp:469-575) runs at arrival (travelling=true) and departure (travelling=false), computing
  lateness (`lateness -= timetabled − time_taken`, first-destination `lateness = tick − timetableStart`,
  cycle-mod clamp); `loadTick` holds an early train at the platform until `currentOrderTime ≥
  max(timetabledWait − lateness, 0)` (vehicle.cpp:2411, economy.cpp:1858) — the actual separation effect.
  `setTimetableStart(ids, startTick)` distributes `startTick + idx×totalDuration/numVehs` over a route group
  (CmdSetTimetableStart, timetable_cmd.cpp:377-405; sorted by (currentOrder,id)). Timetable state hashes
  only when enabled (guarded).
- Tests: 328 passing (6 new: default-off inert + still delivers; larger wait ⇒ later first departure;
  overstated travel ⇒ negative lateness; auto-sep distributes timetable_start per formula + resets
  lateness/started; incomplete/empty group rejected; **replay-deterministic over 6000 ticks with
  timetables + a start offset**). Per-order times ride the order list in save; vehicle counters + the
  flag join save/load in P13b.

**Gate checklist**
- [x] Per-order travel/wait times + signed lateness + first-destination start offset (exact arithmetic)
- [x] Early arrivals held at the platform (separation); late trains leave sooner
- [x] Auto-separation distributes timetable_start across a route group (multiply-then-divide)
- [x] Default off → all existing fixtures + pinned hashes byte-identical (328 green; det + build green)

**Deferred (documented)**: autofill timetable (measure legs into the entries), the remeasure-wait branch,
`SetVehicleOnTime` / GUI-set commands, exact `VehicleTimetableSorter` OT_LOADING adjustment, timetabled
conditional-order travel credit (order_cmd.cpp:2031), timetables on RVs/ships/aircraft.

### P11d — Autoreplace (engine swap on depot visit) (2026-07-21)

- `src/sim/train.ts`: `TrainManager.autoreplace` (old engine id → new engine id) + `setAutoreplace`.
  When a train reaches a depot, `applyAutoreplaceInDepot` swaps each matching part to its replacement
  engine from the active roster, charges the build-cost difference (new − old) via the income hook, and
  recaches the consist (autoreplace.cpp). Empty map by default → no replacement, behaviour unchanged.
- Tests: 322 passing (2 new: a train visiting a depot swaps engine 9→0 with the wagon untouched; with
  no rule the consist is unchanged).

**Gate checklist**
- [x] Depot visit swaps engines per the replace map + charges the difference
- [x] No rule → consist unchanged; wagons untouched by an engine rule
- [x] 322 tests green; determinism + build green

**Deferred (documented)**: autorenew on age/reliability threshold (needs per-vehicle age), same-length/
same-cargo replacement constraints + refit, keep-in-depot-if-cannot-afford, group/wildcard rules,
autoreplace for RVs/ships/aircraft, GUI.

### P11c — Conditional orders (jump on vehicle-state comparator) (2026-07-21)

- `src/sim/train.ts`: `TrainOrder` gains a `'conditional'` type (order_type.h OT_CONDITIONAL) with
  `condVariable` (load_percentage / reliability / max_speed / unconditionally), `condOp` (eq/ne/lt/le/
  gt/ge/is_true/is_false) + `condValue` + `skipTo`. `advancePastConditionals` resolves conditionals at
  the current index — jump to `skipTo` when the comparator holds, else advance one order — with a cycle
  guard (order_cmd.cpp ProcessOrders). Wired at the three order-advancement sites (setOrders, after a
  station load, after a depot visit), so a conditional is evaluated the moment the train reaches it and
  never becomes a travel target. Non-conditional order lists are unaffected (the loop only runs on
  `type === 'conditional'`), and the flags serialise with the order list.
- Tests: 320 passing (5 new: unconditional jump, false→advance, load-% jump, all-conditional guard, and
  **a no-op conditional inserted in a coal loop still delivers + earns**).

**Gate checklist**
- [x] Comparator eval on load%/reliability/max-speed/unconditional (all operators)
- [x] Jump-to-skipTo vs advance; cycle guard prevents hangs
- [x] Evaluated at every order-advancement point; non-conditional routing unchanged
- [x] 320 tests green; determinism + build green

**Deferred (documented)**: more condition variables (age, remaining-lifetime, requires-service,
cargo-waiting), jump-taken vs not-taken as distinct upstream semantics, conditional orders on
RVs/ships/aircraft, order-string command syntax + GUI.

### P9c — Subsidies (offers, award, ×3 payment) (2026-07-21)

- `src/sim/subsidy.ts`: `SubsidyManager` (opt-in, own RNG stream — doesn't perturb the shared game
  RNG / fixtures). Monthly loop expires offers/awards and, at the upstream ~1/8 cadence, offers an
  industry→industry cargo route (source produces the cargo, destination accepts it, Manhattan distance
  ≤ `SUBSIDY_MAX_DISTANCE` 70, no duplicate). `onDelivery` awards a matching open offer on first
  delivery (source + destination industries in the respective station catchments) and returns the
  payment multiplier (`SUBSIDY_MULTIPLIER` 3 = subsidy_multiplier default 2). Constants exact
  (subsidy_base.h:54-59, subsidy.cpp:74, economy.cpp:1128). Wired opt-in: `GameState.enableSubsidies()`,
  the deliver hook multiplies income by the subsidy multiplier, and `Simulation` runs the monthly loop
  over live industries. `IndustryManager.industryInStationCatchment` added for the award test.
- Tests: 315 passing (5 new: award on matching delivery + ×3 (wrong cargo/catchment → ×1), offer expiry,
  deterministic industry-offer generation, max-distance rejection, **in-sim replay-determinism over 2
  game years with subsidies on**).

**Gate checklist**
- [x] Offers generated within distance for producing→accepting industry pairs
- [x] Award on first matching delivery; awarded routes pay ×3 for the award duration
- [x] Offers expire after 12 months; generation deterministic
- [x] Opt-in → existing fixtures + determinism untouched (315 green; det + build green)

**Deferred (documented)**: passenger + town-cargo subsidy variants (industry-cargo modelled), exact
per-type monthly chance split (1/8 pax + 1/16 town + 1/16 industry), subsidy state in save/load (opt-in
like disasters), news messages on offer/award/expiry, the ≤42%-transported source gate, GUI.

### P6b — Order load/unload flags (full-load / no-load / no-unload) (2026-07-21)

- `src/sim/train.ts`: `TrainOrder` gains optional `fullLoad` / `noLoad` / `noUnload` flags
  (order_type.h OLFB_FULL_LOAD / OLFB_NO_LOAD / OUFB_NO_UNLOAD). `loadTick` honours them: no-unload
  keeps cargo aboard at the destination, no-load skips pickup at the source, and full-load holds the
  train at the platform (`hasFreeCapacity`) until every loadable wagon is full before departing. Flags
  default undefined → the load cycle is byte-identical to before, and they serialise with the order
  list automatically (save round-trip). Set via the existing `setOrders` API.
- Tests: 310 passing (4 new: baseline loop delivers; no-load → never carries cargo + less income;
  no-unload → keeps cargo + never delivers; full-load → never travels partially loaded and does fill).

**Gate checklist**
- [x] full-load waits for a full wagon; no-load/no-unload gate pickup/delivery
- [x] Flags default off → existing profit-loop / soak / save fixtures byte-identical (310 green; det green)
- [x] Flags round-trip through save with the order list

**Deferred (documented)**: transfer orders + the feeder-payment credit (needs cargo-packet source
tracking), unload-all / load-if-available sub-flags, non-stop through-station flag, order-string command
syntax for the flags (sim API + save cover it; UI is browser-tier), same flags on RVs/ships/aircraft.

### P12b — Company performance rating + value (deterministic core) (2026-07-21)

- `src/sim/rating.ts`: exact port of the scoring formulas as pure functions. `SCORE_INFO` — the
  9-component `{needed, score}` table (economy.cpp:91-102: vehicles 120/100, stations 80/100,
  min-profit 10000/100, min-income 50000/50, max-income 100000/100, delivered 40000/400, cargo 8/50,
  money 10M/50, loan 250000/50). `performanceRating(stats)` accumulates each component as
  `Clamp(value,0,needed)×score/needed` (loan uses `needed−loan`; money counts only when positive),
  summing to a normalised 0..1000 total (economy.cpp:287-305). `companyAssetValue` (stations×price×25
  + Σ vehicle×3>>1) + `companyValue` (assets−loan+money, floored at 1) (economy.cpp:115-159).
- Tests: 306 passing (6 new, hand-computed oracles: zero-stats-no-loan = 50, maxed = 1000, half-inputs
  = 500 per-component, component clamping + over-loan → 0, asset value, company value floor).

**Gate checklist**
- [x] Every score component matches the upstream needed/score table
- [x] Accumulation + loan/money special-cases + 1000 normalisation exact
- [x] Company asset value + value formula exact (oracle fixtures)
- [x] 306 tests green; determinism + build green (standalone module — nothing else changed)

**Deferred (P12c)**: live stat gathering — a quarterly economy ledger (income/expenses/delivered per
quarter, `MAX_HISTORY_QUARTERS`) for the history components + per-vehicle profit-last-year + per-vehicle
current value, then expose `companyValue`/`performanceRating` on the running game (finances window + AI).

### P4c — Breakdowns wired into trains (opt-in) (2026-07-21)

- `src/sim/train.ts`: the P4b engine wired into trains. `TrainManager.enableBreakdowns(seed)` turns
  the mechanic on (default **off**, so every existing determinism fixture is byte-identical). Engine
  reliability params are a pure fn of `(breakdownSeed, engineId)` (`engParamsFor` — reproducible after
  save/load without RNG replay); vehicle reliability = `engineReliability(params, gameMonths)`. A
  dedicated breakdown RNG (seeded off the game seed, **not** the main `_random` stream) drives the daily
  `checkVehicleBreakdown` roll; `handleBreakdown` runs each tick and a broken train is force-stopped
  (`curSpeed = 0`, movement skipped) until its delay expires. Depot arrival calls `serviceVehicle`.
  `Simulation` ages engines via `trainManager.gameMonths` on the monthly event; the breakdown fields
  join `sim.hash()` **only when enabled** (guarded — default runs unchanged).
- Tests: 300 passing (4 new: default = no breakdown state; a forced-low-reliability train breaks down
  and stops; **replay-deterministic over 6000 ticks with breakdowns on**; depot servicing clears the
  breakdown counter). The 3 determinism fixtures + all pinned hashes stay green (opt-in confirmed).

**Gate checklist**
- [x] Trains age, break down, and stop; servicing resets in the depot
- [x] Dedicated RNG + pure per-engine params — off the main stream, save-reproducible
- [x] Replay-deterministic with breakdowns enabled
- [x] Default off → all existing fixtures + pinned hashes byte-identical (300 green; det + build green)

**Deferred (documented)**: breakdown state in save/load (opt-in like disasters — needs the dedicated
RNG state + per-train breakdown + `bdTick` persisted), RVs/ships (ship +0x6666 reliability bonus is in
the core) + aircraft breakdowns, breakdown smoke/sound render + news, autorenew-on-old-age, exact
per-engine `decay_speed` (default 20 used), reduced-breakdowns difficulty tier.

### P4b — Vehicle reliability + breakdown engine (deterministic core) (2026-07-21)

- `src/sim/breakdown.ts`: exact port of the reliability + breakdown mechanic, as pure
  integer functions over an injected `Randomizer` (oracle-testable in isolation; train wiring
  is P4c). `startupEngineReliability` (engine.cpp:766-787 — two Random() draws → reliability
  start/max/final + phase durations, `spdDec = decay_speed<<2`). `engineReliability` (engine.cpp:668-688
  — 3-phase climb→plateau→decay curve, C++ truncating division). `BREAKDOWN_CHANCE[64]` table +
  `checkVehicleBreakdown` (vehicle.cpp:1287-1324 — reliability decay, `Chance16I(1,25)` accumulator,
  `_breakdown_chance[rel>>10]` threshold, `breakdown_ctr/delay` from `GB(r,…)`). `handleBreakdown`
  (vehicle.cpp:1339-1392 — the 0/1/2/>2 state machine, trains decrement the delay every 4th tick).
  `serviceVehicle` (vehicle.cpp:178-193 — reset reliability, quarter the chance).
- Tests: 296 passing (13 new, all hand-computed oracles: startup GB extraction + phase_2 floor,
  3-phase curve boundaries incl. exact mid-phase-1 value 48495 + monotonic decay, reliability decay,
  roll gating (broken/stopped/crawling), forced breakdown schedule + high-reliability no-break,
  state-machine countdown/break-now/recovery/quarter-rate, service reset).

**Gate checklist**
- [x] Reliability startup + 3-phase curve exact (oracle fixtures)
- [x] Breakdown chance table + roll + state machine exact
- [x] Servicing reset exact
- [x] 296 tests green; determinism + build green (module is standalone — no existing behaviour changed)

**Deferred (P4c)**: wire per-vehicle breakdown state into trains (dedicated RNG stream + opt-in flag
so existing determinism fixtures are untouched, hash/save inclusion when enabled, day-cadence aging +
depot servicing + broken-train stop), then RVs/ships (ship reliability bonus wired) + aircraft.

### P9b — Industry processing chains (input → output) (2026-07-21)

- `src/sim/industry.ts`: `Industry.acceptCargo(cargoIdx, amount)` — processing industries convert
  delivered input into their produced-cargo buffer via the upstream default formula
  `out += in × input_cargo_multiplier / 256` and consume the input (economy.cpp:1155-1166); other
  accepting industries (power station, bank) sink the cargo without output (`life !== 'processing'`).
  `IndustryManager.deliverCargo(stationId, cargo, amount)` routes delivered cargo into any accepting
  industry whose footprint lies in the destination station's catchment (DeliverGoodsToIndustry over
  `station->industries_near`, economy.cpp:1039). Wired into the `state.ts` deliver hook, so hauling
  wood to a sawmill / iron to a steel mill / etc. now actually produces goods. `DEFAULT_INPUT_MULTIPLIER
  = 256` (1:1) + `CARGO_WAITING_MAX = 0xffff`. Closes the P9-deferred processing-chain gap (unblocked
  now that P11 cargo delivery tracking exists). No new persistent state — conversion lands in the
  already-hashed/saved `produced` buffer, so determinism + save round-trip are unaffected.
- Tests: 283 passing (3 new: 1:1 conversion + uint16 cap; blackhole sinks input with no output;
  **end-to-end wood → sawmill → goods out to the covering station**).

**Gate checklist**
- [x] Processing industries convert accepted input to output (exact upstream formula)
- [x] Blackhole industries sink input without producing
- [x] Delivered cargo reaches accepting industries via the destination catchment
- [x] Determinism + existing pinned hashes unaffected (283 green; det + build green)

**Deferred (documented)**: exact per-pair `input_cargo_multiplier` matrix from build_industry.h
(1:1 default for now), processing-industry 5-year no-input abandonment (industry.h:28 — needs
`last_prod_year` persisted), prod_level→rate scaling by transported %, `last_month_pct_transported`
feedback in the monthly change, multi-input recipes requiring all inputs.

### P16c — Multiplayer desync detection (periodic hash exchange) (2026-07-21)

- `src/net/protocol.ts`: `CheckMessage { frame, clientId, hash }` — a peer's deterministic
  state hash at a checkpoint frame. `src/net/client.ts`: `LockstepClient` gains a `checkInterval`
  (0 = off); every `checkInterval` executed frames it hashes the sim, broadcasts a `check`, and
  compares against peer hashes for that frame (bounded 64-checkpoint history, late-arrival safe).
  A mismatch sets `desynced` + fires `onDesync({ frame, peer, ownHash, peerHash })` once per
  (frame, peer). Original robustness layer over the P16a/b lockstep + the determinism hash.
- Tests: 283 passing (2 new: in-sync peers never flag; an out-of-band divergence in one peer's
  sim is flagged on both at the next checkpoint with the correct frame).

**Gate checklist**
- [x] Peers exchange + compare state hashes at a configurable interval
- [x] Matching hashes never false-positive; divergence flagged both sides
- [x] Bounded history; late-arriving peer hashes still compared
- [x] 283 tests green; determinism + build green

**Deferred (documented)**: resync/recover (rewind to last-agreed snapshot via P13 save), desync
report upload, per-frame hash granularity tuning, pause-all-on-desync policy.

### P18c — WebGPU on-device verification + truthful backend selection (2026-07-21)

- **On-device browser QA** (headless Chromium via gstack `/browse`): the app boots clean on
  WebGL2 — 256² worldgen 47 ms, 4 towns / 8 industries, terrain + trees + water + town house
  clusters + industry tiles all render; the HTML/CSS UI windows (Finances: money/loan/max-loan/
  date + borrow/repay; Industries: live production table) open with real sim data. No JS errors
  (only benign ReadPixels perf warnings from GPU picking). Screenshots captured. "2 fps" is the
  SwiftShader software rasterizer (documented; real-GPU fps is user-hardware-gated).
- **WebGPU verification finding**: headless Chromium exposes `navigator.gpu` (API present) yet
  `navigator.gpu.requestAdapter()` returns **null** — no usable adapter. So the P18b
  `detectCapabilities().webgpu` (presence-only) is a **false positive**: selecting the WebGPU
  backend off it would misroute the future `three/webgpu` migration to a non-functional adapter.
  Harmless today (the live renderer is always WebGL2) but a latent trap.
- **Fix** (`src/render/backend.ts`): `detectWebGpuAdapter()` async-probes an actual adapter
  (false when `navigator.gpu` absent, adapter null, or the request throws); `resolveBackend()`
  is a truthful async selector that only picks WebGPU when a real adapter exists, else WebGL2.
  `detectCapabilities` doc updated to flag `webgpu` as API-presence-only.
- Tests: 278 passing (6 new: adapter probe true / null-false-positive / throws / no-navigator;
  resolveBackend picks WebGPU only with a real adapter, and falls back to WebGL2 on the
  false-positive). Typecheck / lint / build / determinism green.

**Gate checklist**
- [x] On-device WebGL2 render + UI verified via headless browser (screenshots)
- [x] WebGPU API-present-but-no-adapter false positive identified on-device
- [x] Truthful adapter probe + async backend resolver added + unit-tested
- [x] 278 tests green; determinism + build green
- [ ] Full `three/webgpu` node-material migration — deferred (large; unblocked by `resolveBackend`)

**Deferred (documented)**: full WebGPU path (`three/webgpu` + TSL node materials rewrite of
terrain/vehicle/etc. — now gated behind `resolveBackend` so it degrades correctly), real-GPU
4096² perf pass + on-device fps (needs user hardware, not SwiftShader), post-processing
(bloom/FXAA — low value for the retro-pixel look), live sprite billboard placement from real
.grf assets, MIDI music (soundfont assets), deploy (owner flips repo public).

### P14j — NewGRF sprite-group resolution (Action 3 → VarAction2 → real group) (2026-07-21)

- `src/sim/newgrf_resolve.ts`: the resolver that links the parsed Action 1/2/3 records
  (P14e) and the VarAction2 VM (P14c). `buildRegistry` indexes Action 2 groups by id +
  Action 1 sets by set id. `resolveSpriteGroup` walks the group tree to a concrete real
  group — deterministic groups run `resolveVar2` and follow the range-selected linked group
  id; randomized groups pick a sub-group by a caller-supplied deterministic random value;
  a calculated-callback result / unknown id / cycle (depth cap 32) → null. `resolveFeatureSprite`
  enters via an Action 3 feature map (id must be covered; cargo-specific group else the map
  default). `pickSpriteSet` returns the loaded/loading Action 1 set + entry. Port of
  `SpriteGroup::Resolve` (newgrf_spritegroup.cpp:137-246). This is the deterministic backbone
  of "graphics come from the GRF": the render layer calls it to choose which decoded sprite
  set (P14d/g) to billboard on an entity.
- Tests: 272 passing (7 new: deterministic range → real group + default fallback, id not in
  map → null, unmapped cargo → default group, loaded/loading set pick, randomized pick by
  random value, unknown-id + self-cycle depth cap, **end-to-end from parsed Action 1/2/3 bytes**).

**Gate checklist**
- [x] Deterministic chain resolves via VarAction2 to the range-selected real group
- [x] Action 3 map entry (cargo-specific + default) selects the group
- [x] Randomized groups pick deterministically; cycles/unknown ids return null
- [x] End-to-end: parsed Action 1/2/3 bytes → real group → sprite set
- [x] 272 tests green; determinism + build green

**Deferred (documented)**: binding real per-feature GetVariable values from live vehicles/
houses (render-tier), placing the resolved sprite set as a billboard on the entity + zoom/
recolour selection, cargo-class translation (exact-cargo match for now), randomized-group
trigger/count semantics, wagon-override application — all need real .grf assets + on-screen QA.

### P14i — GRF-aware save/load + boot-selection config (2026-07-21)

- `src/sim/state.ts`: `GameState.loadedGrfs: Uint8Array[]` records the raw NewGRF buffers
  applied to a game, in load order (upstream persists the GRF list in its save chunk; we
  embed the bytes so saves stay self-contained). `src/sim/newgrf_apply.ts`: `applyGrfToState`
  now appends the buffer to `state.loadedGrfs`. `src/sim/save.ts` (**SAVE_VERSION 1→2**):
  serializes `grfs` (base64+deflate, same as map arrays); on load re-applies each GRF **before**
  trains are restored, and restores each consist's part specs from the active (GRF-overridden)
  `trainManager.roster` instead of the `RAIL_ENGINES` module const — fixing a latent bug where a
  save/load round-trip silently reverted engine overrides. `src/sim/simulation.ts`:
  `SimulationOptions.grfs?` applies boot-selected GRFs from the constructor, so the roster is
  overridden from tick 0 (the sim-layer half of GRF-selection config; UI stays browser-gated).
- Tests: 265 passing (2 new: **loaded-GRF roster overrides survive a save/load round-trip**
  (roster + restored consist spec = 222; round-trip hash-identical); boot-selected GRF from the
  `Simulation` constructor overrides the roster + records `loadedGrfs`).

**Gate checklist**
- [x] Loaded GRFs recorded in game state + embedded in the save
- [x] Save/load re-applies GRFs before train restore; consists use the overridden roster
- [x] Round-trip stays hash-identical with an override in effect
- [x] Boot-selection config applies GRFs from the Simulation constructor
- [x] 265 tests green; determinism + build green

**Deferred (documented)**: upstream-compatible GRF identity matching (grfid/md5 against an
external file store instead of embedding bytes), GRF param persistence, GRF-selection UI
(browser), missing-GRF-on-load handling, non-train feature overrides into their subsystems,
live sprite/VarAction2 graphics onto vehicles/houses (needs real .grf assets + on-screen QA).

### P14h — NewGRF live wiring (GRF overrides affect gameplay) (2026-07-21)

- `src/sim/train.ts`: `TrainManager.roster` (default `RAIL_ENGINES`) — `buyVehicle` now reads the
  active roster instead of the module const (behaviour unchanged by default). `src/sim/newgrf_apply.ts`:
  `applyGrfToState(state, grfBuf)` parses a GRF and, unless it disabled itself, swaps the sim's train
  roster to one with the Action 0 overrides applied (`applyTrainOverrides`). Ties the whole P14a-f
  NewGRF stack into running gameplay.
- Tests: 263 passing (3 new: GRF override reaches `trainManager.roster`; **buying an engine end-to-end
  uses the overridden spec** (built depot → load GRF → buy engine 0 → part.spec.maxSpeed = override);
  a self-disabled GRF leaves the roster untouched)

**Gate checklist**
- [x] Loaded GRF changes the roster the sim buys from
- [x] A bought engine uses the GRF-overridden spec (end-to-end)
- [x] Disabled GRF is a no-op; default roster unchanged (existing fixtures green)
- [x] 263 tests green; determinism + build green

**Deferred (documented)**: non-train feature overrides into their subsystems, sprite/VarAction2
graphics selection onto vehicles/houses (needs sprite-group resolution wired to render), GRF-aware
save/load (record loaded GRF), GRF-selection UI.

### P18b — Renderer backend detection + selection + perf config (2026-07-21)

- `src/render/backend.ts`: `detectCapabilities` (WebGPU via `navigator.gpu`, WebGL2 via a probe
  canvas; safe in Node), `pickBackend` (prefer WebGPU, fall back to WebGL2, honour explicit
  preference), `resolvePixelRatio` (cap retina DPR for fill-rate; floor 1), `createRenderer`
  (WebGL2 with `powerPreference: 'high-performance'` + capped pixel ratio). Wired into `main.ts`
  (replaces the inline renderer). Keeps the stable WebGL2 render — the full WebGPU node-material
  migration is a large follow-up.
- Tests: 260 passing (4 new: backend preference/fallback matrix, pixel-ratio cap/floor, capability
  probe returns booleans headlessly).

**Gate checklist**
- [x] Backend selection prefers WebGPU, falls back to WebGL2, honours preference
- [x] Pixel-ratio cap for perf; capability detection Node-safe
- [x] high-performance renderer wired into the app
- [x] 260 tests green; determinism + build green
- [ ] Real-GPU perf/backend QA — deferred (browser)

**Deferred (documented)**: full WebGPU path (`three/webgpu` + TSL node materials — migrates
terrain/vehicle/etc. materials), post-processing (bloom/FXAA EffectComposer), frustum-culling /
LOD micro-tuning, real-GPU 4096² perf pass, on-device QA.

### P14g — NewGRF sprite render (palette + RGBA + billboards) (2026-07-21)

- `src/render/palette.ts`: the 256-entry DOS RGBA palette (table/palettes.h:13-108, machine-
  generated + count-verified; index 0 transparent). `src/render/sprite.ts`: `spriteToRgba` — packs
  a decoded sprite (P14d) to RGBA, resolving 8bpp `m` indices through the palette (or passing RGBA
  through), transparent pixels stay zeroed. `src/render/sprite_billboard.ts`: three.js
  `spriteTexture` (nearest-filtered DataTexture) + `spriteBillboard` (camera-facing Sprite) — the
  "retro mode" render (browser-QA'd).
- Tests: 256 passing (5 new: palette length + anchors, indexed→palette map, transparent zeroing,
  RGBA passthrough, **P14d decode → palette RGBA end-to-end**). Completes the NewGRF sprite pipeline
  from GRF bytes to renderable pixels.

**Gate checklist**
- [x] Palette exact (256 entries, generated from upstream)
- [x] Indexed + RGBA + magic-blue → correct RGBA
- [x] End-to-end decode → texture-ready pixels
- [x] 256 tests green; determinism + build green
- [ ] On-screen billboard QA with a real GRF — deferred (needs GRF asset + browser)

**Deferred (documented)**: live GRF-load wiring (pick sprites via Action 3 maps + VarAction2 →
place billboards on vehicles/houses), palette animation cycles, recolour sprites (company colours),
32bpp/zoom sprite selection, on-screen QA.

### P18a — PWA (installable + offline) (2026-07-21)

- `public/manifest.webmanifest` (standalone, landscape, SVG icon, relative start_url/scope for
  subpath deploy), `public/icon.svg` (app icon), `public/sw.js` (runtime cache-first service
  worker: same-origin GET cache-first + network-fill, navigation offline fallback to the cached
  shell, versioned cache), `src/app/pwa.ts` (`registerServiceWorker` — SW path resolved against
  `document.baseURI` so it works under a subpath). Manifest + icon linked in `index.html`;
  registration called from `main.ts`.
- Tests: 251 passing (2 new: manifest installability fields valid; SW declares a versioned cache +
  install/activate/fetch handlers — via Vite `?raw` imports, no node types). Build verified to emit
  `dist/{manifest.webmanifest, sw.js, icon.svg}`.

**Gate checklist**
- [x] Valid installable manifest + icon
- [x] Offline service worker (cache-first + navigation fallback)
- [x] Registered from the app; subpath-safe paths
- [x] 251 tests green; build emits PWA assets to dist
- [ ] Real-device install/offline QA — deferred (browser)

**Deferred (documented)**: precache manifest for the hashed build assets (currently runtime-cached
on first visit), update-available prompt, push/periodic-sync, real-device QA.

### P17d — WebAudio sound playback (2026-07-21)

- `src/audio/pcm.ts`: pure `pcmToFloat32` (8-bit signed/128, 16-bit LE/32768) + `buildAudioBuffer`
  over an injectable `AudioContextLike` — consumes the P17a decoded `SoundEntry`. `src/audio/player.ts`:
  browser `SoundPlayer` (AudioContext, per-slot buffer cache, gain-node playback, autosuspend resume).
- Tests: 249 passing (3 new: 8-bit + 16-bit PCM→float exact edges (-1/0/≈max), buildAudioBuffer wiring
  via a fake context). Player is browser-tier (real-AudioContext QA deferred, consistent with render phases).

**Gate checklist**
- [x] PCM→float conversion exact for 8- and 16-bit
- [x] Buffer built with correct channels/length/rate + samples (fake-ctx test)
- [x] 249 tests green; determinism + build green

**Deferred (documented)**: OpenMSX/MIDI music (soundfont synthesis), sound-slot → sfx event mapping
wired into the game loop, volume/mute settings, real-device playback QA.

### P17c — Disasters (2026-07-21)

- `src/sim/disasters.ts`: deterministic disaster scheduler + year-gated type selection
  (disaster_vehicle.cpp:883-954). `DISASTER_TYPES` (8, with year windows), `availableDisasters`,
  `DisasterManager` (own Randomizer seeded from the game seed; `rollDelay = (Random()&0x1FF)+730`;
  `dailyLoop` decrements, rerolls + fires a year-appropriate type via RandomRange), `pickSubsidence`
  (coal-mine index + diagonal draws). **Opt-in** (owns a dedicated RNG, not run in Simulation.tick)
  so it can't perturb the shared game RNG / existing fixtures. Spec: docs/spec/21-disasters.md.
- Tests: 246 passing (7 new: year gating (empty/only-zeppeliner/1980 set), delay range + per-seed
  determinism, countdown + fire-on-expiry, disabled/no-type no-fire, fired-type always in the
  year's available set + replay-deterministic sequence, subsidence pick deterministic + empty→null)

**Gate checklist**
- [x] Delay roll matches (Random&0x1FF)+730; fire cadence correct
- [x] Year gating + selection stays within available set
- [x] Same-seed managers produce identical fire sequences
- [x] Opt-in — existing determinism fixtures untouched
- [x] 246 tests green; determinism + build green

**Deferred (documented)**: per-disaster moving-vehicle FSMs (zeppelin/UFO/planes/subs), the
30-tile subsidence crater clear, live wiring behind the `disasters` setting with a dedicated
RNG stream + save state, news messages.

### P17b — Cheats + game console (2026-07-21)

- `src/sim/cheats.ts`: the nine upstream cheats (cheat_type.h:26-37) — five boolean toggles
  (`magicBulldozer/crossingTunnels/noJetcrash/setupProd/stationRating`) + `beenUsed` set;
  `MONEY_CHEAT_AMOUNT = 10_000_000` (cheat_gui.cpp:52). `src/sim/commands/cheats.ts`:
  `money_cheat { amount }` command (misc_cmd.cpp:222) — runs through the command system so
  it is replay/lockstep-consistent (wired into Simulation's registration). `src/sim/console.ts`:
  deterministic text interpreter (`register`/`exec` → output lines) with builtins help/echo/
  money/cheat. Spec: docs/spec/20-cheats-console.md.
- Tests: 239 passing (6 new: money_cheat via sim (explicit + default amount), flag toggle +
  beenUsed, console help/echo/unknown, money query+apply, cheat flag set/toggle/invalid)

**Gate checklist**
- [x] money_cheat raises the balance through the deterministic command system
- [x] Cheat flags toggle + record beenUsed
- [x] Console builtins produce expected output
- [x] 239 tests green; determinism + build green

**Deferred (documented)**: gating behaviours by flag (magic bulldozer/no-jetcrash/station-
rating) as those systems mature, change-date/edit-max-hl/switch-company actions, cheats in
save state, full upstream console command set (variables/aliases/history).

### P16b — Multiplayer transport + lockstep client + relay server (2026-07-21)

- `src/net/`: `protocol.ts` (FrameMessage — a client's commands for a future frame; receipt
  = that client's commit), `transport.ts` (Transport interface; in-process `Hub` broadcast
  for tests/single-process; `WebSocketTransport` adapter over global WebSocket), `client.ts`
  (`LockstepClient` wrapping Simulation + LockstepBuffer: pre-seeds frames `[0,delay)`,
  `issue`/`sendFrame`/`canAdvance`/`advance`, drains each frame in canonical order and ticks
  once). Every client sends one FrameMessage per tick, so peers derive identical per-tick
  command sequences over the deterministic sim → byte-identical state.
- `server/index.mjs`: Node `ws` dedicated relay (assigns client ids, rebroadcasts frames).
  Outside `src`/`test` — not bundled, not gated. `npm run server`. Spec: docs/spec/19-mp-transport.md.
- Tests: 233 passing (3 new: two clients over a Hub stay hash-identical with order-dependent
  commands from both peers; a single peer's command applies identically on both; barrier —
  a peer cannot advance a frame a participant hasn't committed)

**Gate checklist**
- [x] Two clients converge byte-identically (order-dependent commands)
- [x] Command from one peer applies on all
- [x] Lockstep barrier blocks advance until all participants commit
- [x] Dedicated relay server (Node ws, out of bundle/gate); `vite build` clean
- [x] 233 tests green; determinism + build green

**Deferred (documented)**: join-in-progress (P13 save snapshot), desync detection + resync
(periodic hash exchange), lag/timeout + pause-on-not-ready, auth + company assignment, chat,
browser WebSocket wiring/UI.

### P15b — quickjs-wasm AI script sandbox (2026-07-21)

- `src/ai/sandbox.ts`: `ScriptSandbox` over `quickjs-emscripten` (added dep). Runs an
  untrusted JS AI script in an isolated QuickJS context; the deterministic `ScriptApi` is
  exposed as host functions (`__tick/__money/__tileXY/__stationIds/__roadVehicleIds/
  __rvHasStops/__doCommand`) wrapped into a JS `api` global. The script defines `tick()`,
  called synchronously each game tick — deterministic (no Date/Math.random exposed), so
  script AIs are replay/lockstep-safe like native ones. Handle lifecycle managed (all host
  handles freed before runtime teardown, incl. error paths). **Kept out of the app entry
  graph** — quickjs is loaded on demand, so `vite build` stays free of the wasm asset
  (verified: bundle unchanged). Spec: docs/spec/18-ai-scripting.md.
- Tests: 230 passing (3 new: rejects a script without `tick()`, a script reads state +
  issues a command, a **JS bus-route AI builds a route and earns a profit** — same outcome
  as the native controller)

**Gate checklist**
- [x] JS script runs in an isolated VM against the host API
- [x] Script AI builds a working, profitable route via commands
- [x] Malformed script rejected; no handle leaks
- [x] `vite build` unaffected (quickjs out of entry graph)
- [x] 230 tests green; determinism + build green

**Deferred (documented)**: opcode-budget suspend/resume, full GameScript (goals/story/
league) API, browser lazy-load wiring + AI-selection UI, per-company authorisation.

### P15a — AI / GameScript framework + reference AI (2026-07-21)

- `src/ai/`: deterministic AI layer outside `src/sim` (mutates state only via commands;
  decisions are pure functions of game state → replay + lockstep hold). `api.ts` ScriptApi
  (read-only queries: money/tileXY/stationIds/roadVehicleIds/roadVehicleHasStops + doCommand
  emitter) + GameScriptApi over GameState/CommandQueue. `manager.ts` AiController + AiManager
  (runs controllers in insertion order each tick, before command execution). `bus_ai.ts`
  stateless observation-driven BusRouteAi that builds a profitable bus route entirely via
  commands (build road/depot/stops → buy_rv → set_rv_stops). `Simulation.ai` opt-in hook
  (null default → existing sims unaffected). Spec: docs/spec/18-ai-scripting.md.
- Tests: 227 passing (4 new: framework command plumbing (loan via AI), reference AI builds a
  2-stop routed vehicle, **AI-driven profit loop** (money grows with passengers), AI-driven
  replay determinism hash-identical)

**Gate checklist**
- [x] AI commands reach the queue and execute
- [x] Reference AI builds a working route via commands
- [x] AI-driven route earns a profit
- [x] AI-driven sim replay-deterministic
- [x] 227 tests green; determinism + build green

**Deferred (documented — P15b+)**: quickjs-wasm script sandbox (run JS AI strings against
ScriptApi), full GameScript (goals/story/league) API, opcode-budget suspend/resume,
per-company money/authorisation, town/industry-aware route finding, save/load of stateful AIs.

### P14f — NewGRF control-flow actions D/7/9/6 (2026-07-20)

- `src/sim/newgrf_control.ts`: exact port of the GRF control-flow actions.
  **Action D (ParamSet, actd.cpp:182-483)**: full 13-operation calculator (assign/add/
  sub/unsigned+signed mul/unsigned+signed shift with negative-src2=right/AND/OR/unsigned+
  signed div+mod, div-by-zero→src1) with uint32 discipline (imul/>>>0/int32), source
  resolution (param index / 0xFF constant), conditional apply (oper bit 7 = only-if-
  undefined), param[target<0x80] write (globals/GRM/cross-GRF/special-source deferred).
  **Action 7/9 (SkipIf, act7_9.cpp:162-338)**: value/mask parse by paramsize (1/2/4/8,
  forced 1 for bit tests), condition eval 0x00-0x05 (bit set/clear, ==/!=/</> unsigned;
  GRFID/cargo/rail-road-type deferred). **Action 6 (CfgApply, act6.cpp:63-111)**: record
  parse ({paramNum, size, add-with-carry, offset} until 0xFF). Spec: docs/spec/17-action-d79.md.
- Tests: 223 passing (10 new: every ParamSet op incl. signed/unsigned shift+div+mod and
  wrap, parse+apply constant/param chains, conditional-apply skip, deferred source/target,
  SkipIf value/mask sizing + bit-test force, conditions incl. unsigned compare, Action 6 records)

**Gate checklist**
- [x] All 13 ParamSet ops match upstream (signed/unsigned, wrap, div-by-zero)
- [x] Conditional apply + deferred-source handling
- [x] SkipIf parse + condition eval 0x00-0x05
- [x] Action 6 record parse
- [x] 223 tests green; determinism + build green

**Deferred (documented)**: patch/global-var reads+writes, GRM, cross-GRF params, GRFID/
cargo/rail-road-type SkipIf conditions, and skip-execution + Action 6 sprite mutation
(need whole-GRF load context).

### P16a — Lockstep networking core (2026-07-20)

- `src/sim/lockstep.ts`: original protocol layer over the deterministic sim (spec
  docs/spec/16-lockstep.md; concept per upstream network_command.cpp frame framing).
  Canonical command serialization (fixed field order + sorted payload keys → peer-stable),
  `NetCommand` (clientId + per-client seq), strict total order (tick → clientId → seq),
  `LockstepBuffer` (enqueue by execution frame, `targetFrame = frame + delay`, per-frame
  client-commit barrier `isReady`, `drain` returning canonical-ordered commands for the
  CommandQueue). The determinism invariant (already met — `src/sim` headless + integer-only)
  is the hard prerequisite; this makes peers agree on the exact per-tick command sequence.
- Tests: 213 passing (8 new: canonical serialize (key-order-independent) + round-trip,
  total-order comparator, drain canonical regardless of enqueue order, targetFrame delay,
  commit barrier, **end-to-end: two Simulations converge byte-identically after canonical
  drain despite opposite arrival order; raw arrival order diverges** — proving order matters
  and canonical order fixes it)

**Gate checklist**
- [x] Canonical serialization peer-stable + round-trips
- [x] Strict total order independent of arrival order
- [x] Barrier gates frame advance until all clients commit
- [x] End-to-end: lockstep ordering → hash-identical sims (ties to determinism suite)
- [x] 213 tests green; determinism + build green

**Deferred (documented)**: WebSocket transport (`src/net` client + `server/` Node dedicated
server), join/sync via P13 save snapshot, desync detection (periodic hash exchange), command
authorisation + company assignment, pause-on-not-ready.

### P17a — Sound catalogue (.cat) + WAV sample decode (2026-07-20)

- `src/sim/sound.ts`: exact port of the original TTD `sample.cat` loader. Catalogue
  index (sound.cpp:42-68): count dword (÷8, bit31 = new-format), offset(31-bit)+size
  table. Per-sample framing (soundloader.cpp:54-64): `name_len` byte + name, then
  payload. WAV/RIFF decoder (soundloader_wav.cpp): RIFF/WAVE guard, chunk walk (fmt →
  PCM-only/mono/8-16-bit, rate forced to 11025 for old format; data → align check +
  8-bit unsigned→signed XOR 0x80, 16-bit LE), skip-rest-of-chunk. Raw PCM fallback
  (soundloader_raw.cpp): headerless 11025 Hz mono 8-bit, disabled in new-format files.
  Pure deterministic byte→PCM. Spec: docs/spec/15-sound-cat.md.
- Tests: 205 passing (7 new: catalogue index + ÷8/format-bit, new-format detection,
  raw sample XOR + name prefix, WAV RIFF walk + old-format rate override, new-format
  rate kept, non-RIFF rejection, raw-disabled-in-new-format)

**Gate checklist**
- [x] Catalogue index parsed exactly (offset/size table, format bit)
- [x] Name framing + WAV chunk walk + raw fallback exact
- [x] 8-bit unsigned→signed conversion; old-format rate override
- [x] 205 tests green; determinism + build green

**Deferred (documented)**: WebAudio playback + resampling, OpenMSX/MIDI music,
NewGRF Action 11 sound import, 73-sample-count check + sound-id→slot mapping,
base-set (.obg) metadata, disasters/cheats/console (rest of P17).

### P14e — NewGRF Action 1/2/3 sprite-group linkage parse (2026-07-20)

- `src/sim/newgrf_groups.ts`: exact parse of Action 1 (sprite sets, basic + extended
  form, act1.cpp:19-62), Action 2 (act2.cpp:337-722) — RealSpriteGroup (num_loaded/
  num_loading set-id words), **DeterministicSpriteGroup** parsed straight into the P14c
  `Var2Group` (type-byte scope/size decode, varadjust chain with implicit-ADD first op,
  per-adjust operation byte, 0x7E subroutine / 0x60-0x7F parameter, shift/type/and-mask/
  add/divmod with div-by-zero→1 guard, continue-on-bit-5, ranges with 0x7FFE calculated
  marker + default + error group), and RandomizedSpriteGroup (triggers/cmp/randbit/
  groups) — and Action 3 (act3.cpp:78-155) feature→id→cargo→group map with wagon-override
  bit. Reader + ReadVarSize exported from newgrf.ts for reuse. Spec: docs/spec/14-action123.md.
- Ties the NewGRF stack together: a parsed deterministic group feeds directly into
  `resolveVar2` (tested end-to-end: bytes → parse → resolve → selected group/callback).
- Tests: 198 passing (9 new: Action 1 basic/extended, deterministic header+adjust parse,
  end-to-end range resolution, multi-adjust operation byte, div-type add/divmod + calculated
  default, real group set refs, randomized group, Action 3 map + wagon-override)

**Gate checklist**
- [x] Action 1/2/3 byte layouts parsed exactly (fixtures)
- [x] Deterministic varadjust chain → Var2Group, resolves correctly end-to-end
- [x] Real + randomized group + Action 3 mapping parse
- [x] 198 tests green; determinism + build green

**Deferred (documented)**: cross-GRF group-id link resolution (forward refs; ids recorded),
randomized-group RNG selection, cargo-translation table, generic (idcount 0) Action 3,
live feature `GetVariable` binding + wagon-override application, three.js billboard render.

### P14d — NewGRF real sprite decode (2026-07-20)

- `src/sim/newgrf_sprite.ts`: exact port of `DecodeSingleSprite` (grf.cpp:57-213).
  Pass 1 = custom LZ decompression (11-bit back-ref offset, 5-bit length, signed
  control byte, code 0 = 128-byte run). Pass 2 = two interpretations: chunked/
  tile-transparency format (`type & 0x08`) with the per-row offset table (2- or
  4-byte entries by container+size) and narrow (2-byte) / wide (4-byte, container
  v2 & width>256) chunk headers, transparent gaps; and the plain row-major format.
  Per-pixel read across all component combos (8bpp palette, RGB, RGBA, RGBA+mask)
  with magic-blue (palette index 0 → alpha 0). Output SoA `CommonPixel` channels
  (r,g,b,a,m). Bounds-checked (`SpriteDecodeError`). Spec: docs/spec/13-sprite-decode.md.
- Pure deterministic byte→pixel transform; the container file framing + three.js
  billboard render that consumes these buffers are the wiring layers on top.
- Tests: 189 passing (10 new: LZ literal runs, 128-byte code-0 run, back-reference
  copy, bpp table, plain 8bpp magic-blue, plain 32bpp RGBA, chunked single-chunk
  gaps, chunked two-chunk row, wide-form 4-byte header, too-small guard)

**Gate checklist**
- [x] LZ decompression exact (literal + back-reference fixtures)
- [x] Chunked format: offset table + narrow/wide headers + transparent gaps
- [x] Plain format + all colour-depth pixel layouts + magic blue
- [x] 189 tests green; determinism + build green

**Deferred (documented)**: Windows→DOS palette remap (`_palmap_w2d`; GRF sprites
decode raw), SpriteType::Font m-clamp, zoom-level collection selection, container
v1/v2 *file* framing (decoder takes a split header+stream), three.js billboard
render (render tier).

### P14c — NewGRF VarAction2 VM (2026-07-20)

- `src/sim/newgrf_var2.ts`: exact port of the deterministic sprite group evaluation
  engine (`EvalAdjustT` + `DeterministicSpriteGroup::Resolve`,
  newgrf_spritegroup.cpp:137-246). Full 23-operator table (ADD/SUB/SMIN/SMAX/UMIN/
  UMAX/SDIV/SMOD/UDIV/UMOD/MUL/AND/OR/XOR/STO/RST/STOP/ROR/SCMP/UCMP/SHL/SHR/SAR),
  operand pipeline (shift → and-mask → DSGA_TYPE div/mod with signed add), per-width
  (byte/word/dword) signed/unsigned truncation via `>>>0`/`Math.imul`/sign-extend,
  0x110 temp registers (STO) + persistent store (STOP), variable indirection 0x7B
  and subroutine 0x7E, range→group selection (inclusive, default fallback) and
  `calculatedResult` callback (`value & 0x7FFF`). Variable reads via a caller
  `VariableProvider`; range payloads generic — pure deterministic, testable in
  isolation. Spec: docs/spec/12-varaction2.md (canonical).
- Tests: 179 passing (17 new: operand pipeline shift/and/div/mod, every operator
  class with hand-computed signed/unsigned/wrap values (e.g. -10/3→-3, ROR 1→0x80000000,
  33&0x1F shift mask), range selection + default, calculated callback, error group,
  STO register write, 0x7B indirection routing lastValue, 0x7E subroutine, multi-adjust chain)

**Gate checklist**
- [x] Every operator matches upstream expression (oracle fixtures, signed+unsigned)
- [x] Operand pipeline + width truncation exact (byte/word/dword)
- [x] Temp/persistent registers + variable indirection + subroutine
- [x] Range selection + calculated-result callback
- [x] 179 tests green; determinism + build green

**Deferred (documented)**: real per-feature `GetVariable` bindings, Action 1/2/3
sprite-group tree linkage + RealSpriteGroup, RandomizedSpriteGroup (Action 2 variant),
per-range `calculated_result` flag (group-level flag modelled), callback dispatch —
all wiring on top of this exact VM.

### P14b — NewGRF Action 0 train property VM (2026-07-20)

- `src/sim/newgrf.ts`: exact Action 0 (property change) decoder for feature 0x00
  (trains). Generic header parse `FeatureChangeInfo` (feature/num-props/num-info/
  ExtendedByte first-id, newgrf_act0.cpp:172-215); `ReadExtendedByte` (0xFF word
  escape, newgrf_bytereader.h:56-60); full per-property exact byte consumption for
  the complete train table 0x05–0x34 + common vehicle props 0x00–0x07
  (newgrf_act0_trains.cpp:29-354, newgrf_act0.cpp:33-66). Properties mapped onto
  `RailEngineSpec`: railType, maxSpeed, power, runningCostFactor, capacity, weight
  (composed low/high bytes 0x16/0x24), costFactor, vehType (dual-head 0x13),
  engClass (traction range map 0x19), introDate/lifeLength/baseLife/climates.
  Unknown property → `disabled` (CIR_UNKNOWN/DisableGrf, act0.cpp:112-139) and all
  overrides discarded. `applyTrainOverrides(base, overrides)` rebuilds a roster.
  Spec: docs/spec/11-newgrf-act0.md (canonical).
- Tests: 162 passing (10 new: single/multi property, composed weight, num-info
  ranges, extended-byte id, traction map, common props, variable-length alignment
  (0x2C), unknown-prop disable, non-train inventory-only, out-of-range id consume)

**Gate checklist**
- [x] Action 0 header + ExtendedByte parsed exactly (fixtures)
- [x] Every train property consumes exact bytes (alignment fixture proves it)
- [x] Overrides apply to roster with correct values (speed/power/weight/etc.)
- [x] Unknown property disables the GRF per upstream
- [x] 162 tests green; determinism + build green

**Deferred (documented)**: 0x0E running-cost-class mapping (ConvertTTDBasePrice),
0x15 cargo translation, 0x2A calendar-date convert, refit masks (0x1D/0x28/0x29/
0x2C/0x2D/0x32 decoded+consumed, not applied), new-engine creation (ids past base
roster consumed only), non-train feature tables (header parsed, props inventory-
only), VarAction2 VM + sprite groups (P14d), real sprite decode/billboard (P14c),
live wiring of overrides into GameState boot (needs GRF-selection config/UI).

### P14a — NewGRF container core (2026-07-20)

- `src/sim/newgrf.ts`: container v1/v2 detection (exact signature per sprite_file.cpp:14-38), record iteration for both formats, pseudo-sprite extraction, Action 08 metadata (GRF ID/name/description), Action 00 structural inventory, action census
- Deploy workflow (manual trigger; blocked on private repo for Pages)
- Tests: 152 passing (4 new: version detection incl. corrupt, v1 record framing, Action 08 metadata, v2 records)

### P13 — Persistence (2026-07-20)

### P13 — Persistence (2026-07-20)

- `src/sim/save.ts`: versioned deflate-compressed save format (fflate) — map arrays individually deflated + base64, full entity state (trains with consists/orders/cargo, stations with goods, towns, industries, economy, RNG streams, tile-loop LFSR state, calendar accumulator)
- **Gate met: save→load round-trip hash-identical**, and — stronger — loaded game continues bit-identically with the original over 3000 further ticks (found + fixed two hidden-state leaks: TileLoop.cur and Economy.dayTickAccum, both now persisted)
- Version guard rejects unknown save versions
- Ctrl+S downloads a save from the browser
- Tests: 148 passing (4 new: round-trip hash equality, continuation determinism, version rejection, compression bound)

**Gate checklist**
- [x] Save→load round-trip hash-identical
- [x] Post-load simulation bit-identical continuation (stronger than gate)
- [x] Compressed format with version header
- [x] 148 tests green

**Deferred (documented)**: original OpenTTD `.sav` importer (own format shipped; upstream chunk-format reader is a self-contained later work item), scenario editor + PNG heightmap import + world-gen GUI, autosave cadence, file-drop load UI.

### P12 — UI overlay + windows (2026-07-20)

### P12 — UI overlay + windows (2026-07-20)

- `src/ui/windows.ts`: HTML/CSS window system — draggable, stacking z-order, close buttons, refresh-in-place (upstream window model, modern skin)
- `src/ui/toolbar.ts`: main toolbar (Finances/Trains/Industries/Towns/Stations/Map) + six windows: finances (money/loan/date + working borrow/repay buttons submitting commands), train list (state/speed/cargo live), industry list (production rates), town list (population/houses), station list (waiting cargo + rating %), canvas minimap (tile-type + height coloring, pixelated)
- Per-game-day refresh of open windows
- Browser QA: toolbar renders, windows open/drag/stack, minimap shows world with towns/industries/water (screenshot verified)

**Gate checklist**
- [x] Window system functional (open/close/drag/stack/refresh)
- [x] Key game windows live with real sim data
- [x] Minimap with type colors
- [x] 144 tests green

**Deferred (documented)**: full upstream window checklist (news/history, league, story book, signs, extra viewports, settings tree, hotkey editor, transparency), localization framework (English inline), G2 graphics pass (lighting/shadow upgrades — G0 palette active).

### P11 — Fleet management & cargodist (2026-07-20)

### P11 — Fleet management & cargodist (2026-07-20)

- `src/sim/linkgraph.ts`: per-cargo link graphs built from live vehicle deliveries (edges recorded in the shared deliver hook), monthly deterministic recalculation (upstream async solver → deterministic join at recalc interval), asymmetric + symmetric demand modes, multi-hop reachability with capacity-proportional flow shares (‰), pickDestination distribution; FleetManager shared-order groups with propagating stop updates
- Payment inflation wired: deliveries now pay `initial_payment × inflation_payment >> 16` (economy.cpp:798)
- Tests: 144 passing (7 new: share computation exact (250/750‰), destination distribution exact, symmetric averaging, multi-hop flows, live-play link recording integration, shared groups, snapshot refresh)

**Gate checklist**
- [x] Cargodist distributes per demand mode (asymmetric + symmetric fixtures)
- [x] Links form from actual deliveries in play
- [x] Deterministic (synchronous monthly recalc)
- [x] 144 tests green

**Deferred (documented)**: exact MCF cost tuning (simplified capacity-proportional allocation preserves feasible-flow semantics), timetables + auto-separation, conditional orders, autoreplace/renew, per-destination cargo packets at stations (flows plan destinations; station-side packet tracking with P13 save model), graphs windows (P12 UI).

### P10 — Ships & aircraft (2026-07-20)

### P10 — Ships & aircraft (2026-07-20)

- `src/sim/data/water_air_engines.ts`: ship roster (7 temperate SVI rows exact) + aircraft roster (7 representative AVI rows exact) with buy-cost formulas (65000/700000 bases)
- `src/sim/watervehicles.ts`: docks on water tiles + 4×3 airports (station types Dock=5/Airport=1/Buoy=6 per station_map enum), ship BFS routing over water incl. buoy waypoints, ship movement (advance units), aircraft state machine (AtStop→TakingOff→Cruising→Landing→AtStop) with **single-runway mutual exclusion** per airport, both modes sharing station cargo hooks (load/unload/pay)
- Commands: build_dock / build_airport / buy_ship / buy_aircraft / set_ship_stops / set_aircraft_stops; ships+aircraft hashed
- Tests: 138 passing (5 new: ship dock-to-dock profitable loop with exact buy-cost fixture (30468), airport build cost fixture, plane passenger loop profitable, runway-exclusion invariant over 30k ticks with both planes completing, replay determinism + pinned hash)

**Gate checklist**
- [x] Ships route + profit over water; aircraft fly + profit between airports
- [x] Runway congestion: two planes at one airport never co-occupy runway, no permanent lock (invariant-checked every tick)
- [x] Mixed-mode economy: rail+road+water+air all share the cargo/payment pipeline
- [x] 138 tests green

**Deferred (documented)**: full per-airport-type state machine tables (airport.cpp FSM data — simplified 4-phase machine with exclusion preserved; full FSM when airport variety lands P12+), canals/locks/aqueducts (water build commands), heliports/helicopters, plane crashes, full 41-row aircraft + 11-row ship rosters incl. toyland (pattern established), water region pathfinding optimization.

### P9 — Industries & economy (2026-07-20)

### P9 — Industries & economy (2026-07-20)

- `src/sim/data/industries.ts`: temperate industry set (coal/power/sawmill/forest/refinery/factory/steel/farm/oil wells/iron mine/bank) with exact cost multipliers, worldgen weights, production rates, chains (accepts/produces) from build_industry.h
- `src/sim/industry.ts`: production every INDUSTRY_PRODUCE_TICKS(256) into best-rated station covering the footprint, monthly production random walk (clamped 4..255) with extractive closure chance, industry tile encoding + footprint build/close, deterministic worldgen placement by climate weights
- Calendar: day/month/year from tick counter (74 ticks/day, 30-day months documented approximation), monthly events
- **Exact AddInflation port** (economy.cpp:725-736): `infl += infl×amount×54>>16` monthly, fixture-tested to the unit; inflation feeds Prices.recompute → all costs rise over game years (tested)
- Industry rendering; worldgen places industries at boot
- Tests: 133 passing (8 new: inflation exact-value fixtures, calendar cadence, footprint build, production→station, monthly rate clamps, deterministic gen, price growth over years, chain cargo validity)

**Gate checklist**
- [x] Industry lifecycle: produce → station → (existing train/RV loops deliver) — chains defined
- [x] Inflation exact per upstream formula; prices rise over years
- [x] Deterministic placement + monthly updates
- [x] 133 tests green

**Deferred (documented)**: full 38-industry set incl. arctic/tropic/toyland rows (temperate 11 shipped; extraction pattern established), processing-industry input consumption + output scaling (needs P11 cargo delivery tracking to industries), funding/prospecting commands, subsidies (P11 with cargo flows), company value + performance rating (P12 with full window data), town authority actions (rating infra exists).

### P8 — Towns (2026-07-20)

### P8 — Towns (2026-07-20)

- `src/sim/data/houses.ts`: **all 110 default house specs** mechanically extracted from town_land.h (population/removal/rating/mail/acceptance/size/climate-zones/town-zones exact)
- `src/sim/data/townnames.ts`: English (Original) name generator exact port (SeedChance/Bias bit arithmetic, verbatim syllable tables, ReplaceEnglishWords)
- `src/sim/town.ts`: Town entity, verbatim UpdateTownRadius zone table (23 rows + mass formula), exact growth-rate values (_grow_count_values + TownTicksToGameTicks, TOWN_GROWTH_TICKS=70), TownTickHandler port, road-walk growth with house placement by zone/year/climate, house tile encoding, house tile-loop cargo generation (population/mail RNG draws → best-rated station in catchment), generateTowns worldgen
- House rendering (small/tall by population); towns founded at app boot with names
- Tests: 125 passing (10 new: name determinism + profanity replacements + variety, house spec count + reference row, town founding, growth over time, house→station cargo, deterministic multi-town gen, house tile encoding)

**Gate checklist**
- [x] Towns generate with plausible names, roads, houses (verified in browser: "Pladhattan", "Donningwell")
- [x] Houses produce passengers/mail into station catchments
- [x] Deterministic generation + growth (hash-identical runs)
- [x] Growth soak: towns add houses over 40k ticks

**Deferred (documented)**: 100-year growth envelope calibration (needs calendar model — P9 economy pass), multi-tile houses (1x2/2x1/2x2 specs present, placement 1x1-only), town authority actions incl. bribe (P9), noise model (P10 airports), arctic/tropic/toyland house activation (with climate passes), 4 town layouts (original random-walk only), house construction stages/replacement.

### P7 — Roads & road vehicles (2026-07-20)

### P7 — Roads & road vehicles (2026-07-20)

- `src/sim/road.ts`: RoadBits model (road_type.h:56-68), exact tile encodings (MakeRoadNormal/MakeRoadDepot, road_map.h:620-693), build/remove with per-piece RoadBuildCost (price(95)×8>>3), road depots (500→375), bay stops on MP_STATION (Truck=3/Bus=4 in m6), slope rules for inclined X/Y roads
- `src/sim/data/road_engines.ts`: temperate/arctic/tropic RV roster (buses + 11 cargo truck families ×3 generations) with exact ROV+MR properties; buy cost via PR_BUILD_VEHICLE_ROAD(14000)
- Road vehicles: depot buy, BFS routing over road network + bay stops, RV movement (half-speed advance units, 256-accel original model), 40-tick load/unload cycles sharing station cargo hooks with trains, stop loops
- Commands: build_road / remove_road / build_road_depot / build_bay_stop / buy_rv / set_rv_stops; RV state hashed
- `src/render/road.ts`: instanced road pieces per RoadBits, depots, stops, moving RVs
- Tests: 115 passing (5 new: piece-cost fixture, incremental bits + revert, depot cost, bus profit loop end-to-end with money strictly increasing, road network replay determinism + pinned hash)

**Gate checklist**
- [x] City bus network functions: bus loops two stops, hauls passengers, earns money
- [x] Costs exact (piece/depot/stop fixtures)
- [x] Replay-deterministic + pinned snapshot

**Deferred (documented)**: trams (road_type infra ready; tram bits m3 unused until P8+), drive-through stops, overtaking, articulated RVs, one-way roads, level crossings (encoding specced; needs rail-road tile interaction pass), curve-following RV movement (tile-center model in P7; smooth pieces with P12 polish).

### P6 — Stations, cargo, money (2026-07-20)

### P6 — Stations, cargo, money (2026-07-20)

- `src/sim/data/cargo.ts`: temperate cargo specs (weights/payments/transit periods exact from cargo_const.h) + **exact GetTransportedGoodsIncome port** (economy.cpp:965-1025) — 4-branch time factor incl. asymptotic decay, BigMulS semantics; oracle fixtures with hand-computed values (2877 for the coal reference case)
- `src/sim/station.ts`: rail stations (MakeRailStation encoding exact), multi-tile platforms with axis, CA_TRAIN=4 catchment, exact **UpdateStationRating port** (station_cmd.cpp:3969-4110 — speed/waittime/waiting-amount components, ±2 rating steps, low-rating cargo truncation with upstream RNG draws, waiting cap), 185-tick cadence
- Train loading: goto_station orders, unload+pay per 40-tick cycle (transit periods from 185-tick aging), load matching wagon cargo types to capacity, depart + re-path on order completion
- Pathfinder extended: station platform tiles traversable along their axis
- Finances: money=loan=INITIAL_LOAN(100000), max 300000, LOAN_INTERVAL 10000, increase/repay commands
- Cargo generation stub: per-day generators attachable to stations (replaced by houses P8/industries P9 — documented)
- Commands: build_station / set_orders / increase_loan / repay_loan
- Station platform rendering
- Tests: 110 passing (10 new: payment oracle fixtures across all 4 formula branches + monotonicity, station build cost, **first profit loop end-to-end** (coal A→B, money increases), profit-loop replay determinism + pinned hash, rating decay behavior, loan limits)

**Gate checklist**
- [x] Payment matches upstream formula exactly (oracle fixtures incl. hand-computed values)
- [x] Ratings behave per spec (decay without service; components exact)
- [x] **First profit loop closes**: train hauls coal, delivers, money grows
- [x] Replay-deterministic with pinned snapshot

**Deferred (documented)**: full-load/transfer/non-stop order flags (P11 with conditional orders), inflation on payments (P9 economy), catchment-based generation from houses (P8), per-load_amount pacing (batch-per-cycle approximation documented in spec).

### P5 — Signals (2026-07-20)

### P5 — Signals (2026-07-20)

- `src/sim/signals.ts`: exact tile encoding (m2 type/variant groups, m3 present bits, m4 state bits per rail_map.h:292-400), verbatim signal_data.h bit tables, all 6 signal types, build/remove commands (PR_BUILD_SIGNALS 65 / PR_CLEAR_SIGNALS 10), exact reservation encoding (m2 Track+1 + bit 11 pair flag, rail_map.h:194-232), TryReserveTrack crossing rejection
- Block signal evaluation: segment flood-fill (signals/depots/ends as boundaries), occupancy from live train positions, green/red state updates on dirty flag
- PBS: trains reserve path segments through PBS signals atomically; release behind tail and on arrival; failed reservation → brake and retry
- Train integration: mayAdvance gate at piece boundaries — block signals obeyed by state, PBS by reservation ownership; brake-to-stop before red
- Signal rendering: green/red emissive posts beside signalled pieces
- Tests: 100 passing (7 new: encoding round-trips incl. parallel-pair reservation, crossing-reservation refusal, two-train follow scenario with observed signal hold, PBS reservation lifecycle with post-arrival cleanup, block state red↔green transitions)

**Gate checklist**
- [x] Signals hold following trains (observed held-at-red in test corpus)
- [x] No false deadlocks: both trains complete their runs after holds
- [x] PBS reservations grant/release correctly; no leaks after arrival
- [x] Full suite green

**Deferred (documented)**: presignal ENTRY/EXIT/COMBO inter-block logic (types + encoding present; entry-red-iff-all-exits-red logic with P6 station approach patterns where presignals matter), signal GUI/drag/convert (P12 UI), crash-on-violation (needs same-tile collision model — P6 with station stopping), YAPF red-signal penalties (P6 with station routing).

### P4 — Trains (2026-07-20)

### P4 — Trains (2026-07-20)

- `src/sim/data/rail_engines.ts`: all 116 default rail vehicles ported exactly (engines.h RVI+MT/MM/MW merged rows — cost/speed/power/weight/running cost/capacity/railtype/class/intro/life/cargo/climates), buy-cost formula (GetPrice >>8 pipeline) with oracle fixtures
- `src/sim/train_physics.ts`: exact realistic acceleration port (ground_vehicle.cpp:100-183 — axle/rolling/air/slope resistances, force curves, maglev branch), consist caches (PowerChanged/CargoChanged), original accel model, DoUpdateSpeed with subspeed accumulator, curve speed limit (train_cmd.cpp:307-370 incl. S-curve exemption + adjacency cap)
- `src/sim/trackdir.ts`: Trackdir model + verbatim track_data.h tables (exitdir maps, reaches-trackdirs, uphill trackdirs per slope)
- `src/sim/pathfind.ts`: A* over (tile,trackdir) with YAPF base costs (100/71), optional 90°-ban, depot destinations
- `src/sim/train.ts`: TrainManager — buy/sell in depot (MultiHead two-part spawning), consists, movement along piece paths with exact advance-unit arithmetic (192×16 axial / 256×8 corner), depot exit/arrive, reversing, orders v0 (goto-depot), path validation
- Commands: buy_vehicle / sell_train / start_train; train state in sim hash
- `src/render/trains.ts`: instanced engines/wagons positioned on track pieces, live per-frame update
- Demo: key 5 builds a two-depot line + running train (verified in browser: train advances, 80 km/h-ish readout)
- Tests: 93 passing (26 new: cache/accel/brake/slope/maglev oracle fixtures incl. hand-computed exact accel values, DoUpdateSpeed semantics, curve-limit fixtures, buy-cost oracles, depot-to-depot drive, corner routing, no-path handling, straight-path YAPF cost)

**Gate checklist**
- [x] 100-train soak (10 lines × 10 trains, 2 game years): all arrived, zero stuck, replay-deterministic (hash-identical 2 runs) — `test/perf/train-soak.ts`
- [x] Accel fixtures match spec formulas exactly (hand-derived oracle values)
- [x] Both acceleration models implemented + tested
- [x] Browser QA: train drives, renders, speed readout live

**Deferred (documented)**: breakdowns/servicing + reliability aging (needs P6 date/economy model — flag exists), full station orders (P6), signals (P5), YAPF signal/reserve costs (P5), crash-on-collision beyond stop (P5 with signals), curve-limit railtype advantage active (uses rail default 0 until railtype prop wired in P5).

### P3 — Rail construction (2026-07-20)

### P3 — Rail construction (2026-07-20)

- `src/sim/rail.ts`: Track/TrackBits model, exact foundation tables (`_valid_tracks_without_foundation` + leveled variants, rail_cmd.cpp:258-300), GetRailFoundation incl. steep/halftile/inclined, CheckRailSlope with foundation-delta costs, CmdBuildSingleRail / CmdRemoveSingleRail / CmdBuildTrainDepot ports, 4 railtypes with exact cost multipliers (8/12/16/24 >>3), compatibility + conversion cost formulas
- `src/sim/tunnelbridge.ts`: CmdBuildTunnel (superlinear length cost, complement-slope excavation, exact dig loop), CmdBuildBridge (12-type spec table from bridge_land.h, CalcBridgeLenCostFactor, head slope checks, clearance/height validation, bridge-above marker bits), tile encodings exact
- Commands: build_rail / remove_rail / build_rail_depot / build_tunnel / build_bridge
- `src/render/rail.ts`: instanced track pieces per railtype (correct edge-midpoint geometry per upstream orientation), depots, portals, bridge decks (G0)
- Interactive: 1=rail X, 2=rail Y, 3=depot, 4=remove (verified in browser: tracks+depot render, money deducted, trees cleared under rail)
- Tests: 67 passing (20 new: cost oracles incl. RailBuildCost/ClearCost/ConvertCost, foundation table fixtures, TracksOverlap semantics, build/remove/depot round-trips, CalcBridgeLenCostFactor sequence, bridge-over-valley + tunnel-through-ridge integration)

**Deferred (documented)**: level crossings (P7 roads), signal interaction (P5), drag-build UI + ghost preview (P12 UI parity; single-tile interactive tools now), catenary visuals (G1), company terraform/clear limits (P6), 90°-turn setting (P4 YAPF).

**Gate checklist**
- [x] Rail/depot/tunnel/bridge buildable with exact upstream cost formulas (oracle fixtures)
- [x] Foundation rules exact (table fixtures vs rail_cmd.cpp)
- [x] Browser QA: build works interactively, renders, charges money

### P2 — Landscape tools (2026-07-20)

- `src/sim/prices.ts`: RecomputePrices port (economy.cpp:742-800) — default prices = trunc(base×0.75); oracle fixtures for all P2 prices
- `src/sim/terraform.ts`: CmdTerraformLand + CmdLevelLand port (terraform_cmd.cpp) — corner staging, neighbor cascade recursion (exact DiagDir order), per-corner PR_TERRAFORM cost, clear-cost integration, estimate/execute split
- `src/sim/clear.ts`: clear-ground encoding (m5 ground/density) + ClearTile_Clear cost fixtures (snow surcharge exact)
- `src/sim/trees.ts`: full trees port (tree_cmd.cpp) — MakeTree encoding, GetRandomTreeType per climate, worldgen (groups w/ star polygons + random + height clustering, TP_IMPROVED), CmdPlantTree, TileLoop growth/spread/death (choice via GB(Random(),0,3), exact)
- `src/sim/tileloop.ts`: RunTileLoop Galois LFSR port (landscape.cpp:798-836) — exact feedback table, 256-tick cadence, test proves every-tile-once-per-256-ticks
- Commands: terraform / level_land / plant_tree / clear_land registered; money deducted (single company pre-P6)
- Sim hash now covers full map arrays
- `src/render/trees.ts`: instanced low-poly trees (trunk+canopy), growth-scaled, per-day refresh
- Interactive tools: hover + T raise / G lower / B plant / X clear (verified in browser: terrain edit live)
- Tests: 47 passing (18 new)

**Deferred (documented)**: rocks worldgen (needs upstream mapgen sprite templates → P14 GRF loader; rocky ground type + costs already work), fields (farm-driven → P9), arctic snow/tropic desert ground transitions (→ P8 climate pass), rivers (upstream optional feature → P13 world-gen GUI pass).

**Gate checklist**
- [x] Terraform replay-deterministic (integrated 1000-tick test w/ commands, pinned snapshot)
- [x] Costs match upstream fixtures (price table + clear costs + cascade cost tests)
- [x] Raise/lower/level + clear + plant work interactively in browser

### P1 — World & terrain (2026-07-20)

### P1 — World & terrain (2026-07-20)

- `src/sim/map.ts`: exact upstream tile array (SoA typed arrays: type/height/m1–m8), TileXY math, TileType enum, GetTileSlopeGivenHeight port — spec docs/spec/01-map.md
- `src/sim/tgp.ts`: full TGP port — Perlin octave generation, amplitude tables + extrapolation, water level adjust (histogram), coast lines (perlin_coast_noise_2D, 64-bit long semantics), coast/slope smoothing, sine transform (all 4 climates), variety curve maps, water tile classification — spec docs/spec/02-tgp.md
- `src/render/terrain.ts`: chunked mesh (64² tiles/chunk), 4-verts-per-tile facets, saddle-correct diagonal split, height-banded G0 palette, per-chunk rebuild hook for P2 terraform
- `src/render/camera.ts`: orbit camera + iso lock (I key), wheel zoom, WASD/drag pan
- `src/render/picking.ts`: raycast tile picking + highlight outline
- App boots straight into a generated 256² world (`?size=`, `?seed=` params)
- Tests: 29 passing (16 new: slope fixtures, TGP determinism ×2-run, pinned map hashes ×3, slope legality sweep, height caps, water/land sanity, void borders)

**Gate checklist**
- [x] 1024² gen < 5 s → **97 ms** (4096²: 1.8 s)
- [x] Gen deterministic — same-seed hash equal across runs + pinned snapshots
- [x] Tile picking works (verified in browser: hover shows tile coords + height)
- [x] Pan/zoom/iso-toggle live; 60 fps target: GPU-limited in headless SwiftShader QA (22 fps software rasterizer); real-GPU verification deferred to user hardware
- [x] Typecheck / lint / tests green

### P0 — Foundation (2026-07-20)

### P0 — Foundation (2026-07-20)

- git repo on `main`, remote `chrisfungykk/openttd-web`
- Scaffold: Vite 7 + TypeScript 5.8 strict + vitest 3 + eslint 9 (flat config)
- Sim-boundary lint rules live and verified (no Math.random / Date.now / DOM / three in `src/sim`)
- `ref/openttd` pinned @ 15.3 (`14ec60f2`), `ref/openloco` @ v26.05 (`e0bbbb3e`) — see PROVENANCE.md
- `src/sim`: exact Randomizer port (+oracle fixtures vs independent BigInt reference), tick constants (74 ticks/day, 27 ms/tick), GameState + Simulation + fixed-order tick loop, CommandQueue skeleton, FNV-1a StateHasher
- `src/app`: Three.js canvas boots, fixed-timestep sim loop decoupled from render, live tick/hash readout
- Tests: 13 passing (5-seed RNG sequences, scaleToLimit/chance16I cross-checks, determinism replay ×2-run, pinned hash snapshot)
- Docs: CLAUDE.md, README, ROADMAP, TECH_SPEC, DESIGN_SPEC, PORTING_GUIDE, PROVENANCE, 3 ADRs, LICENSE (GPLv2)
- CI: typecheck / lint / test / build / determinism job

**Gate checklist**
- [x] `npm run dev` shows canvas
- [x] Typecheck, lint, tests, build all green locally
- [ ] CI green on GitHub (verify after push)
- [x] Docs complete

## Next

**P1 — World & terrain**: tile array (exact upstream bit layout from `docs/landscape_grid.html`), heights/slopes/water class, TGP terrain generator port, map sizes 64²–4096², chunked 3D terrain mesh, orbit/iso camera, tile picking. Gate: 1024² gen <5 s, 60 fps pan, gen hash stable across runs.

## RUN: v2 backlog next tier — X / Y / Z (active, started 2026-07-25)

Fed by the same v2 gap docs after RUN v0.40 struck both top tiers.
`docs/GAP_CODE.md` backlog **rows 4 → 5** (vehicle groups → autoreplace, the
chain that also unblocks `docs/GAP_SCREENS.md` row 18). Per-phase 5-gate +
commit + tag `v0.41.x`.

### X — Vehicle groups (2026-07-25, tag v0.41.0-pX)

GAP_CODE v2 backlog **row 4** delivered: the 8-command `group_cmd.cpp` cluster,
ported into a new spec + pure manager + per-vehicle field + commands.

- `docs/spec/37-vehicle-groups.md` (new) — full port spec with `file:line`
  citations: the sentinels (`group_type.h:15-22`), `Group`/`GroupStatistics`/
  `GroupFlag` (`group.h:24-90`), the whole of `group_cmd.cpp` (create `:348`,
  delete `:393`, alter `:449`, add-vehicle `:561`, add-shared `:626`,
  remove-all `:657`, set-livery `:687`, set-flag `:742`, plus the statistics
  machinery `:152-263`, the recursive queries `:819-889` and `GroupIsInGroup`
  `:909`), the `FreeUnitIDGenerator` group-number allocator
  (`vehicle.cpp:1829-1868`), `VEHICLE_PROFIT_MIN_AGE` (`vehicle_func.h:37`) and
  the `Colours`/`Livery` tables. §Single-company note records every
  `_current_company` guard that is trivially satisfied here, so a later
  multi-company phase knows where they belong.
- `src/sim/groups.ts` (new, pure + integer-only) — `FreeNumberGenerator` (the
  1-based lowest-free scan **with reuse after release**), `GroupStatistics` +
  `CountVehicle`/`CountEngine`/`UpdateNumEngineGroup`/`UpdateProfits`/
  `UpdateAutoreplace`, the four recursive queries, `GroupIsInGroup`, livery
  inheritance (`GetParentLivery` + `PropagateChildLivery`) and all eight
  command bodies, incl. the `:483` cycle guard and the `:369` "child inherits
  the parent's whole flag set" rule. Vehicles enter through a structural
  `GroupVehicle` view, so the manager imports no vehicle module.
- **GameState**: `groups` manager, `groupFleet()` (all four kinds; trains
  contribute each non-wagon part as an engine-countable unit) and `assignGroup`.
- Every vehicle class gained `groupId = DEFAULT_GROUP`.
- `src/sim/commands/groups.ts` (new) — 8 commands: `group_create`,
  `group_delete`, `group_alter`, `group_add_vehicle`, `group_add_shared`,
  `group_remove_all`, `group_set_flag`, `group_set_livery`. Command surface
  73 → **81**.
- **Save v6 → v7**: the group table (written only when a group exists) plus the
  per-vehicle management fields pV had left unpersisted (name, service interval
  + flags, refit cargo, reverse/turn counters) and `groupId`. Pre-v7 saves load
  on `??` defaults; the group load rebuilds `children` from parents and recounts
  every statistic (`UpdateAfterLoad`, `:112-145`).
- **Determinism**: the group table is skipped while empty and `groupId` is
  hashed only when it differs from `DEFAULT_GROUP`, so the pinned corpus is
  byte-identical — proven by a replay test where two sims diverge only after a
  `group_create` and re-converge once both issue one.

**Gate**: typecheck · lint · **884 tests** (+53 pX oracles) · determinism 3/3
byte-identical · build green.

### Y — Autoreplace / autorenew (2026-07-25, tag v0.41.1-pY)

GAP_CODE v2 backlog **row 5** delivered, on top of pX's groups — the renew list
is keyed by (from-engine, **group**), so it could not exist before them.

- `docs/spec/38-autoreplace.md` (new) — full port spec with `file:line`
  citations: the renew list (`autoreplace.cpp:26-150` — `GetEngineReplacement`,
  the `ALL_GROUP` fallback that `ReplaceProtection` opts out of, the
  `replace_when_old` resolution incl. the "same model ⇒ forced when-old" rule,
  head-insertion `Add`, exact-group `Remove`), `CheckAutoreplaceValidity`
  (`autoreplace_cmd.cpp:60-101`) + `EnginesHaveCargoInCommon` (`:46`),
  `GetNewCargoTypeForReplace` (`:231`), `GetNewEngineType` (`:281`),
  `BuildReplacementVehicle` (`:320`), `CmdAutoreplaceVehicle` (`:739`),
  `CmdSetAutoReplace` (`:827`), `NeedsAutorenewing` (`vehicle.cpp:156`),
  `IsEngineBuildable` (`engine.cpp:1246`) and the four company settings
  (`company_settings.ini:51-88`).
- `src/sim/autoreplace.ts` (new, pure + integer-only) — `RenewList` (all four
  list operations + `removeGroup` for the group-delete hook), the validity
  guards per vehicle type (rail compat + wagon-ness, tram flag, `AIR_CTOL`),
  `newCargoTypeForReplace`, `needsAutorenewing` (signed `engine_renew_months`,
  wagons excluded), `newEngineType` (explicit rule > when-old wait > autorenew).
- **TrainManager**: the P11d engine→engine map is **gone** — `setAutoreplace`
  now writes an `ALL_GROUP` rule, so there is one code path. Depot-visit
  autoreplace runs the real `GetNewEngineType` + validity check; new
  `autoreplaceVehicle` is `CmdAutoreplaceVehicle` (in-depot, not-crashed,
  NOTHING_TO_DO). `dateDays` (days since 1920-01-01) drives engine availability,
  set at construction and each new day.
- **GameState**: the renew list resolves through the real group tree
  (`isInGroup`/`hasFlag`), a group delete drops its rules, and the group
  statistics probe reads the rule list.
- `src/sim/commands/autoreplace.ts` (new) — `autoreplace_set` (omitted `to`
  removes, as the GUI does), `autoreplace_vehicle`, `autoreplace_settings`
  (clamped −12..12 / 0..2000000). Command surface 81 → **84**.
- **Save**: the renew list + settings ride v7, written only once a rule exists
  or `engine_renew` is on.
- **Determinism**: rules are hashed only when the list is non-empty and settings
  only when they differ from the (renew-off) defaults ⇒ the pinned corpus is
  byte-identical, proven by the same diverge/re-converge replay test.

**Gate**: typecheck · lint · **928 tests** (+44 pY oracles) · determinism 3/3
byte-identical · build green.

### Z — Autoreplace window + group-list pane (2026-07-25, tag v0.41.2-pZ)

GAP_SCREENS v2 backlog **row 18** — the last row blocked on a missing
subsystem, unblocked by pY (and its group pane by pX). Both are
presentation-layer or read-only-sim ⇒ determinism byte-identical by
construction.

- **Autoreplace window** (`WC_REPLACE_VEHICLE`, `autoreplace_widget.h:14-42`).
  `src/ui/autoreplace_pane.ts` (new, pure): the two matrices
  (`WID_RV_LEFT/RIGHT_MATRIX`) with the in-service counts and the `→ engine`
  arrow, three sort criteria with an id tie-break plus the ascending/descending
  toggle, `replaceInfoLine` = upstream's three `WID_RV_INFO_TAB` states
  (`autoreplace_gui.cpp:437-453`), `replaceButtons` = the START/STOP disabled
  rules **including the loop guard** (`:476-477` — the right-hand engine must
  not itself have a replacement), and `replacementCandidates`, which filters the
  right matrix through the sim's own `checkAutoreplaceValidity` so the window
  cannot offer a choice the command would refuse. Wired as a window with
  Start / When old / Stop / Sort / Asc-Desc / Group (the group cycle covers
  ALL → ungrouped → each real train group), posting `autoreplace_set`.
- **Group-list pane** (`WID_GL_*`, `group_widget.h:14-39`).
  `src/ui/group_list.ts` (new, pure): `groupLines` flattens the forest —
  the two pseudo-group entries first, then each root depth-first with children
  in ascending id, indent + fold + the recursive `GetGroupNumVehicle` count +
  a protection lock; a group whose parent is missing is treated as a root.
  `groupButtons` keeps delete/rename/livery/protection off the pseudo-groups.
  Wired with New / Delete / Rename / Protect / Start all / Stop all over the pX
  commands, re-click folding a selected group.
- Menubar gained **Groups** and **Autoreplace** entries (+ two icons); the
  menubar oracle's exhaustive hook list was extended with them.

**Gate**: typecheck · lint · **946 tests** (+18 pZ oracles) · determinism 3/3
byte-identical · build green.

**Both v2 backlogs' next tier is now struck**: GAP_CODE rows 2/4/5, GAP_SCREENS
rows 1–6/9/10/18. Densest remaining is GAP_CODE row 1 (cargodist/linkgraph),
then row 3 (aircraft-tick FTA) and row 6 (bankruptcy/buyout).

## Roadmap v4 — SOTA UI/UX + full-function (2026-07-30)

Grilled a full vision for the presentation layer: sim parity is deep but the UI/render
side lags (capped retro sprite mode, no window resize/close/dropdowns, dead livery
hook, keyboard tools bypass the FSM). Locked scope: dual visual tiers (retro OpenGFX
default + modern 3D, both polished), full UI parity + NewGRF UI + GS host, all
remaining sim residuals, SOTA planks (command palette, hotkeys, touch). Docs:
`docs/superpowers/specs/2026-07-30-sota-uiux-design.md` (vision), `docs/ROADMAP.md`
prepended with the v4 24-phase-card table (RUN V/U/S/P), `docs/DESIGN_SPEC.md`
rewritten for dual-tier, `docs/GAP_SCREENS.md`/`docs/GAP_CODE.md` cross-referenced to
the new phases (+ corrected a stale v2 claim: `WC_CONSOLE` was never actually built —
only the sim-side console *command executor* exists), `README.md` refreshed.

### V1a — Retro renderer core (tag v0.42.0-v1a)

Spec `docs/spec/39-retro-renderer.md`. Reworked `src/render/retro.ts` off the old
one-`THREE.Sprite`-per-entity pipeline (`MAX_SPRITES = 6000` cap, one draw call per
sprite id) onto a **texture-atlas + instanced-quad** pipeline with no per-mode count
cap:

- **`src/render/atlas.ts`** (new, pure): `packAtlas` — deterministic shelf/row
  bin-packing of decoded-sprite bitmaps into fixed `2048²` pages; `blitRgba` — copies
  a sprite into its packed rect, flipping rows so a plain (non-flipped) `DataTexture`
  reproduces the old per-sprite `flipY=true` orientation (a whole-texture flip
  can't be applied per-sub-rect, so the flip is baked in at blit time instead).
- **2CC company-colour remap** (`src/render/palette.ts`): `COLOUR_GRADIENT` (16
  `Colours` × 8 shades → destination `DOS_PALETTE` indices) + `PALETTE_CC_START/RANGE`
  (198, 8) + `remapPaletteIndex`, cited via `cavecrew-investigator` against
  `gfx_type.h:282-302` (enum), `palette.cpp:85-86,388-391` (CC range + gradient),
  `palette_func.h:72-83` (shade levels). `spriteToRgba` (`sprite.ts`) gained a
  `companyColour` param that resolves through it before the palette lookup. **Scope
  note**: this ships the remap mechanism (exact upstream indices, vitest-verified)
  as infrastructure for V1b/V1c's vehicle/depot sprites — the sim has no
  per-company `Colours` state yet (`CmdSetCompanyColour` unported, GAP_CODE row 6)
  and V1a's own coverage (trees/houses) isn't upstream-team-coloured either, so
  there's no live in-game multi-company differentiation to show this phase.
- **Billboard orientation**: `InstancedMesh` has no free screen-facing behavior
  (unlike the old `THREE.Sprite`s). `RetroRenderer.setCameraAzimuth(azimuth)`
  re-orients every instance to a Y-axis-only billboard (upright, facing the
  camera's current azimuth) — dirty-checked so it's a no-op in the common case
  (iso-locked default, pan, zoom) and only pays the O(instance) matrix-rewrite cost
  while actually rotating (drag or Q/E snap ease). Wired from `main.ts`'s render
  loop (`retro?.setCameraAzimuth(cam.azimuth)`).
- **Retro-tier-by-default** (decision #1): `src/ui/landing.ts` gained a
  `VisualTier = 'retro' | 'modern'` toggle (pre-selected retro) threaded through
  `StartConfig` → `startGame(sim, veil, visualTier)`; `retroOn` now starts from that
  choice instead of a hardcoded `false`, and the async asset-load `.then()` applies
  it (`retro.setEnabled(retroOn)`) instead of leaving the group invisible until the
  `R` hotkey is first pressed. The in-game `R` toggle and menubar affordance: a
  matching toolbar icon was scoped out this phase — the camera-group icons
  (⟲◇⟳) turned out to be wired through the newer `menubar_model` command-map
  system, not the `ToolbarHooks.onRotateCW`-style fields that look like the
  obvious hook (those are dead, superseded by pM's menubar redesign); adding a new
  command id there also means extending the menubar oracle's exhaustive hook-list
  test, folded into RUN U instead.
- Deleted `src/render/sprite_billboard.ts` (fully superseded — no remaining
  callers) and the old `MAX_SPRITES`/tree-stride thinning loop.
- Vitest: `remapPaletteIndex` (all 16×8 table entries + pass-through), `packAtlas`
  (shelf/page-overflow packing, determinism), `blitRgba` (pixel-exact + flip),
  `spriteToRgba` company-colour cases — 20 new tests.

**QA** (`gstack /browse` headless, after `node tools/fetch-assets.mjs` to pull the
real OpenGFX base set): landing shows retro pre-selected with a working toggle; a
256² world's full tree/house tile set renders as sprite billboards with no visible
thinning; rotating the camera (Q/E) keeps sprites upright; no console errors in the
retro-tier flow across many repeated trials. **One finding, isolated but not fully
root-caused**: selecting the *modern* tier at landing (a non-default path, unrelated
to this phase's own renderer code — confirmed by reverting `retro.ts`/`atlas.ts` to
`HEAD` and the warning still reproduced) reliably logs 5×
`THREE.AttributeNode: Vertex attribute "uv" not found on geometry.` on world start;
extensive bisection (reverting each touched file individually, full dev-server +
browser restarts to rule out HMR state) narrowed it to something in `landing.ts`'s
DOM alone reproducing it even when the receiving `main.ts` provably never reads the
resulting config value — the leading theory is a headless-CDP click-coordinate/timing
artifact (the two tier buttons sit at different screen positions before the canvas
replaces the landing DOM) rather than a real logic defect, since it never occurs in
the default retro path and rendering is otherwise unaffected. Left as a flagged
follow-up rather than blocking the gate: non-fatal, doesn't touch determinism, and
the actual V1a deliverable (retro tier) is clean across 10+ trials.

**Gate**: typecheck · lint · **958 tests** (+20 V1a) · determinism 3/3
byte-identical (render-only phase) · build green.

### V1b — Retro coverage: infrastructure (tag v0.43.0-v1b)

Spec `docs/spec/40-retro-infra.md`. Extends the V1a atlas/instanced-quad pipeline
to ground infrastructure: rail track (all `TrackBits` cases + slopes + junction
underlays), rail/road depots, roads, rail stations, tunnel portals, bridge ramps
and middle decks.

- **`src/render/retro_infra.ts`** (new, pure): every upstream selection table,
  transcribed with `file:line` cites via `cavecrew-investigator` — flat-ground
  `TrackBits` switch and `_track_sloped_sprites` (`rail_cmd.cpp:179-184,2291-2318`),
  `GetJunctionGroundSpriteOffset` + the `TRACK_BIT_3WAY_*` masks
  (`rail_cmd.cpp:2224-2234`, `track_type.h:46-49`), `_depot_gfx_table`
  (`track_land.h:31-36`), `GetRoadSpriteOffset`'s 16-entry flat table + sloped
  offsets (`road_cmd.cpp:1323-1342`), `_road_depot` (`road_land.h:12-35`),
  `_station_display_datas_rail` gfx 0-3 (`station_land.h:683-692`), tunnel portal
  arithmetic (`tunnelbridge_cmd.cpp:1339-1356`), and the wooden/generic bridge
  head + middle spans (`bridge_land.h:336-378`, ids `sprites.h:696-724,882-967`).
- **Two orientation classes, one atlas**: each piece is tagged `ground` (flat tile
  quad) or `billboard` (upright, camera-facing). `retro.ts` now keys its meshes by
  `page × kind`; only billboards re-orient in `setCameraAzimuth`.
- **Ground-quad un-projection** (spec 40 §7.1): an OpenGFX ground sprite is the
  *iso projection* of a tile — a diamond inscribed in a 64×31 bitmap with
  transparent corners. An axis-aligned 1×1 quad therefore paints only that diamond
  and leaves the tile corners bare (caught in `/browse` QA: straight roads rendered
  as disconnected diagonal bars). Fixed by un-projecting: a √2-sided quad rotated
  flat then 45° about Y, which lands the diamond's corners on the tile's corners
  and undoes the 2:1 squash.
- **`RetroRenderer.rebuild()`** (spec 40 §7.2): V1a built its atlas once, lazily —
  fine for trees/houses, wrong for infrastructure the player builds mid-session.
  Wired into `main.ts` at the same two dirty signals the 3D tier uses
  (`pendingRebuilds`, town `buildVersion`).
- **Real prerequisite bug fixed — chunked sprite framing** (spec 40 §7.3):
  container-v2 sprites with type bit `0x08` store their decompressed size as a
  `u32` in the file after the offsets, with the compressed stream starting 4 bytes
  later (`spriteloader/grf.cpp:338-340`). `grf_assets.ts` instead used
  `size - 10` and the wrong start offset, so **every chunked sprite failed to
  decode**. OpenGFX stores all ground infrastructure art chunked — V1a's tier had
  silently been rendering plain sprites only, and V1b's whole layer came back empty
  until this was corrected.
- 3D-tier `railRenderer`/`roadRenderer` groups now hide in retro tier alongside
  trees/houses. Added `cam` + `grfAssets` to the existing `window` QA-handle set
  (`sim`/`renderer`/`retro`/`pix`/`tools`) so a headless `/browse` session can
  frame a specific tile and probe sprite ids.
- Vitest: 22 `retro_infra` oracles (every `TrackBits` case, both slope paths, all
  four junction corners, snow offsets, all 4 depot dirs × 2 kinds, the 16-entry
  road table, station axes, tunnel dir arithmetic, bridge ramp/middle spans incl.
  the SW/SE/NE/NW ramp remap), 3 `grf_chunked` framing tests, 3 `models_uv` tests
  (below) — 28 new.

**Also fixed, from the V1a gate review**: the `THREE.AttributeNode: Vertex
attribute "uv" not found on geometry.` warning flagged as "probably a headless
click-timing artifact" was a **real defect** — `models.ts::paint` called
`deleteAttribute('uv')` "to keep merge attribute sets identical", but every
three.js primitive it builds from already supplies one, so the delete was
unnecessary *and* it left every merged model uv-less. `houses.ts` samples `uv`
through its G6b `emissiveMap`, hence one warning per house pool (5 pools = the 5
warnings observed). It appeared on the modern-tier path only because that's the
tier that builds the 3D house renderer's scene. Dropping the delete fixes it;
`test/render/models_uv.test.ts` guards it.

**V1a review verdict**: the 2CC `COLOUR_GRADIENT` table was re-derived
independently from `ref/openttd/docs/company_colour_indexes.html` — all 16 colours
× 8 shades match exactly. Atlas packing, blit flip, and billboard orientation
verified in-browser.

**QA** (`gstack /browse` headless, real OpenGFX base set): retro pre-selected at
landing; roads render as connected sprite tiles; player-built rail renders as
OpenGFX track art with a correctly-oriented depot; sprites stay upright through
Q/E rotation; zero console errors and **no `uv` warnings on either tier**.

**Gate**: typecheck · lint · **986 tests** (+28) · determinism 3/3 byte-identical
(render-only phase) · build green.

**Deferred within V1b** (documented, not silent): railtype-specific track bases
(monorail/maglev use the default rail base), junction single-track overlays, roofed
station variants gfx 4-7 (need per-tile layout state the sim doesn't model), bridge
middle pillars (need per-tile height above terrain), the 11 non-wooden/non-concrete
bridge sprite tables, and snow/desert coupling (waits on V4's terrain climate pass).
A malformed-`.grf` bounds check on the chunked `decompSize` field is noted for P1,
where users load arbitrary files.

### V1c — Retro coverage: vehicles, industries, water (tag v0.44.0-v1c)

Spec `docs/spec/41-retro-vehicles.md`. Completes RUN V's retro tier: all four
vehicle types with 8-direction sprites, industry tiles, and water/coast.

- **`src/render/retro_vehicles.ts`** (new, pure): every upstream table, extracted
  programmatically from `ref/openttd` rather than hand-typed —
  `_engine_sprite_base/_and/_add` + `_wagon_full_adder` (74 each,
  `table/train_sprites.h:12-63`), `_roadveh_images`/`_roadveh_full_adder` (63,
  `roadveh_cmd.cpp:45-65`), `_ship_sprites` (4, `ship_cmd.cpp:67`),
  `_aircraft_sprite` (26, `aircraft_cmd.cpp:89-97`), the four `image_index`
  rosters (116 rail / 88 road / 11 ship / 41 aircraft, `table/engines.h`), and
  `SPR_ROTOR_STOPPED` (3901). Selectors implement each type's upstream formula:
  trains `((dir + add) & and) + base` (`train_cmd.cpp:482-486`), the other three
  `base + dir` raw. `directionOf` inverts `_tileoffs_by_dir` (`map.cpp:149-158`).
- **`src/render/retro_industry.ts`** (new, pure): the 175 original
  `(ground, building)` rows of `_industry_draw_tile_data`
  (`table/industry_land.h:52-226`) plus layout-0 `[dx, dy, gfx]` triples for 27
  industries (`table/build_industry.h`). Our sim stores only an industry id per
  tile, so the gfx id is derived from the tile's offset within its footprint.
- **`src/render/retro_water.ts`** (new, pure): `SPR_FLAT_WATER_TILE`,
  `tileh_to_shoresprite` (`water_cmd.cpp:927-930`), and the shore resolution.
  `SPR_SHORE_BASE` (5936) ships **no art** — it's filled at load time by
  duplicating base-set sprites (`newgrf.cpp:1434-1457`), so V1c applies that
  mapping directly and needs only the base GRF, not `ogfxe_extra.grf`.
- **Dynamic vehicle layer**: vehicles move every frame, so a rebuild is far too
  coarse. `vehicleSpriteIds()` enumerates the closed set (all types × 8 dirs ×
  loaded variants + rotor frames, ~500 sprites) and packs it into the atlas at
  build time; `updateVehicles` then only rewrites matrices + UV rects into one
  `DynamicDrawUsage` mesh per page. The four 3D vehicle renderers grew an optional
  `sink` param so the retro tier reuses **their** position math instead of
  duplicating piece interpolation, cruise lerp and lock transit.
- 3D-tier train/ship/aircraft/industry/water groups now hide in retro tier.

**Two real bugs found and fixed by this phase's QA** (both silently wrong before):

1. **Sprite id space was off by one.** Data-section id `0` terminates the section,
   so OpenGFX's first real sprite is id 1 where upstream's `SpriteID` numbers that
   same sprite 0 — every id is `SpriteID + 1`. Verified against three independent
   anchors (`SPR_FLAT_BARE_LAND` 3924, `SPR_FLAT_GRASS_TILE` 3981,
   `SPR_FLAT_WATER_TILE` 4061 each land on their expected art only at id+1). Fixed
   once in `grf_assets.ts` (`SPRITE_ID_OFFSET`), applied by both `getSprite` and
   `isIndexed`. V1a's tree/house ids were found empirically *in data-id space*, so
   they were shifted down to keep one id space across the renderer. Without this,
   every V1b/V1c table would have selected its neighbour's sprite.
2. **The animated palette range was all zeros.** `PALETTE_ANIM_START = 227`
   (`gfx_type.h:341`) through 254 ships as zeros in `_palettes` and is filled every
   frame from `_extra_palette_values` (`table/palettes.h:113-142`) by
   `DoPaletteAnimations` (`palette.cpp:268-345`). Those indices are exactly what
   water paints, so retro water/coast rendered as opaque **black diamonds**.
   `palette.ts` now fills the range with each cycle's phase-0 colours (fizzy 5,
   refinery 7, radio-tower 2, lighthouse 4, dark water 5, glitter 5 = 28).
   Animating them over time is a V3 item.

- Vitest: 27 `retro_vehicles` oracles (table shapes vs upstream row counts, the
  Kirby Paul Tank's 8-sprite span, and-mask mirroring, the add=4 multihead rear
  halves — including the finding that **no roster row ever names one**, wagon full
  adder, ship/aircraft/rotor bases, `directionOf` all 8 dirs, the enumerated
  vehicle sprite set, industry rows + layout resolution + ground-only tiles, the
  whole shore table and both resolution blocks) plus 2 new `grf_chunked` tests for
  the id offset — 29 new.

**QA** (`gstack /browse` headless, real OpenGFX): water renders as real animated-
palette water with correct coast fringes at every slope; industry buildings render
as sprites; rail + depot + trees still correct after the id shift; zero console
errors or warnings.

**Gate**: typecheck · lint · **1015 tests** (+32) · determinism 3/3 byte-identical
(render-only phase) · build green.

**RUN V phase 1 (V1a-V1c) complete** — the retro tier now covers terrain, trees,
houses, rail/road/stations/depots/tunnels/bridges, industries, water/coast and all
four vehicle types. Next: V2 (in-world labels).

**Deferred within V1c** (documented): palette animation over time (V3), helicopter
rotor billboards (the sprite table is ported and tested; the sim has no rotor state
yet), railtype-specific vehicle sprite bases for monorail/maglev, industry layouts
1+ (only layout 0 is transcribed — worldgen currently places layout 0 shapes), and
the `full`/loaded sprite variants are wired in the selectors but not yet driven by
cargo state.

### V1d — Retro ground layer + original-house table (tag v0.45.0-v1d)

Spec `docs/spec/42-retro-ground.md`. Driven by the goal-run screen review against the official openttd.org gallery
(`ref/screen_reference/`, new INDEX.md + 16 crawled full-size shots): the V1c
close-up showed Clear/Trees tiles rendering as the 3D tier's flat-shaded
polygons (near-black at some sun angles) under the sprites, and houses using
the 8-entry empirical G5 sprite set.

- **`src/render/retro_ground.ts`** (new, pure): `_slope_to_sprite_offset[32]`
  (`landscape.cpp:84-87`), clear-land family (grass by density / rough via
  `TileHash` pick / rocks / fields / snow-desert — `clear_cmd.cpp:53-163`,
  `table/clear_land.h:12-78`), tree-tile ground dispatch (`tree_cmd.cpp`
  `DrawTile_Trees`; shore delegates to retro_water), `TileHash`/`TileHash2Bit`
  (`tile_map.h:324-345`), and `houseDraw` over the full 1760-row
  `_town_draw_tile_data` (`town_land.h`, indexed `house_id<<4 | hash2bit<<2 |
  stage`, `town_cmd.cpp:281`; always completed stage — the sim has no
  construction-stage tile state).
- **`src/render/data/town_land.ts`** (new, generated): all 1760 rows extracted
  programmatically by `tools/extract-town-land.mjs` (parses `town_land.h`,
  resolves `SPR_*` against `sprites.h`; `PALETTE_TO_STRUCT_*` kept as a class
  byte for V3's livery pass).
- **retro.ts**: Clear tiles emit a ground sprite; Trees tiles get real ground
  under the billboard; house tiles emit their table row (ground + building
  billboard, 0-building rows ground-only; NewGRF ids ≥110 fall back to the G5
  set).
- **Slope-following ground quads**: V1b ground quads lay flat at `minH`, so on
  any sloped tile the 3D terrain rose through them as black wedges (QA
  screenshot). Ground instances now carry `instanceDh` (N,W,E,S corner deltas)
  and the material's `positionNode` bilinearly displaces the 2×2-segment quad —
  edge midpoints land exactly on the tile corners, centre takes the higher
  diagonal so saddles can't poke through. Applies to all V1b/V1c ground pieces
  too (rail/road/coast on slopes).
- Vitest: 12 `retro_ground` oracles (slope-offset table incl. all four steep
  remaps, grass density arithmetic, rough flat-vs-sloped, rocks/fields/snow
  dispatch, farmland zero-fill tail, TileHash formula vs a reference impl,
  1760-row shape, house-0 stage rows vs `town_land.h:28-31`, completed-stage +
  hash-variant lookup, NewGRF null, no zero grounds).

**QA** (`/browse` headless, real OpenGFX): map-wide view is now grass-green with
proper shore fringes (was black-on-dark); town close-up shows real OpenGFX house
art (brick/roof pixel detail) on real grass with roads; slopes hug the terrain
with no black wedges through 2 world regenerations. Console clean.

**Gate**: typecheck · lint · **1027 tests** (+12) · determinism 3/3 byte-identical
(render-only phase) · build green.

**Deferred within V1d** (documented): foundations (upstream `DrawFoundation` —
houses on slopes float over the levelled corner rather than showing a foundation
wall), farmland field-type state (all fields render type 0), the
`PALETTE_TO_STRUCT_*` building recolours (V3 livery), hiding the 3D terrain mesh
entirely in retro tier (needs halftile/foundation coverage first), and
construction-stage house art (needs sim construction state).

### V2 — In-world labels (tag v0.46.0-v2)

Spec `docs/spec/43-labels.md`. Both tiers: town/station/waypoint/buoy/sign name
plates + floating build-cost text, as HTML overlay labels (Roadmap v4 V2 card —
upstream `viewport.cpp` sign behaviour as reference, no blitter text).

- **`src/render/labels.ts`** (new, pure): `projectToScreen` — allocation-free
  world→clip→CSS-px transform (verified in vitest against
  `THREE.Vector3.project`), `visible=false` behind camera (`w<=0`) or past an
  80px off-screen margin; `collectLabels` walks sim state and emits keyed
  entries anchored per upstream: town `xy` tile ("name (pop)"), station
  `signTile` (north-most platform), waypoint/buoy tile, sign tile.
- **`src/ui/labels_overlay.ts`** (new): one absolutely-positioned DOM layer
  (z 15 — above canvas, below pix windows); labels are a **keyed div pool**
  (create on first sight, remove on entity death, steady frame = transform
  writes only); per-kind styling (town pill / station cyan / waypoint green /
  sign italic); click-to-locate → `cam.centerOn`; zoom gate hides the layer
  past camera distance 120 (far-LOD declutter). `spawnFloat` = rising
  cost/income text (red/green, translateY+fade 2s, transitionend cleanup +
  hidden-tab timeout fallback) — upstream TextEffect MODE_RISING behaviour.
- **Wiring** (`main.ts`): `labels.update(cam.camera, cam.distance)` each frame
  after `pixMgr.draw()`; `ToolHost` gained optional `onCommitCost(cost, anchor)`
  (fired from `tool.ts` commit when cost ≠ 0) → `spawnFloat` "−£cost" at the
  committed tile; **View ▸ Name labels** menu toggle (menubar model + hooks +
  the menubar exhaustiveness oracle updated — it correctly failed on the new id
  before the hook landed).
- **Also in this phase**: `groundSpriteIds()` (retro_ground) — the closed set of
  every ground/house sprite the V1d selectors can emit (all slope offsets ×
  densities × families + all 440 completed-stage house rows) is packed into the
  atlas at build time, mirroring V1c's `vehicleSpriteIds` pattern. Without it,
  tiles that changed *between* rebuilds (grass regrowth 0→3, towns building new
  house types) found no rect and rendered nothing — caught in QA as missing
  sprites for ids 3943/3962/1499.
- Vitest: 5 `labels` oracles (projection vs three.js for in-view point,
  behind-camera cull, off-screen margin, town label anchors/format from a
  generated world, sign add/remove round-trip) + 1 `retro_ground` closed-set
  oracle — 6 new.

**QA** (`/browse` headless): town pills with live populations track their tiles
through pan/zoom/Q-rotation; layer hides past the zoom gate and returns; closed
set confirmed in-atlas (3943/3962/1499 now `true`); console clean.

**Gate**: typecheck · lint · **1033 tests** (+6) · determinism 3/3 byte-identical
(presentation-only) · build green.

**Deferred within V2** (documented): station/waypoint labels show ids (sim has
no station naming yet — GAP_CODE row), income floats from vehicle deliveries
(needs a payment event surface; only build costs float now), error
click-to-locate (the error window has no tile context yet), label collision
fan-out at high density, and the sign list's click-to-locate already works via
the existing window.

### V3 — Effects + motion + livery (tag v0.47.0-v3)

Spec `docs/spec/44-effects.md`. The Roadmap v4 V3 card: the 12 upstream effect
types, vehicle motion polish, and the dead `InstancePool.setColorAt` livery
hook wired.

- **`src/render/effects.ts`** (new, pure): all 12 `EffectVehicleType`s
  (`effectvehicle_func.h:16-30`) as init/tick state machines matching
  `_effect_procs` (`effectvehicle.cpp:543-556`) — chimney loop, steam/diesel
  rise+frame cadences, spark, shared smoke (crash/aircraft/copper-mine),
  both explosions, breakdown smoke (exact 40-tick life), the bulldozer
  20-step patrol, and the bubble generator (float/burst/85-row absorb paths
  incl. the altitude/Chance16 burst rule). Sprite ids
  `table/sprites.h:1208-1289`; `effectSpriteIds()` closed set → atlas.
- **`src/render/data/effect_tables.ts`** (new, generated by
  `tools/extract-effects.mjs`): `_bulldozer_movement` (20), `_inc_by_dir`,
  all six `_bubble_movement` paths (5/5/5/5/5/85 rows) — ME(i) terminators
  upstream-encoded as `[i,4,0,0]`.
- **`src/render/effects_layer.ts`** (new): live pool ticked at 30 Hz from
  wall-clock with its own LCG (zero sim interaction). Spawns per
  `Vehicle::ShowVisualEffect` (vehicle.cpp:2840-2900, smoke_amount 1):
  steam/diesel/electric cadence+chance formulas from moving trains by
  `engClass`, breakdown smoke while `breakdownCtr == 1`, crash smoke while
  `crashCtr > 0`, and ONE persistent looping chimney effect per smoke industry
  (deduped — first QA build streamed spawns and hit the 512 cap in seconds).
  Billboards ride the retro dynamic meshes via new
  `RetroRenderer.pushEffect`; `window.effects` QA handle.
- **Ground-quad slope fix** (QA find): V1d passed the tile's slope into the
  ground-sprite selectors, but a sloped ground sprite is the iso projection of
  a sloped tile — its diamond doesn't align with our corner-displaced quad,
  leaving sky/dark gaps along every slope. Displaced ground quads now always
  use the flat (offset 0) art; the per-vertex displacement conveys the shape.
  Selector slope paths unchanged (oracles still cover offsets 1-18).
- **Livery** (`src/render/livery.ts`, new): company `Colours` → 2CC gradient
  shade 4 → DOS palette RGB (cached `THREE.Color`); wired into
  `InstancePool.setColorAt` for train engines, RVs, ships and aircraft —
  the hook flagged dead since G-series. `PLAYER_COMPANY_COLOUR = 0`
  (DARK_BLUE, upstream first-company default) until RUN S4 multi-company.
- **Ship bob/roll** (`watercraft.ts`): wall-clock sine bob ±0.02 wu + roll
  ±0.02 rad, per-ship phase.
- Vitest: 13 `effects` oracles (table shapes + first/last rows vs upstream,
  chimney init bit-slicing + wrap, steam 72-frame lifetime with rises,
  explosion frame counts (15×4+3 / 11×4+3), breakdown exact 39-tick death,
  bulldozer full patrol length = Σdurations×8 + net displacement, bubble
  generator→path transition + absorb-path completion, closed sprite set).

**QA** (`/browse` headless): explosion + bulldozer effects render as retro
billboards and animate/die; chimney industries hold a persistent smoke;
slope gaps gone across a regenerated world; console clean.

**Gate**: typecheck · lint · **1046 tests** (+13) · determinism 3/3
byte-identical (render-only) · build green.

**Deferred within V3** (documented): wheel/prop/rotor spin (3D-model animation
pass), ship wake foam, NewGRF advanced visual-effect positions
(vehicle.cpp:2747-2750), per-vehicle smoke anchor offsets, toyland bubble
generator industry, effect transparency toggles (V5).

### V4 — Terrain / climate (tag v0.48.0-v4)

Spec `docs/spec/45-climate.md`. The Roadmap v4 V4 card, which turned out to be
far more than a texture pass: **the sim had no climate model at all.**
`landscape` picked a TGP height curve and a tree-type range, nothing else. Snow
was a `ClearGround` enum value written nowhere at runtime, desert was never set,
rainforest tree generation was a literal `void tile` stub (`trees.ts:233`), and
both renderers painted "climate" by thresholding raw tile height. This phase
ports the real thing, then hangs the presentation off it.

**Sim (new state, so this is the phase that breaks the pinned hashes):**

- **`src/sim/map.ts`** — `TropicZone` (Normal/Desert/Rainforest) in `type` bits
  0-1 (`tile_map.h:225-242`). Bits 4-7 were already TileType and 2-3 already the
  bridge axis, so the zone cost no new map array and no save-format change — it
  rides the `type` array `save.ts` already serialises.
- **`src/sim/clear.ts`** — snow re-encoded as upstream's **m3 bit-4 overlay**
  (`clear_map.h:28-32`), not a ground value. A snowy tile now keeps its
  grass/rough/rocks ground underneath and can shed the snow again. Adds
  `makeSnow`/`clearSnow`/`setClearGroundDensity` (which zeroes the counter, as
  upstream) / counter + density accessors / field type. Side effect: snowy rock
  now correctly costs rocks + surcharge instead of a flat rough price.
- **`src/sim/climate.ts`** (new) — `calculateCoverageLine` (the histogram +
  edge-histogram scan, `landscape.cpp:1521-1585`), `calculateSnowLine` (clamped
  to 2 — no coastal snow art) and `calculateDesertLine` (inverted coverage,
  edge multiplier 4); `createDesertOrRainForest` with its three passes including
  the **256 tile-loop iterations** that actually paint desert ground at
  worldgen; `tileLoopClearAlps` (density ramps ±1 per visit toward
  `min(k,3)`), `neighbourIsNormal`, `tileLoopClearDesert` (density 1 at the
  water/normal fringe, 3 inland); and `generateClearTile` — the rough/rocky
  patch generator that was **missing from our worldgen entirely**.
- **`src/sim/data/genland.ts`** (generated by `tools/extract-genland.mjs`) —
  the 149-offset desert/rainforest neighbourhood from `table/genland.h`,
  extracted, not hand-typed. (An investigator's read of that file claimed 161
  entries; extraction is authoritative.)
- **`src/sim/tileloop.ts`** — full `TileLoop_Clear` port replacing the
  temperate-only stub, which had faked the regrowth cadence with
  `(11x + 9y + tick>>8) & 7` instead of the real 3-bit counter. Now: climate
  dispatch first, `IsSnowTile` early-out, then the genuine 8-visits-per-density
  grass ramp and the field cycle.
- **`src/sim/trees.ts`** — tropic tree types now resolve **by zone** (cactus for
  `seed <= 12` in desert, else nothing; the 7 rainforest types in rainforest);
  `tileLoopTreesDesert`/`tileLoopTreesAlps` ported; the rainforest generation
  stub replaced with the real 15000-step pass; dead-tree reversion and
  `plantTreesOnTile` keyed off the snow bit rather than the old ground value.
- Worldgen order now matches `landscape.cpp:1689-1703` + `genworld.cpp:98-159`:
  TGP → climate → `generateClearTile` → trees → towns → industries.
  `snowLineHeight` is saved (**save v8**; pre-v8 loads fall back to the default).

**Climate art — the bug QA caught.** A generated tropic map rendered its
deserts *snow white*. The sim was right (26586 desert tiles); the art was not.
Snow and desert index the **same** sprite ids — only the loaded base-set file
tells them apart, and upstream loads a per-climate GRF over the base for any
landscape but temperate (`gfxinit.cpp:186-197`). We shipped only
`ogfx1_base.grf`. Now `tools/fetch-assets.mjs` also pulls OpenGFX's three
climate files, `tools/extract-landscape-sprites.mjs` generates the replacement
tables (arctic 22 / tropic 33 / toyland 66 ranges) from
`table/landscape_sprite.h`, and `GrfAssets.applyLandscapeOverlay` maps the
overlay's sprites across those ranges in file order, exactly as
`LoadGrfFileIndexed` does. Temperate loads no overlay, so it is unchanged.

**Render:** `terrain.ts` colours from real sim state (snow by its actual
density 0-3, desert by density, rainforest its own green) with the old height
bands demoted to a fallback; `retro.ts` replaces the hardcoded
`const snow = false` with the real bit, and derives the shared
"snow-or-desert" infrastructure flag the way `rail_cmd.cpp:2650` /
`road_cmd.cpp:2011-2019` do; `trees.ts` (render) grew per-species silhouettes —
broadleaf / conifer / jungle / cactus / palm / toyland lollipop — one instanced
pool each, so climates read at a glance. A throttled climate refresh drives
ground rebuilds on arctic/tropic maps, since the tile loop repaints ground with
no build-version signal to hang off (temperate/toyland skip it entirely).

**QA** (`/browse` headless, all four climates): arctic derives a snow line
(8-9) and grows 5-6k snowy tiles across all four densities; tropic zones ~25k
desert + ~27k rainforest with the ground painted at worldgen; toyland overlays
1194 sprites; temperate carries no zones, no snow, no overlay. Both tiers
verified. Console clean apart from the known SwiftShader warnings.
One false alarm worth recording: mid-session the app appeared to hang at the
loading veil on *every* climate — including on a stashed pre-V4 tree. It was
accumulated WebGL contexts in the long-lived headless browser; a `restart`
cleared it. Not a code fault.

**Two test fixes, both pre-existing weakness rather than V4 regressions:**
the snow-cost oracle asserted the old encoding, and `town_tiers`'
"well-served towns grow more" compared whole-map *populations* — a noisy proxy
that flips with the seed (it failed on 3 of 4 other seeds on the pre-V4 tree
too, and passed only because seed 0x99 happened to land right). It now asserts
the growth-rate counter, which is the actual mechanism: served towns get
exactly half the counter, verified across seeds.

**Gate**: typecheck · lint · **1085 tests** (+39: 33 climate oracles, 6
landscape-sprite) · determinism replay-stable, **pinned snapshots
intentionally rebaselined** (`generateClearTile` draws from the RNG at
worldgen) · build green.

**Deferred within V4** (documented): NewGRF Action 0E seasonal snow-line table,
field fences (`UpdateFences`), ambient climate sounds, field industry
ownership, the snowy-rocks overlay (`SPR_OVERLAY_ROCKS_BASE` lives in the extra
GRF we don't load), desert-aware industry/town placement beyond the existing
check, and the scenario-editor `TileLoop_Clear` branch.

### V5 — Transparency toolbar + zoom LOD + screenshot QA harness (tag v0.49.0-v5)

Spec `docs/spec/46-transparency.md`. The Roadmap v4 V5 card: the 9 `TO_*`
transparency toggles with their ctrl-locks, the zoom-level detail rules, and the
benchmark scenes + `/browse`-style screenshot harness.

**Transparency (`src/render/transparency.ts`, pure).** Ports upstream's three
`uint` masks and every predicate/mutator by name — `IsTransparencySet`,
`IsInvisibilitySet`, `ToggleTransparency`, `ToggleInvisibility`,
`ToggleInvisibilityWithTransparency`, `ToggleTransparencyLock`,
`ResetRestoreAllTransparency` (`transparency.h:23-127`). The subtlety worth
naming: **invisibility needs both bits** — `IsInvisibilitySet` is
`HasBit(_transparency_opt & _invisibility_opt, to)`, so setting invisibility
alone is a no-op and the effective per-layer state is a 3-state ladder
(solid → transparent → invisible). `ResetRestoreAllTransparency` is a
*toggle*-all, not a clear-all: with no non-locked option set it sets them all,
otherwise it clears them, and locked bits survive both passes.

**Both tiers wired (spec 46 §4/§5).** Upstream's pattern at every gated draw
site is `DrawGroundSprite` → `if (IsInvisibilitySet) return` →
`AddSortableSpriteToDraw(..., IsTransparencySet)`, so **the ground always
draws** and only what stands on it changes. The retro tier's mesh partition
went from `(atlas page × kind)` to `(atlas page × kind × option)`, making a
toggle one whole-mesh write with no per-instance work; ground pieces carry no
option and land in the always-solid bucket. The 3D tier grew per-option
sub-groups (`railRenderer.buildingsGroup`/`bridgesGroup`/`catenaryGroup`,
`roadRenderer.buildingsGroup`/`lightsGroup`). That last split mattered:
`rail.ts` drew station platforms and bridge decks from one shared `deckMat`,
which would have made `TO_BUILDINGS` and `TO_BRIDGES` dim each other — now two
materials. `applyLayerMode` (`src/render/layer_mode.ts`) remembers each
material's authored state before dimming, so a layer that was *already* partly
see-through (halos, foam) gets dimmer rather than brighter, and `solid` restores
exactly what the renderer authored.

**Toolbar + input.** `src/ui/pix/toolbar_transparency.ts` is the pix port of
`TransparenciesWindow`: 9 buttons (lowered while transparent, corner marker
while locked) over a full-width invisibility strip drawn as 9 sub-bevels with
the `TO_TEXT` column skipped, since text has no invisibility button. Click
routing needed a new pix-engine capability — ctrl-click is a *different action*
upstream (`_ctrl_pressed`), so `PixPointer` now carries the modifiers and
`PixWindow.onClickMod` exposes them. Hotkeys are the full upstream table:
`Ctrl+1..9` transparency, `Ctrl+Shift+1..8` invisibility (`TO_TEXT` excluded),
`Ctrl+X` toolbar, bare `X` reset/restore. `e.code` supplies the physical digit,
which `e.key` stops reporting once Shift is held.

**`_display_opt` + zoom LOD.** The View menu's blanket "Name labels" toggle is
joined by the four real label bits (`DO_SHOW_TOWN_NAMES`/`STATION_NAMES`/
`WAYPOINT_NAMES`/`SIGNS`), each gating its own label kind, with signs also
answering to invisible `TO_SIGNS` (`viewport.cpp:1448-1452`). Our camera is a
continuous orbit distance, not a discrete zoom step, so `zoomLevelFor` maps
distance onto the upstream ladder (each step = a factor of 2, with the camera's
own default distance defined as `ZoomLevel::Normal`); the predicates are then
the literal upstream comparisons — `showsDetail` (`<= Detail`), `showsTextEffect`
(`<= TextEffect`), `usesSmallSigns` (`>= Out4x`). The render loop's old
`cam.distance > mapSize * 0.85` LOD guess is now that ported cutoff, and it
answers to `DO_FULL_DETAIL` as `road_cmd.cpp:1670` does. Masks persist to
localStorage; a corrupt entry falls back to upstream's defaults.

**Benchmark scenes + harness.** `tools/benchmark-scenes/scenes.mjs` declares 8
scenes as *generator descriptors* (seed + worldgen params + an optional in-page
setup script) rather than binary saves, so they stay valid across save-format
bumps and cost nothing in the repo — V4's save v8 would already have
invalidated a committed `.sav`. `main.ts` gained `?autostart=1&seed=…&size=…
&landscape=…&tier=…` so the harness can reproduce a scene without driving the
DOM. `npm run qa:screenshots` renders each scene headlessly and writes a PNG +
`report.json` with the render probe, failing on console errors or a zero-draw
frame. First run caught its own bug: scenes shared a browser profile, so scene
7's persisted masks leaked into scene 8 — it now clears the origin's storage
between scenes.

**A real bug the harness found on its first pass.** The tile-hover highlight was
a `THREE.LineLoop`, which the WebGPU renderer rejects outright ("Objects of type
THREE.LineLoop are not supported"). The highlight had never drawn, and every
frame with the cursor over the map logged an error — invisible to the existing
smoke gate, which never moves the mouse. Now `LineSegments` with the quad's
closing edge spelled out (4 edges = 8 vertices). Console is clean at zero errors
on both the new harness and `tools/smoke.mjs`.

**QA** (headless, both tiers): the toolbar opens on Ctrl+X; plain click sets
transparency (`opt 4`), ctrl-click adds the lock without touching it
(`lock 4`), the strip click adds invisibility (`invis 4`); `Ctrl+2` /
`Ctrl+Shift+2` walk trees through the ladder; `X` clears to `opt 4` — the locked
bit surviving — then restores to `511`. All three modes verified on the 3D tier
via a layer probe (visible/opacity per option group) with rail + coverage
infrastructure built, and on the retro tier by screenshot. Turning off town
names drops the label count 4 → 0 and back.

**Gate**: typecheck · lint · **1124 tests** (+39: 28 transparency oracles, 7
layer-mode, 4 toolbar hit-test) · determinism 3/3 byte-identical (render/UI-only)
· build green · 8/8 benchmark scenes render clean.

**Deferred within V5** (documented): `TO_STRUCTURES` has no consumer until
generic objects land (RUN S6); catenary is 3D-tier-only (the retro tier draws no
catenary yet); `DO_FULL_ANIMATION` (palette animation) has no analogue here;
`DO_SHOW_COMPETITOR_SIGNS` is tracked but inert until multi-company play (RUN
S4); the sprite-button art for the toolbar (emoji glyphs stand in until U1's
monochrome icon pass); and screenshot *diffing* against a stored baseline — the
harness produces comparable PNGs but does not yet compare them.

## RUN U — Window/UX SOTA

### U1 — Window system 2.0 (tag v0.50.0-u1)

Spec `docs/spec/47-window-system.md`. The Roadmap v4 U1 card: chrome buttons on
every `PixWindow`, smart spawn placement, position persistence, the missing
dropdown popup, tooltips everywhere, and the deletion of the dead HTML-window
branch.

**Two window systems became one.** The GAP_SCREENS recon (`GAP_SCREENS.md:444`)
had flagged that `src/ui/pix/window.ts` and `src/ui/windows.ts` were both live —
the pix engine for everything since spec 30, and a plain HTML/CSS overlay that
only `toolbar.ts` still used for Finances / Vehicles / Industries / Towns /
Stations / Map. Five of those six had pix equivalents already on the menubar;
only the **smallmap** was HTML-only, so U1 ported it (`window_smallmap.ts`) with
the map itself an offscreen canvas blitted in the window's `postDraw` pass —
repainted only when the mode, legend or overlay flags change, not per frame. The
mode cycler became the first consumer of the new dropdown. `windows.ts` is
deleted, `toolbar.ts` is now *only* the status bar plus the pause/speed state the
menubar drives, and the `.ui-window` / `.win-*` / `.ottd-table` / `.ottd-badge` /
`.ottd-meter` CSS went with them.

**Chrome (`chrome.ts`).** Upstream's caption row is a fixed widget sequence
(`widget_type.h:52-60`): closebox, caption, then shade / defsize / sticky at the
right, with the resize grip at the bottom-right. We own them as *chrome* rather
than content widgets — hit-tested before the content tree, in a private negative
id space — so no window's content can shadow its own close button. Behaviour is
the upstream dispatch (`window.cpp:683-741`): shade rolls up to the caption
remembering the unshaded height (`SetShaded`, `:1023-1042`), sticky flips the pin
and makes mass-close skip the window (`:3045`, `:3344`), defsize returns to the
authored size, and right-click closes non-sticky windows
(`RCC_YES_EXCEPT_STICKY`, `:778`).

**Placement (`placement.ts`, pure).** `GetAutoPlacePosition` (`:1617-1672`) in
full: the top-left try, then eight strict candidates around every open window in
upstream's exact order (which is what makes windows tile rightward first), then
four lenient ones (`IsGoodAutoPlace2`, `:1578` — a window may hang a quarter of
its width off the left or half off the right), then the diagonal cascade. Moves
and restores run through `EnsureVisibleCaption` (`:2062-2087`), so a window can
never be dragged somewhere its caption is unreachable, and never behind the
menubar or status bar.

**Persistence (`window_store.ts`).** Upstream stores per-*class* prefs in
`openttd.cfg` (`window_gui.h:181-194`). We have no class registry, so each opener
passes the `persistKey` it already uses for `main.ts`'s `openOnce` dedupe — no
new naming scheme. Position, size, sticky and shaded round-trip through
`localStorage['ottd.windows']`, saved on drag-end / resize-end / shade / pin, and
a corrupt entry is dropped rather than thrown on (the V5 mask policy).

**Dropdown (`dropdown.ts`).** The `dropdown` widget type had rendered its `▼`
since U2a but never opened anything. Now `placeDropdown` ports
`UpdateSizeAndPosition` (`dropdown.cpp:170-215`): sized from the list
(`GetDropDownListDimension`, `:379`), at least as wide as its button, opening
below unless the list doesn't fit there *and* there is more room above, cropped
to whole rows by `FitAvailableHeight` (`:155`) with the scrollbar allowance taken
back off the width, and — when placed above and scrolling — starting at the
bottom (`:214`). Every cycling button migrated: the vehicle list's
sort / group / cargo controls, the autoreplace sort + group selectors, the
smallmap mode. These are `_PULLDOWN` widgets upstream; cycling was only ever a
stand-in.

**Tooltips (`tooltip.ts`).** `HoverTracker` is a timer-free hover-delay model
(250 ms, `gui_settings.ini:195`) that the render loop polls, so it unit-tests
without fake timers. Positioning is `TooltipsWindow::OnInitialPosition`
(`misc_gui.cpp:622-641`) — below the cursor, clamped between the bars, flipped
above near the bottom edge, centred and clamped horizontally — drawn in
upstream's black-framed light-yellow (`:658-666`).

**A latent layout bug the resize path exposed.** Spec 30 §2 says fill flags
aggregate upward through containers; `layout.ts` had never implemented it, and
nothing had noticed because U2a sized every window at its smallest. The first
resize made it visible: a `fill` leaf nested inside a plain container saw no
surplus, so windows grew their margins and not their bodies. `effectiveFill`
fixes it, and list/depot bodies now carry `fill:{x:1,y:1}` so a resize grows the
matrix — with the row capacity recomputed from the panel height, as upstream's
`SetCapacityFromWidget` does.

**A QA find.** Dragging a window worked until the cursor outran it: `PixCanvas`
toggles `pointerEvents` per mouse-move against the window rects, so the moment
the pointer left the window it stopped receiving moves and the window stuck to
its own edge. The canvas now takes an explicit capture for the duration of a
drag (and a window-level `mouseup` ends one that finishes off-canvas).

**QA** (headless, 18/18 checks): no `.ui-window` in the DOM; three windows open
at three distinct origins, all below the menubar; shade → h=16 and back; pin
survives `closeAll()`; grip drag 314×186 → 394×226 and defsize restores exactly;
a drag writes `{"fleet":{…}}` to localStorage and the window reopens at that
position **after a reload**; a pulldown opens a 13-item popup below its button
and selecting applies (`Sort: Age`); hovering the close box raises "Close
window"; the smallmap opens and its close box closes it. Zero JS errors, and the
8/8 benchmark scenes still render clean.

**Gate**: typecheck · lint · **1184 tests** (+60: 15 placement, 13 dropdown, 16
chrome+tooltip, 13 window-behaviour/store, 3 fill-aggregation) · determinism 3/3
byte-identical (UI-only) · build green · 8/8 benchmark scenes · 18/18 U1 QA
checks.

**Deferred within U1** (documented): upstream's defsize box also *stores* the
current size as the window class's default on a second click — that needs a
per-class `WindowDesc` registry we do not have, so ours restores the authored
size and the persisted entry plays the role of the preference; `WWT_DEBUGBOX` has
no analogue (no NewGRF inspector); the monochrome icon pass for chrome glyphs
(emoji still stand in, carried over from V5); and rich tooltips on *every*
widget — the chrome boxes and the migrated pulldowns carry them, the rest of the
window set gets its strings as those windows are reworked in U3-U7.

### U2 — Command palette + hotkey registry (tag v0.51.0-u2)

Spec `docs/spec/48-hotkeys-command-palette.md`. The Roadmap v4 U2 card: a Ctrl+K
palette over every command, a real hotkey registry (remappable + persisted)
wiring the unwired F-keys, and the retirement of the keyboard-tool bypass into
the tool FSM.

**Three keyboard systems became one.** Before U2 the app had a `keydown` listener
for transparency digits, a second for Space/Ctrl+S/P/O/R and the 5/6 debug
scenes, a third — inside a dynamic `import('../sim/map')` — that submitted
`terraform` / `plant_tree` / `clear_land` / `build_rail*` **directly at the
picked tile**, plus `I`/`Q`/`E` claimed inside `camera.ts`. None of them shared a
table, none were rebindable, and the third bypassed `ToolController` entirely, so
those builds had no ghost, no cost estimate, no drag and no error window. All
four are gone; there is now exactly one listener, and `test/app/tool_fsm_routing.
test.ts` asserts that structurally (no `commands.submit` reachable from a
`keydown` body, and every `tool.*` command naming a kind `TOOL_ACTIONS` knows).

**Keycodes (`keycode.ts`).** Upstream packs a binding into a `uint16` —
modifiers in the high bits, a base code below (`gfx_type.h:28-106`) — and its
config form round-trips through `ParseKeycode` / `KeycodeToString`
(`hotkeys.cpp:97-202`). Both directions are ported verbatim, including the fixed
`GLOBAL, SHIFT, CTRL, ALT, META` emit order (so `CTRL+SHIFT+3` normalises to
`SHIFT+CTRL+3`) and the two-base-codes parse error. The browser bridge reads
**`event.code`, not `event.key`**: every upstream binding is physical, and
`event.key` shifts under modifiers (`Shift+1` is `!`) and under non-US layouts.

**Registry (`hotkeys.ts`).** `HotkeyList` (`:255-311`) over one flat global list
— we have no per-window hotkey lists, so `HandleKeypress`'s front-to-back window
walk (`window.cpp:2683-2691`) collapses to a single `match()`. A command carries
a *set* of keycodes (`Hotkey::AddKeycode`), `CheckMatch` is first-registered-wins,
and `Load` (`:269-284`) **clears** an entry's defaults when storage names it, so
a stored `""` means unbound rather than "use the default".

**Defaults (`commands_table.ts`).** The `maintoolbar` F-key row, the `SHIFT+F7..
F11` build row, `main_gui`'s `global` list and the rail/terraform/dock toolbar
digits, ported with their upstream `Hotkey(...)` names kept alongside for a
future `hotkeys.cfg` import. The 9 transparency + 8 invisibility toggles are
*generated*, because upstream's own table is a `GHK_TOGGLE_TRANSPARENCY + n`
arithmetic sequence. A oracle asserts no two commands ship the same default.

**Documented deviations (spec 48 §5.1).** Our camera predates the port and owns
`Q`/`E` (rotate) and `WASD` (pan). Upstream's terraform toolbar binds `Q`/`W`/`E`
and its global list binds `C`/`Z` to centre-view — five keys that would shadow
live camera controls. Terraform keeps our `T`/`G` pair, centre-view stays
unbound, and since everything is rebindable the upstream layout is reachable by
choice rather than by default.

**Palette (`palette_model.ts` + `command_palette.ts`).** No upstream equivalent.
Ranking is a subsequence score — word-boundary hits beat contiguous ones beat
plain, minus an earliness penalty and a per-gap penalty, plus a whole-query
substring bonus — then title-ascending, so the order is total and the oracle can
pin it. The per-gap penalty came out of the oracle: without it `"rail"` against
*"Restore all invisible layers"* lands on four word boundaries and ties
*"Rail construction"* exactly. The keyboard model clamps rather than wraps,
because the list re-filters on every keystroke.

**Rebinding window (`window_hotkeys.ts`).** Upstream has no rebinding GUI at all
(hotkeys are hand-edited in `hotkeys.cfg`), so this is our UI over the same
model: click a row to arm capture, the next keypress binds, `Esc` cancels,
`Delete` unbinds. A binding shadowed by an earlier command is drawn in red —
upstream's config permits duplicates and `CheckMatch` silently resolves them, so
the loser would otherwise be invisible.

**A consistency bug the oracle caught.** `keycodesToString` sorts (a stable
store), but the in-memory array did not, so a save→load round-trip reordered a
multi-binding command. Upstream's source is a `std::set`; ours now normalises
(dedupe + sort + drop `WKC_NONE`) on every write.

**QA** (headless, 21/21 checks): `F5` opens the town directory and `Shift+F7`
rail construction; `T` sets the terraform tool on the FSM with nothing queued
behind it and `Esc` clears it; `Ctrl+1` flips the transparency mask; `Ctrl+K`
opens a palette listing all 76 commands, `"finan"` filters to Finances +
Infrastructure with the best match preselected, `Enter` runs it and closes;
keys typed into the palette fire no hotkeys; the rebinding window captures `F6`
onto `game.pause`, writes `{"game.pause":"F6"}` to localStorage, the old `F1`
stops matching, reset restores it, and a binding survives a reload. Zero JS
errors, and the 8/8 benchmark scenes still render clean.

**Gate**: typecheck · lint · **1256 tests** (+72: 23 keycode, 23 registry +
default table, 21 palette model, 5 FSM-routing structural) · determinism 3/3
byte-identical (UI-only) · build green · 8/8 benchmark scenes · 21/21 U2 QA
checks.

**Deferred within U2** (documented): upstream's per-window `HotkeyList` scoping —
its rail/road/dock toolbar digits only fire while that toolbar is focused, ours
are global, which is why only one toolbar's digit set could be adopted; the four
per-type vehicle lists (`SHIFT+F1..F4`) map to our single filtered list until U4
splits them; `hotkeys.cfg` *import* (the string form round-trips, but nothing
reads a user's real OpenTTD config yet); and chord/sequence bindings, which
upstream does not have either.

### U3 — Build pickers (tag v0.52.0-u3)

Spec `docs/spec/49-build-pickers.md`. The Roadmap v4 U3 card: the picker windows
the inline toolbar buttons had been standing in for since U2c —
`WC_BUILD_STATION`, `WC_BUILD_SIGNAL`, `WC_BUILD_BRIDGE`, `WC_BUILD_DEPOT`,
`WC_BUILD_TREES`, `WC_BUILD_INDUSTRY`, `WC_FOUND_TOWN`.

**The pattern.** Each picker is a *pure* model in `src/ui/pickers/` (state +
the derivations upstream performs at click time) and a thin pix window in
`src/ui/pix/picker_*.ts`. Nothing new reaches the sim through a fresh path: the
pickers project their state onto the **tool opts the FSM already consumes**, so
`station` / `signal` / `rail_depot` / `bridge` / `tree` keep their existing
commands and gain a real UI. The `⋯` button on each toolbar row opens the picker;
the inline presets stay as the quick buttons they always were.

**Station (`WID_BRAS_*`).** Upstream keeps the selection in client settings, not
the window (`rail_gui.cpp:209-216`), so `stationToolOpts` is the whole bridge to
the tool. Drag-n-drop sizing ports `:205-213` — the drag rect's width/height map
onto platforms/length *swapped by axis* and clamped to 1..7 — as a second tool
(`station_drag`) whose rect estimate runs the same `StationManager.build` dry-run.
The coverage highlight reuses pU's `catchmentRect` (`station.cpp:366-381`)
against a `plannedTiles` footprint, so the preview and the built-station overlay
are the same function and cannot drift.

**Signal (`WID_BS_*`).** The 6×2 type × variant grid with upstream's *reversed*
variant order (`:1552` says so explicitly, and `buttonToSignal`/`signalToButton`
are asserted mutually inverse), plus the drag-density stepper — `[1,20]`, one at
a time, disabled at each end (`:1596-1607`, `:1627-1628`). Density is the
`spacing` `build_signal_line` already took.

**Bridge (`WID_BBS_*`).** The list filters `BRIDGE_SPECS` by year and the span's
length window and prices each candidate through `calcBridgeLenCostFactor` — the
same pipeline the build command uses, so the listed price is the charged price.
Three sorters (index / price / speed) with an ascending toggle, ties broken on
index so the order is total. A live bridge drag re-sizes the list through a new
`ToolHost.onPreview` hook.

**Trees (`WID_BT_*`).** The per-climate type grid (`tree_land.h:13-14`, toyland's
9 types laid out 3×3), the random-type button, and the forest modes — which
needed a new command: `plant_forest` ports `PlaceTreeGroupAroundTile`
(`tree_cmd.cpp:422-455`) including its quasi-normal offset (four bytes of one
random word, summed, scaled by `radius/512`, shifted to `[-radius, radius)`).
Upstream draws that from `InteractiveRandom` and asserts editor mode *because* of
it; ours uses the same randomizer, which is part of our hashed state, so the draw
source stays faithful and replay stays byte-identical.

**Fund industry + found town.** Both were editor-only. `place_industry` now
charges a player `(PR_BUILD_INDUSTRY × cost_multiplier) >> 8`
(`industry_cmd.cpp:3203-3208`) and the fund list is climate-filtered
(`appearCreation[landscape] > 0`). `place_town` gained the size / city / layout
parameters with upstream's price table (`town_cmd.cpp:2232-2236`) and its refusal
of a large town outside the editor (`:2207`). Both refuse when unaffordable.

**Three bugs the phase surfaced.**

1. **Every picker click deselected its own tool.** `setTool` toggles off when the
   kind and opts are unchanged — correct for a toolbar button, wrong for a picker
   that re-applies its selection on every click, including clicks that change
   something which is not a tool opt (the coverage toggle). Split out `armTool`,
   which selects without toggling.
2. **Labels drew outside their windows.** `computeSmallestSize` gave a text leaf
   its declared `minWidth` and nothing else, so a label authored with `minWidth:
   0` got a zero-wide rect and its *centred* text painted over whatever sat to
   the left — visible in the first picker screenshot as "Number of platforms"
   spilling across the rail toolbar. Upstream sizes text widgets from the string
   in `UpdateWidgetSize` (`GetStringBoundingBox`); `layout.ts` now does too.
3. **Town founding seeded one house regardless of size.** Upstream *inflates*
   `num_houses` by the initial size before the grow passes and subtracts it again
   afterwards (`:2094-2105`). That is not bookkeeping: `UpdateTownRadius` reads
   `num_houses`, so the inflated count is what gives the passes a radius to
   spread into. Growing first and counting after leaves every pass fighting over
   a radius-0 town.

**QA** (headless, 24/24 checks): each picker opens off its toolbar; 2 platforms ×
4 tiles reaches the tool as `{axis:0,platforms:2,length:4}` and the axis button
flips it; drag-to-size swaps to `station_drag`; the coverage highlight paints
while the tool is armed; the semaphore path signal resolves to type 4 / variant 1
and the second grid row to the electric variant; the density stepper moves the
drag spacing; a bridge row arms `bridge` with its type; NW arms `rail_depot` with
dir 3; a tree type arms the tree tool; funding arms `fund_industry`; city +
3×3-grid reach `place_town`; and founding is *refused* at £100k then succeeds at
£50M for ~`PR_BUILD_TOWN × 15`. Zero JS errors, 8/8 benchmark scenes clean.

**Gate**: typecheck · lint · **1323 tests** (+67: 42 picker models, 21 sim-side
command oracles, 4 text-sizing layout) · determinism 3/3 byte-identical (the new
sim paths are all opt-in payloads) · build green · 8/8 benchmark scenes · 24/24
U3 QA checks.

**Deferred within U3** (documented in spec 49 §8): upstream's `PickerWindow` base
(`WID_PW_CLASS_LIST` / `TYPE_MATRIX` / badge filters) exists to select among
*NewGRF-provided* station/object/house types — we have exactly one of each, so
that matrix would list a single row; it lands with P2. `WID_BS_CONVERT` is drawn
and tracked but inert until a convert command exists (RUN S6, with
convert-rail/road). `raw_industry_construction` (and so `PR_BUILD_INDUSTRY_RAW`
plus prospecting) is a setting we do not model. The town-name editbox needs a
text-entry widget the pix engine still lacks (U5's settings tree is where one
first pays for itself), and `WC_BUILD_OBJECT` / `WC_BUILD_HOUSE` wait on the
generic-object tiles RUN S6 adds.

### U4 — Vehicle windows (tag v0.53.0-u4)

Spec `docs/spec/50-vehicle-windows.md`. The Roadmap v4 U4 card: the buy-vehicle
window's missing spec panel / sort / filter / hide rows, and the vehicle-view
window (`WC_VEHICLE_VIEW`, backlog row 12).

**Buy-vehicle (`WID_BV_*`).** All eleven upstream sorters
(`build_vehicle_gui.cpp:112-440`) with the per-type criteria table
(`:491-540` — ships and aircraft drop power, tractive effort and
power-vs-running-cost, because they have no power). Two upstream properties do
real work and are what the oracle pins: **every** sorter tie-breaks on
`EngineNumberSorter`, which is what makes the order total; and
`_engine_sort_direction` flips the *comparison* rather than reversing the list,
so descending is not the reverse of ascending — tied entries keep ascending ids
either way.

`EnginePowerVsRunningCostSorter` (`:278-310`) is the one with structure, and it
is ported branch for branch: a zero running cost wins outright in either
direction, two zero-cost engines compare on power, and two *powerless* engines
fall back to the **reversed** running-cost sorter — upstream's way of preserving
the old wagon ordering.

The panel is `DrawVehiclePurchaseInfo` (`:623-940`), emitting exactly the rows
upstream emits per type: no railtype row outside trains, no power or tractive
effort for ships and aircraft, no running-cost row for a free-to-run engine.
Cargo filter is `CF_ANY` / `CF_NONE` / a cargo id; the hidden-engine set is a
presentation-only preference in `localStorage` (we have no NewGRF variants, so
"hidden" means the player hid it) and never reaches the sim hash.

**Vehicle view (`WID_VV_*`).** Upstream's widget is a real viewport; we have no
render-to-texture, so the viewport slot is a **follow-cam** — the render loop
re-centres the main camera on the tracked vehicle each frame and stops when the
vehicle disappears. The action row is upstream's, including the selection-widget
logic: road vehicles swap refit for turn-around (`WID_VV_SELECT_REFIT_TURN`),
and only trains get reverse (`WID_VV_FORCE_PROCEED_SEL`). Every button routes to
a command the P-run vehicle-management phase already added.

**Two fidelity gaps the phase caught.**

1. **Percentages were computed the obvious way, not upstream's.** Reliability
   renders through `ToPercent16` (`core/math_func.hpp:296-300`), which is
   `i * 101 >> 16` — *not* `i * 100 / 65535`. They disagree by a point over much
   of the range: `RELIABILITY_START` is the 48% its own upstream comment states
   under the real formula, and 47% under the naive one.
2. **Rail lists sort in two blocks, not one.** The first screenshot showed
   wagons intermixed with engines. `GenerateBuildTrainList` (`:1437-1446`) runs
   `TrainEnginesThenWagonsSorter` and *then* two `EngList_SortPartial` calls, one
   per block — and forces `_engine_sort_direction = false` for the split pass
   (`:1438`), so wagons stay last even in a descending list.

**QA** (headless, 17/17 checks): the window opens with its list and spec panel
laid out; the sort pulldown offers all eleven train criteria and re-labels on
selection; the ascending toggle flips; the cargo filter lists ANY + NONE + the
roster's 27 cargoes and narrows the list; hiding an engine writes `[29]` to the
hidden store and the show-hidden toggle lowers; Build reports "no depot" when
there is none; and after the demo line runs, the vehicle view opens on Train #1
with the camera centred on the train's own tile, releasing it when the follow
toggle is turned off. Zero JS errors, 8/8 benchmark scenes clean.

**Gate**: typecheck · lint · **1365 tests** (+42: 42 engine-list / vehicle-view
model oracles) · determinism 3/3 byte-identical (UI-only) · build green · 8/8
benchmark scenes · 17/17 U4 QA checks.

**Deferred within U4** (documented in spec 50 §6): `WC_ENGINE_PREVIEW` needs the
exclusive-offer state machine in `engine.cpp` that our engine model does not
have; real tractive-effort coefficients need per-railtype acceleration types and
per-engine NewGRF overrides, so ours uses the default 0.3 coefficient throughout;
badges are a NewGRF feature (P1/P2); refit-in-order needs the order payload to
carry a cargo; and vehicle *rename* waits on the same text-entry widget spec 49
§8 flagged for the town-name box — the button is drawn but inert.

### U5 — Settings tree + worldgen options (tag v0.54.0-u5)

Spec `docs/spec/51-settings-worldgen.md`. The Roadmap v4 U5 card: a real
settings tree with search and the Basic/Advanced/All/Changed restrict tabs, plus
the landing's missing town/industry density and start-date pickers.

**Settings tree.** `RestrictionMode` and `SettingCategory`
(`settingentry_gui.h:32-39`, `settings_internal.h:45-52`) port straight across,
including the bit layering that makes a *basic* setting appear in every list and
an *expert* one in the expert list alone. `UpdateFilterState`
(`settingentry_gui.cpp:217-247`) fixes the order the two filters run in: the
search text is matched against the title **and the help text** first, and only a
surviving entry is then tested against the restriction mode. The search itself is
upstream's `StringFilter` — whitespace-split, case-insensitive, every word must
appear.

The window is a folded page tree over that filter. Upstream's is `SettingsPage`
nodes over `SettingEntry` leaves; ours is one level deep because our settings
surface is, and a page vanishes when all of its leaves filter out — the same
behaviour reduced.

The search box needed no text widget: while it holds focus the app routes
printable keys to it, the arrangement U2's command palette already established
for the same missing-widget reason.

**The settings themselves.** `set_setting` previously accepted three keys; U5
widens it to the whole opt-in flag surface (12 keys across Vehicles / Aircraft /
Towns / Economy) so the tree has real content. Flags whose owner seeds a
dedicated RNG now go through that owner's `enable*` method rather than the raw
field — turning a mechanic on mid-game has to seed its randomizer exactly as boot
does, and setting the boolean alone would have left it unseeded.

**Worldgen options.** The town and industry density tables are upstream's
(`num_initial_towns = {5,11,23,46}`, `numof_industry_table = {0,0,10,25,55,80,0}`),
both scaled by `Map::ScaleBySize` (`map_func.h:340-345`) —
`CeilDiv(n << (LogX+LogY-12), 16)`, which is `CeilDiv(n,16)` at the 64² minimum,
the identity at 256², and `4n` at 512². The landing's summary line shows the
count that will actually be generated, so the number displayed is the number
built. `ID_FUND_ONLY` means no industries at all — the player funds every one
(U3's fund window is now load-bearing). The start year is a clamped field.

**QA** (headless, 17/17 checks): the landing shows `23 towns · 55 industries ·
1950` by default and `92 towns · 220 industries` once the map is 512²; a year of
99999 clamps to 2500; starting with very-low towns and funding-only industries
produces exactly 5 towns, 0 industries and a game clock reading 1975. The
settings tree opens, its pulldown lists all five restrict modes, Basic re-labels
it, typing `town` filters the tree down to the Towns page live, the clear button
empties it, clicking a setting flips `breakdownsEnabled` through `set_setting`,
and folding a page leaves the window healthy. Zero JS errors, 8/8 benchmark
scenes clean.

**Gate**: typecheck · lint · **1403 tests** (+38: 38 settings-tree / worldgen
model oracles) · determinism 3/3 byte-identical (`set_setting` is absent from the
corpus, and the density options only change explicit counts the caller passes) ·
build green · 8/8 benchmark scenes · 17/17 U5 QA checks.

**Deferred within U5** (documented in spec 51 §5): `RM_CHANGED_AGAINST_NEW` needs
a separate `_settings_newgame` object we do not have, so it compares against the
defaults like `RM_CHANGED_AGAINST_DEFAULT`; the *custom* town/industry counts
(`CUSTOM_TOWN_NUMBER_DIFFICULTY`, `ID_CUSTOM`) need the numeric text field specs
49 §8 and 50 §6 are also waiting on, so only the presets are selectable; the
standalone date picker and textfile viewer have no consumer here (the start-date
field covers the one place a date is chosen, and there are no README/changelog
files to view); and currency/units/language are settings with nothing behind
them in this port.

### U6 — Extra viewport + cargo chain (tag v0.55.0-u6)

Spec `docs/spec/52-viewport-cargo-chain.md`. The Roadmap v4 U6 card: a detached
second view (`WC_EXTRA_VIEWPORT`) and the industry-cargoes chain diagram.

**Extra viewport (`WID_EV_*`).** A window with its own centre and zoom plus
upstream's two transfer buttons — "move the main view here" and "move this view
to the main view" (`viewport_gui.cpp:79-95`), with the zoom buttons disabling at
each end as `:61` does. Zoom steps by a factor of two and clamps to
`[8 tiles, the whole map]`; a click in the body re-centres the view on the tile
under the cursor, which is the exact inverse of the blit's own mapping, so the
click lands where the user pointed.

Upstream renders a *second real viewport*. Doing that here means a second render
target, a second scene traversal per frame and a second picking path — a
renderer-level change out of proportion to the window — so ours blits the
minimap at its own rect instead. What that keeps is the part that makes the
window useful: independent scroll and zoom, and the two transfer buttons. The 3D
rendering is the piece deferred, and spec 52 §4 says so.

**Cargo chain (`WID_IC_*`).** `ComputeIndustryDisplay`
(`industry_gui.cpp:2790-2860`) is a five-column field grid — suppliers · cargo ·
the industry · cargo · customers — and the port keeps its arithmetic exactly:
`num_indrows = max(3, max(num_supp, num_cust))` where the 3 is structural (the
centre plus two cargo-label rows), `central_row = 1 + num_indrows / 2` on
integer division, and suppliers/customers spread down their column by
`1 + i * num_indrows / num_supp` — an even distribution biased to the top.
`ComputeCargoDisplay` (`:2864-2930`) is the same grid centred on a cargo.

**Houses are a real node.** `HousesCanSupply` / `HousesCanAccept`
(`:2805-2806`) make houses a supplier of any cargo they produce and a customer
of any they accept, which is why the passenger chain is non-empty on a map with
no industries at all. Ours carries the same pseudo-industry.

**A layout bug the screenshot caught.** The first cut sized the grid at 460px
with five 18-character columns — about 650px of text. Column 4 started past the
panel's right edge, so the "Customers" header and every customer industry
rendered off-window entirely. The width is now derived from the column count and
the font's own advance rather than guessed.

**QA** (headless, 16/16 checks): the viewport opens on `V` (upstream's own
binding, `toolbar_gui.cpp:2154`) centred at 128,128 with a 256-tile span; two
zoom-ins take it to 64 tiles while the main camera's distance is unchanged;
clicking the body re-centres it to 101,102; "Main → here" moves the main camera
to exactly that tile and "Here → main" pulls the view to a camera parked at
40,60. The chain window lists all 11 industries, re-centres on Power Station
(showing Coal Mine → coal → Power Station), and the cargo pulldown switches it
to a cargo-centred chain. Zero JS errors, 8/8 benchmark scenes clean.

**Gate**: typecheck · lint · **1433 tests** (+30: 30 viewport / chain-layout
oracles) · determinism 3/3 byte-identical (UI-only) · build green · 8/8
benchmark scenes · 16/16 U6 QA checks.

**Deferred within U6** (documented in spec 52 §4): the second *3D* viewport, for
the renderer-level reasons above; `WID_IC_NOTIFY` (the "highlight this industry
type on the smallmap" toggle) needs a per-type highlight the smallmap does not
take yet; NewGRF cargo suffixes are a P1/P2 feature; and click-through
navigation between neighbouring industries in the diagram (the pulldown
re-centres today).

### U7 — News presentation + onboarding (tag v0.56.0-u7)

Spec `docs/spec/53-news-onboarding.md`. The Roadmap v4 U7 card: the five news
auto-popup styles, the status-bar ticker, per-type message settings, and the
onboarding hints / empty states.

**The style is a property of the call site, not the type.** That is the one
thing worth getting right here: `NewsStyle` (`news_type.h:77-83`) is chosen by
whichever `Add*NewsItem` helper raises the item (`news_func.h:18-53`) — the
tile / industry / vehicle helpers all raise `Thin`, advice raises `Small`,
company news `Company`, a new engine `Vehicle` (`engine.cpp:1126`), and a bare
`AddNewsItem` — economy, subsidies, currency — is `Normal`. Our items record the
*type*, so `styleFor` reconstructs that mapping, and the oracle pins each arm of
it plus the fact that all five styles stay reachable.

Each style renders as its own pix layout: a masthead over a headline for the
newspaper styles, a compact info panel for advice, and a labelled slot where
upstream puts its viewport / engine sprite / company face. The newsprint *art*
is a base-set sprite set we do not decode into windows, and spec 53 §5 says so.

**Per-type age and display.** `_news_type_data` (`news_gui.cpp:324-339`) gives
each type a maximum age in days — advice lives 150, subsidies 180, economy 30 —
and each a `NewsDisplay` setting. The dispatch (`:768-780`) is exactly: `Off`
sets a status-bar reminder and stops, `Summary` shows the ticker, `Full` opens
the newspaper. The settings are a client preference in `localStorage`, so they
never touch the sim hash, and an out-of-range stored value is ignored rather
than trusted.

**Ticker.** `ShowTicker` over the status bar we already own, on a pure timeline:
scroll in over the first quarter, hold for the middle half, scroll out over the
last quarter. The render loop advances it; `tickerProgress` is monotonic across
the whole run, which the oracle checks.

**Onboarding.** No upstream equivalent — OpenTTD ships a tutorial *scenario*,
not a hint layer, and the scripted tutorial remains Roadmap P4 over the P3 GS
host. U7 is the empty-state ladder that card asks for: six hints from "lay some
track" to "watch the money", each with the command its button runs, shown at
most once, dismissal persisted. **Priority order is the property that matters**
and the oracle pins it: a player with track but no station must see the station
hint, not the track one, even though both describe missing progress.

**QA** (headless, 15/15 checks): a fresh game shows `build-track`; its action
button opens the rail toolbar; dismissing writes `["build-track"]` to storage
and the dismissed hint never returns (the ladder advances to the station hint,
visible in the screenshot). Raising one item per style opens five windows with
five *distinct* layouts, and the type→style mapping reads exactly
`[Thin, Small, Normal, Vehicle, Company]`. Cycling a type in the message-options
window changes its mode; set to Ticker, an accident opens **no** window and its
headline appears in the status-bar ticker instead, then clears itself after its
run. Zero JS errors, 8/8 benchmark scenes clean.

**Gate**: typecheck · lint · **1464 tests** (+31: 31 news-presentation /
onboarding oracles) · determinism 3/3 byte-identical (UI-only; the display
settings and dismissals are both client preferences) · build green · 8/8
benchmark scenes · 15/15 U7 QA checks.

**Deferred within U7** (documented in spec 53 §5): the literal newspaper *art*
(masthead graphics, the company-face sprite) is base-set sprite work, so the
five styles differ in layout rather than in newsprint; `AdviceType`
de-duplication needs a per-vehicle advice channel our news manager does not have
yet; news sounds exist in `_news_type_data` and our audio layer (P17) but were
never wired to the news path; and the scripted tutorial is P4.

### U8 — Touch + responsive (tag v0.57.0-u8)

Spec `docs/spec/54-touch-responsive.md`. The Roadmap v4 U8 card, and the last
phase of RUN U: pointer events on the camera and the pix canvas, pinch-zoom,
menubar overflow and a tablet layout.

**No upstream source.** OpenTTD is a desktop program — no touch path, no pinch,
no responsive layout — so spec 54 is a design document rather than a port. What
the phase inherits is the set of *actions* the gestures must reach: the same
pan / zoom / orbit the mouse already drives, the same tool FSM, the same window
stack.

**Pointer Events replace the mouse path** rather than running beside it.
Browsers synthesise mouse events from touches, so keeping both would handle every
touch twice. `camera.ts`, `pix/canvas.ts` and `main.ts`'s pick/tool handlers all
moved over.

**The gesture model** (`gestures.ts`, pure) is a state machine over active
contacts: one is a drag, two a pinch, and a third does not disturb the gesture in
progress. Two rules make it behave, and both are pinned by the oracle:

1. **The pinch scale is relative to the pinch *start*, not the previous move.**
   A per-move ratio accumulates rounding drift across a long gesture.
2. **Lifting one finger of two re-bases the drag** on the survivor. Without it
   its next move reports a delta from a position it never held, and the view
   jumps by the gap between the two fingers.

**Three bugs, each found by the touch QA.**

1. **A tap could not reach a window.** The pix canvas toggled its own
   `pointer-events` on every `pointermove` and let the canvas receive the event.
   That works for a mouse, which always moves before it clicks — a *tap* has no
   move, so the flag had never been set for that position. Toggling it from a
   capture-phase `pointerdown` does not help either: the browser picks the event
   target before any listener runs. The routing now lives on `window` in the
   capture phase, hit-testing the point itself, and the canvas stays
   `pointer-events: none` permanently.
2. **A drag over a window also panned the camera.** The pix layer consumed
   `down`/`up` but let `move` through — harmless with a mouse, because the
   per-move toggle swallowed it first, and plainly wrong once that toggle was
   gone. Moves are now consumed *while a drag is captured*, which stops the
   camera without swallowing the hover moves the tile picker needs (the first
   attempt consumed every move and broke U3's coverage preview — caught by
   re-running that phase's QA).
3. **The browser claimed one-finger drags as page scrolls.** Without
   `touch-action: none` on the play area, the second `pointermove` of a drag
   never arrived. This was the actual reason touch drags appeared to do nothing.

**Responsive.** Three breakpoints — wide (≥1100), tablet (≥700), narrow — as a
pure classifier the menubar reflects onto itself as a class, so CSS decides the
presentation and there is only ever one menu tree (collapsing must not rebuild
and lose the open/focus state). Tablet hides the menu labels; narrow collapses
the heads behind a hamburger sheet. A coarse pointer gets larger touch targets.

**QA** (headless, 14/14, with real CDP touch emulation): a one-finger drag pans;
a pinch closed takes the distance 141 → 410 and opened brings it back to 82;
lifting one finger of two moves the view 0.0 units on a 5px drag; a touch drag on
a window's title bar moves the window 20,150 → 100,190 **and the camera does not
pan**; and the three breakpoints show full bar / labels hidden / hamburger. All
seven earlier phase drivers were re-run green afterwards (142 checks total).

**Gate**: typecheck · lint · **1485 tests** (+21: 21 gesture / breakpoint
oracles) · determinism 3/3 byte-identical (input-layer only) · build green ·
8/8 benchmark scenes · 14/14 U8 QA checks · U1-U7 drivers all still green.

**Deferred within U8** (documented in spec 54 §5): a long-press equivalent for
right-click-to-cancel (touch users cancel via the `tool.cancel` command);
two-finger rotate, which has no upstream analogue either; hover tooltips, which
need a hover state touch does not have; and the on-screen keyboard question,
which stays open until the pix engine grows a text widget (specs 49 §8, 50 §6,
51 §5).

**RUN U is complete** — U1 through U8 shipped, 1184 → 1485 tests.

## RUN S — Sim completion

### S1 — Cargodist: demand + MCF (tag v0.58.0-s1)

Spec `docs/spec/55-cargodist.md`. GAP_CODE row 1, and the largest remaining sim
gap: `src/sim/linkgraph.ts` has carried a *placeholder* since P11 that recorded
edges from deliveries and split supply proportionally to link capacity. That is
not cargodist — no demand model, no shortest-path routing, no capacity
constraint. This phase replaces it with the real algorithm.

**Demand** (`demands.cpp:160-292`) is ported whole, including the fixed-point
divisor that makes distance matter:

```
scaled_distance = max(0, base + ((dist - base) * mod_dist / 1024))
divisor         = 16 + (accuracy * scaled_distance * 16) / (base_distance * 2)
demand_forw     = (supply * 16) / divisor
```

with `base_distance = IntSqrt(DistanceMaxPlusManhattan(0,0 → maxX,maxY))`, the
quadratic bend applied to `mod_dist > 100` (`100 + over100²/12`), and the
"after enough tries, hand out 1" fallback that stops far-away nodes being
starved entirely. Both scalers are ported: asymmetric takes the supplier's raw
supply, symmetric weighs the *remote* supply in and sets the reverse demand as
well — which is why passenger flows come back.

**MCF** (`mcf.cpp:257-575`) is the annotated Dijkstra plus the two passes.
Passengers, mail and express route by **time**, everything else by **distance**
(`:286-289`), an in-between stop costing a tile or a day. The first pass
saturates shortest paths at `short_path_saturation` percent and allows one
over-capacity path when a destination has had nothing assigned yet; the second
assigns the remainder by the *capacity* annotation, preferring the widest route.

**Determinism.** Upstream runs each job on a background thread and joins it at a
fixed point, so the game state is deterministic even though the computation is
not synchronous. Ours runs synchronously, which is deterministic by
construction — and every container that could affect the result is
iteration-ordered: nodes are indices assigned in ascending station id, the
Dijkstra frontier picks by `(annotation, node id)` so ties are total, and the
demand queues are FIFO over the same ids. No `Map` iteration order and no float
comparison decides a branch.

**The whole subsystem stays behind `DT_MANUAL`**, which is the default, so the
determinism corpus is untouched and a default game behaves exactly as before.
A per-cargo override exists for the same reason upstream has one.

**The old tests pinned the placeholder.** Four `linkgraph.test.ts` cases asserted
capacity-proportional shares — precisely what real cargodist does *not* do. They
are replaced with assertions about what the port actually guarantees: cargo
routes only along recorded links, manual distribution computes nothing, per-cargo
overrides win, `pickDestination` follows the solved shares, and the same recorded
graph solves identically twice.

**Gate**: typecheck · lint · **1521 tests** (+36: 34 cargodist oracles covering
the distance metric, both scalers, the divisor, both Dijkstra annotations, both
MCF passes and flow mapping, plus 2 live-integration cases) · determinism 3/3
byte-identical (`DT_MANUAL` default) · build green · 8/8 benchmark scenes.

**Deferred within S1** (documented in spec 55 §6): NewGRF cargo classes — our
`express` is `!freight`, the same partition for the default cargo set but not
NewGRF-general; per-edge `TravelTime` from real vehicle runs (`refresh.cpp`), so
edge time falls back to `distance × DAY_TICKS`, which is the branch upstream
itself takes for an unmeasured edge; the link *refresher* that predicts links
from a vehicle's orders before it has run them, so a new route takes one delivery
to appear; and per-component job scheduling, where we simply recalculate each
cargo's whole graph per interval. Cycle elimination is replaced by a hard round
bound — cheaper than porting it, and it cannot loop forever.

### S2 — Link-graph overlay (tag v0.59.0-s2)

Spec `docs/spec/56-linkgraph-overlay.md`. S1 made cargodist real; S2 makes it
visible. `MinimapMode.LinkStats` has existed since pU but rendered exactly like
`Routes` — the enum value was there, the flow lines were not (the GAP_SCREENS
`WC_SMALLMAP` "✗" row).

**The colour bucket is the whole visual grammar** (`linkgraph_gui.cpp:299-300`):

```
usage_or_plan = min(capacity * 2 + 1, Usage())
index         = usage_or_plan * 12 / (capacity * 2 + 2)
```

Twelve buckets, and the `capacity * 2` denominator means a link only reaches the
top bucket once its usage is at *twice* its capacity — the scale is deliberately
generous so an overloaded link is unmistakable. The `+2` is what makes a
zero-capacity link safe to divide by, and both that and the clamp for
usage-far-above-capacity are pinned by the oracle. All four `LINK_COLOURS`
palettes are ported as DOS palette indices, resolved through the palette table
V1a already ported rather than hand-copied as RGB.

**Line geometry** (`:302-315`): each link draws a grey base line plus a coloured
line offset 90° to its dominant direction, so the two directions of a
bidirectional link cannot hide one another — the oracle checks that A→B and B→A
offset oppositely, which is the entire point of the rule. A link carrying
several cargoes is dashed. **Station dots** (`:331`) grow with what the station
produces, saturating at 200 units.

**Where it draws.** The overlay paints into the smallmap window's existing
offscreen canvas, over the tile colours — upstream's own layering. The geometry
is produced in *tile* coordinates and mapped to canvas pixels by the same
transform the tiles use, so the overlay follows the smallmap's zoom for free and
the maths stay pure.

**The legend now distinguishes the two modes.** `Routes` describes tiles;
`LinkStats` describes the *lines* (stations / light flow / heavy flow /
overloaded), because they are what the mode is actually showing.

**QA** (headless, 5/5): a three-station network with one link used nine times
and another once; the smallmap opens, its mode pulldown offers Links, and after
switching, a pixel sample of the map body finds coloured flow pixels that are
neither the terrain nor the grey base line. The screenshot shows the two links
in visibly different colours with dots at their endpoints.

**Gate**: typecheck · lint · **1545 tests** (+24: 24 overlay oracles covering the
palettes, the bucket arithmetic and its edge cases, the offset rule, the dot
radius and the geometry builder) · determinism 3/3 byte-identical (presentation
only) · build green · 8/8 benchmark scenes · 5/5 S2 QA checks.

**Deferred within S2** (documented in spec 56 §5): the **viewport** overlay —
upstream shares `LinkGraphOverlay` between the smallmap and the main view, and
drawing into the 3D view needs projected line geometry in the render layer,
which is a larger change than the phase warrants (the smallmap is where the
whole network is visible at once anyway); `planned` usage, which stays 0 until
the link refresher lands (spec 55 §6); per-cargo filtering, where we draw the
union across cargoes; and company colours on the station dots, since we have one
company.


## S3 — Aircraft FTA wiring (v0.60.0-s3, 2026-08-01)

GAP_CODE row 3. The seven airport FTA graphs, the block enum and the
reservation primitive were transcribed and unit-tested back in V3-V3d
(`src/sim/data/airport_fta.ts`) — but nothing ever *drove* them. The live
aircraft tick was a four-state loop (`AtStop → TakingOff → Cruising → Landing`)
holding one shared runway lock, and a plane went from its gate to airborne with
no taxi in between. S3 is the driver.

`src/sim/airport_fta_move.ts` (new, pure) ports `AirportMove`
(aircraft_cmd.cpp:1824-1868) and the terminal allocation (`:2020-2080`). Two
properties of upstream's loop carry all the behaviour:

- **Arrival is `heading == state` on the position's *head* row**, not "there are
  no more edges". Upstream reads `apc->layout[v->pos].heading` — the head of the
  row list — so a plane at a junction that happens to carry a `TERM2` *exit*
  keeps taxiing, while a plane at the terminal node itself stops. Testing every
  row at the position instead (which is what I wrote first) parks planes in the
  middle of the taxiway.
- **A blocked move leaves `pos` unchanged.** The plane waits *on the node*
  rather than being skipped forward, and that is the whole of the queueing
  behaviour: no explicit queue exists anywhere in the model.

`ftaTaxiToTakeoff` / `ftaEnterAirport` / `ftaTaxiToTerminal` wire that into the
tick under the existing opt-in `airportFtaEnabled` flag. A departing plane now
crosses the graph one node per tick (0→1→6→7 on the country airfield) and only
claims the runway when it reaches a TAKEOFF node; a landing plane enters the
destination graph, claims a free terminal, and taxis to it over the following
ticks before it may load.

That reordering changes which plane wins a contended runway, and it should:
with one plane departing and one landing at the same airfield, the lander — who
needs the runway immediately — takes it, and the departer waits at node 6 with
`ftaWaited` climbing. The V6a contention test was updated to assert exactly that,
because the serialisation, not the winner, is what it was pinning.

Terminal allocation keys off the terminal's *own* block (`PARKING_BLOCK`) rather
than "any row heading there". Several graphs have approach rows heading to
`TERMn` that carry `BLOCK_NONE`, and matching those made an occupied terminal
look permanently free — a two-terminal country airfield would have accepted
unlimited planes.

Both flags stay opt-in and default off, so the determinism corpus is untouched
(`ftaPos`/`ftaHeading` are hashed and saved only under the flag).

Gate: typecheck · lint · **1567 tests** · determinism · build · 8/8 screenshot
scenes. Spec `docs/spec/57-aircraft-fta.md`.

**Deferred, documented:** per-tile aircraft position (upstream's FTA nodes carry
map coordinates and the plane interpolates between them — wiring those into the
renderer is a presentation change, not a sim one); helicopter-specific states,
since our aircraft model has no helicopter flag; and `AirportHasBlock`'s
multi-block look-ahead across a whole terminal group.


## S4 — Company lifecycle: bankruptcy, buyout, face, livery (v0.61.0-s4, 2026-08-01)

GAP_CODE row 6, and the largest structural change in RUN S: the sim has run
**single-company since P1**. `SimState` owned one `money`/`loan`/`ledger` and
every command implicitly acted as that company. S4 adds the registry the rest of
the lifecycle needs (`src/sim/companies.ts`), then the pieces that depend on it.

**The two valuations are three numbers, and confusing them is the classic bug.**
Asset value counts station facilities and `v->value * 3 >> 1` per vehicle;
`CalculateCompanyValue` adds money and subtracts the loan; the hostile-takeover
price adds the loan *back* (the investors want it returned), counts a negative
balance as further loan, and adds two years of profit priced off the last four
quarters. Bankruptcy freezes `companyValue(c, includingLoan=false)` — that path
does not hand the buyer the loan — while a hostile bid is priced live and does.

**The bankruptcy clock's threshold is not `money < 0`.** A company is solvent
while `money - loan >= -maxLoan`: net debt within one further loan's worth. Past
that, the counter runs 4 → warn, 7 → offer for sale, 10 → dissolve (i.e. 3, 6
and 9 months of arrears, since the counter increments first).

**The offer rotation is where the subtlety lives.** `bankruptAsked` is a mask,
not a count: the bankrupt company sets *its own* bit first ("don't ask the
owner"), and setting *every* bit is the "asked everyone, give up" sentinel. The
offer goes to the best performer measured on `old_economy[1]` — the last
*completed* quarter — and a company already in bankruptcy proceedings is never
asked to rescue another. `bankruptTimeout -= MAX_COMPANIES` per step is how
upstream converts "this company is ticked once every MAX_COMPANIES ticks" into a
wall-clock quarter, so our `OnTick_Companies` keeps the same round-robin.

`CmdBuyCompany` silently downgrades a hostile bid against a company that already
offered itself to you — otherwise you would pay the higher live price for
something already on the table at a frozen one.

UI: `WC_BUY_COMPANY` (the GAP_SCREENS "✗" row), the livery window with its five
tab groups and per-scheme colour dropdowns, and the manager-face editor. Two
things the QA screenshots caught. The swatches first drew grey because I had
hand-written a `Colours` → palette-index table; `render/palette.ts` already had
the ported `COLOUR_GRADIENT`, so the swatch index is now *derived* from it
(shade 5) and the two cannot drift. And the face controls were labelled by UI
slot, which is wrong — slot 9 is Collar on style 1 and Earring on style 2 — so
each `FaceVar` now carries its own `STR_FACE_*` name.

`GetActiveFaceVars` matters more than it looks: a face with no moustache does
not carry a moustache *style*, so those bits are free and must not be validated
(or given a control). Validating them rejects perfectly good faces.

Everything is opt-in behind `companiesEnabled`, which stays off until a company
window opens; the registry is hashed and saved (v9) only when on, so the
determinism corpus is byte-identical.

Gate: typecheck · lint · **1647 tests** · determinism · build · 8/8 screenshot
scenes · 14/14 S4 QA checks (`tools/qa-s4.mjs`). Spec `docs/spec/58-company-lifecycle.md`.

**Deferred, documented:** face *rendering* (the tables are transcribed and
validated, but drawing needs the OpenGFX face sprites composited in layer order
— a RUN P concern); per-object ownership, so a buyout transfers the balance
sheet and dissolves the target rather than re-owning stations and vehicles;
AI behaviour, since nothing creates AI companies automatically; and
`CmdCompanyCtrl`'s network/allowlist actions, which have no meaning here.


## S5 — Timetable editing (v0.62.0-s5, 2026-08-01)

GAP_CODE row 7. The timetable *engine* landed back in P11e/V1 — lateness,
auto-separation, wait-at-platform — but nothing could **edit** a timetable.
Every leg time was set by the vehicle actually running it, and there was no way
to say what a leg was *supposed* to take.

That gap turns on one distinction S5 had to add first: upstream stores a time
**and** a "timetabled" flag per leg, and `GetTimetabledWait()` returns the time
only when the flag is set. A 40-tick leg the vehicle measured and a 40-tick leg
the player asked for are the same number and not the same thing. Our model
conflated them (0 meant untimetabled), so autofill had no way to know what it
was allowed to overwrite. `TtLeg` now carries both, and the stops-based vehicles
gained `travelTimetabled[]`/`waitTimetabled[]` — absent means the pre-S5
convention, "flagged iff non-zero", so an older save reads back unchanged.

The five commands (`src/sim/timetable_edit.ts` + `commands/timetable.ts`) are
presented one leg shape, so trains (per-order times) and the stops-based kinds
(parallel arrays) share the logic. Three rules worth keeping:

- `CmdChangeTimetable` writes a value *either* when it differs *or* when it is
  non-zero and not yet flagged — that second clause is how the UI confirms an
  estimated time as a timetabled one without changing the number.
- `CmdBulkChangeTimetable` applies via the per-order command, so a leg that
  rejects the change is skipped rather than failing the batch.
- `CmdSetVehicleOnTime` on a group is **not** "zero everyone": it subtracts the
  *worst* lateness from every started vehicle, so the group keeps its relative
  spacing and only the worst offender lands exactly on time. Zeroing each
  vehicle would destroy the separation `CmdSetTimetableStart` set up.

`VehicleTimetableSorter` has a genuinely subtle line: a vehicle not loading at
its ordered station has not reached that entry yet, so its order index is
decremented — and for order 0 that underflows to `UINT_MAX`, deliberately
placing vehicles *heading for* order 0 ahead of those *arriving at* it. We have
no unsigned order id, so the wrap is written out.

Autofill (`:412-450`, and the measurement branch at `:508-538` that V1 omitted)
now runs in the tick. Measured times round **up to a whole GUI second** —
`TICKS_PER_SECOND = 1000 / MILLISECONDS_PER_TICK = 1000/27 = 37` — and the
`timetabled` argument on the write is `autofilling`, which is exactly what makes
an autofilled timetable come out *complete* while ordinary running only leaves
estimates. It turns itself off after one lap, detected by arriving back at the
first order while travelling — unreachable on the first arrival, which returned
earlier at `just_started`.

`WC_VEHICLE_TIMETABLE` renders the alternating Travel/Stay rows with estimates
marked, the scheduled arrival/departure column
(`FillTimetableArrivalDepartureTable`, which stops at the first undeterminable
leg rather than guessing past it), and the change/clear/speed/autofill/on-time
buttons.

The 15-year start limit is measured with `DateAtStartOfYear`, not `15 * 366`:
that is 5479 days. Year 0 is divisible by 400, so it is a leap year and
`dateAtStartOfYear(1)` is 366 — a detail my first test got wrong.

Editing rides on the existing `timetablesEnabled` flag (opening the window is
the opt-in), and the new per-leg state is hashed only where it differs from what
the pre-S5 model implied, so the determinism corpus is byte-identical.

Gate: typecheck · lint · **1725 tests** · determinism · build · 8/8 screenshot
scenes · 9/9 S5 QA checks (`tools/qa-s5.mjs`). Spec `docs/spec/59-timetable-editing.md`.

**Deferred, documented:** `MTF_TRAVEL_SPEED` is stored and validated (rejected on
aircraft, as upstream does) but the vehicle tick does not yet cap speed to it;
unbunching, which we do not model, so the invalidation the commands perform is a
no-op; conditional orders on the stops-based kinds, which have none; and
implicit orders, which we never create.


## S6 — Small orphans: objects, ship depots, convert rail, move sign, .sav slice 2 (v0.63.0-s6, 2026-08-01)

GAP_CODE rows 8/9/10/11 — four unrelated gaps, each small enough that shipping
them separately would cost more in ceremony than in code.

**Generic objects.** `_original_objects` transcribed in id order (transmitter,
lighthouse, statue, owned land, HQ). Two of those already existed here under
other names — owned land is B6's `LandManager`, the HQ is W4's `hqTile` — so the
new placeable ones are the transmitter and the lighthouse, and the table exists
so the ids line up with upstream. `size` is packed and **which nibble is X
depends on the view** (`:226`), so a rotated object swaps its dimensions rather
than needing a second spec. Build cost is the base times the spec's multiplier,
which is why scenario decoration costs nothing.

The slope rule cost me a QA cycle and is worth stating: the *anchor* tile's
slope sets the level, a non-flat anchor raises the allowed height by one, and
every tile of the footprint must reach it — so an object may sit on a slope but
not straddle a change in one. My first pass hand-rolled a corner comparison;
the map already has `tileSlope`, and using it is both shorter and correct at the
map edge. Owned land is the documented exception: any slope.

**Ship depots.** Two tiles, North and South halves of one depot, both of which
must be *flat* water — "no depots on rapids" is the flatness check, and it is
what stops a depot being dropped on a river running downhill. Each tile keeps
the water class it already had, read before the write, so a depot dug into a
canal stays canal and one in the sea stays sea.

**Convert rail / road.** The per-tile walk skips a tile with no track rather
than failing, which is what lets a player drag a box across mixed terrain and
convert only the rails in it. `RailConvertCost` charges a *related* upgrade
(rail↔electric) an eighth of the new track plus any price difference — labour
plus materials — capped at the cost of a full rebuild; unrelated types pay the
rebuild outright. `RoadConvertCost` is the instructive contrast: same type is
**free**, which is exactly why building a road stop over existing road costs
nothing, and otherwise it is build + clear with no discount at all. An
overlapping crossing counts its bits *squared*.

**Move sign** is four lines and no cost, as upstream says: pure eyecandy.

**`.sav` slice 2** adds stations, industries and companies to E4's map-and-towns
import — companies only became importable because S4 built somewhere to put
them. Vehicles and orders are counted but deliberately not placed: their
upstream structs are keyed to a map layout and roster that are not ours, and a
half-placed train is worse than none. The result now reports both what was
imported and what was seen-but-skipped, so the UI can say so rather than
implying a clean load.

Objects are hashed and saved (v10) only once one exists, so the determinism
corpus is byte-identical.

Gate: typecheck · lint · **1775 tests** · determinism · build · 8/8 screenshot
scenes · 7/7 S6 QA checks (`tools/qa-s6.mjs`). Spec `docs/spec/60-small-orphans.md`.

**Deferred, documented:** NewGRF-defined objects and their callbacks;
`CmdBuildObjectArea` (the drag variant over the single-tile mechanism); ship
depots as vehicle *destinations*, which is the ship-order surface rather than
this phase; conversion across tunnels and bridges, which needs both ends handled
together; and `.sav` OTTX (lzma) containers.


## P1 — NewGRF management: Action 14, parameters, load order (v0.64.0-p1, 2026-08-01)

Opens RUN P. We could already *parse* a GRF (P14a/b: container framing, Action 8
identity, Action 0 train overrides) and apply one at boot. What was missing was
everything a player touches: reading a GRF's **declared parameters**, setting
them, ordering several, and seeing why one was rejected.

**Action 14 is a tagged tree, not a record.** Three node kinds — `'C'` branch,
`'B'` binary leaf (uint16 length then bytes), `'T'` text leaf (language byte
then a NUL-terminated string) — each `type:uint8, id:uint32`, with a zero type
byte ending a branch. The ids are four-character tags.

The property that carries the whole design is that **an unknown node is skipped,
not fatal**: a branch is walked to its terminating zero, a text leaf reads a
language byte and a string, a binary leaf reads its own length. That is what
lets an old client load a newer GRF, and it is the one thing that must be right
— without it a single unrecognised tag desynchronises the entire parse.

One endianness trap, and it is not symmetric. Node **ids** are compared against
multi-character literals via `byteswap(ReadDWord())`, which is reading those
four bytes big-endian; the **data** dwords (`LIMI`, `DFLT`, `VRSN`, `MINV`) go
through `ReadDWord` and are little-endian. I wrote both big-endian first;
`tagId()` and `leU32()` now keep them apart by name.

**Parameters are bit fields inside the GRF's parameter dwords.** `MASK` names
the dword, the first bit and the bit count, so several options pack into one —
and `num_bit == 32` is a genuine special case rather than defensive noise,
because the mask `(1 << n) - 1` overflows at 32. `MASK`'s clamps are equally
load-bearing: `first_bit` capped at 31 and `num_bit` at `32 - first_bit`, so a
malformed mask cannot address past the end of its own dword. Values are clamped
to the declared `LIMI` range on write, and `LIMI` itself is rejected when
incoherent (min > max) or when the parameter is a bool.

**Load order is meaning.** The list folds into the roster in order, each GRF's
overrides applied over what the previous ones produced rather than over the base
table — so reordering changes the result, which the QA driver checks end to end
by clicking Move Down in the window and watching which GRF's intro date wins.

The window lists name / grfid / status with move / remove / add / apply, plus a
parameter pane for the selection: a checkbox for a bool, a stepper for a
uint/enum, showing the `VALU` label where the GRF supplied one. There is no
"available GRFs" pane, because a browser has no filesystem scan — the list is
exactly what the user has added through the file input.

Gate: typecheck · lint · **1827 tests** · determinism · build · 8/8 screenshot
scenes · 12/12 P1 QA checks (`tools/qa-p1.mjs`). Spec `docs/spec/61-newgrf-management.md`.

**Deferred, documented:** presets (upstream stores named sets in a config file
we do not have); the online content service; MD5 identity, so two versions of
the same grfid are indistinguishable here; Action 0 decoding beyond feature 0x00
(P14b), so parameters gating house or industry properties are read and stored
but change nothing yet; and Action 0x0B's error severity and message text.


## P2 — NewGRF sprites: Action 1/5 blocks and the override table (v0.65.0-p2, 2026-08-01)

P14/V1 gave us a *base-set* sprite reader and a retro renderer that draws those
sprites as billboards. A NewGRF's own art goes through a different door:
**Action 5** replaces a numbered block of built-in graphics, **Action 1**
defines vehicle sprite sets. Neither was read, so a loaded NewGRF's sprites
never reached the screen.

Real sprites in a GRF are **positional**: `LoadNextSprite` hands each one the
next id from a running counter, and the action in front of them decides what
that counter is. Action 5 points it at a built-in base (`replace = base +
offset`) so each following sprite overwrites a built-in graphic; Action 1
allocates from the GRF's own space. That difference is the whole phase.

The `_action5_types` table needed the `SPR_*_BASE` chain resolved — each base is
`previous + previous_COUNT` from `SPR_OPENTTD_BASE = 4896` — so signals land at
5088, canals at 5328, shore at 5936, one-way road at 6105. An unimplemented type
is **skipped by its sprite count**, not an error, and `SanitizeSpriteOffset`
clamps both ends so a GRF can never write past the block it claimed however
wrong its own numbers are. A `FIXED` block that is too short (a shore block
under 16) is dropped whole rather than partially applied.

The walk that builds the override table has to track the id counter exactly the
way upstream does, which means an action we do **not** handle still consumes its
declared sprites. Skip that and every id afterwards is wrong. It is the same
alignment property Action 14's unknown-node skipping has, and it fails the same
way when missed — so there is a test with an unimplemented block sandwiched
between real ones, pinning that the signal sprites still start at 5088.

**A real bug fell out of building the QA fixture.** Our container-v2 record
reader (P14a) skipped neither the compression byte nor the sentinel first sprite
that upstream skips (`newgrf.cpp:1317-1335`), so the v2 path had never produced
a single record. Nothing caught it because every existing fixture is a v1
container, and OpenGFX is read by a *different* loader (`render/grf_assets.ts`)
that got the framing right. Fixed, with the v2 fixture corrected and three
regression tests that read real v2 records end to end.

`GrfAssets` gained an override map consulted before the climate overlay and the
base set, and the sprite inspector lists every block with its id range, its
loaded count and its truncated tail, plus a probe that says where a given id
will actually resolve from. The QA driver builds a synthetic v2 GRF whose
Action 5 replaces two signal sprites, loads it through the manager, and checks
that `getSprite(5088)` comes back with the *GRF's* pixels rather than
OpenGFX's — the acceptance criterion, end to end.

Gate: typecheck · lint · **1873 tests** · determinism · build · 8/8 screenshot
scenes · 8/8 P2 QA checks (`tools/qa-p2.mjs`). Spec `docs/spec/62-newgrf-sprites.md`.

**Deferred, documented:** Action 1 sprite sets in-world (drawing a NewGRF
*vehicle* needs the Action 2/3 resolver to select a set, and our Action 2
support covers property resolution rather than sprite-group selection);
container-v1 GRFs, whose real sprites are inline rather than in a data section;
Action 5 type 0x0A's recolour maps, since our 2CC remap uses the ported
`COLOUR_GRADIENT` table; and `DupSprite`'s one-way slope duplication.


## P3 — Game-script host: goals, story book, league tables (v0.66.0-p3, 2026-08-01)

GAP_CODE catalogues goals, story pages and league tables as "GS-only" — the
commands exist upstream purely so a *game script* can call them, and we had no
script host. P3 builds the host-side state and its windows, so a script (or, for
now, the console and the QA driver) can post a goal, a story page or a league
update and see it rendered live.

The scripting *language* is not in scope; what P3 provides is the API surface
those commands form, as deterministic, saveable sim state.

**Goals** carry `company = INVALID_COMPANY` for a global goal and a company id
for a private one — that single field is what makes the goal list per-company
without a second collection. The destination is validated on create *and*
revalidated on every `SetGoalDestination`, so a goal pointing at a demolished
industry is refused rather than left dangling. Text, progress and completion are
three separate commands because a script updates progress far more often than it
rewrites the goal.

**Questions** are a modal with up to 18 buttons chosen by a *bitmask*, and two
rules fall out of that: a question with an empty mask is refused (it could never
be dismissed), and an answer naming a button the mask never set is refused too —
a script cannot be told about a button it did not show. The QA driver checks
both ends of that.

**Story pages** carry a `sortValue` that increases with every page created, so
the display order is *creation* order and a page removed then recreated moves to
the end. The `SPET_GOAL` element renders the goal's **current** text rather than
a copy, which is the whole point of the indirection — the QA driver rewrites a
goal and watches the story page follow it.

**League tables** sort on `rating`, higher first, and that is the only ordering
rule: the score string is display-only, so a script can show "£1.2M" while
sorting on the raw number. Ties fall to id, so the order is deterministic.

The host is hashed and saved (v11) only when non-empty, so a game with no script
is byte-identical to one before P3.

Gate: typecheck · lint · **1937 tests** · determinism · build · 8/8 screenshot
scenes · 12/12 P3 QA checks (`tools/qa-p3.mjs`). Spec `docs/spec/63-gs-host.md`.

**Deferred, documented:** the script language itself (upstream embeds Squirrel;
a JS-sandbox host is its own phase); `EncodedString`, so a script cannot use the
built-in string table's formatting; the story buttons' tile/vehicle select
modes, which need a tool-FSM mode reporting back to the host; goal-question
sounds; and the rest of the AI/GS control surface.


## P4 — Built-in tutorial (v0.67.0-p4, 2026-08-01)

The last roadmap phase, and the first thing to *use* the P3 game-script host
rather than extend it.

U7 gave us contextual onboarding hints: a priority ladder of six rules, the
first matching one shown. That closes the "what do I do now?" gap but not the
"walk me through it" one — a hint has no memory, no order and no notion of
having been completed. A tutorial needs all three: step 3 follows step 2 even if
the player happens to satisfy step 4 first, a completed step stays completed
when they demolish what they built, and the goals list and story book *are* the
tutorial's UI so it needs no window of its own.

So the tutorial is a **state machine over the host**, and U7's ladder stays
exactly as it was for free play. Six steps — lay track, two stations, a depot, a
train, orders, a profitable quarter — each posting a goal, updating its progress
line every month, and appending a line to a `Getting Started` story page when it
completes.

Two things make it work rather than merely run. A step is **latching**: the goal
carries the completed state, not the predicate, so tearing up the track after
step 1 is harmless — which is precisely the thing another stateless hint rule
could not do. And the page's active-step element is a `SPET_GOAL`, which renders
the goal's *live* text (spec 63 §3), so the page tracks progress without the
tutorial touching it again.

Thresholds are deliberately low (8 tiles, 2 stations): the tutorial teaches the
*sequence*, and a player who builds a sprawling network still finishes step 1.

The hint card gained a `highlight`: a command id whose control the overlay
outlines, so "open the rail toolbar" points at the button rather than describing
it. The menubar tags each row with its command id and the overlay resolves
against that; an unresolvable target degrades to the hint text alone.

Written in TypeScript against the host API rather than in a scripting language —
upstream ships its own tutorial as a game script precisely because the host API
is enough, and the same holds here. Opt-in via `tutorialEnabled`, off by
default, so the determinism corpus and every existing save are untouched;
stopping removes the goal and the page, leaving no residue.

Gate: typecheck · lint · **1958 tests** · determinism · build · 8/8 screenshot
scenes · 12/12 P4 QA checks (`tools/qa-p4.mjs`, which lays eight tiles of track
in the running game, crosses a month boundary, and watches the tutorial advance
and record the step). Spec `docs/spec/64-tutorial.md`.

**Deferred, documented:** a real script sandbox (running *user* scripts needs a
worker with a message API — its own phase); upstream's own tutorial wording,
since ours is written for this build's controls; branching steps, which would
need a graph and a goal list showing only the reachable branch.


# RUN D — the recorded deferrals

Every phase through P4 ended by writing down what it left out. RUN D works that
list: each phase takes one deferral that a *user* can see the absence of, rather
than one that only shows up in a spec's footnotes.


## D1 — NewGRF vehicle sprites: Action 1 sets in-world (v0.68.0-d1, 2026-08-02)

P2's deferral, first in the queue: "drawing a NewGRF *vehicle* needs the Action
2/3 resolver to select a set, and our Action 2 support covers property
resolution rather than sprite-group selection". Load a vehicle GRF today and its
engines get the GRF's *stats* and OpenGFX's *art* — the one gap a player notices
immediately, because the whole point of a vehicle set is how it looks.

Three things had to line up.

**A sprite set is a range, not an id.** `AddSpriteSets` (internal.h:98-106) lays
set `i` at `first_sprite + i*numents`, where `first_sprite` is the GRF's
sprite-id counter at the moment the Action 1 is read. We already tracked exactly
that counter — spec 62 §4 walks it so the Action 5 override table stays aligned —
so the same walk now also records sets. Sets are keyed *per feature*: set 0 of
trains is unrelated to set 0 of ships, and a later Action 1 for the same
(feature, id) replaces the earlier one, which is how GRFs redefine set 0 once per
engine.

**The same u16 field means two different things.** A real group's
`loaded[]`/`loading[]` entries are Action 1 **set ids**
(`CreateGroupFromGroupID`, act2.cpp:317); a deterministic group's range payloads
are Action 2 **group ids** (`GetGroupFromGroupID`, :296). Our parser stored both
as raw numbers, which turned out to be exactly right — the interpretation belongs
to the resolver, and getting it backwards would have silently drawn whatever
sprite happened to live at the group's index.

**Which set, and which sprite in it.** `ResolveReal` (engine.cpp:1012-1035)
picks the set by cargo fill fraction, `(count × totalsets) / max(1, cap)`
clamped — so a GRF supplying three loaded sets gets empty/half/full art with no
extra machinery. Then `GetCustomEngineSprite` (:1117) indexes it
`base + (direction % num_sprites)` — **modulo**, so a 4-entry symmetric set
covers all 8 directions, which a mask would not.

The property that makes this safe to ship is the fallback. `Train::GetImage`
(train_cmd.cpp:500) attempts the custom sprite and falls all the way back to the
default when the result is empty, so every failure mode — unknown set, empty
group, a variable we do not bind, a decode that fails, a sprite the atlas did not
pack — draws the base-set vehicle rather than nothing. Variables we have no state
for report **unavailable** rather than 0, which routes the group to its error
branch instead of the branch for "zero"; that distinction is the difference
between a GRF taking its fallback art and taking confidently wrong art.

Wagon overrides (Action 3 idcount bit 7) resolve directly instead of through
upstream's consist-assembly cache: every drawn part carries its consist's lead
engine id, and an override whose id list contains it wins over the wagon's own
map. Same result, nothing to invalidate.

On the render side the atlas key space grew a `grf:<grf>:<index>` form, because
a NewGRF vehicle sprite has no global id to key on — an Action 1 set overrides
nothing. Those sprites are packed as a closed set on rebuild for the same reason
the base-set vehicle sprites are (spec 41 §V1c): a vehicle moves every frame, and
the per-frame pass can only look up rects already in the atlas. The set is
bounded by the GRF's own set table, not by the fleet.

Gate: typecheck · lint · **2007 tests** · determinism · build · 8/8 screenshot
scenes · 13/13 D1 QA checks (`tools/qa-d1.mjs`, which builds a container-v2 GRF
with a full Action 1/2/3 vehicle chain, loads it through the manager the window
uses, and checks the eight direction sprites decode from the GRF's own data
section, land in the atlas, and disappear again when the GRF is removed).
Spec `docs/spec/65-newgrf-vehicle-sprites.md`.

**Deferred, documented:** sprite stacking (register 0x100 bit 31 and the 8-slot
`VehicleSpriteSeq`); recolour palettes from register 0x100's low word; the cargo
translation table, so Action 3 cargo types match raw ids; the vehicle callback
surface, `CBID_VEHICLE_COLOUR_MAPPING` included; articulated parts, so var 0x4D
is a true zero rather than a modelled one; random triggers, so a randomized
group's bits never change after resolution; and features other than the four
vehicle ones — stations, houses and industries carry tile *layouts* rather than
plain sprite sets, which is a different resolver.


## D2 — Link refresher: predicted links + per-edge travel time (v0.69.0-d2, 2026-08-02)

Two of S1's four deferrals, and they turn out to be one deferral seen from two
ends. Spec 55 §6 recorded that we build link-graph edges from *deliveries* only,
so a brand-new route does not exist for cargodist until a vehicle has completed a
run over it — and that our edge travel time falls back to `distance × DAY_TICKS`
because nothing measures the real thing.

The window a player sees: set up a route, watch the monthly recalc compute demand
over a graph that does not contain it, and wait. Upstream never has that window,
because `LinkRefresher` walks the order list and creates the edges up front.

**Predicting is not recording.** A predicted edge carries capacity and *zero
usage* — usage is what actually moved, and nothing has moved yet. The update mode
differs too: a delivery is `Increase` (add to what is there), a prediction is
`Refresh` (raise to at least this), which is what makes running the refresher on
every recalc idempotent rather than cumulative. That idempotence is load-bearing:
we run it once per recalc *in addition to* upstream's departure trigger, so a
save loaded mid-route converges without waiting for a departure.

**Travel time is a capacity-weighted average**, not a per-update one:
`travel_time_sum / capacity` (linkgraph.h:60). Every update path therefore scales
by capacity, and the two zero-guards are asymmetric in a way that matters — a
sum of 0 means nothing has ever measured this edge, so a new time applies to the
*whole* resulting capacity; a *time* of 0 means this update carries no
measurement, so the existing average is extended over the added capacity. Miss
either and raising an edge's capacity silently drops its average, which would
quietly re-route every time-routed cargo.

The estimate itself is the time to cross the gap at *half* the consist's max
speed (refresh.cpp:209). A consist whose max speed is 0 creates no links at all —
the division is the reason, but the behaviour is right anyway.

Two things carry the order walk. The **hop set** `(from, to)` is the termination
proof, and upstream says outright that it is a heuristic: the order language is
Turing-complete, so there is no exact answer (refresh.h:51-56). And **`cur` only
advances on stations**, so a depot between two stations is stepped over and the
edge A→B is still created — cargo does travel from A to B, the depot visit
notwithstanding. Conditional orders fork a branch down their skip-to target while
the main walk continues past, because either could be taken; we do that with an
explicit queue where upstream copies the refresher recursively.

`CanLeaveWithCargo` is what makes an "unload all + no load" stop break the chain:
a consist that arrives, empties and cannot reload carries nothing onward.

Opt-in via `refreshEnabled`, off by default, and the *measured* travel time is
gated on the same flag — a non-zero time changes which path the MCF picks for
time-routed cargo, so an existing game keeps its flow solution byte for byte.

Gate: typecheck · lint · **2063 tests** · determinism · build · 8/8 screenshot
scenes · 12/12 D2 QA checks (`tools/qa-d2.mjs`, which builds three stations in
the running game, predicts a route from an order list alone, and watches
cargodist route cargo over it before any vehicle has moved).
Spec `docs/spec/66-link-refresher.md`.

**Deferred, documented:** refit orders (`HandleRefit`/`ResetRefit`,
refresh.cpp:67-129), since our order model has no refit flag — the whole
`RefitDesc` bookkeeping exists upstream to track exactly that, and autorefit's
per-cargo fork follows from it; the full-load capacity estimate (:216-228),
because one of its three arms is `RandomRange`-driven and the recalc must stay
RNG-free; link-graph merging (station_cmd.cpp:4278-4296), which has no meaning
when there is one graph per cargo rather than one per connected component; and
the update *dates*, which upstream uses to expire stale links — ours are rebuilt
from live orders each recalc rather than aged, so the two timestamps are booleans.


## D3 — Company manager face rendering (v0.70.0-d3, 2026-08-02)

S4's deferral, verbatim: *"face **rendering** (the tables are transcribed and
validated, but drawing needs the OpenGFX face sprites composited in layer order —
a RUN P concern)"*. Everything except the drawing shipped in S4 — the four style
tables, the bit accessors, the active-variable mask, the validator — and the
face window has been showing `style 0 / 0x00000000` in a box ever since.

The missing piece is twenty lines (`DrawCompanyManagerFace`,
company_gui.cpp:1120-1161), and four of its properties are things that would be
wrong if guessed.

**Table order is layer order.** The draw iterates the set bits of the
active-variable mask, which are *variable indices* in table order, so the array
order in `company_faces.ts` already was the z-order — hair is listed after nose
for a reason.

**Every layer is drawn at one position.** There are no per-part offsets in the
loop: each face sprite is a full-size bitmap with its own transparent margins,
and compositing is pure overdraw. The whole face is positioned once, by the
*gradient's* dimensions, not by any face part.

**A palette variable draws nothing.** Its `data` is a mask over other variable
*indices*, and its effect is to recolour their sprites. Eye colour is one such
variable pointing at the eye sprites; it has no sprite of its own.

**And the recolours are company colours.** This is what made the phase small.
`PALETTE_TO_BROWN` is 788, `PALETTE_TO_BLUE` 783, `PALETTE_TO_GREEN` 781 — and
`GetColourPalette(colour)` is `PALETTE_RECOLOUR_START + colour` with
`PALETTE_RECOLOUR_START = 775` (sprite.h:188, sprites.h:1589). Subtract:
13, 8, 6 — `COLOUR_BROWN`, `COLOUR_BLUE`, `COLOUR_GREEN`. So the three eye
colours are the *company-colour* recolours, and spec 41's existing 2CC remap
resolves them with no new decode path. Reading `ReadRecolourSprite`
(spritecache.cpp:417-441) first and writing a 257-byte recolour-table loader
would have been a day's work for exactly the same pixels.

The split is `composeFace` (sim, pure: which sprites, in what order, with what
recolour) and `paintFace`/`blitFace` (render: fetch pixels, blit). That keeps
the layer list unit-testable against upstream's tables without a canvas, which
is where 22 of the phase's tests live.

The window falls back to S4's placeholder when the base set has no face art, so
the steppers stay usable on the 3D tier with no OpenGFX loaded — and a missing
individual part is skipped rather than fatal, the same tolerance the D1 vehicle
path takes.

Verified on-device: the portrait draws a real composited manager — hair,
eyebrows, eye colour, nose, lips, chin, jacket, collar, tie — over the gradient,
and each stepper visibly changes it.

Gate: typecheck · lint · **2085 tests** · determinism · build · 8/8 screenshot
scenes · 14/14 D3 QA checks (`tools/qa-d3.mjs`, which composes and paints every
style, checks the three eye colours produce three different bitmaps, and reads
the portrait widget back off the canvas to confirm it is art rather than the
placeholder box). Spec `docs/spec/67-face-rendering.md`.

**Deferred, documented:** upstream's full `GetColourPalette` gradient table for
all sixteen colours, so our gradient uses spec 41's `COLOUR_GRADIENT`; the face
in the news and error windows (`news_gui.cpp:529`, `error_gui.cpp:186`) — the
composer is shared, so each is a call site rather than a feature, but neither
surface has a portrait slot yet; and NewGRF face styles (`FaceSpec`,
company_manager_face.h:113-116), since we carry the four original styles only.


## D4 — Link-graph overlay on the main viewport (v0.71.0-d4, 2026-08-02)

Three of S2's four deferrals, taken together because each is one sentence away
from the others: the viewport overlay, `planned` usage, and the per-cargo filter.

**The viewport overlay was already built.** S2 made `linkOverlayLines` emit in
*tile* coordinates specifically so the drawing surface could vary — the smallmap
maps tiles to canvas pixels with its own transform. The viewport needs the same
list through a different transform, and V2 already has it: `projectToScreen`
(spec 43), which turns a world position into CSS pixels for name plates. So the
overlay is take the same links, project both endpoints, draw. No new geometry, no
new colour rule, no three.js objects. That is what made this cheap now and
expensive in S2 — both halves had to exist first.

The projection adds two things the smallmap never has to think about. A link is
drawn only when **both** endpoints are in front of the camera: one behind
projects to a mirrored point and would draw a line across the screen in the wrong
direction. And each endpoint sits at its tile's terrain height, so a line follows
the ground rather than floating at y=0.

**`planned` stopped being structurally zero.** `Usage()` is
`max(usage, planned)`, which S2 ported faithfully and noted was degenerate
because our edges recorded actual usage only. D2's refresher changed that: a
predicted link has capacity and *zero* usage, and the flow the solver assigns to
it is exactly what it is planned to carry. Feeding that in makes a route read as
busy the moment cargodist chooses it — which is the same window D2 closed, seen
from the UI side. On device the predicted triangle draws in the top colour
bucket, because the whole waiting supply is planned over it.

**The cargo filter** is `AddLinks`' `cargo_mask` (linkgraph_gui.cpp:213-260) as a
set, with one deliberate difference: an **empty set means "all"**, so the pre-D4
default of drawing the union survives rather than becoming "draw nothing". The
filter applies at aggregation, not at draw, so a pair carrying three cargoes of
which one is selected shows *that cargo's* numbers and is no longer dashed —
the dash marks several cargoes on a line, and with one selected there is nothing
to mark.

The painter moved to `linkgraph_paint.ts` and both surfaces call it, which is
what upstream's single `LinkGraphOverlay` shared between the smallmap and the
main window amounts to. The pix manager gained an `underlay` hook so a
full-screen world overlay draws beneath the windows rather than over them.

Opt-in via View ▸ Cargo flow overlay, off by default, costing nothing when off.

Gate: typecheck · lint · **2102 tests** · determinism · build · 8/8 screenshot
scenes · 11/11 D4 QA checks (`tools/qa-d4.mjs`, which builds a spread
three-station network, predicts and solves its flows, toggles the overlay from
the View menu and reads the canvas back to confirm it paints and stops painting).
Spec `docs/spec/68-viewport-linkgraph.md`.

**Deferred, documented:** company colours on the station dots (S2's fourth
deferral, unchanged — we have one company); upstream's separate link-graph legend
window, since ours shares the smallmap's; and occlusion — a flow line crosses in
front of a hill rather than behind it, which is upstream's behaviour rather than
an approximation of it.


## D5 — Orphan completions: order speed limits, tunnel/bridge conversion (v0.72.0-d5, 2026-08-02)

Two deferrals from different phases, both the last thing standing between a
shipped feature and the thing a player expects it to do.

**S5:** *"`MTF_TRAVEL_SPEED` is stored and validated (rejected on aircraft, as
upstream does) but the vehicle tick does not yet cap speed to it."* The timetable
editor accepted a speed limit and nothing obeyed it.

The clamp is one line (train_cmd.cpp:425), and its *position* is the whole
content: it is applied **last**, after the curve limit, the station-approach
ramp, the depot cap and the bridge cap — and is itself followed by a
`cached_max_track_speed` clamp. So an order limit can only ever slow a train,
never lift it past a physical limit however absurd the number. `NO_SPEED_LIMIT`
is `UINT16_MAX`, which is why the clamp needs no branch: `min(max, 65535)` is a
no-op for an unlimited order.

Trains clamp at the raw value; road vehicles and ships clamp at `× 2`
(roadveh_cmd.cpp:484, ship.h:52). That is a unit difference between two speed
scales, not a rounding detail — applying the train form to a road vehicle would
halve every limit. Aircraft have no order clamp at all, which is exactly why
upstream rejects `MTF_TRAVEL_SPEED` on them, and S5 already ported that
rejection.

**S6:** *"conversion across tunnels and bridges, which needs both ends handled
together."* A converted line stopped at the tunnel mouth.

Three rules make it more than "convert this tile too". **Both ends convert
together, once**: a drag box usually contains both, and converting from each
would double-charge, so the pair converts from the lower-numbered end when both
are inside — and when only one is, that end does it and *both* tiles change,
because converting half a tunnel is not a thing. **Occupancy spans**: a train
inside a tunnel is on neither head tile, so `TunnelBridgeIsFree` checks the
interior, and the compatible/incompatible split (rail↔electric can convert under
a train) applies to that span rather than to a head. **The price is by span, not
by track bits**: `(length + 2) × RailConvertCost`, the `+2` being the two heads,
where a plain tile pays per track piece.

The de-duplication needs the box, so it lives in the area walk while the
per-tile function just reports the pair — which keeps the per-tile function pure
and independently testable, and is why the walk owns the "have I seen this end?"
question.

Gate: typecheck · lint · **2123 tests** · determinism · build · 8/8 screenshot
scenes. Spec `docs/spec/69-orphan-completions.md`.

**Deferred, documented:** reservation rerouting on conversion
(rail_cmd.cpp:1690-1697) — upstream reroutes a reserved train whose engine has
no power on the new type, where our occupancy check refuses the conversion
outright, which is the stricter side; `TUNNELBRIDGE_TRACKBIT_FACTOR` in the
infrastructure counter, since our totals use a single scale (spec 36); and
aircraft order speed limits, which upstream does not have either.


## D6 — Cargo classes and the NewGRF translation table (v0.73.0-d6, 2026-08-02)

Two deferrals that turned out to be the same port. S1: *"our `express` is
`!freight`, the same partition for the default cargo set but not
NewGRF-general."* D1: *"the cargo translation table, so Action 3 cargo types
match raw ids."* Both want the `CargoClass` bits and the four-character labels.

**And the S1 note was wrong about its own approximation.** The MCF's express test
is `Passengers || Mail || Express` (mcf.cpp:288-290). Look at the default table:
**goods carries `CargoClass::Express` and `is_freight: true`.** So upstream
routes goods by *time* and our `!freight` approximation routed it by *distance* —
and goods is one of the most-carried cargoes in a normal game. The partition was
not "the same for the default set"; goods is exactly where the two disagree, and
the test suite now pins that (`expect(!goods.freight).not.toBe(isExpress)`).

`is_freight` is a separate field upstream (cargotype.h:85) feeding exactly one
thing — the train freight weight multiplier — and is not a routing property.
Keeping the two independent here is what makes the fix possible at all.

**Translation is indirection through labels.** A GRF names cargoes by index, and
what an index *means* comes from a table chosen in a strict order: the GRF's own
`cargo_list`, else the climate-*dependent* table below version 7, else the
climate-*independent* one. Both defaults hold four-character labels, and lookup
is `index → label → cargo`. That indirection is the whole point — it is what lets
a GRF written for temperate work in arctic, because it says `GOOD` rather than
"slot 5". We carry only temperate, so the two tables hold the same labels with
different indexing; keeping them apart now means adding a climate is data.

The two Action 3 sentinels are checked **before** the lookup: `0xFF` is the
purchase list and `0xFE` (stations and road stops only) is "default, not
available", and 254/255 are also perfectly good table indices — reading the table
first would turn a purchase-list mapping into whatever cargo sits at slot 255.

D1's resolver now matches *translated* cargo, and its variable 0x42 reports the
translation slot as the cargo bit number, which is what a GRF expects to read
back. D1's own tests were updated rather than kept passing: they had been
asserting raw-id matching, which is the behaviour this phase removes.

The express change alters the flow solution, so it rides the same
`refreshEnabled` opt-in D2 introduced — a game that has not opted into the new
cargodist behaviour keeps its routing byte for byte, which the determinism suite
confirms.

Gate: typecheck · lint · **2153 tests** · determinism · build · 8/8 screenshot
scenes. Spec `docs/spec/70-cargo-classes.md`.

**Deferred, documented:** Action 0 feature 0x0B, so a GRF can supply a
translation table but not *define* new cargoes — that is a cargo-roster change,
not a translation one; the two default tables having genuinely different content,
which needs the arctic/tropic/toyland cargo sets; and `SG_PURCHASE` /
`SG_DEFAULT_NA` as resolvable groups, where we recognise the sentinels and
decline to match rather than resolving the buy-menu sprite.


## D7 — NewGRF sprite layouts (v0.74.0-d7, 2026-08-02)

D1's last deferral: *"features other than the four vehicle ones — stations,
houses and industries carry tile **layouts** rather than plain sprite sets,
which is a different resolver."*

A vehicle is one sprite picked by direction. A station tile is a ground sprite
plus a stack of building sprites, each with its own position and 3D bounding
box, some of them children of the one before. That structure is the layout, and
it is shared by every non-vehicle feature — stations, houses, industries,
objects, airports — so porting it once opens all of them.

**One sentinel carries the whole format.** `IsParentSprite()` is
`(uint8)origin.z != 0x80` (sprite.h:44), and that single test decides three
things at once: whether the entry has a bounding box, whether three extent bytes
follow in the stream, and *which register bytes come after that* — because
`TLF_BB_XY_OFFSET` and `TLF_CHILD_X_OFFSET` are **the same bit** (0x10), as are
`TLF_BB_Z_OFFSET` and `TLF_CHILD_Y_OFFSET`. Misjudging parenthood does not
merely misplace a sprite; it desynchronises the byte stream for everything after
it. Upstream also uses the sentinel constructively: the ground sprite is
prepended to the sequence with `origin.z = 0x80` so one loop walks ground and
buildings alike.

**Bit 15 of the *palette* selects an Action 1 sprite** — not a bit of the sprite
field — and when it is set the *sprite* word holds a 14-bit **set index** rather
than a sprite id. Reading it as an id is the failure mode that draws arbitrary
base-set art. An unknown or empty set degrades to `SPR_IMG_QUERY`; only an
unknown *flag* disables the GRF.

**Drawing is two passes, because the action-1-2-3 chain resolves between them —
possibly several times.** `prepareLayout` applies the default offsets and
records which var10 values need resolving; `processRegisters` runs once per
resolved var10 and touches only the entries that named it. Inside that:
`TLF_DODRAW` drops an entry by setting its sprite to **0**, and the palette pass
explicitly re-checks `sprite != 0` first, so a dropped entry cannot be revived by
its palette. And a register offset is masked to **int16** before its range
check, so a register holding 0xFFFF is −1 rather than 65535 — get that wrong and
a small negative offset becomes an enormous positive one that paints a question
mark.

Also pinned: bit 6 of the sprite count means "flags follow", which is why a
layout can never carry 64 or more building sprites — the field is six bits. And
the consistency check, which decides whether a layout can be offset as a unit or
whether each sprite must be range-checked against its own set size.

Gate: typecheck · lint · **2200 tests** · determinism · build · 8/8 screenshot
scenes. Spec `docs/spec/71-sprite-layouts.md`.

**Deferred, documented:** *drawing* a station from a layout — the tile renderer
needs parent/child bounding-box placement in the 3D view, a render-tier change
the size of D1's atlas work, and it now has a parser to build on; Action 0
feature 04's other properties (platform counts, class ids, callback flags), this
being the layout format only; multi-chain var10 resolution, where we parse and
expose the var10 set but resolving the layout once per value is the renderer's
loop; and construction stages, which have no consumer yet.


## D8 — NewGRF station tile layouts, drawn (v0.75.0-d8, 2026-08-02)

D7's own deferral: *"drawing a station from a layout — the tile renderer needs
parent/child bounding-box placement in the 3D view."* D7 delivered the format;
D8 delivers a loaded station GRF actually changing what a station looks like,
which is the first time a NewGRF's **non-vehicle** art appears in the world.

**Property 09 is not the general layout format.** Station layouts predate it
(spec 71 §4) and depart from it in four ways, each of which breaks the parse if
missed:

- entries end at a **terminator** (`delta_x == 0x80`), not a count — and `0x80`
  is the same value that marks a *child* sprite in the general format, so a
  station layout has no child sprites at all and every entry reads three extent
  bytes (upstream's "no relative bounding box support");
- `invert_action1` is **true** for building sprites and false for the ground, so
  a *clear* bit 15 selects the GRF's own sprite. Reading both the same way makes
  every building sprite resolve into the wrong space;
- there is no flag word, hence no registers, and `consistent_max_offset` is set
  to `UINT16_MAX` outright — the spritesets are not known at parse time;
- a **zero dword** means "use the built-in layout", indexed `t % 8`, which is how
  a GRF says "tile 3 is a normal platform" without restating it.

The layout count must be even: layouts alternate X-axis and Y-axis, so an odd
count has its last entry dropped rather than being taken as either.

**Prop 0E is confusingly named.** Prop 09 defines what a *tile* looks like; prop
0E ("custom layout") defines which of those each position in an `N × M` station
uses, keyed by `(platforms, length)`. Bit 0 of every byte is forced to zero at
load, because the axis comes from the station's orientation, not the layout.

Selection is `renderdata[grid[p * length + l] * 2 + axis]` — the `× 2 + axis`
being prop 09's alternation. Position within the station is derived from the
station's own platform tiles (the map stores the id per tile but not the place),
and every station takes spec 0 because our build command has no station-class
picker yet.

Fallback is total, as everywhere in this run: no GRF, an unparseable layout, an
index past the end, an explicit `builtin` marker, or a layout whose every sprite
failed to resolve — each draws the built-in platform. The renderer's atlas grew
a per-instance `key`, so a station sprite with no global id packs under
`grf:<grf>:<index>` exactly as D1's vehicle sprites do.

Gate: typecheck · lint · **2230 tests** · determinism · build · 8/8 screenshot
scenes · 14/14 D8 QA checks (`tools/qa-d8.mjs`, which builds a station GRF with
two tile layouts, places a 2×3 station in the running game, and checks the tile
resolves to a ground piece plus a `grf:` building sprite that reaches the atlas
— and returns to the built-in platform when the GRF is removed).
Spec `docs/spec/72-station-layouts.md`.

**Deferred, documented:** station Action 2/3 resolution, so a layout can be
*selected* by a VarAction2 chain on station variables — that needs station
variables, its own port; a station-class picker in the build command, which is
why every station takes spec 0; waypoints, which share the format but not the
placement; and the 3D-tier station renderer, which keeps its models — these
layouts draw in the retro tier, where sprites are the presentation.


## D9 — Vehicle callbacks and sprite stacking (v0.76.0-d9, 2026-08-02)

Two of D1's deferrals — *"sprite stacking (register 0x100 bit 31 and the 8-slot
`VehicleSpriteSeq`); recolour palettes from register 0x100's low word"* and
*"the vehicle callback surface, `CBID_VEHICLE_COLOUR_MAPPING` included"* — turn
out to be one port, because they share a mechanism: a resolved chain either *is*
a sprite group or *is* a callback result, and register 0x100 is how the resolver
hands extra information back either way.

D1's VarAction2 already produced the calculated branch and **discarded** it,
because a callback value is not a sprite. D9 stops discarding it. That is the
whole of `GetVehicleCallback`: the same Action 2/3 chain, asked a question, with
`CALLBACK_FAILED` (0xFFFF) meaning the chain ended in a sprite group instead —
a value no 15-bit callback can produce, so "the GRF declined" is always
distinguishable from "the GRF said 0".

**Stacking reuses the resolver eight times.** The stack index rides in
`callback_param1`'s high byte, which the GRF reads as variable 0x10, so each
layer is a separate resolve of the same chain and no new byte format exists.
Register 0x100's low word is that layer's palette (zero meaning *default*
recolouring, not palette 0), and **bit 31 continues the stack**. Without
`EngineMiscFlag::SpriteStack` (bit 7) the register is forced to zero, so the
loop ends after one layer whatever the GRF wrote — which is why the renderer can
call the stacking path unconditionally.

**Colour mapping packs two things into one 16-bit result**: bits 0-13 are the
recolour sprite and bit 14 means "and *also* apply the company livery". Upstream
notes `PAL_NONE == 0`, so a bare `0x4000` coincides with "no palette" — which is
exactly why the bit-14 branch falls through to the livery rather than returning
the map.

**A real gap found on the way.** Global variable **0x1A is the constant −1**
(`newgrf_act0_globalvar.cpp:500-502`), and we had it unbound. It is how a
VarAction2 loads a literal — AND the constant with the mask you want — so every
group that *stores* a constant, which is precisely how register 0x100 gets
written, was taking its error branch instead. The stack test failed on it, which
is the test doing its job: the fixture was right and the VM was wrong.

Callbacks are presentation-only here — a result never re-enters the sim — so
nothing needed a determinism gate.

Gate: typecheck · lint · **2252 tests** · determinism · build · 8/8 screenshot
scenes. Spec `docs/spec/73-vehicle-callbacks.md`.

**Deferred, documented:** callbacks that change *simulation* state — `LENGTH`,
`REFIT_CAPACITY`, `ARTIC_ENGINE`, `ALLOW_WAGON_ATTACH`, `MODIFY_PROPERTY` — which
we resolve and expose but do not act on, since acting changes consist geometry,
capacity and buy rules, each with its own gate; `callback_mask` (Action 0
property 0x17), where upstream only calls a declared callback and we attempt the
resolve and read a non-callback result as failure — slower, never wrong;
`CBID_VEHICLE_32DAY_CALLBACK`, which needs a periodic sim hook; and registers
0x101+, the multi-value results.


## D10 — Container-v1 GRF sprites (v0.77.0-d10, 2026-08-02)

P2's deferral: *"container-v1 GRFs, whose real sprites are inline rather than in
a data section."* Our v1 walk *skipped* real sprites — advancing past them so
pseudo-sprites stayed aligned — and never decoded one, so a v1 GRF's Action 5
overrides and Action 1 sets parsed correctly and then had no pixels.

That matters more than it sounds. **Most third-party GRFs in circulation are
container v1**, because v2 is the newer format and old sets were never reissued.
D1, D8 and D9 all resolve *to* a GRF sprite index, and for a v1 file every one
of them resolved into an empty data section.

The format's own shape is small: the size field is a **word** in v1 where v2 has
a dword; the sprite header is `type, height u8, width u16, x i16, y i16`
(height one byte, width two — the reverse of what a symmetric reader guesses);
and v1 is always 8bpp palette, with no colour-format byte at all. The decoder is
the same run-length scheme, and its one version-dependent part — the
transparency row-offset table's u16-vs-u32 width — was already parameterised.

**And it found a real bug in code that had shipped ten phases earlier.** The
record walk skipped a real sprite by `size + 7`. Upstream's `SkipSpriteData`
(spritecache.cpp:104-123) shows why that is only half right:

```
if (type & 2) skip(num)          # compressed: num IS the encoded length
else          walk the RLE       # uncompressed: num is the DECOMPRESSED size
```

So `size - 8` means two different things depending on one bit, and for an
uncompressed sprite the encoded extent can only be found by *decoding* it. The
old skip was correct for compressed sprites and wrong for every other one —
which desynchronised the record walk, and with it every sprite id the Action 5
override table depends on. Every existing fixture happened to use compressed
sprites, which is why nothing caught it until a test wrote an uncompressed one.

That is the same shape as P2's own discovery (the v2 framing that had never
produced a record because every fixture was v1): a format path with no
representative fixture is a path with no test, however green the suite looks.

`GrfAssets` grows a v1 mode rather than a second class — it indexes the inline
sprites by file-order index, which is the address D1, D8, P2 and D9 all already
use, so nothing above it changed.

Gate: typecheck · lint · **2275 tests** · determinism · build · 8/8 screenshot
scenes. Spec `docs/spec/74-container-v1.md`.

**Deferred, documented:** 32bpp and zoom levels in v1, which the format does not
have; `SpriteType::MapGen`'s `ZoomLevel::Min` path, with no consumer here; and
v1 recolour sprites, which the record walk classifies as pseudo-sprites where
the Action parser expects them — decoding one *as a palette* is D3's deferral,
not this one.


## D11 — Advanced station sprite layouts (v0.78.0-d11, 2026-08-02)

D7 ported the general tile-layout format; D8 drew stations from property 09. But
prop 09 is the *old* way — property **0x1A** is the one that uses D7's format,
and it is what every station set written this century targets.

The gap is not cosmetic. Prop 09 cannot express any of: `TLF_DODRAW` (hide a
sprite from a register, so one layout serves a platform with and without its
shelter), `TLF_SPRITE`/`TLF_PALETTE` (offset or recolour from a register, so one
sprite set covers an animation or a colour range), **child sprites** (prop 09 has
none at all — its terminator *is* the child marker, spec 72 §1), or var10 chains.
So D11 is a small amount of code that is the difference between loading a station
set from 2005 and one from 2015.

Two parse differences from prop 09. Each tile is **length-prefixed** by a byte
where prop 09 runs to a `0x80` terminator — which is why the two are separate
entry points rather than one function with a flag: their contents are
indistinguishable, only the property tells them apart. And `use_cur_spritesets`
is false, because the Action 1 sets are not known when the property is read, so a
custom sprite keeps its *set index*; D7's parser already took `sets: null` for
exactly this case.

Both properties clear `renderdata` before writing, so a GRF setting one then the
other keeps only the later — which falls out of the walk's ordering rather than
needing code.

Register *evaluation* stays deferred: D7's `prepareLayout`/`processRegisters` are
built and tested, and what is missing is the action-1-2-3 chain that supplies the
register values (station Action 2/3, spec 72 §5). Until then an advanced layout
draws its base sprites — which is exactly what upstream draws when every register
reads zero, and a correct rendering of any layout whose GRF does not use the
register features.

Gate: typecheck · lint · **2288 tests** · determinism · build · 8/8 screenshot
scenes · D8's own QA driver still 14/14 (the two layout properties coexist).
Spec `docs/spec/75-advanced-station-layouts.md`.

**Deferred, documented:** register evaluation, per above; prop 0x1B (minimum
bridge height) and prop 0x19 (road routing), both of which upstream reads and
does not implement either.


## D12 — Station variables and Action 2/3 resolution (v0.79.0-d12, 2026-08-02)

D8 and D11 ended on the same deferral: *"a station's layout can be **selected**
by a VarAction2 chain on station variables — that needs station variables, its
own port."* This is that port.

**`GetPlatformInfo` is the variable stations live on**, and it is one bit-stuffed
dword with three properties a reimplementation gets wrong by default. The
**X-axis swap comes first**, so the packed `length` and `platforms` are along the
station's own axis rather than the map's — skip it and every X-axis station
reports its dimensions transposed. **Both distances are reported**: bits 0-3
count from one end and 4-7 from the other, which is exactly how a GRF draws
different art on a platform's first and last tile without knowing its length —
it tests one nibble for zero. And every field **saturates at 15**, so the far
nibble stays 0 at the far end however long the platform is.

**The purchase list returns real numbers, not "unavailable".** With no station
upstream answers `0x02110000` for every platform variable — one platform, one
tile, gfx 2 — because a GRF's buy-menu preview reads exactly that. Reporting
unavailable there would send the preview down its error branch, which is the
kind of thing that renders as a question mark and looks like a decode bug.

**The cargo threshold splits the two sprite lists into two ramps**: below it the
station animates through `loaded` (empty→busy), above it through `loading`
(busy→overflowing). That is a *different meaning* from the vehicle case (spec 65
§3), where `loading` means "at a stop" — here both are cargo ramps and the
threshold is the GRF's own dial. The amount is clamped to `0xFFF` before the
division, which is what guarantees the numerator cannot exceed `4096 - threshold`
and so needs no second clamp.

**The first mapped cargo with anything waiting wins** — in the GRF's mapping
order, not the largest amount and not the station's order. A GRF that maps coal
before passengers shows its coal art whenever any coal is present.

D11's register pass now runs (`GetCustomStationRelocation`, :622-640), and
upstream is explicit that it must run *whatever* the resolve returned — the
register operations matter even when the sprite offset is unused. The register
*values* still come from a chain we do not have, so they read zero; what this
buys today is the layout walk being correct, and the values arrive with the
chain.

Gate: typecheck · lint · **2324 tests** · determinism · build · 8/8 screenshot
scenes · D8's QA driver still 14/14. Spec `docs/spec/76-station-resolution.md`.

**Deferred, documented:** the nearby-tile variables 0x66-0x6B, which need
`GetNearbyTile`'s parameter decoding and a per-tile spec index we do not keep;
rail continuation (0x45), which needs the eight-neighbour track scan and which no
default GRF branches on; animation (0x4A and the triggers), needing a per-tile
frame counter; random triggers, so a randomized group resolves on bits that never
change; and `DivByStationSize` / `cargo_threshold`, which come from Action 0
properties we do not yet read.


## Verification pass — deep check of RUN D, docs re-baselined (2026-08-02)

Not a phase: a full re-verification of the tree at `v0.79.0-d12`, plus the doc
maintenance twelve phases of shipping had left behind.

**The gate re-ran clean before any change** — 2324 tests, determinism 3/3,
typecheck, lint, build, 8/8 screenshot scenes. The 98 modified files in `git
status` were line-ending churn against `.gitattributes`' `text=auto eol=lf` and
`core.autocrlf=true`; only `STATUS.md` had a content change.

**Two real defects in D10's container-v1 walk**, both in `src/sim/newgrf.ts` and
both found by going back to `spritecache.cpp` rather than trusting spec 74's
summary of it:

*The skip length is not the decode size.* `readRecords` substituted
`width * height` when an uncompressed sprite's payload was zero. Upstream passes
`num - 8` to `SkipSpriteData` unconditionally (`:652`) — there is no
`width × height` branch on the skip path at all; that quantity is what a
*compressed* sprite decodes to. Since `SkipSpriteData`'s loop is
`while (num > 0)`, a zero payload consumes nothing, and our substitution walked
into the following record. That desynchronises every sprite id after it — the
same failure mode D10 was written to fix, reintroduced at a different size — and
it disagreed with `readV1Sprites`, which reads the same byte positions with the
correct value. The two walks are supposed to agree by construction (spec 74 §4),
and for a zero-payload sprite they did not.

*Signed counters make corrupt input look valid.* `skipRleData` let an over-long
back-reference drive `left` negative, ending the loop and returning a short
extent as though it had succeeded. Upstream's `num` is unsigned: the same input
underflows it and the loop reads to EOF, which is a failure. The literal-run
branch already had the explicit `size > left` check; the back-reference branch
needed the same one, and a port with a signed counter cannot get it for free.

Both now have oracles in `test/sim/container_v1_d10.test.ts` (2324 → **2326
tests**); the pre-fix code passed neither. Spec 74 §2 gained the two rules as
prose so the next reader does not have to re-derive them, and PROVENANCE.md has
the row.

**Docs re-baselined against the tree, not against claims.** Twelve phases had
closed rows that `GAP_CODE.md`, `GAP_SCREENS.md` and `ROADMAP.md` still listed
as open. Each was re-checked by grep before editing: cargodist "absent" (S1 +
D2), company face/livery/rename/give-money/takeover "missing" (S4, sprites D3),
the league table "partial" (P3), `WC_COMPANY_INFRASTRUCTURE` "missing"
(v0.40.2), the linkgraph legend "missing by feature-absence" (S2 + D4), aircraft
FTA "deferred" (S3), and the command tally of 66 (now **124**, of which 23 are
the GS runtime). Spec 60's tunnel/bridge conversion deferral was closed by D5
and is struck. ROADMAP gained the RUN D ledger it never had — the run was
executed off PROGRESS entries alone.

The correction that mattered most in the doc pass was the opposite direction:
GAP_CODE row 11 claimed "Convert rail/road" shipped in S6. Only `convert_rail`
exists; `CmdConvertRoad` was never written, and the row had been hiding it since
S6. It is now listed among the open items.

**Still open, in order:** NewGRF features beyond vehicles and stations
(houses/industries/objects/canals/airports — the Action 0/1/2/3 machinery is
general after D7-D12, each feature needs its property table and variable scope);
the untrusted-script sandbox from P3; register *values* for advanced station
layouts; the small command orphans above; localization; `.sav` OTTX/lzma.
Externally gated and not ours to finish: WebGPU + real-GPU perf pass, licensed
base-set assets, public-repo deploy.

Gate: typecheck · lint · **2326 tests** · determinism 3/3 · build · 8/8
screenshot scenes.


## H1 — main.ts decomposition (Roadmap v5, 2026-08-02)

Roadmap v5 opens with the tree's top structural liability: `src/app/main.ts` at
**3077 lines / 142 KB**, one function holding the boot flow, the scene, every
window opener, the tool wiring and the frame loop. Every run edits it, so it is
first — and the phase is explicitly *zero behaviour change*.

**The window openers were most of it.** 1113 lines of `__open*` closures,
assigned onto `window` in one `Object.assign` so the QA drivers could address
them by name, each closing over `sim`/`map`/`pixMgr`/`openOnce`/`submitCmd`.
They are now `src/app/windows/game_windows.ts`, built from a `WindowContext` —
the handful of things they actually need — and returned as one enumerable
record. main.ts installs that record on `window`, so the 22 CDP drivers are
unaffected.

The extraction moved the text rather than retyping it: the openers are the same
lines, re-indented one level. Three mechanical rewrites: `gwin['__openX']` became
`R['__openX']` (the same lazy indirection, through the registry rather than a DOM
global), and the two *mutable* locals the openers write — `highlightStation` and
`pendingInsert` — became accessors on the context, so main.ts keeps ownership of
the value while the windows drive it.

**Three smaller modules carry the parts with real invariants.** `boot.ts` takes
`autostartConfig` and the world-building body of `boot` — pure parsing and pure
sim construction, no renderer, so both are testable headlessly. `loop.ts` takes
the frame loop's *timing* core: `FrameClock` (delta + windowed fps) and
`SimStepper` (the fixed-rate accumulator, the R1.7 backlog cap, the catch-up
guard). The render half of `loop()` stays — it touches a dozen renderers, and
separating it would be moving code rather than decomposing it.

`events.ts` is the one *new* thing: a sim-event fan-out bus. main.ts already
polled for these — diffing the news log on the day boundary, watching
`townManager.buildVersion` — and each consumer invented its own diff. The bus
does it once and emits `news` / `town-built` / `vehicle-crashed` /
`station-built|removed` / `industry-opened|closed`. It reads sim state rather
than being called from it, so `src/sim` stays headless and no subscriber can
perturb a tick. J1's sound bus is its first real consumer.

**The size cap is the point.** `test/app/structure.test.ts` fails if main.ts
passes 2400 lines, if a `__open*` assignment reappears in it, if any opener
main.ts calls through `gwin` is missing from the registry, or if the extracted
modules import three.js or touch the DOM. Without it the file would simply grow
back — nothing stopped it the first time.

main.ts: 3077 → **2113** lines. Gate: typecheck · lint · determinism 3/3 · build,
plus 40 new tests (loop 12, events 11, boot 9, structure 8).

**Note on the suite:** eight `test/sim` tests time out at vitest's 5000 ms
default on this box under load. Verified pre-existing — `town.test.ts`'s "towns
grow over time" fails identically on a clean checkout of `v0.79.1`, with H1's
changes stashed. Not H1's, and not fixed here; recorded so the next run does not
re-diagnose it.


## H2 — QA consolidation + golden images (Roadmap v5, 2026-08-02)

Twenty-one one-off CDP drivers had accumulated in `tools/` across RUN U/S/P/D.
Each was written for its phase gate, run by hand once, then never again — they
were deliberately outside `package.json`, so nothing executed them and a later
phase could break one silently. STATUS.md listed five as passing, which were the
five someone remembered to type.

**They already shared a contract.** Every driver prints `PASS  <name>` /
`FAIL  <name>  — <detail>` and a `N/M checks passed` tally. `tools/qa-run.mjs`
parses that rather than requiring twenty-one rewrites: it discovers every
`qa-*.mjs`, runs them against one dev server, aggregates the checks and exits
non-zero if any fails. `npm run qa:drivers`.

One distinction is load-bearing: a driver that printed **no** checks and exited
non-zero is a *harness* failure, not a clean run of zero checks. Without that, a
missing Chrome makes all 22 report 0/0 and the whole run looks green.

**The golden-image diff is the check `qa:screenshots` could never be.** That
harness proves a scene *rendered* — draw calls happened, no console errors, the
PNG is not blank. It cannot tell you the scene rendered the *same*: a regression
that turns every roof black draws exactly as many triangles. `tools/golden.mjs`
compares each shot against a committed baseline.

Perceptual, not byte-exact, and deliberately so. SwiftShader is not bit-stable
across runs — dithering, driver rounding, and our own day-night cycle move
low-order bits every time. A byte comparison would fail on every run and be
switched off within a week, which is worse than no check at all. So: per-pixel
RGB distance, a pixel counts only past 24/765, and a scene fails only if the
*share* of differing pixels passes 1%. Blessing a baseline is explicit
(`npm run qa:golden:bless`), because that is the step where a real regression
gets frozen in if it is done carelessly.

The PNG reader is ours (`tools/png.mjs`) — 8-bit RGB/RGBA, no interlace, which is
all `Page.captureScreenshot` emits — and it is the riskiest part, since a
mis-handled row filter would make every comparison meaningless while looking
fine. So the tests encode fixtures with each of the five filter types and
round-trip them; the encoder writes filter-0 rows by default precisely so that
decoding a filtered image exercises the decoder rather than mirroring it.

Gate: 39 new tests over the parser, the verdict rule, the comparison and the
decoder. `npm run qa` chains screenshots → golden → drivers.

**Deferred, documented:** the baselines themselves are not committed — they must
be blessed from a run on the owner's box, since this one's SwiftShader output is
not the reference; and CI wiring for `qa:drivers`, which needs a Chrome and a dev
server that the current CI has neither of.


## H3 — Autosave + save slots (Roadmap v5, 2026-08-02)

Upstream autosaves every N minutes into `save/autosave/`. We had no autosave at
all: the only way to keep a game was Ctrl+S, which downloads a `.sav.gz`. A
closed tab lost everything.

**The cadence is real time, not game time** (`openttd.cpp:1289` builds it as a
`TimerGameRealtime`), and that is the part a reimplementation gets wrong by
instinct. It fires every N wall-clock minutes whatever the game speed — 4×
fast-forward does not autosave 4× as often — and a **paused game still
autosaves**, which is why our tick sits before the pause check rather than inside
it.

`ChangeAutosaveFrequency` has a `reset` flag, and without it the elapsed time
carries over: shortening the interval below what has already elapsed fires
*immediately*. Upstream documents that at `:1305-1313` as intended, so it is
ported as intended rather than smoothed over.

**The ring is pre-incremented** (`fios.cpp:740`): `if (++number >= max) number =
0`. `number` starts at -1, so a fresh session writes slot 0 and a resumed one
continues after the highest slot found — which is why we read the slot list at
boot rather than restarting at 0 and overwriting the newest autosave. With
`max_num_autosaves` at its minimum of 0 the comparison is always true and every
save lands in slot 0; that falls out of the arithmetic, so it is not
special-cased.

**Storage is ours, and only storage.** IndexedDB, not localStorage: a 256² save
is well past the ~5 MB string budget, and IndexedDB stores the `Uint8Array`
without a base64 round-trip. Downloading a save is untouched — that is still how
a save leaves the browser.

Two additions have no upstream counterpart because they answer browser failure
modes. A **crash-recovery slot** written on `visibilitychange`, the last event a
closing tab reliably delivers — upstream's `autosave_on_exit` covers the
deliberate exit, and a browser has no hook for the other kind. It gets its own
reserved slot so it cannot evict a periodic autosave. And slots are **named**:
game date, kind and age, because "autosave3" tells a player nothing about which
save it is.

Loading a slot reloads the page and picks it up on the way through boot, rather
than calling `startGame` twice. `startGame` builds the renderer, the scene graph,
the window stack and the GL context and has no teardown counterpart, so a second
call would leave the first game's renderer alive behind the new one.

Gate: typecheck · lint · 28 H3 tests (interval resolution, the no-reset
carry-over, ring wrap/resume/zero-size, slot description) · determinism 3/3 ·
build. Spec `docs/spec/77-autosave-slots.md`.

**Deferred, documented:** `autosave_on_network_disconnect` (multiplayer stays
prototype per Roadmap v5); a settings-tree row for the interval, which is a
header button on the slot window today; and quota-pressure eviction — a failed
write is reported and the previous slot left intact, rather than deleting old
slots to make room.


## H4 — Localization framework (Roadmap v5, 2026-08-02)

Every player-visible string in the tree was a TypeScript literal at its use
site. That was an intentional substitution — ROADMAP records "we use TS strings,
not `lang/`+string-ids" — and it was the last structural UI gap. H4 builds the
framework and migrates the core windows; the remaining call sites are a
checklist drained through later runs, so a half-migrated tree is this phase's
expected end state rather than a defect.

**We read `lang/*.txt` directly.** Upstream compiles them into a binary pack
with `strgen`; a browser has no build step between the source file and the
running game, so the binary encoding would buy nothing. Reading upstream's own
grammar means `english.txt` can be lifted unmodified and a translator's file
needs no conversion. What gets ported is the *semantics*: id resolution, the
parameter commands, plural and gender selection, and the number formats.

**Four things in the plural table are not what a general rule produces**, and
each is the kind of detail a tidy reimplementation silently loses:

- **Form 3 (Latvian) has its cases out of order** — `0` is *last*, not first.
  Upstream's comment calls this "hysterical reasons" (`strings.cpp:685`). Sort
  it into the obvious order and every Latvian zero is mistranslated.
- **Form 11 is not plurality at all.** Korean has no plural; the mechanism is
  reused to pick the right particle for how the *digit is pronounced*
  (`:733-756`), so its two cases are consonant- and vowel-ending digits.
- **The absolute value decides** (`:659`), so −1 items is singular.
- **A wrong-length word list is not fatal.** Upstream pads or truncates to the
  form's count and warns (`strgen_base.cpp:252-267`), because a partially
  translated file must still compile. We do the same at format time — which is
  exactly what makes an English `{P house houses}` render correctly under a
  three-form Russian pack.

**`{P}` reads the parameter last *consumed*, not the next one.** That is what
makes `{NUM} {P item items}` agree with its own number instead of eating the
following argument (`ParseRelNum`, `strgen_base.cpp:175-186`); an explicit index
overrides it. Get this backwards and every argument after the first plural in a
string is shifted by one — which renders as plausible-looking wrong text rather
than as an error.

**A missing id renders as `[STR_THE_ID]`.** Not an empty string, which looks
like a layout bug and sends the report to the wrong place, and not a throw,
which takes down a window over a cosmetic problem. Upstream's equivalent is
`strgen` refusing to build the pack at all; we have no build step, so the check
moves to render time and degrades instead.

The number formatter takes its separator from the *pack*, not from the browser
locale (`FormatCommaNumber`, `:512-514`) — an English pack groups the English
way whatever the OS is set to, which is what keeps a screenshot reproducible.

Migrated so far: the save-slot window and its ages (H3's, now pluralised
properly), the town directory and local-authority pane, the station list and
view, vehicle names and status lines, and the error dialogs a player actually
meets. `src/sim` gains nothing — strings are presentation, the sim records typed
events, and no formatter output re-enters the sim.

Gate: typecheck · lint · **70 H4 tests** (every plural form's boundaries, the
pack grammar, the formatter, `str()` fallback) · determinism 3/3 · build.
Spec `docs/spec/78-localization.md`.

**Deferred, documented:** the remaining ~90% of call sites, which is the
checklist; `{G}` gender selection, which resolves to the first word because our
English pack declares no `##gender` — the same thing upstream's English build
produces, but a gendered pack would need the parameter to carry a gender;
`{STRING.case}` case selection, for the same reason; `{DECIMAL}`/`{DATE_*}`/
`{CARGO_*}`, which have no migrated call site yet; and a language picker in the
settings tree — `loadPackText` exists and nothing calls it from the UI.


## N1 — Non-temperate industry and cargo rosters (Roadmap v5, 2026-08-02)

RUN N ports the remaining NewGRF features; N1 comes first because it is data,
and because N5's NewGRF industries should be climate-general from their first
line rather than retrofitted.

We shipped 11 industries and 11 cargoes, all temperate. `landscape` already
chose terrain art and climate transitions (spec 45) — what it did *not* choose
was the economy: an arctic map generated coal mines and steel mills, a toyland
map generated oil refineries. The tables are pure data upstream.

**The trap is that two cargo labels are not unique.** `_default_climate_cargo`
(`cargo_const.h:103-110`) holds either a label or an **integer index**, and the
integers exist precisely where two entries share a label and differ in payment:
subtropic oil pays 4892 against temperate 4437, and subtropic wood pays **7964
against 5005** — 59% more. Key cargo by label alone and every tropic map
silently under-rewards its whole economy.

**Two mechanisms turned out to be one.** Upstream also has `MixedCargoType`
(`cargo_type.h:81-86`): a table entry can name a cargo *by role*
(`MCT_GRAIN_WHEAT_MAIZE`), resolved by `GetActiveCargoLabel` against the active
climate. That is what lets one `farm` row produce grain in temperate, wheat in
arctic and maize in tropic. The oil/wood case is the same operation reached a
different way — look the label up in the climate that is running — so both go
through one `resolveCargo`, rather than a placeholder mechanism plus a parallel
label-disambiguation one.

A test found this rather than the spec: the check that every industry names only
cargoes its climate carries failed on `arctic/farm produces grain`, which is a
cargo arctic does not have. Read as literals the table is wrong; read as roles
it is right.

**Three industry rows are variants, not overrides.** `factory2` accepts
rubber/copper/wood where the temperate factory takes livestock/grain/steel;
`farm2` produces one cargo at rate 11 where the temperate farm produces two at
10; and `bank2` **accepts** the valuables family where the temperate bank
**produces** it — the same building with its cargo direction inverted. Each is a
separate `MI` row upstream, which is why they are separate rows here.

**A data-only phase moved the hash, and that is the part worth recording.**
`Station`'s constructor read `Object.keys(CARGO_SPECS)` — correct while the tree
carried one climate, and wrong the moment it carried four: every station gained
19 goods entries it could never receive, and the entries are hashed, so three
determinism snapshots broke. Stations now carry their *climate's* roster, which
is what upstream does and which restores the original eleven on a temperate map.
The same coincidence had frozen into `climateIndependentCargoTable`, which
walked every declared spec; `SetupCargoForClimate` (`cargotype.cpp:71-101`)
fills **both** translation tables from the active roster, so "climate
independent" names the *indexing* — a bitnum means the same thing everywhere —
not the contents. A temperate GRF reading slot 16 must get nothing, not rubber.

Non-temperate worldgen is behind `enableClimateRosters()`, and the flag is
saved: a reloaded arctic game must rebuild its stations and industries under the
climate they were built in, so the restore happens *before* both — each bakes
its climate in at construction.

Gate: typecheck · lint · **49 N1 tests** (every roster row, the shared-label
payments, each mixed family, and the load-bearing check that a temperate map
generates identically with the flag on and off) · determinism 3/3 · build.
Spec `docs/spec/79-nontemperate-rosters.md`.

**Deferred, documented:** per-climate *vehicle* rosters — `engines.h` carries a
`LandscapeTypes` mask per engine and we offer the full list in every climate;
the industry tile tables (our footprints are the `w×h` simplification P9 shipped,
not upstream's per-tile layouts); `IndustryBehaviour` flags — `PlantFields`,
`CutTrees` and the `CHECK_*` placement procedures, which is why the lumber mill
carries weight 0 in every climate and cannot yet be founded; and the per-pair
`input_cargo_multiplier` matrix, still the 1:1 default P9 documented.


## N2 — NewGRF canals, feature 0x05 (Roadmap v5, 2026-08-02)

The Action 0/1/2/3 machinery has been general since D7-D12; each *feature*
still needs its property table and variable scope. Canals are the smallest —
two properties, four variables, one callback — which is why they go first: the
point is the per-feature template that N3-N6 follow, at a size where the
template is visible rather than buried.

**Nine "canal features" are drawing roles, not canal types.** `CanalFeature`
(`newgrf.h:25-36`) lists water slopes, locks, dikes, the toolbar icon, docks,
river slopes, river edges, the river icon and buoys. A GRF that only wants
prettier rivers touches 5 and 6 and leaves canals alone, which is why the table
is indexed per feature rather than being one group with a sub-selector.

**The dike map is the part a reimplementation gets wrong.** Variable 0x82
(`newgrf_canal.cpp:85-96`) packs eight neighbour bits, and two things about it
are counter-intuitive. The sense is **inverted** — a bit is set when the
neighbour is *not* watered, so it is a "needs a dike here" map; read it the
natural way and canal edging appears on exactly the tiles that should have none.
And the bit order is four edges then four corners in a layout upstream gives as
an ASCII diagram rather than a compass order, with each check passing the
direction *from the neighbour back toward this tile* — the NE neighbour is asked
about its SW side. Every bit gets its own test for that reason.

**Two bounds read as bugs and are not.** The id check is `last > CF_END` while
the loop is `id < last` (`newgrf_act0_canals.cpp:29,34`), so a GRF declaring
"features 0 through 9" is accepted and writes 0-8. Tightening the check to `>=`
would reject a GRF upstream loads.

**A discrepancy found between spec and upstream, worth recording.** Spec 80 §2
says an unknown property is skipped and the GRF kept. Upstream's *generic*
dispatcher (`newgrf_act0.cpp:112-139`) actually treats `CIR_UNKNOWN` as grounds
to disable the whole GRF. Our tree already contains both readings — the train
path in `newgrf.ts` disables, the station path in `newgrf_stations.ts` skips —
and canals follow the station precedent, since that is what the spec pinned and
what the neighbouring feature does. Left as-is deliberately; reconciling the two
readings is a Z1 audit item, not something to change under one feature.

Gate: typecheck · lint · **39 N2 tests** · determinism 3/3 · build.
Spec `docs/spec/80-newgrf-canals.md`.

**Deferred, documented:** the Action 1/2/3 group graph for canals — the sprite
offset and flat-sprite functions are pure and take an already-resolved callback
value, because building a canal-specific group registry is the *renderer's* loop
and has no consumer until the retro tier draws from it; and the retro-tier canal
draw itself, for the same reason.


## K5 — Breakdown parity audit (Roadmap v5, 2026-08-02)

A verify-first phase: PROGRESS.md recorded RV/ship/aircraft breakdowns as
shipped in P4e/P4f, while a later survey called breakdowns train-only. One had
to be wrong.

**PROGRESS was right.** RV breakdowns are in `road.ts`, ship and aircraft in
`watervehicles.ts`, each with its own opt-in flag, its own salted RNG stream and
its own serialize/restore pair; `save.ts` hashes breakdown state for all four
vehicle types. The survey appears to have read the *settings* surface, where
only the train and RV toggles are exposed — a real UI gap, but not a sim one.

So the delta was fidelity, not absence, and re-reading upstream found two:

**The ship bonus was baked into the wrong place.** `vehicle.cpp:1313` adds
`+0x6666` to the value a ship's breakdown roll is *compared against* — it makes
ships hardier without changing what they are. Ours added it to the **stored**
reliability, which inflated the number the vehicle-details pane shows and gave
daily decay a wrong starting point. The giveaway was that
`checkVehicleBreakdown`'s `isShip` parameter existed and was never passed `true`
by anything: the bonus had been moved to the wrong side of the comparison and
the parameter left stranded.

**Aircraft froze mid-air.** Upstream is explicit at `vehicle.cpp:1330` that
aircraft never stop for a breakdown; a broken plane is speed-capped
(`SPEED_LIMIT_BROKEN`, `aircraft_cmd.cpp:633`) and its flag clears **on
landing** (`:1265-1271`) rather than by the per-tick delay countdown every other
vehicle type uses. Ours ran planes through the shared countdown, so a breakdown
stopped them in the sky. Now a broken plane keeps advancing its cruise, capped,
and clears on arrival.

Both live behind `breakdownsEnabled`, so the determinism corpus is untouched.

Gate: typecheck · lint · **14 K5 tests** (39 across the whole breakdown family) ·
determinism 3/3 · build.

**Deferred, documented:** a settings-tree toggle for ship/aircraft breakdowns —
the sim mechanism is complete and directly testable, but `waterAir.enableBreakdowns`
has no settings key, so today it is reachable only from code; that is UI wiring,
which K2's run is not the place for either.


## N3 — NewGRF objects, feature 0x0F (Roadmap v5, 2026-08-02)

N2 established the per-feature template; N3 is the first phase to use it on a
feature with real surface — 18 properties, two variable banks, a class registry
— and it sits on top of S6's existing object base rather than replacing it.

**Two incompatible `ObjectFlag` numberings already existed in the tree, and
nothing had noticed.** S6's `objects.ts` assigns its flag bits by declaration
order (`CannotRemove = 1<<0`, `OnlyInScenedit = 1<<1`, …). Upstream's wire
layout — what a GRF's property 0x10 word actually *means*
(`newgrf_object.h:25-40`) — is the other way round: `OnlyInScenedit = 1<<0`,
`CannotRemove = 1<<1`, `Autoremove = 1<<2`, and onward. Only bits 4, 5 and 13
coincide. Reading a GRF's flags through S6's enum would silently swap
"cannot remove" with "scenario editor only" and misread most of the rest — a
GRF's lighthouse becoming unremovable in normal play, or vanishing from it.

The fix is not to renumber S6's enum (that is our own persisted object state,
and renumbering it would rewrite every save) but to keep a separate
`GrfObjectFlag` with upstream's bits and never alias the two. Both meanings are
legitimate; they just are not the same namespace.

**Objects allocate on one property only.** Stations are order-independent —
any property mentioning an id brings that spec into being. Objects are not:
only property 0x08 (class id) allocates (`act0_objects.cpp:80-96`), and a
property naming an id that 0x08 has not yet introduced is *read and discarded*
to keep the byte stream aligned, then dropped — even if 0x08 for that same id
appears later in the same record. That forces a second width table
(`ignoreObjectProperty`) whose only job is knowing how many bytes to throw away,
which looks redundant until you realise the alternative is a desynchronised
parse.

**Three properties correct themselves rather than failing.** Size (0x0C) with
either nibble zero becomes 1×1; views (0x17) accepts only 1, 2 or 4 and
silently becomes 1 otherwise; and the cost multiplier arrives twice — 0x0D
seeds both build and clear cost, then 0x14 may override the clear one
independently. A GRF that sets 0x14 before 0x0D gets its value overwritten,
which is upstream's order-dependence and not something to smooth over.

Gate: typecheck · lint · **74 N3 tests** · determinism 3/3 · build.
Spec `docs/spec/81-newgrf-objects.md`.

**Deferred, documented:** animation execution — the property parsing (0x11-0x13)
and the variables that would read a frame counter (0x43/0x63) are complete and
take one as a caller-supplied field, but no per-tile frame counter exists
anywhere in `src/sim`, so building the counter is its own port with its own
save implications; badges (property 0x19 / variable 0x7A), parsed as a
length-prefixed skip because no badge subsystem exists; the class/id registry
merge into S6's global object space (`ObjectOverrideManager`,
`NEW_OBJECT_OFFSET`) — the registry stays GRF-local for now; and class/object
*name* strings (0x09/0x0A), stored as raw GRF string ids, since resolving them
belongs with H4's string table rather than with a parse phase.


## K2 — Command orphans: vehicle and naming (Roadmap v5, 2026-08-02)

Seven commands the tree had never grown: the rename family (station, waypoint,
town, depot, engine, company, president), `CmdMoveRailVehicle` and
`CmdForceTrainProceed`. GAP_CODE.md had carried the rename row since S6.

**Renaming is seven different rules wearing one name.** The surface looks
uniform and is not:

- **Stations and waypoints** cap length and require uniqueness, and share one
  implementation because the waypoint reuses the station cap
  (`waypoint_cmd.cpp:571`).
- **Towns have no uniqueness check at all** (`town_cmd.cpp:3065-3110`) — two
  towns may legitimately share a name. And a town's reset is not to the empty
  string but to its *original generated* name, so the generated name has to be
  kept around rather than recomputed.
- **Company and president names are separate uniqueness pools** even though
  they live on the same object.
- **Engine names are unique globally, not per vehicle type**
  (`engine.cpp:1196-1203`): `IsUniqueEngineName` iterates every engine with no
  vehtype filter, so naming a road engine "Iron Duke" collides with a rail
  engine of that name despite the two living in different id spaces.

That last one is worth recording because of *how* it was settled. The test was
written first, assuming per-kind scoping, and failed. Re-reading upstream showed
the production code had been right and the assumption wrong — so the test was
corrected, not the code. A test disagreeing with the port is a question, not a
verdict.

Empty string is the universal reset sentinel everywhere except towns, per above.

**`CmdMoveRailVehicle` is the substantial one.** Ported as an array-model
equivalent of `train_cmd.cpp:1211-1405` — the engine-versus-wagon rules, the
head-of-consist case, and what becomes of the vacated position. `ForceProceed`
brought `DetermineNextTrainForceProceeding` (`:2140-2162`) with it, plus the
`stuck` flag it reads.

No `SAVE_VERSION` bump: every new field is optional and absent in older saves,
which is exactly what an unnamed entity means.

Gate: typecheck · lint · **25 K2 tests** · determinism 3/3 · build.

**Deferred, documented:** the UI for all of this — no rename dialog exists, so
today these are reachable from the command stream and the console only; that is
window work, and H4's string table should land the labels rather than K2
hard-coding them. `CmdMoveRailVehicle`'s depot-window drag-reorder hook is the
same deferral seen from the other side.


## N4 — NewGRF houses, feature 0x07 (Roadmap v5, 2026-08-02)

The third feature on N2's template, and the one where the template's own
assumption breaks.

**Property 0x08 does not mean the same thing it means for objects.** N3
established that objects allocate a spec only via prop 0x08, and that repeating
it overwrites the class id. Houses invert both halves: prop 0x08 **copies an
existing original house's properties** as the new spec's starting point — a GRF
house begins life as a clone of a default one and then overrides fields — and it
does so **only the first time** it names a given id. A repeated 0x08 for the same
id still consumes its byte, keeping the byte stream aligned, but performs no
second copy.

So the two features use the same property number for opposite policies:
allocate-and-overwrite for objects, copy-once-then-ignore for houses. Carrying
N3's reading across would silently reset a house's accumulated overrides every
time a GRF re-mentioned it.

**The construction-stage counter stops meaning what it says.** A house tile
packs tick and stage into five bits while it is being built, and once the house
completes that same bit-space is **entirely repurposed**. Reading it
unconditionally gives a finished house a nonsensical construction stage, so
every read has to gate on the separate `completed` flag first.

**Property 0x13 packs two fields around a hole**: zone in bits 0-4, climate in
bits 11-15, with bits 5-10 unused. Nothing marks the gap; a reader that assumes
the fields are adjacent gets the climate wrong by six bits.

**An upstream bug, ported as-is.** Property 0x24 (badges) is missing from
`IgnoreTownHouseProperty`'s ignore table, so a GRF that sets badges on an
unallocated id desynchronises upstream's parse. We reproduce that rather than
correcting it: a "fix" would make us accept GRFs upstream rejects, and the point
of this project is to be wrong in the same places. Recorded in spec 82 §11 so the
next reader knows it is deliberate.

Gate: typecheck · lint · **100 N4 tests** · determinism 3/3.
Spec `docs/spec/82-newgrf-houses.md`.

**Deferred, documented:** wiring GRF houses into *town growth* — that is hashed
state and wants its own phase with its own guard, so N4 stops at parse+resolve
exactly as N2 and N3 did; cargo-type resolution (props 0x0F/0x1E/0x20/0x23 and
variable 0x64's lookup), which needs the GRF translation table plus the climate
roster; building and class name strings (0x12/0x1C), which belong with H4's
string table; the house *override* registry (prop 0x15, variables 0x61/0x67),
delegated to caller callbacks rather than resolved here; variable 0x64's station
cargo-acceptance history; badges; and animation execution, which still has no
per-tile frame counter to hang on — the same deferral N3 recorded.


## K1 — Command orphans: build and infrastructure (Roadmap v5, 2026-08-02)

A verify-first phase, and the audit split the docs' claim down the middle.

**GAP_CODE.md was half right.** `CmdConvertRail` was already complete — the area
walker, per-track-bit costing, tunnel and bridge span handling, and the
occupied-train guard, wired as `convert_rail`. Not a gap, and the row claiming
otherwise has been wrong since S6. `CmdConvertRoad` genuinely did not exist:
no walker, no command, nothing.

**But `CmdConvertRoad` lands as a real command that is a no-op today, and that
distinction matters.** Our `RoadType` distinguishes only road from tram — the
*transport family* — where upstream's is a NewGRF-extensible table the way
`RailType` is (rail/electric/monorail/maglev). There is no per-tile "which road
type" field to convert *from*, so every real drag finds `from === to` and
returns `skip: 'same-type'` — structurally identical to what upstream does when
you pick the type a tile already has. The command walks the box, checks
ownership, checks for road or tram presence and handles tunnel and bridge spans
faithfully; what it lacks is a road-type table to act on, which arrives with
NewGRF road types. Shipping the walker now means that phase adds data rather
than plumbing.

**Aqueducts share the bridge core rather than copying it.** `bridgeCore` grew a
`spec: BridgeSpec | null` and a `requireNonFlatEnds` flag, leaving the rail and
road paths byte-for-byte identical. Aqueducts have no bridge-type spec at all
(so `bridgeType` is always 0), reject flat land at *both* ends where a normal
bridge wants a height difference at one, and price flat through
`PR_BUILD_AQUEDUCT`/`PR_CLEAR_AQUEDUCT` with no length factor.

**Fences are a new mechanic, so they are opt-in.** `TileLoop_Track` is ported in
full — the farmland open-border rule, the rail-ground state machine
(Barren → Grass → fenced), same-owner borders staying open, and houses always
fencing — behind `fencesEnabled`, off by default. That is what keeps the
determinism corpus byte-identical while adding something that changes what every
grass tile looks like over time.

**Save version 11 → 12, once, for the whole phase.** Two new fields: per-station
`airportClosed` and top-level `fencesEnabled`. Both default on load when absent,
and a test strips them from a saved blob to prove a v11-shaped save still
restores.

Gate: typecheck · lint · **19 K1 tests** · determinism 3/3 · save round-trip ·
full suite 2828.

**Deferred, documented:** NewGRF road types, which is what would give
`convert_road` something to convert; and the UI for all five commands — no
toolbar button opens an airport or removes a road stop today, which is window
work.


## K3 — Orders completion (Roadmap v5, 2026-08-02)

Three gaps in the order system: cloning (share and copy), per-order refit, and
order backup — the stash that lets a rebuilt vehicle inherit the orders of the
one it replaced.

**`sharedOrderId` existed and was a stub.** A field on the train, always zero,
read only by `groupFleet()` and the autoreplace propagation in `groups.ts` — it
had the shape of shared orders without the substance. Worth checking before
building: the real mechanism turned out to need no id at all. Two trains sharing
orders simply hold *the same array*, so the existing `insertOrder`/`deleteOrder`
mutators propagate by construction and no registry, no id allocator and no
invalidation pass is needed. The stub is now backed by something real rather
than being paralleled by a second mechanism.

**Backup is a single slot, and that is not a simplification.** Upstream's
`OrderBackup::Backup()` deletes any existing backup belonging to the same user
before storing — with one implicit user in single-player, the pool collapses to
one slot exactly. Restoring is gated on the depot tile matching, which is what
makes "sell and rebuy here" inherit orders while "sell here, build there" does
not.

**`CopyConsistPropertiesFrom` sets flags but never clears them.** Four of the
five restored flags (`TimetableStarted`, `AutofillTimetable`,
`AutofillPreserveWaitTime`, `ServiceIntervalIsCustom`) are OR-only: a restore
can turn them on and cannot turn them off. `ServiceIntervalIsPercent` is the
single exception and is fully synced. Porting all five the same way — either
direction — would be wrong in four places or one.

**`DoRestore`'s shared path has no fallback.** When the backed-up vehicle was
sharing orders, restore issues a share against its mate; if that mate is gone,
upstream does *not* fall back to a private copy — it simply does not restore.
Mirrored exactly, because inventing the fallback would silently give a player
orders upstream would not have.

Order backup is opt-in on the sell command (`backup` payload flag), so a replay
that never asks for it is byte-identical.

Gate: typecheck · lint · **17 K3 tests** · determinism 3/3 · save round-trip.

**Deferred, documented:** shared-order *identity* does not survive a save/load —
each train serialises its own order array, so a reload turns one shared list into
two structurally-identical independent ones. Pre-existing (the save format
predates real sharing) and not introduced here; fixing it means giving order
lists their own save section with trains referencing them by id, which is a save
bump and its own phase. Also deferred: `CmdOrderRefit`'s cargo-id bounds check,
which has no portable form here — there is no central cargo registry to validate
against, and the existing `vehicle_refit` command is permissive in the same way.


## N5 — NewGRF industries and industry tiles, features 0x0A and 0x09 (Roadmap v5, 2026-08-02)

The run's largest feature pair, and the phase where the allocator question N3
and N4 raised finally has a general answer.

**Both features use the houses policy, not the objects one — but not
identically.** Industries (0x0A) copy from a substitute on first mention exactly
as houses do, *including* the `subs_id == 0xFF` branch that disables an original
industry in place. Industry tiles (0x09) copy the same way but have **no 0xFF
branch at all**: an out-of-range substitute id, 0xFF included, is simply rejected
by the `>= NEW_INDUSTRYTILEOFFSET` check like any other too-large value. So the
sentinel that means "disable this" for one feature means "invalid" for its
sibling, in adjacent code.

**A second ignore-table gap, structurally identical to N4's.** Industry tiles'
property 0x14 is a *badge list*, and it has no entry in
`IgnoreIndustryTileProperty` — so a GRF setting it on an unallocated tile id
bails the scan rather than skipping the property. That is the same shape as the
houses prop-0x24 gap N4 recorded. Two independent instances suggests the
ignore tables are maintained by hand and drift from the real parsers; worth a Z1
row rather than a per-feature note.

**`GetNearbyTile`'s offset decode splits by variable, not by feature.**
Industries use *unsigned* nibbles for variables 0x60-0x63 and *signed* ones for
0x65/0x66; industry tiles use signed throughout. Every other feature ported so
far uses signed, so industries are the exception and the exception is partial.

**`CBID_INDUSTRY_LOCATION`'s double-booking is narrower than it looks.** Exactly
eight variables (`0x86-0x8B`, `0x8D`, `0x8F`) carry a different meaning during
the location callback — not the whole `0x80-0x8F` range a first read suggests.

**A trap left standing deliberately:** upstream's `IndustryLifeType` is a
*bitmask*; our `src/sim/data/industries.ts` models life as a mutually-exclusive
union (`extractive | organic | processing | blackhole`). They disagree, N1 built
on the union, and reconciling them is a data migration — recorded in the spec
rather than changed under a parse phase.

Several silent width quirks ported as-is: property 0x11's unused trailing byte,
props 0x1C/0x1D/0x1E writing only 2 of 16 multiplier columns, prop 0x28 always
zeroing the full 16×16 grid, and industry tiles' prop 0x13 acceptance being
signed and unclamped where the classic props are unsigned and clamped to [0,16].

**Scope note:** this shipped as two modules rather than one, one per feature,
matching the existing one-file-per-GRF-feature convention (houses and objects are
separate despite their similarity). The agent flagged the deviation rather than
quietly taking it, which is the right way round.

Gate: typecheck · lint · **128 N5 tests** · determinism 3/3.
Spec `docs/spec/83-newgrf-industries.md`.

**Deferred, documented:** production and placement callback wiring into the live
industry tick — hashed cargo flow, so it gets its own guarded phase exactly as
N4 deferred town growth; cross-GRF new-tile-id resolution (layout gfx 0xFE and
prop 0x0A's borrow marker); badge storage, consumed for width only; string-table
resolution for the raw text ids; and the `IndustryLifeType` bitmask
reconciliation above.


## K4 — Economy extras (Roadmap v5, 2026-08-02)

Engine previews, the two missing subsidy variants, max-loan and give-money —
plus one item that ends by *not* being implemented.

**Company shares are intentionally absent, and now provably so.** Roadmap v5
asserted upstream removed them in 14.0; this phase verified it rather than
trusting the claim — zero grep hits for `BuyShareInCompany`,
`SellShareInCompany`, `CMD_BUY_SHARE` or `CMD_SELL_SHARE` anywhere in the pinned
15.3 tree. Recorded in five places in `GAP_CODE.md` so a future audit closes the
row instead of reopening it. A gap that upstream deleted is not a gap.

**Engine previews are deterministic, which was the surprise.** The obvious
assumption is that the manufacturer picks a company at random. It does not:
`GetPreviewCompany` selects by best performance history, so the whole cycle —
pending → preview at `introDate` → available 365 days later, with a 20-day
accept window — needs no RNG stream and no serialised RNG state, just a boolean
guard. A phase that had assumed randomness would have added a stream, saved it,
and been wrong in a way nothing would catch.

**There is no upstream "decline" command.** The preview window's *No* button is a
local no-op with no networked effect (`engine_gui.cpp:129`) — declining is
simply not accepting until the 20 days elapse. Ours exposes `decline()` as a
convenience that is semantically identical to letting the timeout fire, which is
worth stating because a reader will otherwise look for the command upstream and
not find it.

**The subsidy variants change the roll, so they are guarded.** With the flag off
the original `% 8` roll is untouched; with it on, upstream's real
`RandomRange(16)` three-way split chooses between industry→industry,
town↔town passengers (population ≥ 400) and town-source cargo (population ≥ 900,
destination 50/50 town or industry). Both paths are exercised.

Gate: typecheck · lint · **33 K4 tests** · determinism 3/3 · save round-trip ·
no `SAVE_VERSION` bump (optional fields only; absent when off, so a pre-K4 save
is byte-identical).

**Deferred, documented:** live per-tick wiring. `simulation.ts` is the only call
site for the daily and monthly loops and was owned by another in-flight phase, so
`EnginePreviewManager` and the extended `monthlyLoop` are implemented, guarded
and reachable from `state.ts` but not yet ticked. A determinism test pins that
the flags stay inert until whichever phase next edits `simulation.ts` connects
them — the deferral is therefore visible rather than silent.


## K6 — Disasters (Roadmap v5, 2026-08-02)

`src/sim/disasters.ts` was a 78-line stub. Upstream has eight disaster-vehicle
state machines plus coal-mine subsidence; all of them now exist.

**Two of them never end upstream.** The Big UFO and its Destroyer, once their
sequence completes, are left inert — alive in the vehicle pool, doing nothing,
forever. That is harmless in a C++ pool and would be a slow leak in ours, so
they despawn cleanly instead. Recorded in spec 84 as a deliberate divergence
rather than smuggled in: it changes nothing observable, and the alternative is
accumulating dead objects in a save.

**Coal-mine subsidence can decide not to happen.** The FSM rolls, and on 1/16 it
simply fizzles — no news, no damage. Easy to read as a bug in the port and
easier still to "fix" by removing it; it is upstream's, and removing it would
make subsidence 6% more frequent than it should be.

**`DestructIndustry` is cosmetic.** It sets tile state for the visual and does
not remove the industry from the game. A reimplementation that "completes" it by
deleting the industry would silently make disasters far more punishing than
upstream's.

The airplane and helicopter FSMs differ from each other only in direction of
travel, which is worth stating because they otherwise look like duplicated code
inviting a merge that would lose the distinction.

**Guarded, as a mechanic that destroys hashed state must be.**
`DisasterManager.enabled` is false by default; `enableDisasters()` builds a
dedicated `Randomizer` seeded `seed ^ 0x00d15a57`, exactly mirroring
`enableDynamicOpen`. Both `advanceDay` and `advanceTick` are no-ops making *zero*
RNG draws while disabled, which is the property that keeps the corpus
byte-identical — a guard that still drew would desynchronise every replay.

Gate: typecheck · lint · **22 K6 tests** · determinism 3/3 · save round-trip ·
no `SAVE_VERSION` bump (additive `disasters?` section).
Spec `docs/spec/84-disasters.md`.

**Commit-boundary note:** this phase's `state.ts` and `save.ts` edits were
accidentally swept into the preceding K4 commit (`af0743b`) — I staged those two
shared files by name while this agent was still writing them. The code is
correct and covered; only the commit boundary is wrong. Left as-is rather than
rewritten, and recorded here so the history reads honestly.


## N6 — NewGRF airports and airport tiles, features 0x0D and 0x11 (Roadmap v5, 2026-08-02)

**The ignore-table finding escalates.** N4 found houses missing one entry
(prop 0x24); N5 found industry tiles missing one (prop 0x14). Airports and
airport tiles have **no `Ignore*Property` function at all** — zero grep hits for
either feature. Instead both `ChangeInfo` functions carry an inline guard that
returns `CIR_INVALID_ID` the moment a property targets an unallocated id, and
`HandleChangeInfoResult` (`newgrf_act0.cpp:112-127`) maps that straight to
`DisableGrf`.

So for these two features *every* property other than the allocator is a
whole-GRF-disabling hazard on first use against an unknown id. That is
qualitatively different from a single missing case: there is no safety net,
rather than a net with a hole. Three phases have now found three different
degrees of the same weakness, which makes it a structural observation about
upstream's Action 0 dispatch rather than three separate bugs — Z1 material.

**A fourth allocator policy, and the pattern holds.** Airports copy-once *with*
the `subs_id == 0xFF` disable branch (like houses and industries); airport tiles
copy-once *without* it (like industry tiles). The split tracks
feature-versus-tile, not feature family. Two details specific here: `0xFF`
aliases a single shared disabled dummy spec rather than one per id, and an
airport tile's first allocation forcibly blanks `animation` regardless of what
the substitute held.

**The FTA question, answered by reading rather than guessing.** The phase's
stated spec-risk was how a GRF airport layout maps onto our S3 FTA driver. It
does not, and that is upstream's own permanent behaviour:
`AirportSpec::fsm` is only ever populated by copying the *substitute's* fsm at
allocation, and no code path in 15.3 derives an FTA graph from a parsed prop-0x0A
layout. So N6 resolves the layout for its own sake — footprint, tiles, rotation,
sentinels — and leaves `airport_fta_move.ts` untouched. Documenting that as the
correct outcome is worth more than half-building a layout-driven FTA that
upstream does not have either.

**Flagged, not fixed:** our `AIRPORT_SPECS`/`FTA_BY_TYPE` (7 entries, custom
order) does not line up with upstream's 10-entry `_origin_airport_specs` — ids 2
and 5 are swapped and three types are absent. That is a real bridging concern
for whenever GRF airports become buildable, and it is recorded rather than
quietly reconciled under a parse phase.

Two upstream oddities noted and left: airport tiles' animation speed (prop 0x10)
is unclamped where the industry-tile analogue clamps, and their badge property
passes `GSF_TRAMTYPES` instead of `GSF_AIRPORTTILES` — an apparent copy-paste
slip that is harmless here.

Gate: typecheck · lint · **46 N6 tests** · determinism 3/3.
Spec `docs/spec/85-newgrf-airports.md`.

**Deferred, documented:** merging into `data/airports.ts`; rewiring
`airport_fta_move.ts`; the id-remap trap above; cross-GRF id translation
(`AirportOverrideManager`, prop 0x0A's `gfx == 0xFE`, tiles' prop 0x09, var
0x62); badges; and `GetRandomBits`/`StorePSA`, stubbed.


## K8 — Untrusted-script sandbox (Roadmap v5, 2026-08-02)

P3 shipped a QuickJS runtime and recorded the *sandbox* as deferred. This is
that: running a user-supplied script without letting it break out, hang the
game, or desynchronise a replay.

**Three failure modes, because a game script is not ordinary untrusted code.**
It ships inside a save or scenario, and it runs again on every replay and on
every machine. So breakout and hang are the familiar risks, and **desync** is
the third: a script that merely *observes* something nondeterministic — the
clock, a random number — produces a different game on a different machine, with
no error anywhere.

**The bridge is one function.** `__gs_call(name, json)` dispatches through a
whitelist that is exactly P3's `GameScriptHost` public surface, JSON in and JSON
out, with no live object handles crossing the boundary. An unknown name throws.
`ALLOWED_GS_METHODS` is exported specifically so the surface can be audited
rather than inferred.

`Date` is removed at engine level (`intrinsics: { Date: false }`);
`Math.random` is deleted in the bootstrap so calling it throws rather than
returning a plausible number. Timers, `fetch` and `process` were never present
in QuickJS and are verified absent rather than assumed.

**The budget is counted in interrupts, not milliseconds.** Wall-clock is
machine-dependent, so a time-based budget would terminate a script on a slow
machine and not on a fast one — which is a desync. Counting QuickJS
interrupt-handler invocations is a deterministic function of the bytecode
executed. The numbers were re-picked rather than copied, but the *shape* is
upstream's own (`script_max_opcode_till_suspend`,
`script_max_memory_megabytes`, `script_settings.ini:45-71`), and a trip latches
the script dead one-way, mirroring upstream's `is_dead` — never silently
resumed, only replaced.

**Six things it explicitly does not protect against**, recorded in spec 87 §5
rather than left as an implied guarantee. The two worth naming here: `Eval`
cannot be disabled without breaking script loading itself, so constructor-chain
tricks still work — they simply land back in the guest's own inert global, which
is an unsuppressed capability rather than a breakout; and this is a
same-process cooperative sandbox, so it defends against a hostile *script* on a
trusted engine, not against a bug in QuickJS or the bindings themselves. There
is no process isolation and the spec says so plainly.

Gate: typecheck · lint · **11 K8 tests** · determinism 3/3.
Spec `docs/spec/87-script-sandbox.md`.

The tests are real escape attempts rather than happy paths: reaching for host
and Node globals, the constructor-chain escape, an infinite loop against the
step budget, unbounded allocation against the memory cap, unbounded recursion
against the stack cap, the denied nondeterministic surface, and two independent
20-tick runs proving byte-identical output.

**Deferred, documented:** an aggregate session-wide CPU cap (the budget is
per-call); argument-shape validation beyond what `GameScriptHost` already does;
and process isolation, which a browser tab cannot offer a same-process guest.


## N7 — Stations advanced (Roadmap v5, 2026-08-02) — RUN N closes

The four deferrals D11 and D12 recorded, drained. RUN N is complete.

**The registers finally carry values.** D11 built `prepareLayout` and
`processRegisters`, D12 ran them, and they read zero the whole time because
nothing supplied the Action 1/2/3 chain behind them.
`resolveStationRelocation` is that chain: a fresh `Int32Array(0x110)` per
var10, walked through the existing resolver, with the leaf fed to D12's
unchanged `resolveStationReal`. Upstream is explicit that the registers are
populated **whatever the resolve returned** (`newgrf_station.cpp:622-635`) —
the register writes are the point, not a side effect of a successful lookup.

**Rail continuation was hand-verified, not transcribed.** Variable 0x45's
eight-neighbour scan depends on `_exitdir_reaches_trackdirs`, and the four
direction constants (NE=25, SE=22, SW=37, NW=42) were checked against upstream
individually rather than copied as a block — a transposed pair there produces a
station that draws its rail joins on the wrong sides, which looks like an art
bug rather than a table bug.

**Animation: no counter built, and that is the considered answer.** N3 and N4
both deferred animation for want of a per-tile frame counter. Rather than
build one here, the phase grepped every sibling ported feature — houses,
industries, industry tiles, airport tiles, objects — and found that *none* of
them drive a counter or an RNG from inside `src/sim`; all expose pure
caller-supplied fields. N7 matches that precedent exactly: variable 0x4A,
`stationRandomBits`, `stationRandomTriggers` and the trigger-area tables are
bound as reads over caller input. No new persisted or hashed state exists, so
there is nothing to guard — an `enableDynamicOpen`-style flag would have been
guarding nothing. Inventing a counter for one feature, when five siblings
deliberately have none, would have been the wrong kind of initiative.

**An oddity caught before it shipped:** `CBID_NO_CALLBACK` is **0**, not
`0xFFFF`. Found by grepping rather than assuming symmetry with
`CALLBACK_FAILED`; had it gone the other way, every "no callback" path would
have taken the failure branch instead.

Gate: typecheck · lint · **32 N7 tests** · D12's own suite still green ·
determinism 3/3. Spec `docs/spec/86-stations-advanced.md`.

**Deferred, documented:** the render-layer register wiring — `grf_stations.ts`
still passes a zero-filled array, and `src/render/` was outside this phase; the
real per-tile animation counter and RNG-driven triggers, per the reasoning
above, which want `station.ts` and a decision that spans all six features rather
than one; variable 0x67's purchase-list variant, which needs an axis and tile
without a real station and so a different call shape; and station badges (0x7A),
consistent with objects' own deferral.


## J1 — Audio bus and sound effects (Roadmap v5, 2026-08-02)

H1 built the `SimEventBus` and named J1 as its intended consumer; this is that
consumer. `src/audio/player.ts` had been dead code since P17 — a `SoundPlayer`
nothing called.

**Three of the seven event kinds are deliberately silent, and that was
verified rather than assumed.** `town-built`, `industry-opened` and
`industry-closed` map to no sound because upstream has no `SndPlay*` call at the
moment those things happen — only ambient per-tile production loops, which are a
different mechanism. Reporting that as a verified gap rather than inventing a
plausible chime is the difference between a port and an approximation.

`station-built` and `station-removed` take the generic construction sound
rather than a rail-specific one, because the bus event carries no transport
type. An honest default beats guessing rail and being wrong for docks.

**Pan and attenuation are our own, and labelled as such.** Upstream's model is
screen-space, derived from the viewport rectangle and zoom level
(`sound.cpp:194-223`) — it does not map onto a free-orbit 3D camera at all. So
the listener→source offset is rotated by the camera's own azimuth into a
camera-relative right axis, using the same formula the camera positions itself
with (`camera.ts:299-303`), clamped over a 24-tile pan spread with gain falling
to zero at 48 tiles. This is an adaptation, not a port, and the spec says so
rather than implying upstream fidelity it does not have.

**K4's carried debt is settled.** K4 could not wire its engine-preview and
subsidy ticks because `simulation.ts` was owned by another in-flight phase; the
wrappers sat built but never called. That wiring is four lines into the existing
`newDay`/`newMonth`/quarter branches, each behind K4's own opt-in flag. The
specific risk was checked rather than hoped: `Economy.tick()` only flips
`newDay` after a full `DAY_TICKS` accumulates, so K4's command tests — which
seed preview state by hand and then `run(1)` — never reach the new branches on
tick one. Confirmed empirically; K4's suite is still 33/33.

Gate: typecheck · lint · **28 J1 tests** · determinism 3/3 · main.ts at 2351 of
its 2400 cap · K4's suite green.

**Deferred, documented:** no `.cat` base-set asset is loaded anywhere in the app
yet — there is no ingestion pipeline, which spec 15 already recorded as deferred
— so `AudioBus.loadCatalogue` is a ready hook and nothing is audible in the
running game. The bus subscription, the pan/volume path and the gesture-unlock
are complete and tested; what is missing is the asset, not the wiring.


## K7 — `.sav` import completion: OTTX, version gate, vehicles + orders (Roadmap v5, 2026-08-03)

Spec 34 (E4) got the container, the map and towns; S6 added stations,
industries and companies. This closes the three things both left open, and two
of them turned out to be correctness bugs rather than missing features.

**The importer had no version floor or ceiling, and that was the quiet one.**
The chunk reader has no compiled struct descriptors at all — it reads whatever
the self-describing table header declares. That design only works from
`SLV_TABLE_CHUNKS` (295) onward; feed it a pre-295 save and there is no header
to read, so it parses garbage into a plausible-looking world instead of
failing. The ceiling matters for the same reason in the other direction: every
field-offset citation in `sav_import.ts` is pinned to 15.3 (`14ec60f2`), whose
`SAVEGAME_VERSION` is 362, and a newer save may have moved fields underneath
those offsets. Both bounds are now hard errors naming the range.

**The order chunk was the wrong one.** Slice 1 counted `ORDR`. Since
`SLV_105`, orders are owned by an `OrderList` and `ORDR` survives only as a
`CH_READONLY` chunk that no save in our supported range ever writes — so
reading it would have found an empty chunk in every real file and reported "0
orders" as though that were the file's content, indistinguishable from a save
that genuinely has none. The source is `ORDL`, a plain `CH_TABLE` whose record
position *is* the `OrderListID`, matching the index-is-the-join convention
`STNS`/`INDY` already use.

**`src/sim/lzma.ts` is not a port, and the header says so in the first
paragraph.** OpenTTD contains no lzma codec — it links liblzma and calls
`lzma_easy_encoder`. So there is nothing upstream to be faithful *to*, and the
decoder instead follows the public xz file-format spec (Collin) and the LZMA
SDK range coder (Pavlov, public domain). Scope is narrowed to exactly the shape
that one API call emits: one Stream, one Block, one LZMA2 filter, no filter
chains — Index and Footer unparsed, CRC32 read but not verified. Anything else
fails with a specific error rather than decoding partially. Fixtures are real
`xz -2 -C crc32` bytes, not round-trips through an encoder we don't have, which
is the only way a wrong bit-tree offset could have been caught by a test that
is otherwise self-consistent with its own mistake.

**Vehicles are placed conservatively on purpose.** Upstream stores a train as a
chain of per-unit `Vehicle` records; our `Train` is a whole consist. Only the
chain's front engine (`GVSF_FRONT`) becomes a `Train`, only if its
`engine_type` joins a roster entry and only if its tile is a rail depot tile —
a train reconstructed mid-track with no path state is a broken train, and a
broken train is worse than a skipped one. The wagon chain is not rebuilt. All
of that is visible rather than silent: `seen` counts what the file contained,
`imported` counts what was placed, and the gap between them is exactly the set
of records these rules skipped.

The one gap worth naming: dropping an unmodelled order type does **not**
renumber a conditional order's `skipTo` elsewhere in the same list, so a mixed
list can end up jumping to the wrong index. The fix is a remap pass over the
surviving indices, which is worth writing when the unmodelled types get
modelled and not before.

Also fixed while gating: K8's memory-budget test had no explicit timeout and
took ~9s against vitest's 5s default, because filling a 2 MiB QuickJS heap runs
a full GC per near-limit allocation and only reports `out of memory` once
collection frees nothing. The other budget tests trip an interrupt counter and
finish in under a second; this one now carries a 30s budget and a comment
saying why it is the odd one out.

Gate: typecheck · lint · **11 K7 tests** · full suite 3169/3169 · determinism
3/3. Spec `docs/spec/88-sav-import-lzma.md`.


## J2 — Jukebox: playlist model, music window, volume (Roadmap v5, 2026-08-03)

J1 gave sound effects a bus; this is music. The playlist state machine, the
window over it, the volume setting, and a playback seam that is deliberately
inert.

**Nothing is audible, and that is the phase's defining constraint rather than
a shortfall.** OpenTTD's music is MIDI through a soundfont, and the soundfont
is a licensed owner-provided asset — Roadmap v5's standing gated bucket, the
same gate spec 15 already recorded for the `.cat` files J1 needs. There is no
MIDI pipeline here and this phase does not add one. What ships is everything on
the near side of that gate, tested against upstream's behaviour: when a
soundfont lands, wiring it is one `setSource(...)` call and neither the window
nor the playlist model changes.

**`MusicStatus` keeps `not-installed` distinct from `error` for a reason.** A
player that collapses the two makes "the licensed asset isn't here yet" — the
expected, permanent state — indistinguishable from "playback is broken". Only
an actual exception from a wired source reads as `error`; a source that simply
has nothing for a given track (a partial soundfont) reads as absence.

**The shuffle RNG is upstream's own deliberate choice, not ours.** Upstream
draws from `InteractiveRandom()` rather than `_random` (music_gui.cpp:214,
:347) — explicitly the non-deterministic one, because shuffling your jukebox
must not perturb replay. Ours mirrors that: injectable for tests, defaulting to
`Math.random`, and living in `src/audio/` where the sim's lint rules don't
apply and can't be circumvented. Nothing here is reachable from `src/sim` and
nothing touches the determinism hash.

**Two upstream shapes were narrowed on purpose and recorded as such.**
`ThemeOnly` exists as an enum member but nothing selects it, because upstream
switches to it automatically for the title screen (:153, :287-290) and this
port has no main-menu music state yet — so its absence from the button row is
intent, not oversight. And upstream's second window
(`MusicTrackSelectionWindow`, :478-622) with its left/right add-remove pair is
folded into the main window's list, since nothing needs the split until
custom-playlist editing grows a UI; the model already carries
`addToCustom`/`removeFromActive` for when it does.

`music.music_vol` stays on upstream's 0-127 scale in storage rather than
normalising to 0..1, so the stored number means the same thing upstream's does;
the conversion happens at the WebAudio boundary.

**A note on how this phase was committed.** J2's `src/audio/*` files and its
`main.ts` wiring were swept into J1's commit by a directory-staging mistake, so
this commit carries the remainder — the window, the keybinding, the tests and
the docs — rather than the whole phase. The files are the same files; only
their commit boundary is wrong, and saying so here is cheaper than a rewrite of
published history.

Gate: typecheck · lint · **30 J2 tests** · determinism 3/3. Spec
`docs/spec/89-music-jukebox.md`.

**Deferred, documented:** audible playback (the gated soundfont); the
custom-playlist editing UI (model supports it, no window does); main-menu music
mode and with it `ThemeOnly` selection and `ChangePlaylist`'s `GM_MENU` branch;
custom-playlist persistence — `customSlots()` produces the saveable 1-based
form (`SaveCustomPlaylist`, :428-446) but nothing stores it yet.


## J3 — Tile highlight, drag measurement, hover validity (Roadmap v5, 2026-08-03)

Spec 31 built the tool FSM and its green/red ghost. What it never ported was
the rest of upstream's tile-highlight machinery: the hover marker had exactly
one appearance, and a drag told you what it cost but never how big it was.

**The height difference is the part that was actually missing, not the pretty
part.** Upstream shows length or area *and* the height difference across the
drag, and that second number is how a player decides whether a rail line needs
terraforming before paying for it. Getting it right meant porting
`CalcHeightdiff` including both of its corner-offset lookup tables, because
"the height across a drag" depends on which corners the ends touch and that
differs per direction — a horizontal autorail from a tile's bottom to another's
top compares SW/S against SE/N. Only the *parity* of the drag length matters,
which is what the second `flip_style_direction` application corrects.

**Three measurement rules are ported rather than approximated, because each is
counter-intuitive enough to be "fixed" by accident.** A length of 1 shows
nothing. Diagonal lines halve their tile count rounding up, so two tiles read
as length 1 — upstream's own comment is that counting 3 as 2 "feels more
natural". And a rectangle one tile wide measures its height *as a line*,
because the rect corner rules compare corners a single-column drag does not
span. Each of these has a test naming the upstream line it comes from.

**`TileHighlightData` is deliberately not ported.** It is upstream's mutable
per-viewport global describing an in-progress selection; ours is already
distributed across the tool FSM (drag start, active method) and the renderer,
and adding a parallel global would give us two places that can disagree. What
is ported is the derived state it feeds — style, measurement, tint.

**`hoverValid` returns null, not false, in three cases.** No tool armed, a drag
already in progress (the ghost owns feedback then), and a tool with only a
whole-rect estimator. That last one is the one worth stating: asking a rect
estimator about a 1×1 rectangle is a different question from asking whether a
tile is a valid target, and answering it anyway would paint tiles red that
build perfectly well. The red tint otherwise runs off the same `execute=false`
estimate the drag preview uses, so hover and drag cannot disagree.

The rect height path samples a tile one *past* the drag's own end, so the
height lookup is clamped to the map — a test drags into the map corner rather
than trusting that it doesn't matter.

The autorail direction table is ported and tested, and nothing calls it yet:
our rail tool builds whole tiles in a straight line, so there is no place to
route a per-piece direction to. It ships now because it is the input that tool
will need and getting the 16×16 table right is independent of building it.

Gate: typecheck · lint · **38 J3 tests** · full suite 3207/3207 · determinism
3/3 · main.ts at 2398 of its 2400 cap. Spec `docs/spec/90-tile-highlight.md`.

**Deferred, documented:** `TileHighlightData` as a struct (above);
`PALETTE_TILE_RED_PULSATING`, which needs palette animation the 3D tier does
not have; the autorail *tool*, and with it `_AutorailTilehSprite` and
`DrawAutorailSelection` — the per-slope sprite selection is only meaningful
with sprites to select; `HT_DIAGONAL` ctrl-drags and their chess-board area
count, since no place method produces one; the blue coverage tint, which exists
on the picker but is unset because U3's station preview paints its own overlay;
and `measure_tooltip` as a setting — ours is always on.


## J4 — Scene detail and the LOD ladder (Roadmap v5, 2026-08-03)

Spec 46 §6 mapped orbit distance onto upstream's `ZoomLevel` and used it for
exactly one decision — a `farLOD` boolean that toggled trees and smoke. This
turns that into a ladder, and the first job was finding out how much of one
upstream actually has.

**The complete list of upstream zoom gates in draw paths is five entries, and
it was established by grepping every zoom comparison rather than inferred from
the shape of the ones we already knew.** Road-side detail
(`road_cmd.cpp:1670`), text effects and their font size (`texteff.cpp:120,124`),
and the small sign variant in both the draw path and the click test
(`viewport.cpp:1513, :2272`). That is all. There is **no** zoom gate on trees,
on vehicles, or on effect sprites — those use zoom purely for coordinate
scaling, which is a fact worth having checked rather than assumed, because it
determines what this phase can honestly claim.

**Upstream doesn't need tree LOD and we do, for a reason that is about our
renderer rather than about OpenTTD.** Upstream draws a tree as a sprite: at
`Out8x` it is 1/8 scale and costs the same blit it always did. Our 3D tier
draws it as instanced geometry, so a large map's 40,000-odd tree instances cost
the same zoomed out as zoomed in while covering a few pixels each. So four
rungs are ours — tree thinning, trees off, trunks off, particles off — and they
are labelled as ours in the code, in the tests and in the spec. They ride
upstream's `ZoomLevel` ladder because that is what the camera already reports
on; none of them claims an upstream threshold that does not exist.

**The tree budget thins each tile rather than dropping whole tiles.** A forest
thinned per-tile still covers the same ground; one thinned by dropping tiles
leaves holes, which reads as deforestation rather than as distance. Trunks come
off a rung before the canopies thin, because a trunk is a 5-sided cylinder 0.05
units across — sub-pixel well before the canopy above it is, so it is pure
instance overhead before it is invisible, and dropping it halves the layer for
no visible change.

**The precedence between tier, transparency and LOD is where the interesting
mistake lives**, and it was a chain of `&&` in the frame loop. It is now one
function with a test per interaction: "hidden by the toolbar" and "dropped by
distance" must both win over "the retro tier draws this one". Worth noting that
`IsInvisibilitySet` requires *both* the transparency and invisibility bits
(transparency.h:61-64) — merely transparent is not invisible and the layer still
draws, dimmed. A test caught that the first time it was written the other way.

Particles are the one layer that stays on in retro mode: they are a shared
effect layer feeding both tiers from the same source (spec 44), not a 3D
duplicate of something the sprite tier draws.

A tree rebuild is a full map scan, so `needsTreeRebuild` narrows the "plan
changed" test to the two fields that change instance *data*; everything else is
a free `visible` write. Every rung is monotonic across the ladder — zooming out
only ever removes things — and a test asserts that over all six steps rather
than trusting the constants to stay ordered.

`main.ts` went over its 2400-line cap during this phase, which is the cap doing
its job: the visibility resolution came out into `scene_visibility.ts` rather
than being shaved to fit, and the file ended at 2391.

Gate: typecheck · lint · **27 J4 tests** · full suite 3234/3234 · determinism
3/3 · main.ts at 2391 of its 2400 cap. Spec `docs/spec/91-lod-ladder.md`.

**Deferred, documented:** vehicle LOD — upstream has none and our vehicle
counts are bounded by the vehicle list rather than by map area, so the pressure
that justifies the tree rung isn't there; revisiting it should be a measurement
on a large late-game save, not a guess. House LOD is the obvious next rung
(houses are map-area-bound like trees) but their renderer has no per-tile count
to thin — it wants a distance-sorted cull, a different mechanism.
`sprite_zoom_min` and the sprite-loading path it gates are blitter-tier with no
analogue in either of our tiers. And the text-effect small font
(`texteff.cpp:124`): we gate text effects on and off but the labels overlay has
one size.


## Z1 — Action 0 parity audit (Roadmap v5, 2026-08-03)

Three phases each hit the same corner of upstream's Action 0 machinery from a
different angle, wrote down what they saw, and deliberately did not change one
feature's behaviour under an unrelated commit. This resolves all three — and
two of the three turned out to need no code change at all, which is the point
of having an audit phase rather than letting each future phase re-derive the
same conclusion from the same C++.

**One was a real divergence, and it had been hiding in plain sight since D8.**
Our tree held two readings of `CIR_UNKNOWN`: the train path disabled the GRF
and discarded its drafts, while the other eight parsers bailed the current
record and kept going. Upstream's `HandleChangeInfoResult`
(`newgrf_act0.cpp:112-139`) is one function and unambiguous — an unknown
property calls `DisableGrf`, which sets `GCS_DISABLED`, and nothing that file
defined is used. Worse, `CIR_UNKNOWN` *falls through* into `CIR_INVALID_ID`,
so a malformed id range is not a skippable record either; canals had been
treating it as one. All eight parsers now carry a `grfDisabled` flag.

**Stations needed a different carrier, for an honest reason.**
`scanStationSpecs` returns a plain `Map` rather than a registry class, and
changing that would churn eighteen call sites to thread a flag none of them
reads yet. A `WeakSet` keyed by the returned map says the same thing and is
collected along with it. A test checks that a second scan doesn't inherit the
first's verdict, which is the failure mode that shape invites.

**The partial specs are still returned, deliberately.** Upstream throws
everything away because its consumer reads a global; ours hands back a value,
so a caller that respects the flag is in exactly the same position while a
developer debugging a malformed GRF can still see how far the scan got. The
tests assert the flag rather than an empty registry, and say why.

**Nothing reads the flag yet, and that is the right order.** Every
`scan*Specs` caller in the tree is a test — these registries aren't wired into
GRF loading. The flag is the part that has to exist before that wiring can be
correct; adding it afterwards means auditing eight call sites instead of eight
parsers.

**The second item was correct as-ported, and the finding is why.** N5 flagged
that nearby-tile offset signedness "splits by variable, not by feature" —
industries use unsigned nibbles for 0x60-0x63 and signed for 0x65/0x66, while
industry tiles are signed throughout. That split is precisely upstream's:
`GetNearbyTile`'s `signed_offsets` parameter *defaults to true*
(`newgrf_commons.h:303`) and the only callers passing `false` are those three
industry variables. The axis swap is stations-only for a structural reason
rather than an arbitrary one — it tests the *base* tile for
`HasStationTileRail`, and a house, object, industry, industry tile or airport
tile is a different `MP_*` type, so the swap is unreachable for them. Six
near-identical decoders in six files is exactly the shape that drifts, so
there is now a test asserting all six agree byte for byte over all 256
parameter values, and that the swap happens after the sign rebase rather than
before.

**The third item is an upstream bug we mirror on purpose.** N4 and N5 each
found an ignore table missing its badge-list case and read it as evidence the
tables drift from the parsers they shadow. They do — and the audit puts numbers
on it: of upstream's five `Ignore*Property` tables, three cover their badge
property and two (`IgnoreTownHouseProperty` prop 0x24,
`IgnoreIndustryTileProperty` prop 0x14) do not, while both features' *real*
parsers handle it. So a GRF setting a badge list on an unallocated house or
industry-tile id is disabled, while the same GRF doing it to an object or
industry id is not. Both gaps stay: "fixing" one would make a GRF that upstream
disables load cleanly here, which is a divergence in the direction that
actually matters — a file the author never tested silently half-applying. All
four cases are now pinned by tests naming the upstream lines, so a later
tidy-up has to argue with them.

Gate: typecheck · lint · **27 Z1 tests** · full suite 3261/3261 · determinism
3/3 · the 417 existing NewGRF feature tests unchanged. Spec
`docs/spec/92-newgrf-act0-parity.md`.

**Deferred, documented:** road stops have an upstream ignore table but no
parser here yet — when one lands it should carry `grfDisabled` from the start
and cover prop 0x16; applying the flag, which belongs with the GRF-loading
wiring rather than ahead of it; and upstream's error strings
(`STR_NEWGRF_ERROR_UNKNOWN_PROPERTY` / `_INVALID_ID` with the offending
property number), which belong with P1's manager window when it can show them.

# RUN Q — completion run to v1.0.0 (Roadmap v6, 2026-08-03)

Reviewed at `v0.84.0-z1`: 3261 tests, 143 commands, save v12, 92 specs, CI
green, no TODO/FIXME markers in the tree. Roadmaps v3/v4/v5 are all fully
executed. RUN Q drains what is left — the deferral tails, the three features
previously excluded and now un-excluded (multiplayer UI, full localization,
scenario editor), audio assets, and housekeeping debt — targeting a
feature-complete `v1.0.0`. Phase ledger in `docs/ROADMAP.md` under Roadmap v6.

## Q0 — Housekeeping (v0.85.0-q0, 2026-08-03)

Four items, all debt rather than features.

**`STATUS.md` was committed garbage.** Commit `aadd6e1` replaced the good
v0.79.1 file with an unresolved `<<<<<<< HEAD` marker wrapping a session
recap — the merge was never finished and the conflict marker itself was
committed. Rewritten to the gate-table shape the file had before, with every
number re-measured at this commit rather than copied forward: 3261 tests across
212 files, 143 registered commands (`grep -o "registerCommand('...'"`, unique),
save version 12, 92 specs, 242 commits.

**`docs/ROADMAP.md` stopped at v4.** Roadmap v5 shipped 24 phases (H1-H4,
N1-N7, K1-K8, J1-J4, Z1) and existed only as PROGRESS.md entries, so the
roadmap read as if the project had stalled after RUN D. Added as a ledger
table, ordered by tag rather than by letter because the phases interleaved by
dependency — H1-K7 all landed under `v0.80.0-k7`, which the table now shows
honestly instead of inventing per-phase tags that were never cut. Roadmap v6
(this run) goes above it with the locked decisions and the Q0-Q10 table.

**Eight `test/sim` timeouts under load.** The H1 note recorded them as
pre-existing rather than regressions, and they are: vitest's default
`testTimeout` is 5000 ms, and the slowest cases sit close enough to it that a
loaded runner tips them over. New `vitest.config.ts` sets `testTimeout` and
`hookTimeout` to 30 s. The number is measured, not guessed — the slowest file
is `script_sandbox_k8.test.ts` at 8836 ms for ~30 cases, then `random.test.ts`
at 4994 ms, `save_subsystems.test.ts` at 3779 ms and `climate.test.ts` at
3412 ms; the worst single case (a QuickJS spin-up plus a bounded-fuel run) is a
little over 4 s. 30 s is ~7× that, which absorbs a loaded runner without
turning a future genuine hang into a 30 s stall on every run. `hookTimeout`
matches because the same files build worlds in `beforeAll`.

**CI had no browser-tier job** (H2's deferral). Added `qa-drivers` on
`ubuntu-latest`: resolve preinstalled Chrome into `CHROME_PATH`, start Vite on
a pinned `:5177` with a curl poll rather than a new `wait-on` dependency, run
`npm run qa:drivers`, upload the JSON report as an artifact.

Getting there needed one mechanical fix: **23 of the 24 CDP drivers hardcoded
the Windows Chrome path**. Only `qa-screenshots.mjs` read `CHROME_PATH`, so
`npm run qa:drivers` could not have run anywhere but the dev box. All 23 now
take the env var with the same Windows fallback, so local behaviour is
unchanged and CI can point at its own binary.

The job is `continue-on-error: true` **on purpose, and this is the honest
reason**: the runner has no GPU, so Chrome falls back to SwiftShader at ~2 fps
and no pixel comparison can agree with a baseline blessed on real hardware.
The drivers' logic checks (does the window open, does the command land, does
the sim tick) still carry signal, so the report is worth having — it just
cannot gate until goldens can be blessed in the same environment. Promoting it
to blocking is a Q10 question, not a Q0 one.

Gate: typecheck · lint · 3261/3261 · determinism 3/3 · build. No source
changes, so no new oracles and no determinism movement.

## Q1 — NewGRF load-wiring + registries (v0.86.0-q1, 2026-08-03)

Roadmap v5 shipped nine Action 0 feature parsers. Every one of them was
correct and **none of them was reachable from gameplay** — the only caller of
any `scan*Specs` in the tree was a test. Q1 is the boundary that was missing,
plus the four gaps that boundary exposed. Spec
`docs/spec/93-newgrf-load-wiring.md`.

**The disable flag now has a reader.** Z1 added `grfDisabled` to all eight
registries and said, correctly, that nothing should read it until there was a
load path to read it in. `newgrf_load.ts` is that path: `GrfErrorList` with
upstream's dedup-by-`nfo_line` rule (newgrf.cpp:148-152 — `find` then
`emplace`, so the *first* error on a line wins and a property list that trips
repeatedly reports once), `ChangeInfoResult` as the enum our booleans were
encoding all along, and `handleChangeInfoResult` mapping it exactly as
act0.cpp:112-139 does. The one asymmetry worth naming: `CIR_UNKNOWN` stamps
`param_value[1] = property` and `CIR_INVALID_ID` does not, because an invalid
id has no offending property to blame — a test pins that rather than letting a
later tidy-up "fix" it.

**The manager window shows the errors** (P1's deferral, which was waiting for
exactly this). `GrfConfig` carries `errors`, and `grfErrorRows` formats
upstream's messages with upstream's parameter numbering — `{4:HEX}` is the
property, `{3:NUM}` the sprite line. Our train decode stops at the first
unknown property without recording *which*, so that path reports property 0;
rather than print a plausible-looking `0x00`, the formatter omits the number
and says so. The feature scanners report properly.

**Road stops, feature 0x14** — the ninth parser, built to Z1's instruction:
`grfDisabled` from the first commit, prop 0x16 covered. Three findings, all
upstream's:

- **The property family ends at 0x16, not 0x1A.** The plan said 0x08..0x1A;
  `RoadStopChangeInfo` (act0_roadstops.cpp:90-178) has no 0x17-0x1A, so those
  land in `CIR_UNKNOWN` and disable — which is right for a GRF written against
  a newer spec. Two tests assert that.
- **Props 0x13/0x14 read past their array on purpose.** `bridgeable_info` is
  `std::array<..., 6>` and the declared tile count may exceed it; upstream
  reads every byte and stores six (`} else { buf.ReadByte(); }`, :145-148).
  Reading fewer would desynchronise the stream, so the oracle checks a
  following property still lands after a 9-tile overflow.
- **0x16 *is* in the ignore table here.** Z1 pinned that houses and industry
  tiles omit their badge case while objects and industries carry theirs; road
  stops carry theirs too, so a badge list on an unallocated road-stop id must
  not disable the GRF. Tested against exactly that case.

**Cross-GRF id translation.** `OverrideManager` ports `OverrideManagerBase`
(newgrf_commons.h:198-227) with its real field names (`maxEntities`, not
`max_new_entities`) — allocation starts at `maxOffset` so originals keep their
ids, and the same local id from two GRFs is two entities. The interesting part
is that the six derived managers **do not agree**, and the differences are
load-bearing: House, IndustryTile, Airport and AirportTile all run the claim
loop, but **only House omits `enabled = false`** on the overridden original
(a house override replaces the graphics of a house that stays in rotation; an
overridden industry tile is withdrawn). Industry has no loop at all — it
resolves first and finishes by *enabling*. Object has no loop either and
defaults its substitute to `OBJECT_TRANSMITTER` rather than reading one from
the spec, plus `CheckValidNewID` rejects 0xFF. All of that is in the spec and
under test.

**The airport table was wrong in a way that could not be fixed by editing the
table.** B7 shipped seven entries in an order of our own; upstream has ten, and
**our Metropolitan sat on upstream's Heliport id**. Renumbering alone would
have been a silent save corruption, because the ids are load-bearing in three
places: `FTA_BY_TYPE` is positional, the air toolbar sends `{ type: i }`
positionally, and `WaterAirManager.airportType` is *saved*. So the renumber
ships with save **v13** and a remap: `restoreState` takes the loaded version
and rewrites pre-v13 ids through `LEGACY_AIRPORT_ID_REMAP`. A round-trip
oracle forges a v12 save holding the old Metropolitan id and asserts it loads
as a 6x6 Metropolitan rather than a 1x1 Heliport with aircraft parked on tiles
the spec says do not exist.

The table also gained upstream's real `min_year`/`max_year`/`noise`/
`maint_cost`, so airports are now year-gated — a 1930 game offers only the
country airfield, and that airfield *closes* in 1959 rather than staying
available forever. The toolbar reads `availableAirports(year)` instead of a
hand-kept name list, which is what let the two orders drift apart unnoticed in
the first place; widget ids are now the airport type, not a list index, so a
filtered list still dispatches correctly. Intercontinental, helistation and
oil rig have no FTA graph of their own yet and borrow the nearest — named as
an approximation in both the code and the spec, not claimed as parity.

**Per-climate rosters.** All three roster tables have carried
`EngineInfo::climates` since they were ported and **nothing has ever read it**,
so a toyland map offered steam engines upstream never lists there. The test
lands at `isEngineBuildable`, the shared gate for purchase and autoreplace,
with the landscape as an **optional** argument — omitting it is byte-identical
to before, which is what keeps the determinism corpus stable, and
`GameState.enableClimateRosters()` now turns it on alongside the industry and
station rosters it already flipped. `buyVehicle` deliberately calls
`engineInClimate` rather than `isEngineBuildable`: the latter also gates on
introduction date, which `buyVehicle` has never done, and slipping that in
would be a real behaviour change wearing a climate change's clothes.

**GRF string ids** resolve through `mapGrfStringId`'s three ranges
(0xD800-0xFFFF general, 0xD000-0xD7FF callback with the 0x400 bit masked out,
everything else an original-TTD reference) in a two-phase pass, because a name
property may reference an Action 4 string appearing *later* in the same file.
`TTDPStringIDToOTTDStringIDMapping`'s table is not ported — there is no TTD
string table here to map into — so such a reference resolves to a visible
marker rather than silently blank.

Five existing tests needed updating and all five were the renumber's honest
fallout (airport capacity/catchment ids, the FTA table length, and K1's
`SAVE_VERSION === 12`, now a `>=` since the assertion was about K1's fields
surviving a round trip, not about the version number).

Gate: typecheck · lint · **70 new Q1 tests** · full suite 3331/3331 ·
determinism 3/3 · build. Save v13.

**Deferred to Q3, deliberately:** applying the resolved house / industry /
airport / object specs to live gameplay. Q1 stops at loadable, translated and
named. Road-stop rendering and the class picker are Q6.

## Q2 — Per-tile animation counter + register wiring (v0.87.0-q2, 2026-08-03)

Two gaps that N3, N4, N5, N6, N7 and spec 76 §6 all named independently, which
is usually a sign they are the same gap seen from different sides. Spec
`docs/spec/94-animation-registers.md`.

**Every feature could answer "what frame is this tile on?" and nothing could
ask.** `newgrf_objects.ts`, `newgrf_houses.ts`, `newgrf_industry_tiles.ts`,
`newgrf_airport_tiles.ts` and `newgrf_station_vars.ts` each take an
`animationFrame` from their caller — and a grep for a caller outside the tests
found none, in the whole tree. `src/sim/animation.ts` is the counter that was
missing.

**Storage was already there.** Upstream keeps the frame in `m7` and the
animated-set membership in `m6` bits 0-1 — and `m7` is one **shared** byte
across houses, objects, industries and stations, not a per-feature bit split
(tile_map.h:250-266). Our `GameMap` has carried both arrays since P0 with
nothing writing `m7` for these tile types, and our station tiles use `m6` bits
3-6, so upstream's layout dropped in without collision. A test pins that the
animated-state write leaves the station type alone.

**Three findings in `AnimateTile`, all upstream's, all now under test:**

- **`frame < num_frames`, not `<=`.** A spec with `frames = 3` runs frames
  0,1,2,3 — *four* — before the loop-or-stop decision. A `<=` here is the kind
  of off-by-one nobody would notice for years.
- **`0xFE` from the next-frame callback means "use the counter", not "frame
  254".** A naive `frame = callback & 0xFF` gets this wrong and looks right.
- **`AnimationStatus::NoAnimation` is `0xFF`, not a third small value**, and
  the distance is load-bearing: the loop-back branch tests `status == Looping`
  specifically, so a spec that never set a status falls through to *stop*
  rather than looping forever.

`ChangeAnimationFrame` is a separate port rather than a shared decoder, because
the same low byte means something different there: `0xFE` *starts* the
animation instead of deferring to a counter, and there is a fourth case
(`0xFD`) that does nothing at all. Two tests put those side by side.

**The animated-tile set keeps upstream's three states and its laziness.**
`Deleted` exists because a tile removed *during* the animate pass must not
shuffle the vector under the iterator — so `remove` marks and the next pass
sweeps. That is why `add` pushes only when the prior state was `None` (a
`Deleted` tile is still in the vector and must be resurrected, not duplicated),
and why the sweep is an index walk with swap-removal rather than a filter (the
entry swapped into the current slot has not been visited yet). Each of those
three is a test, and the "deleted during its own visit" one asserts the entries
survive that pass and are swept on the next — which is the behaviour, not a bug.

**Register wiring.** `grf_stations.ts` ran `processRegisters` over
`new Array(0x110).fill(0)` with a comment saying so honestly: D11 built the
walk and D12 built `resolveStationRelocation`, but **nothing ever parsed the
Action 1/2/3 chain for the station feature**, so every `TLF_DODRAW` entry read
"do not draw". Q2 adds that scan — the same shape
`newgrf_vehicle_sprites.ts:87-125` uses — and each var10 now resolves through
the chain, whose `TemporaryStorageArray` *is* the register file. A GRF that
defines layouts and no groups keeps the old path, which is correct for it.
`GSF_STATIONS` became a named export in the process; it had been an inline
`0x04` with a trailing comment.

**Opt-in, and the guard is unusually simple.** `m6` and `m7` are *already* in
the determinism hash, since it walks every map array — so there is no separate
hash guard to forget. The pass simply never writes until `enableTileAnimation()`
is called, and a test asserts 50 ticks of an unflagged sim leave both arrays
zero. The save gains an optional `animatedTiles` field inside v13 (absent = the
feature was off, which is every pre-Q2 save); only the *order* is saved, because
the per-tile states ride the map arrays, and order is the part that matters
once swap-removal is in play.

**What the tick drives today.** `GameState.animatedTileSpecProviders` is a
registry rather than upstream's dispatch-by-tile-type, because Q2 has no
feature attached: the GRF specs are parsed and registered but not bound to live
tiles until Q3. A list lets Q3 add each feature's provider without reopening
the tick, and lets a test drive the counter now without inventing a fake house.
Callback *execution* is likewise injected — Q2 pins the interpretation of the
return value, which is where the traps are, and Q3 plugs in each feature's
chain.

Gate: typecheck · lint · **50 new Q2 tests** · full suite 3381/3381 ·
determinism 3/3 · build.

**Deferred, named:** `MarkTileDirtyByTile` is a no-op (we have no tile-dirty
system; the render layer rebuilds from state), and the decoded sound id is
surfaced on the result but not played — that is Q5.

## Q3 — NewGRF into live gameplay: houses and industries (v0.88.0-q3, 2026-08-03)

N4 parsed feature 0x07 and N5 parsed 0x0A/0x09, both correctly, and both
recorded the same deferral: nothing consults the result. Q1 made those specs
loadable, translated and named; Q2 gave their tiles an animation frame; Q3 is
where they take effect. Spec `docs/spec/95-newgrf-live-gameplay.md`.

**The house pick was uniform where upstream weights it.** `tryBuildHouse`
filtered by climate/zone/year and then did
`candidates[(r >>> 16) % candidates.length]` — one draw, and if the chosen
house failed a later check the whole attempt failed. `TryBuildTownHouse`
(town_cmd.cpp:2865-2933) accumulates `probability` into `probability_max`,
draws `RandomRange` against it, and **samples without replacement**: a rejected
candidate is removed and another is drawn. Two details in that removal are
load-bearing and now pinned by tests — it is `probs[i] = probs.back();
pop_back()`, so the remaining order *changes*, and the next draw walks that
changed order. A stable splice would pick a different house from the same
random value.

Weights themselves needed a decision. `HOUSE_SPECS` has no `probability`
column and inventing per-house numbers would be porting from imagination, so
every original weighs 1 and the *mechanism* is what changed — which is exactly
what a GRF needs, since a GRF house does carry prop 0x18 and can then outweigh
the defaults.

**Arctic is two climates, not one.** `houseClimateBit` takes the altitude
because upstream picks `ClimateSubarcticAboveSnow` or `...BelowSnow` on
`maxz > HighestSnowLine()` (town_cmd.cpp:2831) — an arctic map has two
different house rosters by height, which is why `HOUSE_SPECS` carries both `Aa`
and `Ab` letters and why passing "arctic" alone would have been wrong.

**The override registry translates on read, not on write.** `GetHouseType(Tile)`
runs every map read through `GetTranslatedHouseID` (house.h:140-144), so an
overridden original *becomes* the new house without the map being rewritten —
which is what lets an override apply to a game already in progress. Vars 0x61
and 0x67 fall out of the same registry, and 0x67's three answers are genuinely
distinct: `0xFFFFFFFF` for a non-house tile, **`0`** for an original house
(which has no GRF), and the GRF id otherwise. A test asserts all three, because
collapsing the first two is the obvious mistake.

**Our tile encoding caps house ids at 511, not upstream's 4096.**
`makeHouseTile` packs the id into `m3` bit 0 plus `m4`. That is 110 originals
plus 401 GRF houses — more than any real house set — but it is a real limit, so
the override manager is sized to it and `MAX_STORABLE_HOUSE_ID` says why,
rather than leaving it to be discovered when a spec silently fails to store.

**Cargo acceptance has two callbacks that do different things.**
`CBID_HOUSE_ACCEPT_CARGO` supplies **5-bit cargo ids** and replaces only the
types; `CBID_HOUSE_CARGO_ACCEPTANCE` supplies **4-bit amounts** and **returns
early**, replacing the table outright. Bit 12 is a non-temperate special case
sending slot 2 to food. Four tests, one per behaviour, because the bit widths
differ and swapping them would look plausible.

**The plan's `IndustryBehaviour` names were wrong** — they came from an older
OpenTTD. At this pin there is no `BuiltOnDesert`, `BuiltOnSnow`,
`AiCreatesAirSupply`, `AiCreatesShipSupply`, `DontIncrTwice` or
`NoProduceGrowth`. Desert and snow siting is not a flag at all but a
`check_proc` dispatch table (industry_cmd.cpp:1258-1400); air and ship AI
routing merged into `AIAirShipRoutes`; "don't increase production" is
`DontIncrProd`. The real 20-flag enum is ported, and a test pins the bit values
so the next person to read the plan finds the correction rather than the claim.

**Two behaviours now change the world.** `PlantFields` gives the farm its
fields: a `Chance16(1, 8)` roll per production step, an offset of
`Random() % 31 - 16`, a size of 4-7 per axis (8-11 in arctic), and — the part
that is easy to miss — the field is **abandoned entirely** unless over half its
area is suitable (`count * 2 < ta.w * ta.h`). Upstream does not plant a sparse
field. `CutTrees` gives the lumber mill its only source of production: a
40-tile spiral for **one** grown tree per call, at half the production cadence
(`INDUSTRY_CUT_TREE_TICKS = PRODUCE_TICKS * 2`), for 45 units. N1 recorded that
without this a lumber mill produces nothing at all, and an integration test now
demonstrates both the chop and that a sapling is left alone.

**The input multiplier is a matrix, not a constant.**
`DEFAULT_INPUT_MULTIPLIER` applied one flat 256 to every (input, output) pair;
upstream's `input_cargo_multiplier[in][out]` (industrytype.h:118) is per pair.
Every temperate row is 256, which is exactly why the flattening was
undetectable — and why a default-256 matrix changes nothing until a GRF or a
non-temperate row says otherwise.

**An industry is a tile list, not a rectangle.** `_tile_table_coal_mine_0` is
**six tiles inside a 3×3 box**, so `size: [4, 4]` both over-reserves and
mis-shapes it. `build` now walks an explicit offset list, defaulting to the
`w × h` grid when no layout is registered — so nothing moves today — and writes
the per-tile gfx into `m5`, which industry tiles left free. The layout-choice
walk reproduces one detail worth having: upstream increments *before* first
use, so the initial `RandomRange` value is the **last** candidate tried, not
the first.

**Opt-in, for a stated reason rather than habit.** The weighted pick consumes a
different number of random values than the uniform one, and both behaviour
branches draw, so turning either on unconditionally would move every worldgen
hash on a map with **no GRF loaded at all**. `enableGrfGameplay()` flips both
halves together; off, the growth loop and the industry tick run exactly as
before. Tests assert the off state and the on state separately.

Gate: typecheck · lint · **44 new Q3 tests** · full suite 3425/3425 ·
determinism 3/3 · build.

**Deferred, named:** trying the *next* layout when one does not fit needs
`build` restructured around the candidate loop — with a single layout
registered (the common case) the two are identical. Airports and objects are
still parse-only; they have no live gameplay path of their own to wire into
yet.

## Q4 — Sim orphans (v0.89.0-q4, 2026-08-03)

Six items K3, K5, K7 and the ONEOFF list left behind. They have nothing in
common except that each is a small hole in an otherwise finished subsystem —
which is why they were deferrable and why they had to close before v1.0.0.
Spec `docs/spec/96-sim-orphans.md`.

**Shared orders did not survive a save, and nothing said so.** K3 implemented
sharing the honest way — two `Train`s holding *the same array object*, which is
exactly what upstream's `OrderList` pointer does, and its comment says as much.
That is right in memory and silently wrong across `saveGame`: `save.ts` wrote
`orders: t.orders` per train and read it back into a fresh array per train, so
two vehicles that shared before a save no longer shared after it. No error, no
warning — the next edit through one vehicle simply stopped reaching the other.

The fix is the indirection upstream already uses and **our own `.sav` importer
already reproduced** (`sav_import.ts`: two vehicles with the same `ordersRef`
get the same array). Save **v14** emits a de-duplicated `orderLists` pool and a
per-train `ordersRef`; the loader creates one array per pool entry so every
train naming an index holds the same reference.

The pool de-duplicates by **array identity, not by contents**, and that is the
part worth guarding: two trains with equal-looking but genuinely separate lists
must round-trip as two lists. A contents hash would merge them and invent a
link the game never had. There is a test for exactly that, alongside one that
pushes an order through one train and checks it appears on the other.

A pre-v14 save keeps its inline `orders` field and loads with sharing lost —
the state it was actually saved in. Inventing a link on load would be worse
than being faithful to what the old format recorded, and a test pins that too.

**`CmdOrderRefit` can bounds-check now.** K3 accepted any non-empty string and
explained why: "no central cargo-id registry exists in this sim". `CARGO_SPECS`
is that registry, and `resolveCargo` already maps `mixed:` role names against
the climate, so the check is real — an id no spec names is rejected rather than
stored and later ignored. Role names still pass, because an order may
legitimately name one. The `NoLoad` rule is unchanged.

**The `.sav` importer's `skipTo` remap.** K7 dropped the order types our model
has no place for and recorded the consequence: dropping order 3 of 8 leaves
every `skipTo` above 3 pointing one place too far, so an imported train jumps
to the wrong order — worse than not importing the conditional at all. The
decode is now two passes: the first records where each source index landed, the
second rewrites every surviving conditional through that mapping. A `skipTo`
that pointed *at* a dropped order resolves forward to the next survivor, which
is what `deleteOrder` already does when a targeted order is deleted in play.

**Ship and aircraft breakdowns had no switch.**
`WaterAirManager.enableBreakdowns` has existed since P4f and initialises every
existing ship and plane; `set_setting` had `breakdowns` and `rvBreakdowns` and
nothing for water or air, so the feature was reachable only from a test. K5's
audit found the model already correct for all four types — `waBreakdowns` is
the switch it was missing.

**`serviceInterval` was decorative on ships and aircraft.** Both types have
carried the field since pV, it is saved, and **nothing has ever read it** —
there is no order type that sends either anywhere, so the interval counted down
against nothing and `serviceShip`/`serviceAircraft` were callable only by hand.
`advanceServiceDay` closes the loop at the minimum honest level: a vehicle
whose interval has elapsed *and that is stopped at a stop* is serviced there.
Not upstream's `CheckIfShipNeedsService` order machinery — that needs a
depot-order model these two types do not have — but enough that the field is
not decoration, and the natural place for the real routing to land. Interval 0
means never, not every day, which is the guard worth having a test for.

Gate: typecheck · lint · **16 new Q4 tests** · full suite 3441/3441 ·
determinism 3/3 · build. Save v14.

**Deferred, named:** the full ship/aircraft depot-order model. Bay-stop
`Station` registration was audited rather than rewritten — the removal path
already avoids assuming one tile, and nothing was found to fix.

## Q5 — Audio live (v0.90.0-q5, 2026-08-03)

J1 built the sound bus and J2 the jukebox, both complete, both tested, and both
wired to asset loaders that **nothing ever called**. `AudioBus.loadCatalogue`
had zero callers in the tree, so every effect resolved to silence;
`MusicPlayer.setSource` had none either, so the jukebox permanently reported
"no music files installed". Q5 gives them their assets.

**OpenSFX 1.0.3, and it decodes cleanly.** `tools/fetch-assets.mjs` grew a set
table and a `--only` flag; `--only sfx` fetches the 13 MB catalogue.
`parseCatalogue`/`readCatSample` — ported in P17a and unit-tested since without
ever seeing a real file — read all **73 samples** first try, 16-bit 44.1 kHz
mono throughout, 13.2 MB of PCM.

Two of the 73 decode to zero-length PCM, and that is not a bug: OpenSFX ships
deliberate placeholder slots whose own embedded names say so — *"Unused/Nothing".
Trivial empty sound file* at slot 34, and a second at 50 that exists only "to
force OTTD checksum diff". My first assertion was "every sample has PCM", which
failed honestly and was wrong; the right assertion is that every sample
*parses*, with exactly two blanks. Both numbers are now pinned.

**OpenMSX 0.4.2 for the jukebox.** 31 standard-MIDI tracks plus the `.obm`
that maps catalogue slots to filenames — `theme`, then `old_0..9`, `new_0..9`,
`ezy_0..9`, which is exactly the index order `music_playlist.ts` documents.
`OpenMsxMusicSource` parses that mapping and serves track bytes through J2's
existing `MusicSource` seam, so no window or playlist code changed.

`parseObmFiles` returns a **sparse** array rather than compacting: a set missing
a slot leaves a hole instead of shifting every later track down, which would
silently misname them — the kind of bug that surfaces as "the jukebox plays the
wrong song". There is a test for it.

**What this deliberately does not do: synthesise.** A `.mid` is notation, not
audio; hearing it needs a synth with an instrument bank, and the freely-licensed
General MIDI soundfonts run 30-140 MB against OpenMSX's 140 KB — an order of
magnitude more than every other asset combined, for one feature. So Q5 makes
the catalogue real without making it audible, and `assets/ATTRIBUTION.md` says
so under "Not bundled, and why". The seam takes a synth without touching
anything above it.

**One fetcher bug, found by using it.** The tar walker kept basenames, and
OpenMSX's archive (unlike OpenGFX's) carries directory entries — whose basename
is empty, so it tried to write a file with no name and crashed on `EISDIR`.
Directory entries are now skipped.

**`main.ts` hit its structure cap**, which is what that cap is for. Rather than
raise it, the whole audio boot moved to `src/app/audio_boot.ts` — the sound bus,
the gesture unlock, both asset loads and the jukebox wiring, behind one
`bootAudio(deps)` call.

**Tests are pure; the assets are the QA driver's job.** The catalogue files are
gitignored (25 MB with OpenGFX), so a vitest that read them would fail on a
fresh clone. The 12 unit tests cover the `.obm` parser, MIDI detection and the
player's status contract — including the distinction J2 built deliberately,
that a source returning null is `not-installed` while a throwing one is
`error`. `tools/qa-q5.mjs` covers the rest **in the browser**, which is the only
place the claim can be made: the page fetches 13 MB, walks all 73 samples,
confirms the two blanks, and reports 31 tracks wired into the jukebox. 8/8.

One QA finding worth recording: the music checks first read 0 tracks, which
looked like a parser failure and was a **wait window** — 31 sequential fetches
finish well after the single-file sound catalogue, and the driver was polling
for both with one timeout sized for the fast one.

Gate: typecheck · lint · **12 new Q5 tests** · full suite 3453/3453 ·
determinism 3/3 · build · `qa-q5` 8/8.

## Q6 — Text input, rename dialogs, console, UI orphan sweep (v0.91.0-q6, 2026-08-03)

K2 shipped eight `rename_*` commands with no way to reach them. The console
engine had no window. The settings-tree search box was "driven by the
*keyboard* rather than a text widget the pix engine has" — its own comment. All
three were the same missing thing: **the UI has never had a text-input
widget**. Spec `docs/spec/97-text-input-ui-orphans.md`.

### The foundation

**`Textbuf`** (`ui/textbuf.ts`) ports upstream's byte/char accounting. The two
limits are compared *differently* — bytes with `<` because `max_bytes` includes
the terminating NUL, chars with `<=` because `max_chars` counts it — and a
UTF-8 character costs one char and up to four bytes, so a name can hit either
ceiling first. Our caret is a **character** index rather than a byte offset:
upstream tracks bytes because it indexes a `std::string`, but JS strings are
UTF-16 and iterating by code point removes a whole class of mid-character bugs.
Tests pin an emoji as one character rather than two units, in both insert and
delete.

**`QueryStringModel`** carries two upstream behaviours that a reimplementation
gets wrong. "Default" **clears and confirms** — the C++ falls through
`DEFAULT → OK → CANCEL` (misc_gui.cpp:950-979) — which is not what the label
suggests. And **cancel is an explicit callback with null**, because `Close`
reports `std::nullopt` when the OK path did not fire (:1011-1025), so a caller
can always clean up in one place.

**Signs are deliberately excluded from the rename table.** `signs_gui.cpp`
runs its own window whose empty-text case *deletes the sign*; folding it into
the shared dialog would either turn "clear the name" into "delete" for the nine
other targets or lose sign deletion entirely.

**`TextFocus`** is one keyboard-focus owner. Each text consumer used to bolt
its own case onto the single `keydown` listener — palette, settings search,
hotkey capture — and renames plus a console would have made it five. It drops a
target whose window has closed, because a dialog closed by its own OK button
has no opportunity to release and a stale holder swallows every later keystroke
with no error to point at.

### What the sweep closed

**The console was never constructed.** `new Console()` appeared in no file
outside its own module and its tests, so P17b's registry, its executor and the
cheat commands behind it were unreachable from a running game. The window and
`createTextWindows` fix that.

**Rename buttons** on depot, station, town, company and president — plus
`Close airport`, whose per-station `airportClosed` flag has been saved since
v12 with nothing able to set it, and `Replace`, opening the autoreplace window
the depot could never reach.

**Signal convert now converts.** The picker's toggle had a tooltip reading "not
yet implemented" and set a flag nothing consumed. `SignalManager.build` already
overwrote an existing signal's type, so `convertOnly` is the missing half — it
refuses tiles with no signal, so a convert drag modifies the line it is dragged
along instead of building new signals in the gaps. The phrase "not yet
implemented" no longer appears anywhere in `src/ui`.

**Train detail tabs** (cargo / info / capacity / total). One function over a
tab id rather than four, because every tab is a projection of the same consist.
A train is the only vehicle type with tabs — it is the only one with a consist.

**Five settings rows** for keys later phases added with no way to reach them:
ship/aircraft breakdowns, service intervals, fences, tile animation and GRF
gameplay. The last two had no `set_setting` handler at all. `tileAnimation` is
deliberately **one-way**: the animated-tile set is map state, and turning it off
mid-game would leave tiles marked animated with nothing advancing them.

### Three bugs the tests and driver caught

None came from review.

1. **Tab completion re-derived its prefix from a line it had already
   rewritten**, so after one completion the line read `help ` and matched
   nothing — every subsequent Tab stuck on the first candidate.
2. **The console's refresh provider called `mgr.refresh()`**, which invokes
   every window's refresh provider, which called it again — the stack blew on
   the driver's first run. `applyContent` alone is what a keystroke needs.
3. **The QA driver's synthetic events carried `key` but not `code`.** Text
   input reads `key`; the hotkey registry reads `code`, because every upstream
   binding is physical (spec 48 §1). Typing worked and no hotkey ever fired,
   which looked exactly like a focus leak — a driver bug wearing a code bug's
   clothes.

`main.ts` hit its structure cap twice; `app/text_windows.ts` and
`app/keyboard.ts` are the extractions rather than a raised cap. The keyboard
router's *ordering* is the whole content of that module, so it is stated once
at the top and enforced below.

Gate: typecheck · lint · **55 new Q6 tests** · full suite 3508/3508 ·
determinism 3/3 · build · `qa-q6` 9/9.

**Deferred, named:** depot drag-reorder (needs a drag gesture the pix matrix
does not have), the orders shared-vehicle list, waypoint view, highscore,
custom-currency and textfile-viewer windows. All carried to the Q10 ledger.

## Q7 — Localization: the full migration (v0.92.0-q7, 2026-08-03)

H4 built the framework and migrated the handful of call sites it needed to
prove itself; ROADMAP recorded the rest as "the one structural UI gap". Q7
closes it. The string table goes from **77 ids to 293**, and a structural test
keeps every future window honest. Spec
`docs/spec/98-localization-migration.md`.

**The sweep is mechanical because by hand it is unreliable, not merely slow.**
~114 files, and the failure mode is a missed literal nobody notices until a
translator asks why one button is still English. `tools/loc-migrate.mjs` does
the rewrite and its *output* is reviewed rather than each edit.

**It went wrong twice, and both mistakes are general.**

*Capitalisation is not evidence.* The first `isCandidate` accepted any
capitalised phrase, and the sweep rewrote `key === 'ArrowUp'` into
`key === str('STR_ARROWUP')` across the console and the text buffer — turning
keyboard **comparisons** into translated labels. Reverted with
`git checkout src/ui/`, which is why the sweep was run against a clean tree
rather than a working one. The tool now decides by **syntactic position**: a
literal is migrated only in a label context (`label(`, `textBtn(id,`, `title:`,
`tooltip:`) and never on a line that compares, switches or annotates a type.

*An over-broad guard hides the thing it guards.* The type-annotation rule also
matched `title: 'Error',` — an object property, not a type — so the corrected
tool found **nothing**. Narrowed to unions, `type`/`interface` lines and
`readonly` fields.

727 raw candidates → 223 in real label positions → 201 distinct ids across 50
files. Twenty more were rejected by the punctuation filter (`Bridge / Tunnel`,
`(no signs placed)`) and migrated explicitly in `tools/loc-finish.py`: a
filter's false negatives deserve a list, not a loosened rule that would then
admit real code. One of those twenty was also a text fix — the build-vehicle
tooltip read "needs a text field — U5", a limitation Q6 removed.

**Four format codes, and one deliberate refusal.**

`{DECIMAL}` **splits rather than divides** (strings.cpp:1332-1346): 1234 with 2
digits is `12.34`, and it takes two parameters. It also forced a real fix —
the decimal separator is a *separate* language field from the group separator,
and conflating them is how a European build renders `1.234` as `1,234`.

The four date forms differ exactly as upstream's do, with the month **0-based**
throughout. Upstream takes a packed `TimerGameCalendar::Date`; we take
`{year, month, day}` because our sim has no equivalent to pack into — the
shapes are upstream's, the numbers are ours.

`{G}` **stays a stub, deliberately.** Upstream's gender machinery is two-pass:
`{G=DER}` emits an invisible marker at a string's start, and `{G 0 Der Die
Das}` re-formats the referenced parameter with `_scan_for_gender_data` set,
reads the marker back, and picks by it. That needs `##gender` pragmas in packs
we do not have, and it changes nothing for English — whose pack declares no
genders, so upstream's own English build takes the first word, exactly as ours
does. Porting it now would be speculative work with no language to test it
against. The mechanism is written down in spec 98 §2 so it can be ported when a
pack arrives. `{STRING.case}` is left for the same reason.

**The language picker** holds metadata, not loaded packs: a picker that loaded
every language to show its own name would download all of them to render a
menu. A failed fetch leaves the current pack in place, because half a UI in a
new language is worse than all of it in the old one.

**The structural test** asserts every id resolves, **no two ids share a text**
(that would be two translation jobs for one label), no raw literal sits in a
label position outside a short allowlist, and the allowlist names only files
that exist — a stale entry would silently exempt nothing.

Gate: typecheck · lint · **20 new Q7 tests** · full suite 3528/3528 ·
determinism 3/3 · build · `qa-q6` 9/9 re-run after the sweep, since 50 files
were rewritten and the browser is where a broken lookup would show.

## Q8 — Scenario editor completion (v0.93.0-q8, 2026-08-03)

**More of this existed than the plan assumed**, which is worth saying plainly:
E3 shipped editor mode with free construction, hand-placed towns and
industries, terraform/clear/tree tools and a toolbar; S6 added the
scenario-only decorations; `editorMode` has been a saved field all along.
Auditing before writing found four real gaps, and Q8 is only those. Spec
`docs/spec/99-scenario-editor.md`.

**House placement** attaches to the **nearest town** and refuses when there is
none. That is structural, not a policy choice — a house with no `Town` breaks
`numHouses`, the population, the zone radius and every per-town statistic that
follows the link. Unlike town growth's own placement it ignores zone, year and
climate, because the editor is exactly where a designer overrides those.

**Rivers paint `WaterClass.River`, not `Canal`**, and the difference is not
cosmetic: a canal is *owned* — its owner paid for it and can be charged to
remove it — while a river belongs to nobody. A canal here would look identical
on screen and behave wrong the first time anyone tried to remove one. The tool
is a `lineAuto` drag rather than a point brush, because a river is a line.

**The start year** moves the calendar, not anything's age: a scenario says when
play begins, and what the designer placed is not retroactively aged to match.
The toolbar steps in decades — a start year is a broad choice, and stepping by
one would take fifty clicks to move usefully.

**Two flags, and the distinction is the feature.** `editorMode` says the editor
is open *right now*; `isScenario` says this file is a designed starting
position. A scenario is still a scenario after the editor closes, and a player
loading one wants a fresh game rather than someone's editing session. So
`playScenario` closes the editor, **clears** `isScenario` (the result is a
game, not a scenario), restores the standard opening finances — the designer's
session balance is not the player's start — and keeps the map, towns,
industries and start year exactly as saved, which is the point.

`saveScenarioToFile` sets the flag before serialising and **restores its
previous value** rather than clearing it. The case that looks identical and is
not: saving a scenario that was itself loaded as one.

The load path sniffs `isScenarioSave` and routes accordingly, so an ordinary
save still resumes exactly as before — a test asserts a resumed game keeps its
money while a played scenario does not.

`main.ts` hit its structure cap for the third time this run; `app/downloads.ts`
is the extraction. Both download paths were the same six lines with one word
changed, which is how they started and why keeping them together matters.

No save version bump: the new fields are optional (absent = not a scenario), so
pre-Q8 saves load unchanged.

Gate: typecheck · lint · **18 new Q8 tests** · full suite 3546/3546 ·
determinism 3/3 · build.

## Q9 — Multiplayer completion (v0.94.0-q9, 2026-08-03)

P16 shipped the lockstep client, the wire protocol, a dedicated relay and
desync **detection**. What it left — and ROADMAP has listed since — is what
happens *after* a desync is detected, how a client joins a game already running,
and the windows a player needs for either. Spec
`docs/spec/100-multiplayer-completion.md`.

**Our save is already the snapshot.** `saveGame(sim)` produces a deterministic
byte image that `loadGame` restores hash-identically, and the save round-trip
test has asserted exactly that since P13b. So resync did not need a new
serialisation format — it needed the *exchange*.

**Two details in that exchange are easy to miss and fatal to skip.**

The **frame a snapshot was taken at travels with it**, always, as a
`{ frame, data }` pair. A snapshot restored at the wrong frame desyncs
immediately and permanently, because the client then executes commands for
frames the snapshot already contains.

And **commands buffered for earlier frames must be dropped** — they are already
*in* the snapshot, so replaying them applies each twice. That is a fresh desync
that looks like a failed resync, which is the worst kind of bug to debug.
`LockstepBuffer.dropBefore` is the one-line primitive that avoids it, and it has
its own test.

**The relay now holds exactly one thing it cannot avoid holding.** A stateless
relay cannot answer "what is the world right now", which is precisely what a
joining client asks. So the server keeps the newest snapshot and the frame it
belongs to — and replaces it only with a *newer* frame, because two clients can
offer within one interval and the network reorders them; taking the older would
hand a joiner a world further behind than the one already held.

**Which client answers is a policy decision**, and the honest one for
peer-to-peer lockstep is the **lowest-numbered connected client**. It is
deterministic (every peer computes the same answer), needs no election, and if
that client leaves the next-lowest takes over on its own. A test asserts
exactly one of three clients responds.

**Base64 on the wire, for a stated reason.** The transport is JSON text and a
`Uint8Array` does not survive `JSON.stringify` — it becomes
`{"0":12,"1":34,…}`, which parses back as an object and fails much later
looking like a corrupt save. There is a test that demonstrates the naive
version producing exactly that, so the next person to "simplify" it sees why.

**Join-in-progress is the same exchange minus prior state**, which is why it
needed no separate path — and the soak test proves it: a client created at tick
0 requests a snapshot and lands hash-identical to a peer 30 frames in.

**The lobby says what it is.** There is no master-server list to browse — that
is openttd.org infrastructure we neither run nor should pretend to — so the
"server browser" is the list of addresses the player has actually used.
Claiming otherwise would promise a directory that does not exist.

`desynced` is a *separate* connection state from `connected`, not folded into
it: a desynced client is still connected and still receiving, and a player has
to be told the difference to know that resyncing will help.

**The soak.** Three tests carry the phase's real claims: two clients issuing
commands over 60 frames stay hash-identical; a client diverged by a change no
command could cause recovers to the other's **exact hash**; and a fresh client
joining mid-game adopts the world at the frame it was taken.

Gate: typecheck · lint · **28 new Q9 tests** · full suite 3574/3574 ·
determinism 3/3 · build.

**Deferred, named:** the pix windows for lobby, chat and client list — the
models are done and tested, and the windows are thin projections of them, but
they are browser-tier work that belongs with a real two-machine session rather
than a headless driver. Admin commands (kick, ban, pause-on-join) likewise.

## Q10 — Final sweep, gap re-audit, v1.0.0 (2026-08-03)

The plan asked for the gap docs to be re-audited "grep evidence, not claims",
and that phrasing turned out to be the whole point of the phase.

**The gap docs were 55 versions stale.** `docs/GAP_CODE.md` was last verified
at **v0.39.2** and still claimed 66 registered commands; the tree has **147**.
`docs/GAP_SCREENS.md` was verified at v0.39.1 and still marked the station,
signal, bridge and depot pickers absent — all four shipped in RUN U — along
with the build-vehicle panel, the extra viewport, the servicing-interval
controls, refit-in-order, and the train detail tabs Q6 added this run.

So the re-audit is a tool rather than a reading: `tools/gap-audit.mjs` greps
`src/` for every command and window each `✗` row names, and reports **71 rows
closed**, **9 genuinely open**, and **23 it cannot mechanically check** — which
it lists as needing a human rather than guessing, because a tool that guesses is
how the docs got stale in the first place.

The nine open rows are named individually in the doc with *why* each is open.
Six are GS-only, multiplayer-admin, or client-side by design; three are real
gaps (road waypoints, order-backup clearing, per-company settings) and are in
the v1.0.0 ledger.

**The audit found a live bug.** `CmdRenameVehicle` was marked absent, and it
*was* absent — while **Q6 had wired a depot Rename button to it three phases
earlier**. A submitted-but-unregistered command is silently dropped rather than
raising, so the button did nothing and said nothing. `rename_vehicle` is now
registered, with tests. That is exactly the row the audit exists for, and it
only surfaced because the check greps for the command rather than trusting the
claim.

**A second reporting bug, in the QA harness itself.** The full driver run
reported "24 drivers, 23 OK" and named no failure. The odd one was `qa-v5`,
which predates H2's `PASS <name>` convention: it printed a diagnostic dump and
only failed loudly, so the runner parsed zero checks from it and marked it
`ran: false` while the driver was in fact working perfectly. It now reports
seven named checks. An aggregate that says something failed but cannot say what
is a reporting bug, not a test failure — and it would have been easy to read as
a flake and move on.

**Full QA at this commit:** `npm run qa:screenshots` 8/8 scenes ·
`npm run qa:drivers` **24 drivers, 309/309 checks** · `npm test` 3577/3577 ·
determinism 3/3 across three fresh processes · typecheck, lint and build clean.

`STATUS.md` and `README.md` are rewritten for the release, and the deferred
ledger says plainly what is left and why — the GPU/asset/deploy bucket, a
General MIDI soundfont, and nine small named items.

---

# RUN Q complete — v1.0.0

Eleven phases, Q0 through Q10, non-stop. Tests **3261 → 3577**; registered
commands **143 → 147**; string ids **77 → 293**; save format **v12 → v14**;
specs **92 → 101**. Determinism held byte-identical at every single gate.

The through-line of the run was closing things that were *built and never
connected*: nine Action 0 parsers whose only caller was a test, a `grfDisabled`
flag nothing read, an animation frame every feature could report and none could
source, a `loadCatalogue` with zero callers, a `Console` that no file ever
constructed, eight `rename_*` commands with no dialog, `serviceInterval` fields
saved since pV and read by nothing, and a desync detector with no recovery.

---

# RUN R — Completion run (v1.0.0 → v1.1.0)

Ten phases, R1 through R10, non-stop: the deep review at v1.0.0 locked four
decisions — OpenTTD's **icon** toolbar rather than the text menubar, **both**
render tiers with retro first, everything genuinely open including the
multiplayer windows, and no user pauses between phases. Per-phase commits, tags
and the full five-gate suite still happen; only the STOP gate is suspended, and
only for this run.

### R1 — Audit + docs truth (2026-08-03, tag v1.1.0-r1)

The run opens by fixing the instrument it is going to be measured with.

**`tools/gap-audit.mjs` was over-reporting, and could not have been caught.**
Q10 wrote it to re-check every `✗` row in the gap docs against the tree, and for
command rows it did exactly that: extract `CmdX`, map through an explicit alias
table, look for `registerCommand('x')`. That half was right and is unchanged.

The window half matched by **substring**. For any `✗` row that did not name a
command, it collected every four-letter-or-longer word in the row and declared
the row closed if any of those words appeared *anywhere inside* a module
filename. `window_buildvehicle` contains "build", so the prose sentence
`**Command tally (v2, at the F run)**: upstream ≈130 player commands…` closed
itself against the build-vehicle window. `picker_bridge` contains the letters of
"bridge", "ridge" and "id", and it swallowed six unrelated rows — the platform
num/len picker, the drag-n-drop sizing row, the coverage highlight, the
station-class picker, the signal widget list and the build-waypoint row, none of
which it implements. Of the 72 rows the tool reported closed, **27 were false**.

Substring matching cannot distinguish a window from a sentence, and the failure
is silent in the worst direction: a tool that over-reports "closed" recreates
precisely the stale-doc problem it was written to prevent. The rewrite:

- **Window rows** come from an explicit `WC_* → module` id-map (61 entries, four
  of them `null` = out of scope by decision with the reason inline). A row is
  closed iff the named file exists. When a module is renamed the map goes stale
  **loudly** — `MAP STALE` in the report, exit 1 — where a substring match goes
  stale silently.
- **Open windows** are a second map, 19 entries, each tagged with the RUN R
  phase that closes it. The report now answers "what is left and when" rather
  than just "what is missing".
- **Feature rows** (`| Catchment highlight | CATCHMENT | — | ✗ |`) name a widget,
  not a module. No filename test can decide them, so all 37 are reported as
  human-check instead of being guessed at.
- **Prose is skipped** and counted, not classified.
- The tool is now a module: `classifyRow(line, has)` is pure and takes the
  is-this-registered predicate as an argument, `auditWindows(exists)` takes the
  filesystem probe. The CLI runs only when invoked as one. That is what let the
  regression get a test at all — `test/tools/gap_audit_r1.test.ts`, 13 tests,
  including the verbatim prose line and the picker row that used to close
  wrongly.

At this commit the report reads: **147 registered commands**, 45 command rows
closed, **9 command rows genuinely open**, 61 windows shipped, 19 open, 37
feature rows for a human, 16 prose lines skipped.

**`GAP_CODE.md` §7 was stale in two specific claims**, both now corrected in a
new §8 rather than edited in place (the old numbers are a record of what the doc
said when):

- §7 listed "**the rename family (4 commands)**" as an open whole-subsystem
  absence. All nine are registered and have been for phases: `rename_company`,
  `rename_president` (`src/sim/commands/company.ts:103,111`), `rename_sign`
  (`signs.ts:15`), `rename_station`, `rename_waypoint` (`station.ts:40,45`),
  `rename_town` (`town.ts:24`), `rename_depot`, `rename_engine`,
  `rename_vehicle` (`vehicle_manage.ts:38,43,59`). Q6 built the dialogs; Q10
  registered the last one. A test pins the claim to the tree so it cannot rot
  back.
- §7 listed "`.sav` **OTTX/lzma**" as absent. `src/sim/lzma.ts` ships the decoder
  (spec 88). What actually remains is narrower — placing imported *vehicles and
  orders* — and that is R10.

§7's counts (124 commands, save 11, 2326 tests, 76 specs) were all superseded
before v1.0.0 shipped. §8 re-takes them from the tree: **147 / 14 / 3577 / 101**.

Both gap-doc headers now carry the v4 numbers and say plainly which method
produced them.

**Gates:** `npm test` 3590/3590 (224 files + the new one) · determinism 3/3 ·
typecheck, lint, build clean. No save bump, no sim change, no determinism
impact.

### R2 — Icon toolbar parity (2026-08-03, tag `v1.1.0-r2`)

The text menubar is gone. In its place is upstream's strip of **30 icon
buttons**, in upstream's order, because that order is load-bearing: pause is
always leftmost, the four vehicle lists are always adjacent, the six build tools
are always the same slots. A player who knows OpenTTD knows where to click
without reading, and the four text dropdowns — Build / Windows / View / Game —
reached everything while looking like a different game.

`docs/spec/101-toolbar-parity.md` records the arrangement
(`toolbar_widget.h:14`, arranged `toolbar_gui.cpp:1772-1803`), each button's
dropdown contents with its upstream `file:line`, and the four deviations, each
one a decision rather than a discovery:

1. **Group gaps.** Upstream's flat strip reads clearly at its fixed 22px sprite
   grid; at our 30px hit targets on a wide browser window it reads as a wall. The
   five gaps are CSS margin only — no button moves relative to its neighbours, so
   the positional memory the parity exists to serve is intact.
2. **Per-company submenus collapse to the local company.** `PopupMainCompanyToolbMenu`
   builds a row per company; we have one until R6 brings the multiplayer company
   model, and a one-row dropdown is a worse click than the action itself.
3. **No `WID_TN_SWITCH_BAR`.** Upstream pages the strip in two because a fixed
   SDL window cannot scroll. A browser can, so the strip scrolls and every button
   stays one gesture away instead of two.
4. **Right-click opens a dropdown, left-click runs the action.** Upstream's
   buttons open the menu on press; a button whose only behaviour was a dropdown
   would be a dead target for the obvious gesture.

**Dispatch adds no second path.** Every button and menu entry resolves to an id
in the existing `CommandActions` map — the same map that already feeds the hotkey
registry and the command palette — and the constructor throws at boot on a
missing hook, `menubar.ts:55`'s precedent and the net that would have caught
Q10's unregistered `rename_vehicle` on a click that silently did nothing. Twenty
new ids joined `commands_table.ts` rather than living only in `main.ts`, because
U2's rule is that one table is the source of truth for all three surfaces; the
cross-check is a test.

**Four folded-in gaps, each a button on a toolbar this phase was already
rewriting:**

- **Autorail was a lie.** `toolbar_rail.ts:57` bound the "Auto" button to
  `setTool('rail', {track:0})` — it silently built straight X-axis track.
  Upstream's `HT_RAIL` takes the piece from the drag's dominant axis per tile,
  which `place.ts`'s `lineAuto` and `drag.ts`'s `build_rail_line` were *already*
  computing for multi-tile drags. So autorail was never a missing command, only
  a missing flag: `auto: 1` says "take the axis even for one tile".
- **`convert_road`** has been registered since K1 (`commands/objects.ts:101`)
  with no button anywhere. It has one now, next to convert-rail.
- **`build_aqueduct`** (`commands/water.ts:26`) likewise, on the water toolbar;
  **`build_river`** joins it, editor-gated as it is upstream.
- **`build.editor`** was palette-only — the action existed and nothing bound it.
  `Ctrl+E`. (`tool.railAuto` took digit 5, upstream's own `autorail` binding; the
  two debug scenes moved up one, which is the right way round for a number key.)

The **road waypoint button is deliberately not here**: it needs
`CmdBuildRoadWaypoint`, which does not exist yet. That is R5, and the button
lands with the command rather than ahead of it.

**A real bug, found only on-device.** The dropdowns were correct in the DOM —
right entries, right height, `getBoundingClientRect` reporting 233px — and
completely invisible. The strip scrolls horizontally, and CSS cannot clip one
axis without clipping the other: `overflow-x: auto` makes `overflow-y: auto`
too, so every menu was cropped to the strip's 30px height. Menus now live on the
toolbar rather than inside the scroll container and are positioned at open time.
The first fix then produced a second bug worth recording — clearing the inline
`left` let the stylesheet's `left: 0` back in, and an absolutely positioned box
with *both* offsets resolved stretches between them, so a right-flipped menu
became a 900px band instead of moving. It sets `left: auto`.

Neither would have been caught by a structural assertion, which is why
`tools/qa-r2.mjs` (19 checks) asserts *rendered geometry*: on screen, under its
own button, inside the viewport, the width it should be, and with no scrolling
ancestor between it and the toolbar. `test/ui/toolbar_parity.test.ts` (14 tests)
keeps the order and the dispatch surface honest as pure data.

**Also retired:** `menubar.ts`, `menubar_model.ts` and their test, plus ~90 lines
of dead CSS — the U1-era `.ottd-toolbar` block had no remaining callers either.
`main.ts` went back over its 2400-line structure cap, so the `tool.*` and
`view.*` action tables became `tool_actions.ts` and `view_actions.ts`; both read
better as tables than as thirty lines inside a 200-line object literal.

**Gates:** `npm test` 3597/3597 · determinism 3/3 · typecheck, lint, build clean
· `qa:screenshots` 8/8 · `qa:drivers` 24 drivers · on-device `/browse` verified
the strip, every dropdown, the four vehicle lists and the pause/speed toggles.
No sim change, no save bump, no determinism impact.

**One pre-existing flake fixed in passing:** `qa-s4`'s takeover check waited a
flat 900ms for a command the sim executes on its next tick — on a loaded box, or
under SwiftShader where the frame loop crawls, that tick can be 1.5s away. It
polls now. The command was never the problem; the wait was.

### R3 — Town growth sim parity (2026-08-03, tag `v1.1.0-r3`, save v15)

The deep review compared our towns against `ref/screen_reference/city.png` and
called them flat and repetitive. **The art was never the problem.** The retro
tier already carries all 127 completed-stage sprites *and* the construction
stage rows — 1760 of them, extracted at spec 10. What starved it was
`src/sim/town.ts`'s `tryBuildHouse`, which filtered the 110-house table down to
about 23 reachable entries with three filters, none of which upstream has:

- `climates.includes('T')` — **hardcoded temperate**, on arctic, tropic and
  toyland maps alike. Four of the five climates were unreachable in their
  entirety, and the `Aa`/`Ab` above/below-snow codes the first extraction
  dutifully carried had never been read by anything.
- `population > 0` — parks, statues and fountains never grew. Removing this
  naively is its own bug, which is the interesting part: the table's
  population-0, empty-climate rows at 0x08, 0x15-0x17, 0x21… are **not junk
  rows**, they are the *other tiles* of the multi-tile houses above them.
  `MakeTownHouse` writes `type`, `type+1`, `type+2`, `type+3` across a footprint
  (`town_cmd.cpp:2565`) and the renderer reads the per-tile id to pick the right
  quarter of the sprite. The real rule is `BUILDING_HAS_1_TILE`, which those rows
  lack — population is a coincidence that happened to correlate.
- multi-tile placement behind `townBuildsEnabled`, default off: no towers, no
  stadium, no mall, no hotel. The entire skyline.

And `makeHouseTile` wrote `m5` as zero, so every house was born finished. No
building ever had scaffolding on it, in any tier, ever.

`docs/spec/102-town-growth-parity.md` is the port spec.
`tools/extract-house-specs.mjs` pulls the fields the first extraction left —
`probability`, `building_flags`, `max_year`, and the `HouseZones` availability
mask — into `src/sim/data/houses_ext.ts`, and `houses.ts` joins the two tables.
The extractor exists rather than a hand edit because the interesting claim is
"everything else `MS()` supplies is a constant", and a generator makes that
checkable against the macro instead of asserted in a comment.

**The availability mask is one value doing two jobs**, which is the part worth
reading twice: upstream packs the five town-radius zones into bits 0-4 and the
five climates into bits 11-15 of one `HouseZones`, and tests
`building_availability.All(zones)` where `zones` holds the tile's zone bit *and*
the map's climate bit. One `AND` replaces our two array scans — and it makes the
arctic split expressible, which it was not before: above-snow and below-snow are
decided **per tile** by `GetTileMaxZ(tile) > HighestSnowLine()`, so the same
arctic map builds different houses at different altitudes.

**Construction stages** (`town_map.h:184-240`): `m5` is `stage << 3 | counter`
while a house goes up, and `IncHouseConstructionTick` is `AB(m5, 0, 5, 1)` — one
add to the **combined five-bit field**, so the tick bits roll into the stage bits
by themselves. There is no separate advance-the-stage step, and looking for one
is how this gets ported wrong. On completion the flag goes up in `m3` and `m5`
becomes the house *age*. The population lands **when the house finishes**, not
when it starts, which is where our old code added it.

**Three bugs found by making the change, each a real defect the old filters were
hiding:**

1. **`zoneOf` returned -1 for "outside the town", and upstream has no such
   answer.** `GetTownRadiusGroup` (`town_cmd.cpp:2516`) starts at `TownEdge` and
   only ever raises it — distance decides how *central* a tile is, not whether it
   can be built on. What stops a town sprawling is that growth walks its own road
   network. With the old tight filter the -1 rarely mattered; with the real one
   it deadlocks a young town: a 2-house town has `zoneRadius[0] = 4`, so
   everything past two tiles is "outside", no house is built, `numHouses` never
   rises, the radius never grows, and the town sits at two houses forever.
2. **Houses sealed the town in.** Upstream gates house placement on
   `Chance16(6, 10)` (`town_cmd.cpp:1696`) and it is load-bearing, not flavour: a
   town grows by *alternating* houses and road, and every tile that takes a house
   is a tile the road can no longer run through. Before R3 most house attempts
   failed and the road got its turn by accident. With the real candidate list
   almost every attempt succeeds — so without the gate the first ring of houses
   walls the town off and growth stops dead at 13 houses.
3. **The one-of flags were missing entirely.** Upstream's
   `TownFlag::HasChurch` / `HasStadium` gives a town one of each; we had neither
   flag, so nothing was special and a town could build any number. Adding them
   then surfaced the save bug: they were not persisted, so a continued run from a
   save diverged from the run it was saved out of — which is what the vanilla
   round-trip test caught, and exactly what that test is for.

**Save v15.** The per-tile stage and the random-bits byte need no new field —
they live in `m5` and `m1`, always saved, always zero until now. What is new is
per-town: `hasChurch` / `hasStadium`. Pre-v15 saves load with both false, so an
old town may build one more of each; the alternative is a tile scan per town on
every load, and this is the harmless direction.

**Determinism: the suite was green for the wrong reason.** `test/determinism`
never generated a town, so the phase that rewrote house selection end to end
passed it untouched. Growth is the most RNG-dense thing in the sim — every walk
step draws, the candidate walk draws per rejection, and the pool itself depends
on tile, calendar, climate and the town's own radius. Four new determinism tests
cover it: two-run agreement on worldgen + 20k ticks of growth, tile-for-tile map
equality including `m1`/`m5`, a different-seed guard so agreement cannot come
from nothing happening, and a pinned snapshot. Agreement was proven across two
fresh runs *before* the snapshot was written, and re-checked across three fresh
processes after — the rebaseline rule, in that order.

**Four existing tests changed, each because it pinned behaviour this phase
deliberately removes**, not because it broke:

- `town_t.test.ts` asserted "multi-tile houses are gated off by default". That
  gate is the thing being deleted; the test now asserts the opposite.
- two tests asserted `houseTiles === numHouses`. A multi-tile house is *one*
  house on four tiles, so that is now `>=` (with a 4x upper bound, which is
  the bookkeeping claim they were really making).
- the passenger test built its station after founding the town, on tiles the
  town is now dense enough to have taken. It builds first — also the honest
  ordering, since a player cannot lay track through a house either.

`test/sim/town_growth_r3.test.ts` (15 tests) covers the outcome rather than the
mechanism: multi-tile houses appear, population-0 amenities appear, a tropic map
builds tropic houses, an arctic map respects the snow line per tile, a town gets
at most one church and one stadium, stages only ever advance and the population
lands on completion, and every tile of a multi-tile house advances together.
The candidate-pool test measures what actually changed and records why a grown
town does not exhibit all of it: our `growTown` is a 30-step random walk rather
than upstream's `GrowTownAtRoad` iteration, so a town saturates near 30 houses.
That limit predates R3 and is untouched by it — noted here rather than left for
the next reader to rediscover.

**Gates:** `npm test` 3618/3618 (226 files) · determinism 7/7 across three fresh
processes · typecheck, lint, build clean. Save v15.

### R4 — Town visuals (2026-08-03, tag `v1.1.0-r4`)

R3 unlocked the house table; this phase draws what it unlocked. Both tiers, and
the retro half is almost entirely wiring — which is the point.

**Retro: 1320 sprite rows were unreachable, and nothing was missing.**
`_town_draw_tile_data` has carried four *construction stages* per house per
tile-hash since spec 10 — 1760 rows — and `houseDraw` hardcoded
`TOWN_HOUSE_COMPLETED` as the index, so we drew 440 of them. That looked correct
because it *was* correct: with no stage on the tile, upstream's own
`GetHouseBuildingStage` short-circuits to 3 as well. R3 gave the tile the stage
bits; R4 passes them in. A house going up now has scaffolding on it, in the
default tier, for the first time.

Worth recording because it is easy to expect the opposite: `TileHash`
(`tile_map.h:324`) is built from `x >> 4`, `x >> 6`, `y >> 4`, `y >> 6` — every
shift discards the low four bits, so **the hash is constant across any 16×16
block**. A terrace of one house spec really is one repeated sprite upstream too.
Variety along a street comes from the mix of *specs*, which is exactly what R3
restored; the hash varies the look between neighbourhoods. A test that expected
per-tile variation would have been pinning a bug.

**3D: five archetypes to eleven, plus per-instance variation.** The five buckets
were chosen when only ~23 specs could ever be built and all of them were 1×1
with population > 0; bucketing by population alone now puts a stadium and an
office block in the same box. The new set is keyed on the upstream *name* first
(`STR_TOWN_BUILDING_NAME_*`, carried since spec 10) because that is what
upstream's own art is drawn from — a STADIUM should read as a stadium whatever
its population is — and falls back to size and population for anything unnamed,
so a NewGRF house still gets a sensible body.

Three things make a street stop looking extruded:

- **Height varies** by population (up to +60%, sqrt-damped) and by the tile's own
  random-bits byte (±12%). That byte is `m1`, upstream's `random_bits`, which
  R3 started writing and which was a hard zero before — so every house of a type
  was previously identical in both height and colour.
- **Colour varies** per instance through `setColorAt`, from the same byte. The
  palette is ours rather than ported: upstream gives each spec four
  `random_colour` entries and every original house leaves them at
  `COLOUR_BEGIN`, so there is nothing to port. A narrow per-bucket spread,
  multiplied against the vertex colours already baked into each template.
- **Multi-tile houses are drawn once**, from their north tile, at their real
  2×2 footprint. A naive per-tile loop stacks four stadiums on one stadium — the
  continuation tiles carry the consecutive ids R3 writes and are skipped by
  their missing `BUILDING_HAS_1_TILE` flag.

**Streets read as streets.** Road pieces were one dark slab: they now get a
centre line and two kerbs, instanced against the piece matrices the surface
already computes, so it costs two more meshes and no extra tile walk. And street
trees — a small tree on the verge of a road tile that faces a house, every other
tile, on the house side. Deliberately *not* sim state: a tree the sim owned
would be a `TileType.Trees` tile, which would block the house the town is trying
to build there. They take the map's own silhouette family, so a tropic town is
lined with palms rather than oaks (and not cactus — a cactus avenue is not what
a desert town looks like, and the towns sit in the rainforest half anyway).

**One placement bug, caught by a test rather than by eye:** the first tree
offset put it 0.06 units from `lampPostPlacements`'s post on the same tile
corner — it would have grown through the lamp. It is offset across the street
axis now, so the two stand side by side the way they do on a real street.

`test/render/town_visuals_r4.test.ts` (10 tests) covers the pure halves: stage
indexing and its clamp, the neighbourhood-scale hash, and street-tree placement
including the lamp-post clearance. The three.js half needs a GPU and is covered
on-device.

**main.ts hit its structure cap again**, so the block that constructs every
static-world renderer became `src/app/scene_build.ts`. Construction order reads
better as its own file than as forty lines in the middle of boot, which is what
the cap exists to force.

**Gates:** `npm test` 3628/3628 · determinism 7/7 · typecheck, lint, build clean
· `qa:screenshots` 8/8 · `qa:drivers` r2 19/19, u1 18/18 · on-device `/browse`
verified both tiers: eleven distinct house types on one map (was ~4), six houses
mid-construction, every house tile carrying random bits, a 2×2 stadium placed as
four consecutive ids, and lane markings, kerbs and street trees visible in the
3D tier. Render-only — no sim change, no save bump, no determinism impact.

### R5 — Sim command gaps (2026-08-03, tag `v1.1.0-r5`, save v16)

R1's audit named nine upstream commands with no counterpart here. Six are out of
scope by design and stay that way — `CmdChangeBankBalance`, `CmdCreateSubsidy`
and `CmdCustomNewsItem` are GS-only; `CmdCompanyCtrl` and
`CmdCompanyAllowListCtrl` are multiplayer administration (R6); and
`CmdSetVehicleVisibility` is a client-side preference in `engine_list.ts` rather
than a command at all. This phase closes the other three, plus two model gaps
the audit's command-shaped lens could not see.

**Road waypoints.** Rail had an orderable marker and ships had buoys; road
vehicles had nothing. The interesting part is what a road waypoint *is*: a
drive-through road stop whose station type says "waypoint" instead of "bus" or
"truck" (`StationType::RoadWaypoint`, station_type.h:38). That is why
`CmdBuildRoadWaypoint` sits next to `CmdBuildRailWaypoint` and shares almost
none of its body — rail consumes existing track and writes `MakeRailWaypoint`,
road writes `MakeDriveThroughRoadStop` and lays its own road on a bare tile, as
`CmdBuildRoadStop` does. So the tile encoding is `makeDriveThroughStop` with one
different `m6`, and the whole feature is 30 lines.

**`clear_order_backup`.** K3 stashes a sold vehicle's orders so a replacement
built at the same depot inherits them, and nothing could ever discard the stash
— an order list you meant to be rid of came back on the next purchase. Upstream
gets two behaviours out of one argument, and the trick is worth recording:
`tile == 0 ? INVALID_TILE : tile` (order_backup.cpp:135), so passing tile 0
clears *everything* rather than clearing tile 0. Tile 0 is the map corner and
never holds a depot, which is what makes the overload safe.

**Per-company settings.** `CmdChangeCompanySetting` writes one of nine fields —
four autorenew flags and five service-interval defaults — and we already had
every one of them, as *globals* (pY `autoreplace.ts`, pV `vehicle_manage.ts`).
What was missing is the per-company dimension, which is the entire content of
the command. `CompanySettings` now lives on `Company`, defaulted from the same
constants the globals hold, so a single-company game computes identically.
Upstream resolves the setting name through its settings table and returns
`CMD_ERROR` for an unknown one; an explicit nine-name allowlist is the same
guarantee without a settings registry.

**Ship and aircraft depot orders.** `serviceInterval` has been saved on both
types since pV, and Q4 (spec 96 §5) shipped a stopgap that serviced a vehicle
*where it stood* — saying plainly that the real thing needs "a depot-order model
these two types do not have". This adds the model: a pending order routes a ship
to the nearest ship depot and a plane to the nearest airport **that has a
hangar**, and arrival is what services it.

The hangar check is not a detail: `Airport::HasHangar()` is
`!GetSpec()->depots.empty()`, and `table/airport_movement.h` has a
`_airport_depots_*` table for every type **except the Heliport**. A plane sent to
a Heliport would have nowhere to be serviced, so upstream downgrades the order
rather than issuing it (aircraft_cmd.cpp:428). When no depot is reachable at
all, the Q4 in-place servicing becomes the documented fallback rather than the
behaviour.

**Bay-stop registration — the gap the audit could not see.** Upstream's
`CmdBuildRoadStop` finds *or creates* the station once (`BuildStationPart`,
station_cmd.cpp:687) and then adds every tile of the area to it, so two adjacent
bay stops are one station with two stops. Ours called `register([tile])` per
stop, giving two stations with two names and two catchments. No command was
missing; the registration was wrong. `registerOrJoin` extends an adjacent
station of the same owner instead — narrower than upstream in the ways we are
narrower everywhere (adjacency only, no `distant_join` setting, no
station-spread rectangle), which are existing deferrals rather than new ones.

**Save v16**: the nine per-company settings, road waypoints as a third
`kind`, and a pending ship/aircraft depot order. All additive — a v15 save loads
with global defaults, no road waypoints and no depot orders, which is exactly
the state it was saved in.

**Determinism.** Additive commands change nothing in an existing replay, but the
bay-stop change does alter which `Station` a tile belongs to, and station ids are
hashed — so a replay that builds two adjacent bay stops *would* differ. That is
why this phase still proved two-run agreement rather than assuming it: 7/7 across
three fresh processes.

`test/sim/command_gaps_r5.test.ts` (21 tests) covers all five, including the
tile-0 overload, the nine-name round trip with upstream's clamps, the Heliport
exclusion, and adjacent-versus-distant stop joining.

**The audit now reads 6 open, all six the out-of-scope ones.** Every command gap
that was a real gameplay gap is closed.

**Gates:** `npm test` 3649/3649 · determinism 7/7 across three fresh processes ·
typecheck, lint, build clean. Save v16.

### R6 — Multiplayer windows and administration (2026-08-03, tag `v1.1.0-r6`)

Q9 built the multiplayer *models* and tested them — the server list, the chat
scrollback, the connection state, the client-list rows, all pure and DOM-free —
and built the transport, the lockstep client and a 99-line relay. What it never
did was **connect them**: nothing in `src/app` had ever constructed a
`LockstepClient`, so the chat log had no chat in it and the client list had no
clients. That is the gap this phase closes, plus the administration upstream has
and we did not.

`docs/spec/104-multiplayer-ui-admin.md` is the spec.

**Three windows** (`window_multiplayer.ts`), each projecting a Q9 model and
owning no state of its own. The lobby is deliberately *not* a server browser:
upstream's is fed by openttd.org's master server, which we neither run nor
should pretend to — `ServerList`'s own comment says so — so it lists the
addresses the player has actually used. Calling it a browser would promise a
directory that does not exist. The chat entry reuses `Textbuf` + `TextFocus`
(Q6), so there is one text-entry implementation rather than two.

**`NetSession`** (`src/app/net_session.ts`) is the seam: one object holding the
connection, the chat log, the server list and the peers, so the windows have
something to read and press against rather than reaching into `src/net`. It
narrates joins and leaves into the chat, because the client list is a window a
player may not have open and a silent arrival is how a multiplayer game gets
confusing. It says "Not connected" rather than swallowing a message sent
offline, for the same reason.

**What it deliberately does not do is drive the frame loop.** Handing the sim
over to lockstep makes every tick a network event — a change to `loop.ts` and to
how commands are submitted everywhere — and that is its own phase. What ships is
a real connection with real chat, a real client list and working kick/ban over a
sim that still steps locally. In the deferred ledger, not half-built.

**Two rules the server has to enforce, because a UI cannot.** A hand-crafted
message never goes near the UI, so both live in `server/admin.mjs` — extracted
from the relay precisely so they are testable:

1. **The authority cannot be removed.** `NetworkServerKickClient`
   (network_server.cpp:2031) returns early on `CLIENT_ID_SERVER`; kicking the
   authority ends the game for everyone, including whoever pressed the button.
2. **A ban is by address, not by client id** (`NetworkServerKickOrBanIP`,
   :2041). The id is assigned per connection and would be free again on the next
   reconnect — a ban by id is a kick with extra steps. The server refuses a
   banned address at accept time, so the connection never becomes a client.

There is **no authentication**, and the spec says so plainly rather than
implying otherwise: this relay has never had a password, so "admin" means "any
connected client may ask". Fine for a LAN game between people who know each
other; not fine on the open internet. Recorded in the deferred ledger, because a
password field that gates nothing is worse than no password field.

**Pause on join is the part that is easy to get wrong.** The obvious
implementation — "when a client joins, stop stepping the sim" — desyncs the
game. Our sim advances by frames driven by the lockstep client, and every peer
must execute the same frames in the same order; a client that stops stepping
locally has not paused the game, it has *fallen behind* it, and its commands
land at the wrong tick when it resumes. So the pause rides the wire as a message
**carrying the frame it takes effect at**, two ahead of the latest seen: far
enough that every peer has it in time, close enough that the pause is not
visibly late. `NetSession` holds it against that frame rather than applying it
on arrival, which is the behaviour the test asserts.

**Also fixed in passing:** `WebSocketTransport.send` threw on a still-connecting
socket (the browser's behaviour), which reads as a crash rather than as "not
connected yet" — it queues and flushes on open. And it had no `close`, so a
session that reconnected leaked a socket per attempt. `welcome` joined the
protocol union: the relay has sent it since P16b and nothing had ever read it,
because nothing on the client side had a connection to read it with.

**Verified end to end against a live relay**, not just in tests: two peers
connect and exchange chat; pause-on-join fires on the join and lifts when the
client reports active; a self-kick is refused with the authority's socket still
open; a ban kicks the victim *and* refuses its reconnection from the same
address. The two-tab browser check hit the known WebGL context-exhaustion
failure mode, so the second peer is a node client over the real socket — which
exercises the same protocol and does not depend on a second GPU context.

`test/net/multiplayer_r6.test.ts` (19) covers the session;
`test/net/server_admin_r6.test.ts` (13) covers the two rules including the
crafted-message cases.

**Gates:** `npm test` 3681/3681 · determinism 7/7 · typecheck, lint, build clean
· gap-audit 68 windows shipped / 16 open. Render + network only — no sim change,
no save bump, no determinism impact.

### R7 — Gameplay windows (2026-08-03, tag `v1.1.0-r7`)

R1's audit left sixteen windows open. Three were whole windows that did not
exist at all; the rest of R7's list is **panes and buttons missing from windows
we already have**, which the audit reports as feature rows rather than window
rows because a window-shaped check cannot see them.

`docs/spec/106-gameplay-windows.md` is the spec.

**Two of the windows needed state the simulation was not keeping.** The town
cargo graph plots `Town::supplied` and the industry production graph plots
`Industry::produced[].history` — 25 months each of a `{production, transported}`
pair, per cargo. We had neither. `Industry.waiting` is a *level*: it rises on
production and falls on collection, so its value at any instant is neither
figure a graph wants, and the town side had only `cargoServedThisMonth`, one
total used by the T2 growth bonus.

The pair matters more than it looks. Upstream increments both at the same call
site (town_cmd.cpp:547-549), `production` always and `transported` only for what
`MoveGoodsToStation` actually moved — and `TownCargoGraphWindow` emits two
`DataSet`s per cargo sharing a colour and differing only in `range_bit`. **The
gap between the two lines is the window's entire content.** A single "supplied"
total would draw one line and answer nothing. Both histories are unconditional,
not gated on `newTownsEnabled`: a flag that changes what a graph *shows* is a
different thing from a flag that changes how a town *grows*.

Save bumped to **v17** to carry them. Additive — a v16 save loads with empty
histories and the graphs fill from that point, which is the right answer for a
town nobody has been watching.

**Three buttons needed commands that did not exist.** The depot window listed
*consists*, one row per train, and at that granularity "sell" and "sell chain"
are the same button — which is why the feature looked present and was not. The
matrix now lists **parts**, as upstream's does, and `sellRailVehicle(train,
index, chain)` is the command behind both buttons: one boolean, exactly as
depot_gui.cpp:1109 passes it, guarded on trains because nothing else has a chain
to sell. Drag-and-drop reorder goes through the `move_rail_vehicle` command K2
already shipped; dragging across two consists in the same depot joins them,
which that command already did and nothing had ever asked it to do.

`vehicle_send_to_depot` gained a `service` flag — `OrderDepotTypeFlag::Service`.
Upstream reads it on arrival (vehicle.cpp:2567-2568): a service order releases
the vehicle back onto its route, a plain depot order halts it there. That *is*
the difference between the vehicle list's "send for servicing" and "send to
depot", and without it the manage dropdown's two entries would have been one
entry twice. Absent by default, so every order in the pinned replay corpus keeps
halting exactly as before.

**The pix engine gained `onDrop`.** `onDrag` fires per pointer-move, which is
what a scrollbar thumb wants and the opposite of what a depot matrix wants: a
drag that fired per-move would reorder the consist once per pixel.

**Two upstream findings worth recording.**

*The error window has no click-to-locate.* The plan asked for one; `ErrmsgWindow`
defines no `OnClick` at all. What upstream does is store the failing tile to
*place the window* near the fault and paint a red square on it
(`SetRedErrorSquare`) — it assumes the fault is already on screen. Our 3D
viewport carries no such assumption, which is why the click is wanted. Both
halves shipped, and the divergence is written down rather than glossed.

*The authority zone is not "within 20 tiles".* viewport.cpp:1088-1114 is three
tests, and the third is the one that is easy to miss: the tile must be within
`dist_local_authority` **Manhattan** of the centre (a diamond, not a square)
*and* this town must be the tile's **closest** town. A tile 15 from the
highlighted town but 8 from another is in the *other* town's authority. Skipping
that check paints a zone overlapping a neighbour's and misstates who governs
those tiles. House tiles bypass it entirely — a town's own house is its own
whatever is nearer. `show_zone` is also a per-town NOSAVE flag, so several towns
can be lit at once, unlike the station catchment's single global.

**Also shipped:** station view accepts/ratings flip and the four per-type list
buttons; the vehicle-list manage dropdown acting on *the filtered list* (the
filter is the selection — that is the point of putting it on a list window); the
orders window's shared-vehicle list, keyed on the shared order list itself so
every member opens the same window; the waypoint view (rail, buoy and R5's road
waypoints, one window as upstream has it); and the coverage preview during a
drag-sized station placement, which the existing hover preview could not serve
because there the footprint *is* the drag.

`main.ts` hit its 2400-line cap again; the save-slot layer came out to
`save_slots_ui.ts`. That is what the cap is for.

**One QA fix.** The new driver's "sim keeps ticking" check failed once and
passed on rerun: a flat sleep against a SwiftShader frame rate can straddle a
window in which no frame ran, and the sim steps inside the render loop. It polls
for the tick to move now — the same flake class as qa-s4's, and the same fix.

`test/sim/gameplay_windows_r7.test.ts` (20, including the v17 save round-trip)
covers the sim half;
`test/ui/gameplay_windows_r7.test.ts` (26) covers the pure models;
`tools/qa-r7.mjs` (16 checks) covers the browser tier.

**Verified on device**, not only in tests: with six months of history seeded
into a live game, the town cargo graph draws four series (mail and passengers ×
produced and transported), the pair of each cargo sharing a hue with produced
above transported, over a dated axis — and the industry graph the same for
grain and livestock. Screenshots in `tools/benchmark-scenes/out/r7-03/-04`.

**One QA fix that was not mine.** `qa-u8`'s four responsive checks had been
probing `.ottd-menubar` / `.mb-collapsed` / `.ottd-mb-burger` — nodes R2 deleted
when it replaced the text menubar with the icon strip. They compared
`undefined` and failed for a reason unrelated to touch or to breakpoints.
Retargeted at the strip's own `tb-tablet` / `tb-narrow`, and they now also
assert no button is lost at any width. 10/14 → 14/14.

**Gates:** `npm test` 3727/3727 · determinism 7/7 · typecheck, lint, build clean
· `qa:drivers` **26/26 drivers, 344/344 checks** · gap-audit 71 windows shipped
/ 13 open (all R8), feature rows 37 → 28. Save v16 → **v17**.
