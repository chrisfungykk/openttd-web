# Roadmap v6 — RUN Q: completion run to v1.0.0 (2026-08-03, COMPLETE)

Reviewed at `v0.84.0-z1`: 3261 tests, 143 commands, save v12, 92 specs, CI
green. Roadmaps v3/v4/v5 are all fully executed. What is left is (a) the
deferral tails those runs recorded, (b) three whole features previously
excluded and now un-excluded, (c) audio assets, (d) housekeeping debt. RUN Q
drains all of it. Target: **feature-complete `v1.0.0`**.

Locked decisions (2026-08-03): deploy stays skipped (private repo, `deploy.yml`
stays ready); multiplayer goes **full** (resync + join-in-progress + lobby /
chat / admin UI); localization is a **full migration** (every call site through
the string table); audio fetches OpenSFX plus a free soundfont; the scenario
editor is **in**; the GPU/asset-gated bucket **stays deferred** (unverifiable on
SwiftShader); the New Towns essay mechanics stay out.

Every phase: spec (`docs/spec/93+`) where non-trivial → implement → oracles →
gate (`typecheck · lint · npm test · determinism 3/3 · build`) → PROGRESS.md +
PROVENANCE.md → commit + tag + push. New behaviour is opt-in-flagged or
guarded-hash so the determinism corpus stays byte-identical.

| Phase | Tag | Scope | Size |
|---|---|---|---|
| Q0 | v0.85.0-q0 | Housekeeping: STATUS rewrite, this ledger, test timeouts, CI `qa:drivers` | S |
| Q1 | v0.86.0-q1 | NewGRF load-wiring: `grfDisabled` at the load boundary, road-stop Action 0, cross-GRF id translation, airport spec merge, per-climate rosters, GRF string names | M/L |
| Q2 | v0.87.0-q2 | Per-tile animation frame counter + triggers; render-layer register wiring | M |
| Q3 | v0.88.0-q3 | NewGRF into live gameplay: houses in town growth, industry production/placement callbacks, `IndustryBehaviour` flags, per-tile industry layouts | M/L |
| Q4 | v0.89.0-q4 | Sim orphans: shared-order identity (save v13), refit-order bounds, `skipTo` remap, breakdown settings, depot-service routing, bay-stop registration | M |
| Q5 | v0.90.0-q5 | Audio live: OpenSFX `.cat` + soundfont fetch, `AudioBus.loadCatalogue`, jukebox MIDI, custom playlists | M |
| Q6 | v0.91.0-q6 | UI orphans: rename dialogs, toolbar reach, console window, depot/orders/vehicle-detail gaps, station/town/waypoint views, misc windows | L |
| Q7 | v0.92.0-q7 | Localization: `{G}`/case/`{DECIMAL}`/`{DATE_*}`/`{CARGO_*}`, language picker, **all** call sites migrated, structural test | L |
| Q8 | v0.93.0-q8 | Scenario editor: editor mode, placement toolbars, start year, scenario save/load + play-from | L |
| Q9 | v0.94.0-q9 | Multiplayer completion: resync-from-snapshot, join-in-progress, lobby/chat/admin UI, desync soak | L/XL |
| Q10 | **v1.0.0** | Final sweep: GAP docs re-audit, full QA, STATUS/README rewrite, tag | M |

**All eleven phases shipped.** Tests 3261 → 3577, commands 143 → 147, string
ids 77 → 293, save v12 → v14, specs 92 → 101; determinism byte-identical at
every gate. `STATUS.md` carries the release gate table and the deferred ledger;
`docs/GAP_CODE.md` and `docs/GAP_SCREENS.md` were re-audited at v1.0.0 by
`node tools/gap-audit.mjs`.

**Standing exclusions (unchanged):** WebGPU node materials, SSAO/bloom/post-
processing, planar reflections, the 512²/4096² map-size flip, licensed base-set
GRF and GLB model packs, GitHub Pages deploy, New Towns essay mechanics.

---

# Roadmap v5 — deferral drain: H / N / K / J / Z (2026-08-02, all shipped)

Roadmap v4's phase list and RUN D both closed at `v0.79.1-verify`. Roadmap v5
is the next layer of what those runs deferred, grouped by kind rather than by
run: **H** = harness/housekeeping, **N** = NewGRF features beyond vehicles and
stations, **K** = command and sim orphans, **J** = presentation polish, **Z** =
parity audit. Phases interleaved by dependency, so the tag order is not the
letter order. Per-phase detail lives in PROGRESS.md under each heading.

| Phase | Tag | Shipped | Spec |
|---|---|---|---|
| H1 | v0.80.0-k7 | `main.ts` decomposition (structure test caps it) | — |
| H2 | v0.80.0-k7 | QA consolidation — `npm run qa`, golden images | — |
| H3 | v0.80.0-k7 | Autosave + save slots | 77 |
| H4 | v0.80.0-k7 | Localization framework — string ids, lang packs, plural forms | 78 |
| N1 | v0.80.0-k7 | Non-temperate industry and cargo rosters | 79 |
| N2 | v0.80.0-k7 | NewGRF canals, feature 0x05 | 80 |
| K5 | v0.80.0-k7 | Breakdown parity audit | — |
| N3 | v0.80.0-k7 | NewGRF objects, feature 0x0F | 81 |
| K2 | v0.80.0-k7 | Command orphans — rename family, move-rail-vehicle, force-proceed | — |
| N4 | v0.80.0-k7 | NewGRF houses, feature 0x07 | 82 |
| K1 | v0.80.0-k7 | Command orphans — build + infrastructure | — |
| K3 | v0.80.0-k7 | Orders completion | — |
| N5 | v0.80.0-k7 | NewGRF industries + industry tiles, features 0x0A / 0x09 | 83 |
| K4 | v0.80.0-k7 | Economy extras — engine previews, subsidy variants, loan/give-money | — |
| K6 | v0.80.0-k7 | Eight disaster FSMs replacing the stub | 84 |
| N6 | v0.80.0-k7 | NewGRF airports + airport tiles, features 0x0D / 0x11 | 85 |
| K8 | v0.80.0-k7 | Untrusted-script sandbox over the QuickJS runtime | 87 |
| N7 | v0.80.0-k7 | Stations advanced — registers, nearby tiles, rail continuation | 86 |
| J1 | v0.80.0-k7 | Audio bus, sound effects, positional audio, volume | — |
| K7 | v0.80.0-k7 | `.sav` import completion — OTTX/lzma, version gate, vehicles + orders | 88 |
| J2 | v0.81.0-j2 | Jukebox — playlist model, music window, volume | 89 |
| J3 | v0.82.0-j3 | Tile highlight, drag measurement, hover validity | 90 |
| J4 | v0.83.0-j4 | Scene detail and the LOD ladder | 91 |
| Z1 | v0.84.0-z1 | Action 0 parity audit — unknown-property policy | 92 |

