# GAP_CODE.md — Code/subsystem-level parity vs OpenTTD 15.3

Subsystem-level diff of our ported code (PROVENANCE.md, 91 rows) against the upstream `src/` tree. Upstream pin: 15.3 `14ec60f2`. Counts by directory / top-level-cpp bucket only — **no `*.cpp` body reads**; key-missing column sourced from PROGRESS.md + ONEOFF deferred notes already known. `*_gui.cpp` excluded here (covered by GAP_SCREENS.md).

Ported % scale: **none / 25 / 50 / 75 / full**.

Upstream directory cpp counts (measured): `saveload/ 40 · network/ 36 · ai/ 6 · game/ 7 · script/ 80 · newgrf/ 40 · pathfinder/ 6 · linkgraph/ 8 · timer/ 6 · core/ 8 · spriteloader/ 3 · sound/ 6 · os/ 18 · video/ 9 · music/ 9 · blitter/ 14 · fontcache/ 3`. Top-level `src/*.cpp` (non-gui): 155 files.

---

## Simulation core (deterministic)

| subsystem | upstream files (n) | our files | ported % | key missing functions | fidelity notes |
|---|---|---|---|---|---|
| Randomizer / tick | core/random_func + timer (~3) | src/sim/random.ts, tick.ts | full | — | Exact PRNG; oracle-tested. |
| Map / tiles / slopes | map, tile_map, tilearea, map_func (~5) | src/sim/map.ts | full | — | Exact bit layout (SoA); spec 01. |
| Terrain gen (TGP) | tgp, heightmap (2) | src/sim/tgp.ts, heightmap.ts | full | — | Full TGP + PNG heightmap import (E2); spec 02. |
| Terraform / clear / land | terraform_cmd, clear_cmd, landscape (3) | src/sim/terraform.ts, clear.ts | 75 | landscape.cpp tile-loop misc, foundations edge cases | Core CmdTerraform/Level + generic demolish (B2). |
| Trees / tile-loop | tree_cmd, landscape (loop) (~2) | src/sim/trees.ts, tileloop.ts | full | — | Snow/desert grounds landed; spec 04. |
| Rail infra | rail, rail_cmd, elrail (3) | src/sim/rail.ts | 75 | elrail overhead sim, rail_cmd corner cases | Tracks/foundations/depots/costs; spec 05. |
| Tunnels & bridges | tunnelbridge_cmd, tunnel_map, bridge_map (3) | src/sim/tunnelbridge.ts | 75 | aqueducts, some bridge-piece specifics | Rail + road/tram variants (B5). |
| Signals | signal, pbs (2) | src/sim/signals.ts | 75 | full YAPF signal-cost model, path-reservation edge cases | Block + PBS + pre-signal entry/exit/combo (V4); spec 07. |
| Roads | road, road_cmd, road_map, roadstop (4) | src/sim/road.ts | 75 | some roadstop/tram-junction cases | Trams, crossings, one-way, drive-through (B3), RV crashes (V2); spec 09. |
| Stations & cargo | station, station_cmd, cargo*, cargotype (~6) | src/sim/station.ts, data/cargo.ts | 75 | cargo aging edge, articulated station tiles | Exact ratings + income; join/spread/waypoints/buoys (B4); spec 08. |
| Pathfinding | pathfinder/ (6: yapf, npf, opf) | src/sim/pathfind.ts | 50 | **YAPF** (we use A* with partial signal costs), NPF, region pathfinder | Functional A*; not the exact YAPF cost model. |
| Vehicles: trains | train_cmd, ground_vehicle, base_consist (3) | src/sim/train.ts, train_physics.ts | 75 | breakdowns (opt-in only), some consist/reverse cases | Both accel models, curves; spec 06. |
| Vehicles: road | roadveh_cmd (1) | src/sim/road.ts (RV) | 75 | RV overtaking edge cases | Crashes (V2), drive-through respect. |
| Vehicles: ships | ship_cmd (1) | src/sim/watervehicles.ts | 50 | canal/lock/depot-service pathing depth | Path/stop model + timetables (V1b). |
| Vehicles: aircraft | aircraft_cmd, airport, airport_movement (3) | src/sim/watervehicles.ts, data/airport_fta.ts | 75 | **aircraft-tick FTA integration** (all 7 FTA tables transcribed V3a-d, not yet driving live movement) | 7/7 airport FSM graphs done; tick wiring deferred. |
| Vehicles: shared | vehicle, vehicle_cmd, vehiclelist, depot, depot_cmd, order_cmd, order_backup, timetable_cmd, articulated_vehicles (~9) | src/sim/orders_edit.ts, timetable.ts, commands/orders.ts | 50 | **vehicle groups** (group_cmd), depot mass-actions, order_backup, articulated multi-part | Order editing (UI-I4) + 4-manager timetables (V1/V1b). |
| Autoreplace | autoreplace, autoreplace_cmd (2) | — | none | **entire autoreplace subsystem absent** | Deferred; needs engine-reliability + group rules. |
| Engines / reliability | engine, engine_gui-excl (1) | src/sim/data/*_engines.ts | 75 | engine reliability/introduction curve running in sim, engine preview offers | All default rosters ported; NewGRF overrides live (P14h). |
| Economy / prices | economy, prices(table) (~2) | src/sim/prices.ts, state.ts, industry.ts | 75 | **no company bankruptcy/buyout**, share trading, some cargo-payment edges | Exact prices/inflation/income; 30-day-month deviation documented. |
| Subsidies | subsidy (1) | src/sim/ (subsidy logic in industry/economy) | 50 | full subsidy award/expiry lifecycle detail | Subsidy list window exists. |
| Cargo monitor / distribution | cargomonitor, cargoaction, cargopacket (3) | (cargopacket logic in station.ts) | 50 | **cargodist/linkgraph absent** (see below) | FIFO cargo aging present; no flow-based routing. |
| Towns | town_cmd, townname (2) | src/sim/town.ts, town_tiers.ts, data/townnames.ts | 75 | town-growth bridges (T7), some authority actions | Cities, house-modernization, layouts, multi-tile (T5-T6); spec 10. |
| Industries | industry_cmd (1) | src/sim/industry.ts, data/industries.ts | 75 | non-temperate full rosters, industry-chain edge cases | Temperate + dynamic opening; production model. |
| Objects | object_cmd (1) | — | none | object (lighthouse/transmitter/HQ-as-object) placement | HQ handled via signs/build_hq; generic objects absent. |
| Disasters | disaster_vehicle (1) | src/sim/disasters.ts | 75 | some disaster sub-types' vehicle choreography | Scheduler + year-gated types + subsidence (P17c); spec 21. |
| Signs / land purchase | signs, signs_cmd, misc_cmd (purchase) (~2) | src/sim/signs.ts, commands/signs.ts | full | — | Signs + owned-land (B6). |
| Cheats / console | cheat, console, console_cmds (3) | src/sim/cheats.ts, console.ts | 75 | some console commands, cheat-window-only cheats | Money cheat + console (P17b); spec 20. |
| Company | company_cmd (1) | src/sim/state.ts | 50 | **bankruptcy, buyout, share trading, company face/colour, HQ relocation cost** | Loan model + editor spend; no company lifecycle. |
| Water / canals | water_cmd (1) | src/sim/ (water in tgp/terraform) | 50 | canals, locks, ship depots as water tiles, river gen | Sea/shore + heightmap water; no canal build. |

---

## Save / load

| subsystem | upstream files (n) | our files | ported % | key missing | fidelity notes |
|---|---|---|---|---|---|
| Native save format | (our own) | src/sim/save.ts (versioned, v6) | full | — | Non-upstream deterministic format; hash-guarded. |
| Upstream .sav import | saveload/ (40) | src/sim/sav_import.ts | 25 | **slice 2: OTTX/LZMA, vehicles, orders, companies, industries payloads** | Slice 1: OTTN/OTTZ container + map + towns (E4); spec 34. |

---

## Rendering / presentation (non-deterministic, browser)

Upstream `video/ 9 · blitter/ 14 · os/ 18 · fontcache/ 3 · spriteloader/ 3` are **N/A for a browser reimpl** — we render via Three.js (WebGPU→WebGL2), not native blitters. Fidelity is presentation-equivalent, not code-ported.

| subsystem | upstream files (n) | our files | ported % | key missing | fidelity notes |
|---|---|---|---|---|---|
| Sprite decode / palette | spriteloader/ (3), table/palettes | src/sim/newgrf_sprite.ts, render/palette.ts | full | — | LZ + chunked decode; DOS palette (P14d/g). |
| Viewport / drawing | viewport, gfx, blitter/ (~14) | src/render/* | N/A (reimpl) | native tile-sprite sorter | 3D isometric world; not sprite-blit. |
| Font / text layout | fontcache/ (3), gfx_layout (~4) | (browser text / DOM) | N/A | — | HTML/CSS text, not FreeType. |
| Sound / music | sound/ (6), music/ (9) | src/sim/sound.ts, audio/*, — | 50 / oos | **music (MIDI jukebox) out-of-scope** (owner assets) | .cat + WAV + WebAudio (P17a/d); no music. |
| Screenshot | screenshot* (4) | (browser capture) | oos | — | Browser-native. |

---

## Multiplayer / network

| subsystem | upstream files (n) | our files | ported % | key missing | fidelity notes |
|---|---|---|---|---|---|
| Network transport | network/ (36) | src/net/*, server/index.mjs | 25 | **most of network/**: server list/master, admin port, content download, chat, company password, desync logging | Lockstep client + ws relay + dedicated server (P16a/b); spec 16/19. No lobby/game-coordinator. |

---

## Scripting (AI / Game Script)

| subsystem | upstream files (n) | our files | ported % | key missing | fidelity notes |
|---|---|---|---|---|---|
| AI/GS framework | ai/ (6), game/ (7) | src/ai/manager.ts, api.ts, bus_ai.ts | 25 | AI config UI, GS goals/story runtime, multiple AI slots | Deterministic API + reference AI (P15a); spec 18. |
| Script VM / API surface | script/ (80: squirrel + full ScriptAPI) | src/ai/sandbox.ts | 25 | **Squirrel API surface** (we use QuickJS + a small JS API, not the ~80-file Squirrel ScriptAPI) | Isolated QuickJS over ScriptApi (P15b); intentional substitution. |

---

## NewGRF

| subsystem | upstream files (n) | our files | ported % | key missing | fidelity notes |
|---|---|---|---|---|---|
| NewGRF loading / actions | newgrf/ (40) + ~30 top-level `newgrf_*` | src/sim/newgrf*.ts (container, act0, var2, sprite, groups, control, apply) | 50 | Action 0 for non-train features (houses/industries/stations/airports/objects), Action 5/A/B/C, sound Action 11, cargo/badge tables, callback breadth | Container + Action 0(trains)/1/2/3/6/7/9/D + VarAction2 VM + live wiring (P14a-h); specs 11-17. |

---

## Cargo distribution (link graph)

| subsystem | upstream files (n) | our files | ported % | key missing | fidelity notes |
|---|---|---|---|---|---|
| Link graph / cargodist | linkgraph/ (8) | — | none | **entire subsystem absent**: demand model, flow assignment, multi-commodity routing, refresh scheduler | Cargo routes FIFO by station rating, not demand-flow. |

---

## Engine meta / infrastructure (mostly N/A or thin)

| subsystem | upstream files (n) | our files | ported % | key missing | fidelity notes |
|---|---|---|---|---|---|
| Timers / calendar | timer/ (6) | src/sim/tick.ts + calendar in industry.ts | 75 | daylength, exact wall-calendar month lengths | 30-day-month deviation documented (ADR-adjacent). |
| Settings | settings, settings_table, ini, ini_load (~4) | src/sim/ (settings as commands) | 50 | full settings tree, ini persistence, per-game config | Core gameplay settings as commands (UI-I5). |
| Command framework | command (1) | src/sim/commands/*, simulation.ts | full | — | Command-stream mutation model (determinism spine). |
| Gamelog / survey / social | gamelog, survey, social_integration (3) | — | none | change-log, telemetry, Discord/Steam RPC | Out-of-scope for a browser reimpl. |
| Strings / text | strings, string, stringfilter, textbuf, texteff, newgrf_text (~6) | (TS strings / DOM) | N/A | full string-code + language-file system | We use TS + DOM text, not the string-id/lang system. |
| Core utils | core/ (8), debug, ini, hotkeys, cpu, crashlog (~13) | (TS stdlib + src/sim helpers) | N/A | — | Provided by the JS runtime. |
| OS / driver / video / blitter | os/ (18), video/ (9), blitter/ (14), driver (~40) | (browser) | N/A | — | Browser platform; not applicable. |
| Highscore / league | highscore, league_cmd (2) | src/ui companystats (partial) | 25 | high-score persistence, league-admin | Figures shown; no persistence/endscreen. |
| Goal / story | goal, story (2) | — | none | GS goal/story runtime + windows | Needs GS runtime (see scripting). |

---

## Summary

**Sim-core parity is high** (most gameplay subsystems 50-full): map, terrain, rail/road/signals/stations, towns, industries, economy, vehicles+timetables, NewGRF action pipeline, disasters, build tools.

**Whole-subsystem absences** (feature not present, by design or deferral):
- `linkgraph/` — **cargodist absent** (biggest sim gap; changes cargo routing feel).
- **autoreplace** — absent.
- **vehicle groups** (`group_cmd`) — absent.
- **company bankruptcy / buyout / shares** — absent.
- **canals / locks / ship depots** — absent (water build).
- **generic objects** (`object_cmd`) — absent.
- `.sav` import **slice 2** (vehicles/orders/companies/OTTX) — deferred.
- **aircraft-tick FTA integration** — tables done, live movement wiring deferred.
- **music** — out-of-scope (owner assets).

**Intentional substitutions** (not "missing", different by design): Three.js render vs native blitters; QuickJS+JS API vs Squirrel ScriptAPI; our own save format vs SlXvXX; A* vs YAPF; TS strings vs the lang/string-id system.

## Ranked candidates feeding Phase D

Code-side items are mostly M/L (sim work, per-phase). The Phase-D quick wins are UI-only (see GAP_SCREENS.md quick-wins). Larger code-side backlog, ranked by gameplay impact (own future phases, **not** this run):

1. **Cargodist / linkgraph** (L, high impact) — biggest sim-feel gap.
2. **Aircraft-tick FTA integration** (M, medium) — tables already ported; wire into movement.
3. **Autoreplace + vehicle groups** (M each) — fleet-management depth.
4. **Company bankruptcy / buyout** (M) — unlocks WC_BUY_COMPANY + AI takeover.
5. **.sav import slice 2** (M) — vehicles/orders/companies for full import.

See GAP_SCREENS.md "Ranked backlog" for the UI-side impact × effort table (Phase-D quick-wins pD1-pD4 delivered UI-only; the code-side items above remain future phases).
