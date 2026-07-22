# Provenance

This project is a derivative work of OpenTTD, licensed **GPL-2.0-only** (see LICENSE).
Every ported subsystem is logged here with its upstream source files and the pinned commit.

## Upstream pins

| Repo | Tag | Commit | Cloned |
|---|---|---|---|
| [OpenTTD/OpenTTD](https://github.com/OpenTTD/OpenTTD) | `15.3` | `14ec60f248547d4d062a1160f0fc26d742319888` | 2026-07-20 |
| [OpenLoco/OpenLoco](https://github.com/OpenLoco/OpenLoco) (reference only) | `v26.05` | `e0bbbb3eca50487706ac49d0be83fdb0b8741a05` | 2026-07-20 |

Clones live in `ref/` (gitignored). All `file:line` citations in this repo refer to these pins.

## Art assets

| Asset | Version | License | Source | Used by |
|---|---|---|---|---|
| [OpenGFX](https://github.com/OpenTTD/OpenGFX) base set (`ogfx1_base.grf`) | `8.0` | GPL-2.0 | `cdn.openttd.org/opengfx-releases/8.0/` | G-P4 retro sprite mode (`src/render/grf_assets.ts`) |

OpenGFX is the freely-licensed default OpenTTD graphics set (not the copyrighted original TTD base
set). Fetched by `node tools/fetch-assets.mjs` into `public/assets/opengfx/` (gitignored, GPL-compatible
but not committed — same policy as `ref/`). Container-v2 framing verified empirically (`tools/grfprobe.ts`,
`tools/contact.ts`).

## Ported subsystems

| Date | Subsystem | Our files | Upstream files | Notes |
|---|---|---|---|---|
| 2026-07-20 | Randomizer (PRNG) | `src/sim/random.ts` | `src/core/random_func.cpp:42-68`, `src/core/random_func.hpp:19-22,118-122` | Exact port; oracle fixtures in `test/sim/random.test.ts` |
| 2026-07-20 | Tick constants | `src/sim/tick.ts` | `src/timer/timer_game_tick.h:75`, `src/gfx_type.h:370` | DAY_TICKS=74, MILLISECONDS_PER_TICK=27 |
| 2026-07-20 | Tile array + slopes | `src/sim/map.ts` | `src/map_func.h:32-52`, `src/map_type.h:37-40`, `src/tile_type.h:15-59`, `src/map.cpp:37-61`, `src/tile_map.cpp:23-48` | Exact bit layout (SoA); spec docs/spec/01-map.md |
| 2026-07-20 | TGP terrain generator | `src/sim/tgp.ts` | `src/tgp.cpp` (entire), `src/water_cmd.cpp:1324-1352`, `src/landscape_type.h:29-38`, settings ini defaults | Full port incl. amplitudes/curves/coasts; int_noise uses 64-bit long semantics (Linux upstream); spec docs/spec/02-tgp.md |
| 2026-07-20 | Prices | `src/sim/prices.ts` | `src/table/pricebase.h`, `src/economy.cpp:742-800` | RecomputePrices; spec docs/spec/03-terraform.md |
| 2026-07-20 | Terraform | `src/sim/terraform.ts` | `src/terraform_cmd.cpp` (entire) | CmdTerraformLand/CmdLevelLand; bridges/tunnels deferred P3, limits P6 |
| 2026-07-20 | Clear land | `src/sim/clear.ts` | `src/clear_map.h`, `src/clear_cmd.cpp:26-51` | Ground encoding + clear costs |
| 2026-07-20 | Trees | `src/sim/trees.ts` | `src/tree_cmd.cpp`, `src/tree_map.h` | Worldgen/plant/growth/spread; snow/desert grounds deferred P8; spec docs/spec/04-trees-tileloop.md |
| 2026-07-20 | Tile loop | `src/sim/tileloop.ts` | `src/landscape.cpp:89-90,798-836` | Galois LFSR, exact feedback table |
| 2026-07-20 | Rail | `src/sim/rail.ts` | `src/track_type.h`, `src/rail_map.h`, `src/rail.h:428-470`, `src/table/railtypes.h`, `src/rail_cmd.cpp:258-1035` | Tracks/foundations/depots/costs; spec docs/spec/05-rail.md |
| 2026-07-20 | Tunnels & bridges | `src/sim/tunnelbridge.ts` | `src/tunnelbridge_cmd.cpp:94-800`, `src/table/bridge_land.h:785+`, `src/tunnel_map.h:73-85`, `src/bridge_map.h:128-174` | Rail transport; road variants P7 |
| 2026-07-20 | Rail vehicle roster | `src/sim/data/rail_engines.ts` | `src/table/engines.h:102-224,413-538`, `src/table/pricebase.h:26-27,53-55`, `src/engine.cpp:317-350`, `src/economy.cpp:949-963` | All 116 default rail vehicles |
| 2026-07-20 | Train physics | `src/sim/train_physics.ts` | `src/ground_vehicle.cpp:18-183`, `src/ground_vehicle.hpp:365-389`, `src/train.h:255-330`, `src/train_cmd.cpp:307-370,430-438,3019-3029`, `src/vehicle_type.h:19` | Both accel models, curve limits; spec docs/spec/06-trains.md |
| 2026-07-20 | Trackdirs | `src/sim/trackdir.ts` | `src/track_type.h:66-86`, `src/table/track_data.h` (verbatim), `src/vehicle_base.h:28-29,400-415` | |
| 2026-07-20 | Pathfinder (P4 core) | `src/sim/pathfind.ts` | `src/pathfinder/pathfinder_type.h:16-19`, YAPF cost model basis | Signal costs P5 |
| 2026-07-20 | Trains | `src/sim/train.ts` | `src/train_cmd.cpp` (movement model), `src/vehicle_base.h` | Orders v0; breakdowns deferred P6 |
| 2026-07-20 | Signals | `src/sim/signals.ts` | `src/signal_type.h:16-33`, `src/rail_map.h:194-232,292-400`, `src/table/signal_data.h` (verbatim), `src/table/pricebase.h:14,39` | Block+PBS; presignal inter-block logic P6; spec docs/spec/07-signals.md |
| 2026-07-20 | Cargo + payment | `src/sim/data/cargo.ts` | `src/table/cargo_const.h:58-100`, `src/economy.cpp:81-84,965-1025`, `src/timer/timer_game_tick.h:81` | Exact income formula; spec docs/spec/08-stations-cargo.md |
| 2026-07-20 | Stations + ratings | `src/sim/station.ts` | `src/station_map.h:717-748`, `src/station_cmd.cpp:3969-4110`, `src/station_base.h:23-24`, `src/station_type.h:117`, pricebase :20-21 | Exact rating port |
| 2026-07-20 | Finances | `src/sim/state.ts` | `src/company_cmd.cpp:617-619`, `src/economy_type.h:211-213` | Loan model |
| 2026-07-20 | Roads | `src/sim/road.ts` | `src/road_type.h:56-68`, `src/road_map.h:620-693`, `src/road.h:240-244`, pricebase :13,17,23-24,52 | Trams/crossings deferred; spec docs/spec/09-roads.md |
| 2026-07-20 | RV roster | `src/sim/data/road_engines.ts` | `src/table/engines.h:223-311,673-767`, pricebase :29,57 | Toyland rows P8 |
| 2026-07-20 | Houses | `src/sim/data/houses.ts` | `src/table/town_land.h:1812-2279` (all 110 rows) | Mechanical extraction |
| 2026-07-20 | Town names | `src/sim/data/townnames.ts` | `src/townname.cpp:162-266`, `src/table/townname.h:12-105` | English Original exact |
| 2026-07-20 | Towns | `src/sim/town.ts` | `src/town_cmd.cpp:915-947,1793+,1956-1996,3843-3857`, `src/town.h:348`, timer :83 | Growth model; spec docs/spec/10-towns.md |
| 2026-07-20 | Industries | `src/sim/data/industries.ts`, `src/sim/industry.ts` | `src/table/build_industry.h:1150+`, `src/industry_cmd.cpp:1148-1190,2872+`, timer :82 | Temperate 11; remaining climates with their passes |
| 2026-07-20 | Inflation + calendar | `src/sim/industry.ts` (Economy) | `src/economy.cpp:706-736`, `src/timer/timer_game_common.h:149-151` | Exact AddInflation; 30-day months documented deviation |
| 2026-07-20 | Ships + aircraft | `src/sim/data/water_air_engines.ts`, `src/sim/watervehicles.ts` | `src/table/engines.h:311-330,570-641`, pricebase :22,25,28,30,56,58 | Simplified airport FSM w/ runway exclusion; full FSM tables deferred |
| 2026-07-20 | NewGRF container | `src/sim/newgrf.ts` | `src/spriteloader/sprite_file.cpp:14-38` + newgrf.openttd.org specs | P14a: container + Action 08/00 inventory |
| 2026-07-20 | NewGRF Action 0 (trains) | `src/sim/newgrf.ts` | `src/newgrf/newgrf_act0.cpp:33-66,112-139,172-215`, `src/newgrf/newgrf_act0_trains.cpp:29-354`, `src/newgrf/newgrf_bytereader.h:56-60` | P14b: exact train property decode+apply; spec docs/spec/11-newgrf-act0.md |
| 2026-07-20 | NewGRF VarAction2 VM | `src/sim/newgrf_var2.ts` | `src/newgrf_spritegroup.cpp:137-246`, `src/newgrf_spritegroup.h:93-142` | P14c: DeterministicSpriteGroup eval engine; spec docs/spec/12-varaction2.md |
| 2026-07-20 | NewGRF real sprite decode | `src/sim/newgrf_sprite.ts` | `src/spriteloader/grf.cpp:57-213`, `src/spriteloader/spriteloader.hpp:22-28,48-54` | P14d: LZ + chunked/plain pixel decode; spec docs/spec/13-sprite-decode.md |
| 2026-07-20 | NewGRF Action 1/2/3 | `src/sim/newgrf_groups.ts` | `src/newgrf/newgrf_act1.cpp:19-62`, `src/newgrf/newgrf_act2.cpp:337-722`, `src/newgrf/newgrf_act3.cpp:78-155` | P14e: sprite sets/groups/feature maps; spec docs/spec/14-action123.md |
| 2026-07-20 | Sound .cat + WAV | `src/sim/sound.ts` | `src/sound.cpp:40-70`, `src/soundloader.cpp:22-72`, `src/soundloader_raw.cpp:22-46`, `src/soundloader_wav.cpp:20-110`, `src/sound_type.h:124` | P17a: catalogue index + PCM/WAV decode; spec docs/spec/15-sound-cat.md |
| 2026-07-20 | Lockstep core | `src/sim/lockstep.ts` | concept: `src/network/network_command.cpp`, `src/network/network.cpp` (frame framing) | P16a: original protocol layer over the deterministic sim; spec docs/spec/16-lockstep.md |
| 2026-07-20 | NewGRF Action D/7/9/6 | `src/sim/newgrf_control.ts` | `src/newgrf/newgrf_actd.cpp:182-483`, `src/newgrf/newgrf_act7_9.cpp:116-338`, `src/newgrf/newgrf_act6.cpp:21-111` | P14f: ParamSet/SkipIf/CfgApply control flow; spec docs/spec/17-action-d79.md |
| 2026-07-21 | AI framework | `src/ai/api.ts`, `src/ai/manager.ts`, `src/ai/bus_ai.ts` | concept: `src/ai/`, `src/script/` (AI over DoCommand) | P15a: deterministic AI/GS API + reference AI; spec docs/spec/18-ai-scripting.md |
| 2026-07-21 | AI script sandbox | `src/ai/sandbox.ts` | concept: `src/script/squirrel/` (isolated script VM); impl: quickjs-emscripten | P15b: JS AI in isolated QuickJS over ScriptApi; spec docs/spec/18-ai-scripting.md |
| 2026-07-21 | MP transport + server | `src/net/*`, `server/index.mjs` | concept: `src/network/` (frame sync + dedicated server) | P16b: lockstep client + Hub/WebSocket transport + ws relay; spec docs/spec/19-mp-transport.md |
| 2026-07-21 | Cheats + console | `src/sim/cheats.ts`, `src/sim/commands/cheats.ts`, `src/sim/console.ts` | `src/cheat_type.h:26-37`, `src/cheat_gui.cpp:52`, `src/misc_cmd.cpp:220-223` | P17b: cheat flags + money cheat command + console; spec docs/spec/20-cheats-console.md |
| 2026-07-21 | Disasters | `src/sim/disasters.ts` | `src/disaster_vehicle.cpp:883-954` | P17c: deterministic scheduler + year-gated types + subsidence; spec docs/spec/21-disasters.md |
| 2026-07-21 | WebAudio playback | `src/audio/pcm.ts`, `src/audio/player.ts` | consumes P17a SoundEntry; WebAudio API | P17d: PCM→float + SoundPlayer |
| 2026-07-21 | PWA | `public/manifest.webmanifest`, `public/sw.js`, `public/icon.svg`, `src/app/pwa.ts` | Web App Manifest + Service Worker APIs | P18a: installable + offline app shell |
| 2026-07-21 | Sprite render + palette | `src/render/palette.ts`, `src/render/sprite.ts`, `src/render/sprite_billboard.ts` | `src/table/palettes.h:13-108` (DOS palette) | P14g: 8bpp→RGBA via palette + three.js billboards |
| 2026-07-21 | Renderer backend + perf | `src/render/backend.ts` | three.js WebGL/WebGPU capabilities | P18b: backend detect/select + perf-tuned renderer |
| 2026-07-21 | NewGRF live wiring | `src/sim/newgrf_apply.ts`, `src/sim/train.ts` (roster) | ties P14a-f into the running sim | P14h: GRF Action 0 overrides applied to the live engine roster |
| 2026-07-21 | Towns: city distinction | `src/sim/town.ts` (`foundTown`, `computeGrowthRate`) | `town_cmd.cpp:2088-2101,3836-3857`, `town.h:150`, `economy_settings.ini` (larger_towns/initial_city_size/town_growth_rate) | T1: opt-in cities + growth-speed 0..4 (dedicated RNG, guarded hash, save v5) |
| 2026-07-21 | Towns: house modernization | `src/sim/town.ts` (`houseTileLoop`, `demolishHouse`) | `town_cmd.cpp:663-683` (TileLoop_Town replacement) | T1: per-town rebuild countdown demolishes+rebuilds houses into newer specs |
| 2026-07-21 | New Towns (NON-UPSTREAM) | `src/sim/town_tiers.ts`, `src/sim/town.ts` (service counters) | **non-upstream origin** — energetic2 "New Towns" wiki essay (fan proposal, never in OpenTTD) | T2: opt-in population tiers + cargo-service growth bonus (zero RNG, guarded hash, save v5) |
| 2026-07-22 | Pixel widget engine (U2a) | `src/ui/pix/*` (layout/types/draw/canvas/widget/window) | `src/widget.cpp:307-340,445-449,1293-1352,1563-1911`, `src/widget_type.h:35-255,1097-1393`, `src/window_gui.h:93-123`, `src/palette_func.h:72-81` | Builds-parity U2a: faithful NWidget smallest-size/assign-position + bevel shading + hit-test; spec docs/spec/30-widgets.md |
| 2026-07-22 | Build tools: place methods (U2b) | `src/app/tools/place.ts` | `src/viewport.cpp:3291-3450` (VpSelectTilesWithMethod), `src/viewport_type.h:96-108`, `src/tilehighlight_type.h:19-81`, `src/tilearea_type.h:168-215` (OrthogonalTileIterator) | Builds-parity U2b: tile-coord drag enumeration (point/line/auto/rect, row-major); sub-tile autorail sectoring deferred to B1; spec docs/spec/31-build-tools.md |
| 2026-07-22 | Drag-build commands (B1) | `src/sim/commands/drag.ts` | `src/rail_cmd.cpp:804,873,1255`, `src/road_cmd.cpp:966,1063`, `src/map_func.h:453`, `src/map.cpp:135-146` | Builds-parity B1: build/remove line of rail/road/tram/signals, single cost + skip-and-succeed-if-any; straight X/Y lines; spec docs/spec/31-build-tools.md §7 |
| 2026-07-22 | Generic demolish (B2) | `src/sim/commands/demolish.ts`, `src/sim/town.ts` (clearHouseTile) | `src/landscape.cpp:679,740`, `src/clear_cmd.cpp:26`, `src/rail_cmd.cpp:1792`, `src/road_cmd.cpp:1221`, `src/town_cmd.cpp:717`, `src/industry_cmd.cpp:489` | Builds-parity B2: CmdLandscapeClear per-type dispatch (rail/road refund, house rating+permission, industry protected); spec docs/spec/31-build-tools.md §8 |
| 2026-07-22 | Drive-through stops + one-way roads (B3) | `src/sim/road.ts`, `src/sim/commands/road.ts` | `src/station_map.h:776,796`, `src/road_map.h:285,296`, `src/road_cmd.cpp:657,983,2151` | Builds-parity B3: drive-through stop gfx 4+axis, DisallowedRoadDirections m5[4:5] + RV BFS respect; spec docs/spec/09-roads.md (B3) |
| 2026-07-22 | Station join + spread + waypoints + buoys (B4) | `src/sim/station.ts`, `src/sim/commands/station.ts` | `src/station_cmd.cpp` (FindJoiningStation/station_spread), `src/waypoint_cmd.cpp`, `src/station_map.h` | Builds-parity B4: adjacent auto-join, STATION_SPREAD=12 bbox, rail waypoint + buoy markers; spec docs/spec/08-stations-cargo.md (B4) |
| 2026-07-22 | Road/tram bridges + tunnels (B5) | `src/sim/tunnelbridge.ts`, `src/sim/commands/road.ts` | `src/tunnelbridge_cmd.cpp:310-800` (CmdBuildBridge/Tunnel road path), `src/road_map.h`, `src/bridge_map.h` | Builds-parity B5: road/tram tunnel+bridge (shared core + road heads), BRIDGE_SPECS tiers, RV head-to-head traversal; spec docs/spec/09-roads.md (B5) |
| 2026-07-22 | Signs + land purchase (B6) | `src/sim/signs.ts`, `src/sim/commands/signs.ts` | `src/signs_cmd.cpp` (CmdPlaceSign/RenameSign), `src/misc_cmd.cpp` (CmdPurchaseLandArea) | Builds-parity B6: sign markers + owned-land claims + sign-list window; spec docs/spec/31-build-tools.md §9 |
| 2026-07-22 | Airport layouts + FSM depth (B7) | `src/sim/data/airports.ts`, `src/sim/watervehicles.ts` | `src/airport.h`, `src/table/airport_defaults.h`, `src/airport_movement.h`, `src/aircraft_cmd.cpp:1017` | Builds-parity B7: 7 airport layout footprints + opt-in terminal-capacity FSM gate + hangar window; spec docs/spec/32-airports.md |
| 2026-07-22 | Parity windows (Track W) | `src/ui/pix/windows_w.ts`, `src/ui/pix/toolbar_windows.ts`, `src/sim/commands/signs.ts` (build_hq) | `src/news_gui.cpp`, `src/graph_gui.cpp`, `src/subsidy_gui.cpp`, `src/company_gui.cpp`, `src/settings_gui.cpp` (window surfaces) | Track W: news/settings/finances/subsidies/company(+HQ)/help windows; W5 minimap-modes deferred; spec docs/spec/33-windows.md |
| 2026-07-22 | Town builds: layouts + multi-tile houses (T5-T6) | `src/sim/town.ts` | `src/town_cmd.cpp` (GrowTownWithRoad/TownLayout), `src/town_type.h` (TownLayout), `src/table/town_land.h` (house sizes) | Track T: opt-in grid road layouts + multi-tile house footprints; T7 growth-bridges deferred; spec docs/spec/10-towns.md (Track T) |
| 2026-07-22 | PNG heightmap import (E2) | `src/sim/heightmap.ts` | `src/heightmap.cpp:307-390` (GreyscaleToMapHeights), `src/water_cmd.cpp:1324-1352` (ConvertGroundTilesIntoWaterTiles) | Mega-run E2: pure DOM-free grey→tile-height resample (CCW rotation, freeform edges, num_div=16384 nearest-neighbour) + z=0 sea/shore flood; app-layer canvas PNG decode |
| 2026-07-22 | Scenario editor (E3) | `src/sim/state.ts` (editorMode/spend), `src/sim/commands/editor.ts` | `src/editor_gui.cpp` / `src/terraform_gui.cpp` (editor toolbars), `src/town_cmd.cpp` (CmdFoundTown), `src/industry_cmd.cpp` (CmdBuildIndustry as OWNER_NONE) | Mega-run E3: editor mode = free construction (spend no-ops) + hand-placed towns/industries; save v6 flag; pix editor toolbar |
| 2026-07-22 | Upstream .sav importer slice 1 (E4) | `src/sim/sav_import.ts` | `src/saveload/saveload.cpp:470-493,1899-1976,2148-2196,2311-2323,3095-3113`, `src/saveload/saveload.h:640-655`, `src/saveload/map_sl.cpp` (whole), `src/saveload/town_sl.cpp:332`, `src/tile_map.h:99` | Mega-run E4: OTTN/OTTZ container + chunk framing (RIFF + gamma tables) + self-describing table header + map import (dims + 10 arrays) + towns; industries/companies counted; OTTX/vehicles/orders deferred to slice 2; spec docs/spec/34-sav-import.md |
| 2026-07-23 | Shared timetable engine + RV timetables (V1) | `src/sim/timetable.ts`, `src/sim/road.ts` | `src/timetable_cmd.cpp:377-405` (CmdSetTimetableStart), `:469-575` (UpdateVehicleTimetable) | Mega-run V1: extract the P11e train timetable model (spec 22) into a shared engine over stops-based vehicles; wire road vehicles (per-stop travel/wait + auto-separation), opt-in + guarded-hash + saved |
| 2026-07-23 | Ship + aircraft timetables (V1b) | `src/sim/watervehicles.ts` | `src/timetable_cmd.cpp:377-405,469-575` (shared engine `src/sim/timetable.ts`) | Mega-run V1b: wire ships (path/stop arrival+departure) + aircraft (Landing→AtStop arrival, planeLoadUnload departure) into the shared timetable engine; opt-in + guarded-hash + saved; completes the four-manager timetable goal |
| 2026-07-23 | Road-vehicle crashes (V2) | `src/sim/road.ts`, `src/sim/state.ts` | `src/roadveh_cmd.cpp:524-538` (RoadVehIsCrashed), `:540-553` (RoadVehicle::Crash), `:555-563` (RoadVehCrash news) | Mega-run V2: RV level-crossing collision (barred crossing) + flooded-crash variant + wreck timer + victims (RandomRange(cargo+1)+driver) + Accident news; opt-in dedicated RNG, guarded-hash, saved |
| 2026-07-23 | Pre-signals: entry/exit/combo (V4) | `src/sim/signals.ts` | `src/signal.cpp` (UpdateSignalsInBuffer follow-sets), `src/rail_map.h:292-400` (signal type bits) | Mega-run V4: two-pass block-signal updater — entry/combo resolve to the OR of exit/combo states in the block ahead (fixpoint for combo chains); entry/combo-only change → byte-identical corpus; spec 07 extension |
| 2026-07-23 | Town-road-removal rating (V5) | `src/sim/commands/road.ts` | `src/road_cmd.cpp:279-300` (RemoveRoad town-rating), `src/town_type.h` (RATING_ROAD_DOWN_STEP_INNER/EDGE/MINIMUM) | Mega-run V5: removing a town-owned road applies the edge(−18)/inner(−50) local-authority rating penalty via KillFirstBit neighbour test; guarded on vanilla towns → byte-identical default |
| 2026-07-23 | Airport taxi-node FSM: country FTA engine (V3) | `src/sim/data/airport_fta.ts`, `docs/spec/32-airports.md §V3` | `src/table/airport_movement.h:424-451` (country FTA), `src/airport.h:61-130` (states+blocks), `src/aircraft_cmd.cpp:1824-1868` (AirportMove matching) | Mega-run V3: faithful country-airfield AirportFTA graph + block-reservation contention engine (reserve-or-wait, single-row-unconditional); shared AirportBusy serialises runway/taxi; pure module (byte-identical), aircraft-tick integration + other 6 layouts scoped for a dedicated session |
| 2026-07-23 | Night window-lights + streetlights (G2 slice 1) | `src/render/sky.ts`, `src/render/houses.ts`, `src/render/road.ts`, `src/app/main.ts` | (render-only, non-upstream presentation — keyed to G-P5 DayNightCycle) | Mega-run G2: DayNightCycle.nightFactor drives warm house-window + road-streetlight emissives at night; zero sim/determinism touch; water reflections/shore-foam deferred |
| 2026-07-23 | Rail catenary for electrified track (G3 slice 1) | `src/render/rail.ts` | (render-only presentation; keyed to sim `RailType.Electric`) | Mega-run G3: overhead catenary (masts + contact wires, merged vertex-coloured geo) instanced once per Electric plain-rail tile; zero sim/determinism touch; rivers/rocks/climate transitions deferred |