**Deferred by Roadmap v5 itself** — the list Roadmap v6 drains: `grfDisabled`
is set by all eight Action 0 parsers and read by nothing; road stops have an
upstream ignore table but no parser; there is no per-tile animation counter
(N3, N4 and N7 all name it); `grf_stations.ts` passes the resolver a zero-filled
register array (N7); the parsed house / industry / airport / object features
are not wired into live gameplay; cross-GRF id translation
(`ObjectOverrideManager`, industry gfx `0xFE`, `AirportOverrideManager`) is
absent; airport specs live outside `data/airports.ts`; names resolve as raw
text ids rather than through the GRF string table.

---

# Roadmap v4 — SOTA UI/UX + full-function (2026-07-30)

Design: `docs/superpowers/specs/2026-07-30-sota-uiux-design.md`. Sim parity is deep (946 tests, 84 commands, save v7) but presentation lags: capped retro sprite mode, no window resize/close/dropdowns, dead livery hook, keyboard tools bypass the FSM. This run: full OpenTTD function coverage + SOTA UI/UX, dual visual tiers (retro OpenGFX default + modern 3D), benchmarked against openttd.org/screenshots.

**Status (2026-08-02): docs shipped; RUN V complete; RUN U complete (U1-U8); RUN S complete (S1-S6); RUN P complete (P1-P4); **RUN D complete (D1-D12, v0.79.0-d12, 2326 tests)** — the roadmap's phase list and the deferral run after it are both done. Next: what RUN D itself deferred (script sandbox, NewGRF houses/industries/objects, register-value chains) plus the externally-gated items in the consolidated backlog below (WebGPU, real GPU perf pass, owner assets, deploy).**

Four RUNs, ~24 phases, sizes S/M/L (≈ session fractions). **Every phase gate:** `npm run typecheck && npm run lint && npm test && npm run determinism && npm run build` + (RUN V) `gstack /browse` headless screenshot QA against a benchmark scene, then PROGRESS.md entry, commit + push + tag `v0.42+`, STOP for review.

## RUN V — Screenshot tier (visual identity)

### V1a — Retro renderer core (M)
Kill the 6000-`THREE.Sprite` cap and `sprite_billboard.ts` per-sprite materials; rebuild on a **texture atlas + instanced quads** (one draw call family per atlas, not per sprite). Exact DOS palette (already ported, `palette.ts`) stays the source of truth. Add **company-colour (2CC) remap**: source palette range 198-215 (`PALETTE_RECOLOUR_START`..+8, `table/palettes.h`) resolved per-instance against each company's chosen `Colours` gradient (`table/palettes.h` `_colour_gradient`), analogous to `InstancePool.setColorAt` but for the retro atlas material. Iso-camera + retro tier become the **landing default**; add the tier toggle to `landing.ts` and keep the in-game `R` hotkey. Upstream cites: `src/table/palettes.h` (palette + colour gradient + `Colours` enum), `src/core/palette_func.h/.cpp` (recolour resolution), `src/spritecache.h` (sprite id numbering, already used by `grf_assets.ts`). Our files: `src/render/retro.ts`, `src/render/sprite_billboard.ts` (rework), `src/render/grf_assets.ts` (atlas packing helper), `src/render/palette.ts` (add 2CC table), `src/ui/landing.ts` (default + toggle), `src/app/main.ts` (wire). Spec: `docs/spec/39-retro-renderer.md`. Acceptance: no sprite-count cap on a 256² map, the 2CC remap produces distinct correct pixels per `Colours` value (vitest — the sim has no multi-company colour state yet, GAP_CODE row 6/RUN S4, so live in-game company differentiation is a V1b/V1c-and-later concern once vehicle/depot sprites consume the mechanism), landing shows retro by default with a working toggle, determinism snapshot untouched (render-only). Vitest: palette remap function, atlas packing math.

### V1b — Retro coverage: infrastructure (L)
Extend the V1a atlas pipeline to rail/road/bridges/stations/depots sprites (multi-tile pieces, orientation variants). Upstream cites: sprite ids from `table/*_land.h`/`build.h` groups already probed by `tools/contact.ts`-style scans. Our files: `src/render/retro.ts` (tile-piece sprite selection), new `src/render/retro_infra.ts`. Acceptance: a built rail/road/station network renders fully in retro tier with correct piece orientation; `/browse` screenshot vs a rail-junction benchmark scene.

### V1c — Retro coverage: vehicles + industries + water (L)
All 4 vehicle types with motion/direction frames, industry tile sets, water/coast tiles — closes the "mixed art style" frame problem (some entities 3D while others sprite). Upstream cites: vehicle sprite groups (`table/engines.h` sprite ids), industry tile sprite tables. Our files: `src/render/retro.ts`, `src/render/retro_vehicles.ts` (new), `src/render/retro_industry.ts` (new). Acceptance: full scene (trains/RVs/ships/aircraft + industries + coast) renders sprite-only with no 3D fallback entities visible in retro tier.

### V2 — In-world labels (M)
Both tiers: town/station/waypoint/sign name labels, floating cost/income text on transactions, error click-to-locate, live-refreshing sign list. Upstream cites: `viewport_sprite_sorter`/`misc_gui.cpp` label draw logic (behavior reference only — we use HTML/CSS overlay labels, not native blitter text). Our files: new `src/render/labels.ts` (world→screen projection helper), `src/ui/labels_overlay.ts` (new HTML layer), wire into `main.ts` render loop. Acceptance: labels track camera correctly at all zoom/rotation states; sign list live-updates.

### V3 — Effects + motion (M)
12 upstream effect types (chimney/steam/diesel smoke, sparks, crash, bulldozer, bubbles per `effectvehicle_cmd.cpp` / `effectvehicle_type.h` type table), wheel/prop/rotor spin, ship wake/bobbing, and **wire the dead `InstancePool.setColorAt` livery hook** for 3D-tier vehicle company colours. Our files: new `src/render/effects.ts`, updates to `src/render/vehicles.ts`/train/RV/ship/aircraft renderers for spin + livery calls. Acceptance: each effect type triggers on its sim event; 3D-tier vehicles show company colour.

### V4 — Terrain/climate polish, 3D tier (M) ✅ shipped v0.48.0-v4
Ground textures per climate (temperate/arctic/tropic/toyland), tree-type silhouettes, snowline blend, desert/rainforest edge, toyland pass. Upstream cites: `table/build_industry.h`/tile type per climate (reference only — texture *content* is asset-sourced per `assets/ATTRIBUTION.md`, texture *placement rules* like snowline height come from `landscape.cpp`/`clear_map.h`). Our files: `src/render/terrain.ts` (texture layer), asset additions. Acceptance: all 4 climates visually distinct; snowline moves with `snow_line_height`. **Shipped** — and scoped up: the sim had no climate model at all, so V4 ported TropicZone, the m3 snow overlay bit, both coverage lines, `CreateDesertOrRainForest`, the full `TileLoop_Clear`, tree climate coupling + real rainforest generation, and the missing `GenerateClearTile`. QA also caught that non-temperate climates need their own base-set GRF overlay (`gfxinit.cpp:186-197`) — without it deserts render snow-white. Spec `docs/spec/45-climate.md`. Save v8; determinism snapshots rebaselined (worldgen RNG).

### V5 — Transparency toolbar + benchmark harness (M) ✅ shipped v0.49.0-v5
9 transparency toggles + ctrl-locks (`transparency_gui.cpp` `TO_*` enum, both tiers), zoom-level detail rules (LOD what's drawn at each zoom step), the 5-8 saved benchmark scenes, and the `/browse` screenshot QA harness script. Our files: new `src/ui/transparency.ts`, `tools/benchmark-scenes/` (new, saved games + QA script). Acceptance: each `TO_*` toggle hides the right layer in both tiers; harness runs headless and saves comparable screenshots. **Shipped** — all 9 options with the upstream 3-state ladder (invisibility requires *both* bits), ctrl-click locks, the `X` reset/restore toggle and the full `Ctrl+digit` hotkey table; retro partitions its instanced meshes by option, the 3D tier got per-option sub-groups (and rail's shared platform/bridge material was split so the two options can't dim each other). Also ports `_display_opt`'s four label bits and the `ZoomLevel` ladder for the detail/text-effect/small-sign cutoffs. Benchmark scenes are generator descriptors, not `.sav` files, so they survive save-format bumps; `npm run qa:screenshots` renders all 8 headlessly via new `?autostart=1` URL params. QA find: `THREE.LineLoop` is unsupported by the WebGPU renderer — the tile-hover highlight had never drawn and logged an error every frame. Spec `docs/spec/46-transparency.md`.

## RUN U — Window/UX SOTA

### U1 — Window system 2.0 (L) ✅ shipped v0.50.0-u1
Close/resize/sticky/pin buttons on every `PixWindow`, smart spawn placement (no fully-overlapping stacks), position persistence (localStorage), **dropdown popup widget** (the pix engine's dropdown widget type renders but has no popup — add it, then migrate every cycling-button window to it), rich tooltips everywhere. **Delete the dead HTML-window branch** (`src/ui/*` non-pix windows found unreachable in GAP_SCREENS audit) and dead CSS in `theme.ts`; unify to a single window stack. Our files: `src/ui/pix/window.ts`, `src/ui/pix/dropdown.ts` (new), `src/ui/pix/tooltip.ts` (new), deletions across `src/ui/`. Acceptance: every open window closes/resizes/persists position; no dead-code window path remains; typecheck/lint catch the deletions cleanly. **Shipped** — chrome is the upstream widget sequence (`widget_type.h:52-60`) owned outside the content tree; placement is the full 4-pass `GetAutoPlacePosition` plus `EnsureVisibleCaption`; geometry persists to localStorage under each opener's existing `openOnce` key; the dropdown popup ports `UpdateSizeAndPosition`/`FitAvailableHeight` and every cycling button migrated to it; tooltips use the 250ms `hover_delay_ms` and upstream's positioning. `src/ui/windows.ts` deleted and the smallmap ported to the pix engine; `toolbar.ts` is now only the status bar. Porting resize exposed that `layout.ts` never aggregated `fill` upward (spec 30 §2), so no window could actually grow — fixed. Spec `docs/spec/47-window-system.md`.

### U2 — Command palette + hotkey registry (M) ✅ shipped v0.51.0-u2
Ctrl+K palette (every command/window/tool fuzzy-searchable), hotkey registry wiring the unwired `menubar_model.hotkeyFor` + F-keys, remappable + persisted; retire the 1-5/T/G/B/X keyboard-tool bypass into the real tool FSM. Our files: new `src/ui/command_palette.ts`, `src/app/hotkeys.ts` (new registry), `src/app/main.ts` (remove bypass, route through FSM). Acceptance: palette finds and executes every registered command/window; every hotkey re-bindable and persists across reload; no keyboard path skips the tool FSM. **Shipped** — upstream's `uint16` keycode packing and its config string form ported both directions (`gfx_type.h:28-106`, `hotkeys.cpp:97-215`), reading `event.code` because every upstream binding is physical and `event.key` shifts under modifiers/layouts; `HotkeyList` (`:255-311`) as one flat global registry (we have no per-window lists, so `HandleKeypress`'s window walk collapses to a single `match()`) with upstream's clear-defaults-on-load rule; the `maintoolbar` / `global` / toolbar default tables with their upstream `Hotkey(...)` names retained. **Three** stray keyboard systems collapsed into one listener — including the bypass that submitted builds straight at the picked tile, skipping the FSM's ghost/estimate/drag/error — plus `I`/`Q`/`E` released by `camera.ts`; a structural oracle keeps it that way. Palette + rebinding window are SOTA additions with no upstream source. Documented deviation: the camera already owns `Q`/`E`/`WASD`, so upstream's terraform `Q`/`W`/`E` and centre-view `C`/`Z` stay unbound by default (and rebindable). Spec `docs/spec/48-hotkeys-command-palette.md`.

### U3 — Build pickers (L) ✅ shipped v0.52.0-u3
Rail-station platform/length/class picker + coverage highlight, signal-type + drag-density picker, bridge-type list, depot orientation picker, tree grid + forest modes, object/house pickers, fund-industry + found-town player windows. Upstream cites: `WID_BRAS_*`/`WID_BS_*`/`WID_BBS_*` (already catalogued in GAP_SCREENS.md rows for `WC_BUILD_STATION`/`WC_BUILD_SIGNAL`/`WC_BUILD_BRIDGE`). Our files: new `src/ui/pickers/*.ts`, wire into existing `toolbar_rail.ts`/`toolbar_road.ts`/`toolbar_water.ts`/`toolbar_land.ts`. Acceptance: each GAP_SCREENS "✗" row under these windows flips to "✓". **Shipped** — seven picker windows (station size/coverage, signal type+variant grid + drag density, bridge list, depot orientation, tree grid + forest modes, fund industry, found town), each a pure model in `src/ui/pickers/` plus a thin pix window projecting onto the tool opts the FSM already consumes. New sim surface only where none existed: `plant_forest` (`PlaceTreeGroupAroundTile` + its quasi-normal offset), `plant_many_random`, and player-facing costs for industry funding / town founding with size+city+layout (absent payload ⇒ pre-U3 behaviour byte-for-byte). Three bugs surfaced: picker clicks deselected their own tool (`setTool` toggles — added `armTool`), text leaves were sized only by `minWidth` so labels painted outside their windows (upstream sizes from the string in `UpdateWidgetSize`), and town founding seeded one house at every size because upstream's inflate-before-grow of `num_houses` is what gives `UpdateTownRadius` room. Spec `docs/spec/49-build-pickers.md`.

### U4 — Vehicle windows (M) ✅ shipped v0.53.0-u4
Build-vehicle spec panel + sort/filter/hide/rename, engine preview, vehicle-view follow-cam window, refit-in-order + shared-order list. Our files: new `src/ui/vehicle_build.ts`, `src/ui/vehicle_view.ts`, extend `src/ui/orders_edit.ts`. Acceptance: buy-vehicle window shows full spec panel with working filters; follow-cam tracks a selected vehicle. **Shipped** — all eleven upstream sorters with the per-type criteria table, the `EngineNumberSorter` tie-break that makes the order total, and `_engine_sort_direction` flipping the comparison rather than the list; `EnginePowerVsRunningCostSorter` ported branch for branch. Purchase-info panel emits exactly the rows upstream emits per type. Cargo filter + a presentation-only hidden-engine preference. `WC_VEHICLE_VIEW` is a follow-cam (no render-to-texture viewport), with upstream's selection-widget action row. Two fidelity gaps caught: percentages need `ToPercent16` (`i*101>>16`), and rail lists sort in two blocks (engines then wagons) with the split forced ascending. Spec `docs/spec/50-vehicle-windows.md`.

### U5 — Settings tree + worldgen polish (M) ✅ shipped v0.54.0-u5
Settings tree (search + Basic/Advanced/All/Changed restrict tabs), date picker, textfile viewer, currency/options; worldgen town/industry density + start-date pickers on landing. Our files: new `src/ui/settings_tree.ts`, `src/ui/landing.ts` (worldgen options). Acceptance: settings search filters live; landing worldgen options round-trip into the generated map. **Shipped** — `RestrictionMode` + `SettingCategory` ported with the bit layering that puts a basic setting in every list, and `UpdateFilterState`'s exact ordering (search over title *and* help first, then the mode). `set_setting` widened from 3 keys to the whole opt-in surface, routing through each owner's `enable*` so a mid-game toggle seeds its RNG as boot does. Landing gains upstream's density tables scaled by `Map::ScaleBySize`, with a summary showing the count actually generated; funding-only generates none. Search is keyboard-routed (no text widget yet). Spec `docs/spec/51-settings-worldgen.md`.

### U6 — Extra viewport + cargo diagrams (M) ✅ shipped v0.55.0-u6
Extra detached viewport window (`WC_EXTRA_VIEWPORT`, `WID_EV_*`), industry-cargoes chain diagram, town-cargo graph. Our files: new `src/ui/extra_viewport.ts`, `src/ui/cargo_chain.ts`. Acceptance: detached viewport independently pans/zooms; cargo chain diagram matches `data/industries.ts` production/accepts graph. **Shipped** — the viewport keeps its own centre and zoom with upstream's two transfer buttons and end-disabled zoom, blitting the minimap rather than rendering a second 3D view (a real second viewport needs another render target, traversal and picking path — the documented deferral). The chain diagram ports `ComputeIndustryDisplay`'s arithmetic exactly: the `max(3, …)` row floor, the integer-division central row, and the `1 + i*num_indrows/num_supp` spread, with houses as a real supplier/customer node. A screenshot caught the grid sized for less text than it drew, pushing the customers column off-window. Spec `docs/spec/52-viewport-cargo-chain.md`.

### U7 — News presentation + onboarding (M) ✅ shipped v0.56.0-u7
Auto-popup styles (Thin/Small/Normal/Vehicle/Company per `news_type.h`), status-bar ticker, per-type message settings; onboarding hints + empty states. Our files: `src/ui/news.ts` (rework), new `src/ui/onboarding.ts`. Acceptance: each news style renders distinctly; first-run empty states show hints, dismissable and persisted. **Shipped** — the five `NewsStyle` layouts with upstream's *call-site* mapping reconstructed from our recorded type (news_func.h:18-53 fixes the style per helper, not per type), the `_news_type_data` age table, and the exact Off/ticker/newspaper dispatch. Ticker rides the existing status bar on a pure monotonic timeline. Onboarding is a six-rule empty-state ladder whose priority ordering is the pinned property; the scripted tutorial stays P4. Spec `docs/spec/53-news-onboarding.md`.

### U8 — Touch + responsive (M) ✅ shipped v0.57.0-u8
Pointer events on the pix canvas + camera (pinch-zoom, drag-build), menubar overflow, tablet layout. Our files: `src/render/camera.ts` (pointer events), `src/ui/menubar.ts` (overflow), `theme.ts` (responsive breakpoints). Acceptance: pinch-zoom and drag-build work on a touch-emulated `/browse` session; menubar collapses cleanly under narrow width. **Shipped** — Pointer Events replace the mouse path everywhere (keeping both double-handles every touch), with a pure gesture state machine for one-finger pan and two-finger pinch. The scale is measured against the pinch *start*, and lifting one finger of two re-bases the drag. Three bugs the touch QA found: a tap could not reach a window (the canvas toggled `pointer-events` on move, and a tap has no move — routing moved to window-level capture), a drag over a window also panned the camera (claimed moves were not consumed), and the browser claimed one-finger drags as page scrolls without `touch-action: none`. Spec `docs/spec/54-touch-responsive.md`.

## RUN S — Sim completion

### S1 — Cargodist (L) — GAP_CODE #1 ✅ shipped v0.58.0-s1
Link graph + MCF (multi-commodity flow) solver, deterministic async join (matches upstream's background-thread linkgraph job, but single-threaded deterministic). Upstream cites: `src/linkgraph/*` (8 files). Our files: new `src/sim/linkgraph.ts` extension (skeleton already exists per grep), `src/sim/commands/` linkgraph job tick. Spec: new `docs/spec/40-cargodist.md`. Acceptance: demand-flow routing measurably changes cargo destinations vs FIFO; determinism replay byte-identical given the job is deterministic-ordered. **Shipped** — the P11 placeholder (capacity-proportional splitting, no demand model or routing) is replaced by the real algorithm: both demand scalers with the full fixed-point divisor, and the annotated Dijkstra + two MCF passes, with passengers/mail/express routing by time and freight by distance. Determinism is by construction rather than by a join point — synchronous solve, node indices in ascending station id, a frontier keyed `(annotation, node id)`, FIFO demand queues. Stays behind `DT_MANUAL` by default so the corpus is untouched. Spec `docs/spec/55-cargodist.md`.

### S2 — Linkgraph UI (M) ✅ shipped v0.59.0-s2
Viewport flow overlay + legend, smallmap LINKSTATS mode (GAP_SCREENS `WC_SMALLMAP` "✗" row). Our files: `src/ui/minimap_modes.ts` (add LINKSTATS), new `src/render/linkgraph_overlay.ts`. Acceptance: LINKSTATS mode renders flow lines sized by cargo volume. **Shipped** — the twelve-bucket colour scale ported exactly (the `capacity*2` denominator reserves the top bucket for genuinely overloaded links; the `+2` makes a zero-capacity link safe to divide by), all four palettes resolved through the DOS palette, upstream's 90° line offset so opposite directions do not overlap, dashed shared links and supply-sized station dots. Geometry is produced in tile coordinates and mapped by the smallmap's own transform, so it follows the zoom. The viewport overlay is the documented deferral. Spec `docs/spec/56-linkgraph-overlay.md`.

### S3 — Aircraft FTA wiring (M) ✅ shipped v0.60.0-s3
Wire the already-transcribed 7/7 airport FTA tables (`data/airport_fta.ts`) into live aircraft tick movement (GAP_CODE row 3). Upstream cites: `src/aircraft_cmd.cpp`, `src/airport_movement.cpp` (state-machine tick). Our files: `src/sim/watervehicles.ts` (aircraft tick path). Acceptance: aircraft visibly taxi/queue/take off through the FTA graph, not a simplified path; oracle fixtures for a full FTA traversal. **Shipped** — the graphs existed since V3 but nothing drove them; S3 is the `AirportMove` driver. Arrival is `heading == state` on the position's *head* row (testing every row parks planes mid-taxiway), and a blocked move leaves `pos` alone, so planes wait on the node — there is no explicit queue anywhere, the queueing falls out of that. A departing plane now taxis 0→1→6→7 before claiming the runway, which changes who wins a contended runway (the lander, correctly). Terminal allocation keys off the terminal's own block, since approach rows heading to `TERMn` carry `BLOCK_NONE` and matching those made an occupied terminal look free. Opt-in behind `airportFtaEnabled`. Spec `docs/spec/57-aircraft-fta.md`.

### S4 — Bankruptcy/buyout (M) ✅ shipped v0.61.0-s4
`CmdBuyCompany` + remaining company lifecycle commands, buy-company window, company face/livery windows (GAP_CODE row 6). Upstream cites: `src/company_cmd.cpp`. Our files: new `src/sim/commands/company_lifecycle.ts`, `src/ui/buy_company.ts`, `src/ui/company_face.ts`. Acceptance: an AI-less bankrupt company can be bought out; new company/face windows functional. **Shipped** — the sim had run single-company since P1, so this starts with the registry and builds the lifecycle on it. The three valuations are kept distinct (bankruptcy freezes the value *without* the loan; a hostile bid is live and adds it back plus two years of profit), the clock warns at 3 months / offers at 6 / dissolves at 9 with the solvency test at `money - loan >= -maxLoan`, and the offer mask does double duty as both “who was asked” and the “asked everyone” sentinel. A hostile bid against a company already offering itself to you is silently downgraded to the cheaper frozen price. Two screenshot-caught fixes: livery swatches now derive their palette index from the ported `COLOUR_GRADIENT` instead of a hand-written table, and face controls carry their own `STR_FACE_*` label rather than one guessed from the UI slot. Opt-in behind `companiesEnabled`; save v9. Spec `docs/spec/58-company-lifecycle.md`.

### S5 — Timetable editing (M) ✅ shipped v0.62.0-s5
5 timetable edit commands (`CmdChangeTimetable`/`BulkChange`/`SetVehicleOnTime`/`SetTimetableStart`/`AutofillTimetable`) + `WC_VEHICLE_TIMETABLE` window, start-date picker integration with U5. Our files: `src/sim/commands/timetable.ts` (new edit commands), `src/ui/timetable_window.ts` (new). Acceptance: player can edit + autofill a vehicle's timetable in-game; GAP_CODE row 7 flips ported. **Shipped** — the engine existed since P11e but nothing could edit a timetable, and the gap turned on a distinction we did not model: upstream stores a time *and* a “timetabled” flag per leg, so a measured 40 ticks and an intended 40 ticks are the same number but not the same thing. With that split in place the five commands share one leg shape across trains and the stops-based kinds. `CmdSetVehicleOnTime` on a group subtracts the *worst* lateness rather than zeroing everyone, keeping the separation intact; autofill rounds measured times up to a whole GUI second and writes them *flagged*, which is what makes an autofilled timetable complete. `WC_VEHICLE_TIMETABLE` renders the Travel/Stay rows with estimates marked and a scheduled column that stops at the first undeterminable leg. Spec `docs/spec/59-timetable-editing.md`.

### S6 — Small orphans (M) ✅ shipped v0.63.0-s6
Generic objects (lighthouse/transmitter + picker, GAP_CODE row 9), ship depots (`CmdBuildShipDepot`, row 10), convert-rail/road (row 11), move-sign, `.sav` import slice 2 (vehicles/orders/companies/industries payloads, row 8). Our files: `src/sim/commands/objects.ts` (new), `src/sim/water.ts` (ship depot), `src/sim/rail.ts`/`road.ts` (convert), `src/sim/save_import.ts` (slice 2). Acceptance: GAP_CODE rows 8/9/10/11 all flip to ported. **Shipped** — the five original object specs (two of which already existed here under other names: owned land is B6's `LandManager`, the HQ is W4's `hqTile`), with the packed size whose X nibble depends on the view and the anchor-slope rule that lets an object sit on a slope but not straddle a change in one; two-tile ship depots that keep each tile's existing water class, so a canal depot stays canal; the area conversion walk, which skips trackless tiles rather than failing and charges a related upgrade an eighth plus the price difference (capped at a rebuild) while road conversion is free for the same type and build+clear otherwise; move-sign; and `.sav` slice 2 — stations, industries and companies, with vehicles and orders counted but deliberately not placed. Spec `docs/spec/60-small-orphans.md`.

## RUN P — Pillars

### P1 — NewGRF management UI (L) ✅ shipped v0.64.0-p1
Local `.grf` file add (file picker + drag-drop), reorder, parameters window, presets, apply→sim pipeline. Our files: new `src/ui/newgrf_manager.ts`, wire into `src/render/grf_assets.ts` loading path + `src/sim/newgrf.ts` param application. Acceptance: a user-provided `.grf` loads, reorders, and its params affect the sim. **Shipped** — Action 14 is a tagged tree (branch / binary / text nodes, four-character ids), and the property that carries the design is that an **unknown node is skipped, not fatal**, which is what lets an old client load a newer GRF. One asymmetric endianness trap: node *ids* are big-endian tags while *data* dwords go through `ReadDWord` and are little-endian. Parameters are bit fields inside the GRF's parameter dwords, with `num_bit == 32` a genuine special case (the mask `(1 << n) - 1` overflows at 32) and `MASK`'s clamps stopping a malformed mask addressing past its own dword. Load order is meaning: the list folds into the roster in order, each GRF applied over what the previous ones produced, so reordering changes the result. No “available GRFs” pane — a browser has no filesystem scan, so the list is exactly what the user added. Spec `docs/spec/61-newgrf-management.md`.

### P2 — NewGRF sprites → retro billboards (M) ✅ shipped v0.65.0-p2
NewGRF-provided sprites render as live retro-tier billboards (not just base OpenGFX); sprite-aligner/inspect debug windows. Our files: `src/render/retro.ts` (NewGRF sprite source), new `src/ui/sprite_inspector.ts`. Acceptance: a loaded NewGRF's custom sprites appear in-world in retro tier. **Shipped** — real sprites in a GRF are positional, so the action in front of them decides the id: Action 5 points the counter at a built-in base and each following sprite overwrites a built-in graphic, while Action 1 allocates from the GRF's own space. The `_action5_types` bases are resolved from the `SPR_*_BASE` chain (signals 5088, canals 5328, shore 5936, one-way 6105), an unimplemented type is skipped by its count rather than erroring, and the offset sanitiser clamps both ends. The walk that builds the override table has to consume the sprites of blocks it does *not* handle, or every later id is wrong — the same alignment property Action 14 has. Building the QA fixture exposed a real bug: our container-v2 record reader skipped neither the compression byte nor the sentinel first sprite, so the v2 path had never produced a record (every existing fixture was v1, and OpenGFX is read by a different loader). Spec `docs/spec/62-newgrf-sprites.md`.

### P3 — GS host wiring (L) ✅ shipped v0.66.0-p3
Goals list + goal question, story book, league, GS config windows over the existing GS command framework (goal/story/league commands already catalogued as GS-only in GAP_CODE). Our files: new `src/ui/goals.ts`, `src/ui/story_book.ts`, `src/ui/league.ts`, `src/ui/gs_config.ts`, `src/sim/gs_host.ts` (wiring). Acceptance: a GS script can post a goal/story/league update and it renders live. **Shipped** — the host state the GS-only commands write, as deterministic saveable sim state. A goal's `company` field alone makes the list per-company (invalid = global), and its destination is revalidated on every change so it cannot dangle. Questions are a bitmask of up to 18 buttons, which makes an empty mask refusable (it could never be dismissed) and an answer naming an unoffered button refusable too. Story pages order by a creation counter rather than id, and a goal element renders the goal's *current* text — the QA driver rewrites a goal and watches the page follow. League tables sort on the rating while the score string stays display-only, so a table can show “£1.2M” and sort on the number. The scripting *language* is the documented deferral. Spec `docs/spec/63-gs-host.md`.

### P4 — Built-in tutorial (M) ✅ shipped v0.67.0-p4
Built-in TS tutorial script (using the P3 GS host) + tutorial UX (contextual highlights), closing the onboarding plank from U7. Our files: new `src/sim/scripts/tutorial.ts`, `src/ui/onboarding.ts` (extend with highlight targeting). Acceptance: a first-time player can complete the built-in tutorial end to end via on-screen contextual prompts. **Shipped** — the first thing to *use* the P3 host rather than extend it. U7's hint ladder is stateless by design, which is right for “you have no depots” and wrong for a tutorial needing order, memory and a record — so this is a state machine over the host, and the ladder stays as it was for free play. A step **latches** (the goal carries the completed state, not the predicate), so demolishing the track after step 1 is harmless; the story page's active element is a `SPET_GOAL`, so it tracks the live goal without the tutorial touching it. Written in TypeScript against the host API, as upstream ships its own tutorial as a game script. Opt-in, no residue on stop. Spec `docs/spec/64-tutorial.md`.

## RUN D — Recorded deferrals (2026-08-02, all shipped)

Not a planned run: RUN D is the list every phase above *deferred*, worked in
dependency order. Each phase kept the full gate ritual (spec → implementation →
oracles → QA driver → PROGRESS/PROVENANCE → tag → push). Per-phase detail lives
in PROGRESS.md `## D1`…`## D12`; the one-line ledger:

| Phase | Tag | Shipped | Spec |
|---|---|---|---|
| D1 | v0.68.0-d1 | NewGRF vehicle sprites — Action 1 sets drawn in-world | 65 |
| D2 | v0.69.0-d2 | Link refresher — predicted links, per-edge travel time | 66 |
| D3 | v0.70.0-d3 | Company manager face rendering (unblocks WC_BUY_COMPANY's portrait) | 67 |
| D4 | v0.71.0-d4 | Link-graph overlay on the main viewport | 68 |
| D5 | v0.72.0-d5 | Order speed limits + tunnel/bridge rail conversion | 69 |
| D6 | v0.73.0-d6 | Cargo classes + NewGRF cargo translation table | 70 |
| D7 | v0.74.0-d7 | NewGRF sprite layouts (the general format) | 71 |
| D8 | v0.75.0-d8 | NewGRF station tile layouts, drawn | 72 |
| D9 | v0.76.0-d9 | Vehicle callbacks + sprite stacking | 73 |
| D10 | v0.77.0-d10 | Container-v1 GRF sprites (+ the walk that skipped them wrong) | 74 |
| D11 | v0.78.0-d11 | Advanced station sprite layouts, property 0x1A | 75 |
| D12 | v0.79.0-d12 | Station variables + Action 2/3 resolution | 76 |

**Deferred by RUN D itself** (the successor list): register *values* for advanced
layouts (needs the action-1-2-3 chain that supplies them), station nearby-tile
variables 0x66-0x6B, rail continuation 0x45, station animation + random
triggers, `DivByStationSize`/`cargo_threshold` Action 0 properties, prop 0x1B/0x19
(which upstream also reads and does not implement), NewGRF features beyond
vehicles and stations (houses, industries, objects, canals, airports), and the
untrusted-script sandbox from P3.

---

# Roadmap v3 — ACTIVE RUN: Builds-Parity (2026-07-22)

Construction is the weakest subsystem (single-tile commands, keyboard-only, no toolbars/drag/ghost/demolish, ~15 windows missing). This run makes the game **mouse-buildable** then deepens build sim + windows. Replaces RV/ship/aircraft timetables as the next multi-phase run (timetables → backlog below). Design: `docs/superpowers/specs/2026-07-22-builds-parity-design.md`. Plan: `docs/superpowers/plans/2026-07-22-builds-parity-track-u.md`.

Run mode: multi-phase single run, non-stop; full gate at MAJOR release boundaries; scope = push U → B → W → T as far as gates allow.

**Status (2026-07-22): COMPLETE — 518 tests, all pushed CI-green, determinism byte-identical throughout.** Track U (v0.31.0…3-u2), Track B B1–B7 (v0.31.4-b1 … v0.32.0-b7), Track W W1–W4+W6 (v0.32.1-w), Track T T5–T7 (v0.32.2-t … v0.32.3-t7) all shipped. **One deferral remains:** W5 (minimap view-modes + click-to-scroll + extra viewports — render-layer, browser-tier work). Self-contained follow-up.

| Track | Phase | Content | Size |
|---|---|---|---|
| **U** | U2a | Pixel widget engine (NWidget layout/draw/scroll/click, window base). Spec `30-widgets.md`. Demo window proves parity. | L |
| **U** | U2b | Tool-state machine (point/line/rect ghosts, cost estimate, error window) + main toolbar on the engine. Spec `31-build-tools.md`. | L |
| **U** | U2c | Rail toolbar: autorail+4 pieces, depot orientation, signal selector (6+oneway), station picker, bridge/tunnel — driving existing single-tile commands. | M |
| **U** | U2d | Road / landscape / water / air toolbars. **Checkpoint: game fully mouse-buildable.** | M |
| **B** | B1 | Drag commands: CmdBuildRailroadTrack, CmdBuildLongRoad/remove, drag-signals w/ auto-fill. Per-tile skip, single cost. | M |
| **B** | B2 | Generic demolish: CmdLandscapeClear per-tile-type (houses w/ rating+permission, own-infra refunds, area drag; industries protected). | M |
| **B** | B3 | Drive-through road stops + one-way roads (RV pathfinding respect). | M |
| **B** | B4 | Station join/adjacent-extend + spread limit + rail waypoints + water buoys (orderable). | M/L |
| **B** | B5 | Road/tram bridges + tunnels; bridge-type selection window. | M |
| **B** | B6 | Land purchase + signs + sign list window. | S |
| **B** | B7 | Airport layouts + airport FSM depth + hangar windows. | L |
| **W** | W1–W6 | News · settings/save · graphs+league · subsidies+company(HQ) · minimap modes+extra viewports · land-info/transparency/help. | S–M each |
| **T** | T5–T7 | 4 town road layouts · multi-tile houses · towns build bridges. ✅ shipped | S–M each |

Each phase: locate (cavecrew-investigator) → spec w/ file:line → implement (main agent) → vitest oracles (pure) + CDP smoke (UI) → gate → PROGRESS + commit + tag `v0.31.x-*` + push at major boundaries. Determinism snapshot stays byte-identical (Track U pure-UI; B/W/T opt-in/guarded-hash).

---

# Roadmap (original 19-phase plan — SHIPPED P0–P18)

19 phases to literal full parity. Sizes: S <1 session, M ≈1, L ≈2–3, XL ≈4+.
**Every phase gate: run checks → update PROGRESS.md → commit + push + tag → STOP for user review.**
MVP profit loop lands at P6; always-playable from P1 on.

| # | Phase | Size | Content → Exit gate |
|---|---|---|---|
| 0 | Foundation | M | Scaffold (Vite+TS strict+vitest+eslint boundaries), CI (typecheck/lint/test/build + determinism job), clone `ref/openttd`+`ref/openloco` pinned, docs, LICENSE, first push. Gate: CI green on GitHub, `npm run dev` shows canvas, docs complete. |
| 1 | World & terrain | L | Tile array (exact upstream bit layout), heights/slopes/water class, TGP terrain generator port + original generator, map sizes 64²–4096², chunked 3D terrain mesh, orbit/iso camera, tile picking. Gate: 1024² gen <5s, 60fps pan, gen deterministic (hash stable across runs). |
| 2 | Landscape tools | M | Terraform (raise/lower/level + exact costs), clear/bulldoze, trees (per-climate types, growth), sea/rivers, rocks/fields. Gate: terraform replay-deterministic; costs match upstream fixtures. |
| 3 | Rail construction | L | All track pieces incl. slopes/foundations, junctions, depots, 4 railtypes, bridges, tunnels, catenary, ghost preview, drag-build. Gate: everything rail-buildable in OpenTTD is buildable; costs exact. |
| 4 | Trains | XL | Full default rosters (all 4 climates), buy/depot GUI, consists, movement (tile progress, curves, reversing), YAPF port, both acceleration models (slope/curve physics), breakdowns/servicing, orders v0, basic crash. Gate: 100-train 10-game-year soak, no stuck trains, replay-deterministic; accel fixtures match spec. |
| 5 | Signals | L | Block/pre/exit/combo, one/two-way, path signals (PBS) + reservations, YAPF signal costs, crashes on violation, signal GUI/drag/convert. Gate: classic junction patterns work; no false deadlocks in test corpus. |
| 6 | Stations, cargo, money | L | Rail stations (multi-tile platforms), catchment, cargo generation, loading, exact payment formula, station ratings, orders v1, finances+loan. **First profit loop.** Gate: payment matches upstream fixture table exactly. |
| 7 | Roads & road vehicles | L | Road pieces/slopes/bridges, road+tram types, RV depots, bay+drive-through stops, full RV rosters, movement (overtaking, articulated, trams), one-way roads. Gate: city bus+tram networks function. |
| 8 | Towns | L | Town gen (names, 4 layouts), full per-climate house sets, growth algorithm exact, town authority (all actions incl. bribe), noise, town road building. Gate: 100-year growth soak within spec envelope. |
| 9 | Industries & economy | L | All default industries ×4 climates, chains, production/closure/opening logic, funding/prospecting, inflation, company value, performance rating, subsidies. Gate: industry lifecycle soak correct; subsidies award+pay correctly. |
| 10 | Ships & aircraft | L | Docks, buoys, canals/locks/aqueducts, water pathfinding; all default airports, airport state machines ported, planes/helis, hangars, crashes. Gate: 10-plane congestion at intl airport without lock. |
| 11 | Fleet mgmt & cargodist | L | Timetables + auto-separation, conditional orders, shared orders, groups, autoreplace/renew, cargodist (link graph + MCF solver, async deterministic join), graphs windows. Gate: cargodist distributes per demand mode on demo network. |
| 12 | Full UI parity + G2 pass | L | Every remaining window, localization framework + full English strings, graphics pass G2 (lighting/shadows/asset upgrades). Gate: window checklist vs upstream 100%. |
| 13 | Persistence & editor | L | Versioned compressed save format, autosave, original `.sav` importer (modern version range), scenario editor, PNG heightmap import, full world-gen GUI. Gate: save→load round-trip hash-identical; 3 reference `.sav` files load. |
| 14 | NewGRF | XL | (a) GRF container + action parser, (b) property import affecting sim, (c) sprite loading → billboard retro mode, (d) VarAction2/callback VM. Gate: 3 popular GRFs load with correct stats+behavior. |
| 15 | Script API (AI+GS) | L | Sandboxed deterministic JS runtime (quickjs-wasm), OpenTTD Script API surface, events, one reference AI, GameScript goals demo. Gate: AI builds profitable network unassisted; fuzz can't break sandbox. |
| 16 | Multiplayer | XL | Node dedicated server (headless `src/sim`), WebSocket lockstep + command delay, state-hash desync detection + resync, companies/chat/admin. Gate: 3-client 2-hour soak zero undetected desyncs; mid-game join <10s on 1024². |
| 17 | Audio & parity sweep | M | OpenSFX `.cat` parser + positional WebAudio, OpenMSX MIDI via soundfont synth, jukebox, disasters, cheats, console, parity burn-down. Gate: all event sounds fire; disasters reproduce; burn-down empty or deferred explicitly. |
| 18 | SOTA graphics (G3) + perf + ship | L | WebGPU solid, post-processing (SSAO/bloom/AA), day-night + seasons, water/shore shaders, LOD, PWA offline, touch, perf tuning (4096² + 5k vehicles), deploy (GitHub Pages), final QA. Gate: full playthrough QA; perf budgets green; deployed URL playable. |

**Graphics track**: G0=P1 (terrain look v1) → G1 after P6 (first beauty pass) → G2 in P12 → G3 in P18. Rule: each content phase ships real models from asset packs at introduction — no placeholder cubes past its own gate.

---

# Roadmap v2 — reconciliation + consolidated backlog (2026-07-21)

The 19-phase plan above is **substantially implemented** (P0–P18), plus a post-parity
camera/perf/towns polish run (C1/R1/T1/T2). 402 tests green; determinism replay
byte-identical. This section reconciles the plan with reality and consolidates every
outstanding "Deferred (documented)" item from PROGRESS.md into one backlog.

## Status vs the plan

| # | Phase | State |
|---|---|---|
| 0–3 | Foundation / terrain / landscape / rail | ✅ shipped |
| 4 | Trains | ✅ movement, YAPF, physics, breakdowns, crashes, autoreplace/renew, timetables |
| 5 | Signals | ✅ block + path (PBS) reservations |
| 6 | Stations / cargo / money | ✅ profit loop, ratings, order flags, transfer/feeder |
| 7 | Roads / RVs | ✅ + trams (infra), canals/locks, level crossings |
| 8 | Towns | ✅ gen/growth/houses/authority + **T1 cities/growth-speed/modernization**, **T2 tiers/service growth (opt-in fan design)** |
| 9 | Industries / economy | ✅ chains, subsidies, rating + quarterly ledger, company value |
| 10 | Ships / aircraft | ✅ water/air vehicles + save; airport FSM depth deferred |
| 11 | Fleet / cargodist | ✅ timetables, conditional/shared orders, autoreplace, link graph |
| 12 | UI parity + G2 | ✅ RUN U rebuilt the window system (U1) and shipped the full pix window set; localization + G2 shadows still deferred |
| 13 | Persistence / editor | ✅ **save v11**; `.sav` importer slices 1-2 shipped (E4/S6) — OTTX/lzma + scenario editor deferred |
| 14 | NewGRF | ✅ container v1+v2, Actions 0/1/2/3/5/14, VarAction2, vehicle + station resolution, callbacks, sprite layouts, save (P1-P2, D1/D6-D12); houses/industries/objects features deferred |
| 15 | Script API | ✅ quickjs + AI/GS surface + reference AI + GS host (P3) and built-in tutorial (P4); the untrusted-script **sandbox** is deferred |
| 16 | Multiplayer | ✅ lockstep client + dedicated server + desync detection; resync + join-in-progress deferred |
| 17 | Audio / sweep | ✅ SFX (.cat + WebAudio), news log, cheats, console, disasters; OpenMSX MIDI needs soundfont assets |
| 18 | SOTA graphics / ship | ⚠️ WebGL2 solid + backend resolver + PWA; WebGPU node-materials, post-processing, 512²/4096² real-GPU pass, deploy deferred |

## Consolidated backlog (by subsystem)

**Graphics / GPU (blocked on real GPU or assets)**
- Full `three/webgpu` + TSL node-material migration (L) — gated behind `resolveBackend`. *Blocker: dev effort + on-device GPU.*
- 512²/4096² real-GPU perf pass + the `DISABLED_SIZES` 512 flip (M) — sim proven fine at 0.017 ms/tick (R1 soak); render fps needs real hardware. *Blocker: owner GPU.*
- Post-processing (SSAO/bloom/FXAA), day-night + seasons, water/shore shaders, LOD, G2 shadows (L).
- ~~Live NewGRF sprite billboards~~ shipped P2 (+ D1 vehicles, D8/D11 stations). Remaining: drag-build ghost preview, catenary, rivers/rocks/fields, snow/desert transitions, Uint8 vertex colors, zoom-to-cursor, per-instance incremental rebuilds (S–M).

**Assets (owner-provided)**
- Real base-set `.grf` graphics + OpenMSX soundfont MIDI (M). *Blocker: licensed/owner assets.*
- Real low-poly GLB model packs per climate (Kenney/Quaternius) replacing G0 boxes (L).

**Deploy (owner decision)**
- GitHub Pages deploy (`deploy.yml` ready). *Blocker: repo must be public.*

**Simulation depth (unblocked)**
- Towns: house cargo-acceptance income gate (T1 item 4 — formula captured in spec 10 from station_cmd.cpp), construction-driven rating deltas (item 5), multi-tile houses, 4 town road layouts, per-tile house age + `minimum_life` gates, town noise model (M).
- New Towns essay's larger mechanics: assimilation, territory claiming, industry centers, HQ warehouses (L, non-upstream — spec 29).
- Presignals nuance, cargodist MCF tuning, disaster FSMs, processing-industry abandonment, per-type subsidy cadence (M). *(airport state-machine depth closed by S3.)*
- Breakdowns/timetables/crashes for RVs/ships/aircraft (train-complete) (M) — player timetable *editing* shipped S5 for all types; the breakdown/crash models remain train-only.
- **NewGRF features beyond vehicles and stations** (M–L each): houses, industries, objects, canals, airports. The Action 0/1/2/3 machinery is general after D7-D12; each needs its property table and variable scope.
- **Untrusted-script sandbox** (M) — P3's recorded deferral.
- Company shares (2 commands), `CmdConvertRoad`, the rename family (station/town/depot/engine), `CmdRemoveRoadStop`, `CmdOpenCloseAirport`, `CmdMoveRailVehicle`, `CmdForceTrainProceed` (S each) — see GAP_CODE.md §5.

**Persistence / tooling (unblocked)**
- `.sav` **OTTX/lzma** decompression + placing imported vehicles/orders (slices 1-2 shipped E4/S6), scenario editor, save-version upgrade path (M–L). *(PNG heightmap import shipped — `heightmap.ts`.)*

**UI / parity (browser-tier)**
- **Localization framework** (M) — the one structural UI gap left; we use TS strings, not `lang/`+string-ids (an intentional substitution that a localization pass would have to revisit).
- Remaining windows per GAP_SCREENS.md: `WC_CUSTOM_CURRENCY`, HQ build/relocate/view buttons, graph range/scale pickers, per-cargo graph enable/disable (S each). *(Window set, resize/snap, in-toolbar build tools, settings panel and the news ticker all shipped in RUN U.)*

**Multiplayer (unblocked)**
- Resync-from-snapshot on desync, mid-game join-in-progress, admin/chat polish (L).

Sizes: S <1 session · M ≈1 · L ≈2–3 · XL ≈4+. Every future phase keeps the gate ritual
(checks → PROGRESS.md → commit + push + tag → STOP).
