# GAP_CODE.md v3 — Function/command-level parity vs OpenTTD 15.3

Code-level diff of our ported sim against upstream `src/`, at **command +
function granularity**. Upstream pin: 15.3 `14ec60f2` (see PROVENANCE.md).

> **v4 re-audit (R1, v1.1.0-r1).** The tables below were last verified at
> **v0.39.2** — fifty-odd versions ago — and RUNs U/S/P/D, Roadmap v5 and RUN Q
> closed a great many rows they still mark `✗`. `node tools/gap-audit.mjs`
> re-checks every `✗` row against the tree, and at this commit reports:
>
> - **147 registered commands** (the v2 table says 66)
> - **45 command rows closed** since the tables were written
> - **9 command rows genuinely open**, listed immediately below
> - **61 windows shipped / 19 open**, each open one tagged with the RUN R phase
>   that closes it
> - **37 feature rows a tool cannot decide**, listed for a human rather than
>   guessed at
>
> The Q10 audit reported 72 closed rather than 45; 27 of those were substring
> false positives. See §8 for what changed and why.
>
> The per-row `✗` marks further down are therefore **stale where the audit
> disagrees with them**, and the audit is the authority. They are left in place
> rather than mass-edited because each carries a feature list that is still a
> useful spec seed — what is wrong is only the status column.
>
> Re-run the audit rather than trusting this summary: a doc that says a shipped
> feature is missing is worse than no doc, because it sends the next person to
> build something twice.

## Genuinely open at v1.0.0 (grep-verified)

| Upstream command | Why it is open |
|---|---|
| `CmdBuildRoadWaypoint` | road waypoints are unmodelled; rail waypoints exist |
| `CmdClearOrderBackup` | the K3 order-backup stash has no explicit clear |
| `CmdChangeBankBalance` | a cheat/GS surface, not a player command |
| `CmdCompanyCtrl` | multiplayer company administration — Q9 deferred the admin path |
| `CmdCompanyAllowListCtrl` | multiplayer key allow-list; no equivalent concept here |
| `CmdSetVehicleVisibility` | the engine-hidden preference is client-side (`engine_list.ts`), not a command |
| `CmdChangeCompanySetting` | per-company settings; ours are global |
| `CmdCreateSubsidy` | GS-only: scripts create subsidies, players do not |
| `CmdCustomNewsItem` | GS-only, likewise |

Six of the nine are GS-only, multiplayer-admin or client-side-by-design. The
three that are real gameplay gaps — road waypoints, order-backup clearing, and
per-company settings — are recorded in the v1.0.0 deferred ledger in
`PROGRESS.md`.

---

## 1. Command-surface parity (the function-level core)

Upstream player commands grouped by `*_cmd.cpp` subsystem. "our command" = `registerCommand` id in `src/sim/commands/`.

### Rail — rail_cmd.cpp
| upstream Cmd | our command | status |
|---|---|---|
| CmdBuildSingleRail | build_rail | ✓ |
| CmdRemoveSingleRail | remove_rail | ✓ |
| CmdBuildRailroadTrack | build_rail_line | ✓ |
| CmdRemoveRailroadTrack | remove_rail_line | ✓ |
| CmdBuildTrainDepot | build_rail_depot | ✓ |
| CmdBuildSingleSignal | build_signal | ✓ |
| CmdBuildSignalTrack | build_signal_line | ✓ |
| CmdRemoveSingleSignal | remove_signal | ✓ |
| CmdRemoveSignalTrack | — | ✗ |
| CmdConvertRail | — | ✗ |
| CmdRailTrackHelper / CmdSignalTrackHelper | (folded into drag) | ~ |

### Road — road_cmd.cpp / roadveh_cmd.cpp
| upstream Cmd | our command | status |
|---|---|---|
| CmdBuildRoad | build_road / build_crossing / build_tram | ✓ |
| CmdBuildLongRoad | build_long_road | ✓ |
| CmdRemoveLongRoad | remove_long_road / remove_road | ✓ |
| CmdBuildRoadDepot | build_road_depot | ✓ |
| CmdConvertRoad | — | ✗ |
| CmdBuildRoadVehicle | buy_rv | ✓ |
| CmdTurnRoadVeh | — | ✗ |
| (one-way toggle) | toggle_road_oneway | ✓ (ours) |

### Stations / waypoints — station_cmd.cpp / waypoint_cmd.cpp
| upstream Cmd | our command | status |
|---|---|---|
| CmdBuildRailStation | build_station | ✓ |
| CmdBuildRoadStop | build_bay_stop / build_drive_through_stop | ✓ |
| CmdBuildAirport | build_airport | ✓ |
| CmdBuildDock | build_dock | ✓ |
| CmdBuildRailWaypoint | build_rail_waypoint | ✓ |
| CmdBuildBuoy | build_buoy | ✓ |
| CmdRemoveFromRailStation / RailWaypoint / RoadWaypoint | (via demolish) | ~ |
| CmdRemoveRoadStop | — | ✗ |
| CmdOpenCloseAirport | — | ✗ |
| CmdRenameStation | — | ✗ |
| CmdBuildRoadWaypoint | — | ✗ |
| CmdRenameWaypoint / CmdMoveWaypointName | — | ✗ |
| set-orders (station/rv/ship/aircraft stops) | set_orders / set_rv_stops / set_ship_stops / set_aircraft_stops | ✓ (ours) |

### Water — water_cmd.cpp
| upstream Cmd | our command | status |
|---|---|---|
| CmdBuildCanal | build_canal | ✓ **(v1 said absent — corrected)** |
| CmdBuildLock | build_lock | ✓ **(v1 said absent — corrected)** |
| CmdBuildShipDepot | — | ✗ |

### Tunnels/bridges, terraform, landscape, trees
| upstream Cmd | our command | status |
|---|---|---|
| CmdBuildBridge | build_bridge / build_road_bridge | ✓ |
| CmdBuildTunnel | build_tunnel / build_road_tunnel | ✓ |
| CmdTerraformLand | terraform | ✓ |
| CmdLevelLand | level_land | ✓ |
| CmdLandscapeClear | clear_land | ✓ |
| CmdPlantTree | plant_tree | ✓ |
| (demolish area) | demolish | ✓ |

### Vehicles (build/sell/manage) — vehicle_cmd / train_cmd / ship_cmd / aircraft_cmd
| upstream Cmd | our command | status |
|---|---|---|
| CmdBuildVehicle / CmdBuildRailVehicle | buy_vehicle | ✓ |
| CmdBuildShip | buy_ship | ✓ |
| CmdBuildAircraft | buy_aircraft | ✓ |
| CmdBuildRoadVehicle | buy_rv | ✓ |
| CmdSellVehicle / CmdSellRailWagon | sell_train | ~ (train only) |
| CmdStartStopVehicle | vehicle_start_stop / start_train | ✓ |
| CmdSendVehicleToDepot | vehicle_send_to_depot | ✓ |
| CmdCloneVehicle | vehicle_clone | ✓ |
| CmdMassStartStopVehicle | — | ✗ |
| CmdDepotSellAllVehicles | — | ✗ |
| CmdDepotMassAutoReplace | — | ✗ |
| CmdRenameVehicle | — | ✗ |
| CmdChangeServiceInt | — | ✗ |
| CmdRefitVehicle / CmdOrderRefit | — | ✗ |
| CmdMoveRailVehicle | — | ✗ |
| CmdReverseTrainDirection | — | ✗ |
| CmdForceTrainProceed | — | ✗ |
| CmdTurnRoadVeh | — | ✗ |

### Orders / timetable — order_cmd / timetable_cmd
| upstream Cmd | our command | status |
|---|---|---|
| CmdInsertOrder | order_insert | ✓ |
| CmdDeleteOrder | order_delete | ✓ |
| CmdSkipToOrder | order_skip_to | ✓ |
| CmdMoveOrder | order_move | ✓ |
| CmdModifyOrder | order_set_flags | ✓ |
| CmdCloneOrder | — | ✗ |
| CmdOrderRefit | — | ✗ |
| CmdClearOrderBackup | — | ✗ |
| CmdChangeTimetable / BulkChange / SetVehicleOnTime / SetTimetableStart / AutofillTimetable | timetable_cmd.cpp:121-450 | ✓ S5 (sim/timetable_edit.ts + commands/timetable.ts, opt-in) |

### Company / economy / misc — company_cmd / economy / misc_cmd / engine / depot
| upstream Cmd | our command | status |
|---|---|---|
| CmdIncreaseLoan | increase_loan | ✓ |
| CmdDecreaseLoan | repay_loan | ✓ |
| CmdMoneyCheat | money_cheat | ✓ |
| CmdSetCompanyMaxLoan | — | ✗ |
| CmdChangeBankBalance | — | ✗ (editor/GS) |
| CmdPause | (app-level toggle) | N/A |
| CmdBuyCompany | economy.cpp:2013-2060 | ✓ S4 (sim/commands/company.ts, opt-in) |
| CmdCompanyCtrl | — | ✗ (no company lifecycle) |
| CmdSetCompanyManagerFace | — | ✗ |
| CmdSetCompanyColour | — | ✗ |
| CmdRenameCompany / CmdRenamePresident | — | ✗ |
| CmdGiveMoney | — | ✗ |
| CmdCompanyAllowListCtrl | — | ✗ (MP) |
| CmdSetVehicleVisibility / CmdWantEnginePreview / CmdEngineCtrl / CmdRenameEngine | — | ✗ (engine meta) |
| CmdRenameDepot | — | ✗ |

### Towns / industries / signs / settings
| upstream Cmd | our command | status |
|---|---|---|
| CmdFoundTown | place_town | ✓ |
| CmdDoTownAction | town_action | ✓ |
| CmdPlaceHouse | — | ✗ (editor) |
| CmdRenameTown / CmdExpandTown / CmdDeleteTown | — | ✗ |
| CmdTownCargoGoal / SetText / GrowthRate / Rating | — | N/A (GS-only) |
| CmdBuildIndustry | place_industry | ✓ |
| CmdIndustrySetProduction / Flags / Exclusivity / Text | — | N/A (GS/editor) |
| CmdPlaceSign | place_sign | ✓ |
| CmdRenameSign | rename_sign | ✓ |
| CmdMoveSign | — | ✗ |
| (owned-land purchase) | buy_land / sell_land | ✓ |
| CmdBuildObject (HQ) | build_hq | ~ (HQ only, not generic objects) |
| CmdChangeSetting | set_setting | ✓ |
| CmdChangeCompanySetting | — | ✗ |

### Whole-subsystem-absent command groups (spec seeds — none ported)
- **Vehicle groups** — group_cmd.cpp: `CmdCreateGroup, CmdDeleteGroup, CmdAlterGroup, CmdAddVehicleGroup, CmdAddSharedVehicleGroup, CmdRemoveAllVehiclesGroup, CmdSetGroupLivery, CmdSetGroupFlag` (8). ✗
- **Autoreplace** — autoreplace_cmd.cpp: `CmdMoveVehicle, CmdAutoreplaceVehicle, CmdSetAutoReplace` (3). ✗
- **Generic objects** — object_cmd.cpp: `CmdBuildObject, CmdBuildObjectArea` (2). ✗ (HQ handled via our build_hq)
- **Goal / story (GS runtime)** — goal.cpp: `CmdRemoveGoal, CmdSetGoalDestination/Text/Progress/Completed, CmdGoalQuestion, CmdGoalQuestionAnswer` (7); story.cpp: `CmdUpdateStoryPageElement, CmdSetStoryPageTitle/Date, CmdShowStoryPage, CmdRemoveStoryPage/Element, CmdStoryPageButton` (7). ✗
- **League tables (GS runtime)** — league_cmd.cpp: `CmdCreateLeagueTable, CmdCreateLeagueTableElement, CmdUpdate…Data/Score, CmdRemoveLeagueTableElement` (5). ✗
- **Subsidy (GS)** — subsidy.cpp: `CmdCreateSubsidy` (1). ✗ (subsidy award is sim-internal for us)
- **Custom news (GS)** — news_gui.cpp: `CmdCustomNewsItem` (1). ✗

**Command tally (v2, at the F run)**: upstream ≈130 player commands; ours 66 registered. Of the ~95 upstream commands **in our gameplay scope** (excluding GS-only/MP/engine-meta): ~48 ✓, ~10 ~, ~37 ✗. The ✗ cluster into (a) vehicle management (rename/refit/service-int/mass-actions/reverse/turn/convert), (b) whole absent subsystems (groups, autoreplace, buyout, objects), (c) rename/remove secondary commands.

**Command tally (re-counted 2026-08-02, at v0.79.0-d12): ours 124 registered** (`grep -c "registerCommand('" src/sim/commands/*.ts`). Every ✗ cluster above is now closed except (c): vehicle management shipped v0.40.0, groups v0.41.0, autoreplace v0.41.1, buyout/company S4, objects + ship depots + convert-rail + move-sign S6, player timetables S5, and the 23 GS-runtime commands (goal/story/league) P3. Of the 124, **23 are the GS runtime** and 1 is the tutorial driver, so the player-facing surface is ~100. Remaining ✗ in scope: `CmdConvertRoad`, `CmdRemoveRoadStop`, `CmdOpenCloseAirport`, `CmdRenameStation/Town/Depot/EngineName`, `CmdMoveRailVehicle`, `CmdForceTrainProceed`, `CmdBuy/SellShareInCompany`, `CmdCreateSubsidy`, `CmdCustomNewsItem`.

---

## 2. Simulation-core subsystems (re-checked)

Retained from v1; ported-% adjusted where command evidence differs. **Bold** = changed from v1.

| subsystem | upstream files | our files | ported % | key missing (function-level) | fidelity |
|---|---|---|---|---|---|
| Randomizer / tick | core/random_func, timer | random.ts, tick.ts | full | — | Exact PRNG, oracle-tested. |
| Map / tiles / slopes | map, tile_map, tilearea | map.ts | full | — | Exact bit layout; spec 01. |
| Terrain gen (TGP) | tgp, heightmap | tgp.ts, heightmap.ts | full | — | Full TGP + PNG import; spec 02. |
| Terraform / clear | terraform_cmd, clear_cmd, landscape | terraform.ts, clear.ts | 75 | landscape tile-loop misc, foundation edges | CmdTerraform/Level/Clear ✓. |
| Trees / tile-loop | tree_cmd, landscape loop | trees.ts, tileloop.ts | full | — | Snow/desert; spec 04. |
| Rail infra | rail_cmd, elrail | rail.ts | 75 | **CmdConvertRail ✗, CmdRemoveSignalTrack ✗**, elrail overhead | Build/remove/depot/signal ✓; spec 05. |
| Tunnels & bridges | tunnelbridge_cmd | tunnelbridge.ts | 75 | aqueducts, bridge-piece specifics | Rail+road/tram ✓ (B5). |
| Signals | signal, pbs | signals.ts | 75 | full YAPF signal-cost, path-reservation edges | Block+PBS+pre-signals; spec 07. |
| Roads | road_cmd, roadstop, roadveh_cmd | road.ts | 75 | **CmdConvertRoad ✗, CmdTurnRoadVeh ✗**, roadstop/tram-junction edges | Trams/crossings/one-way/drive-through (B3); spec 09. |
| Stations & cargo | station_cmd, cargo* | station.ts, data/cargo.ts | 75 | **CmdRemoveRoadStop/OpenCloseAirport/RenameStation ✗**, cargo-aging edge | Exact ratings/income; join/spread (B4); spec 08. |
| Water / canals | water_cmd | **water.ts** | **75** ⬆ | **CmdBuildShipDepot ✗** only | **Canals + locks PRESENT (P7c, build_canal/build_lock); v1 "absent" was wrong.** |
| Pathfinding | pathfinder/ (6) | pathfind.ts | 50 | YAPF/NPF/region (we use A*) | Functional A*; intentional substitution. |
| Trains | train_cmd, ground_vehicle | train.ts, train_physics.ts | 75 | **CmdMoveRailVehicle/Reverse/ForceProceed ✗**, breakdowns opt-in | Both accel models; spec 06. |
| Road vehicles | roadveh_cmd | road.ts (RV) | 75 | CmdTurnRoadVeh ✗, overtaking edges | Crashes (V2). |
| Ships | ship_cmd | watervehicles.ts | 50 | ship-depot pathing, canal/lock transit depth | Path/stop + timetables (V1b). |
| Aircraft | aircraft_cmd, airport_movement | watervehicles.ts, data/airport_fta.ts | 75 | **aircraft-tick FTA integration** (7/7 tables transcribed, not driving live movement) | FSM graphs done; tick wiring deferred. |
| Vehicles: shared/mgmt | vehicle_cmd, order_cmd, timetable_cmd, group_cmd, articulated | orders_edit.ts, timetable.ts, commands/orders.ts | 50 | **rename/refit/service-int/mass-actions ✗, clone-order/order-refit ✗, groups ✗, order_backup ✗** | Order editing (UI-I4) + timetables (V1/V1b). |
| Autoreplace | autoreplace_cmd | — | none | **whole subsystem ✗** (3 cmds) | Deferred; needs reliability + group rules. |
| Engines / reliability | engine | data/*_engines.ts | 85 | CmdEngineCtrl (deity allow/forbid, no deity actor in this port) | Rosters ported; NewGRF overrides (P14h). K4: exclusive-preview offer/accept/timeout state machine (EnginePreviewManager) + CmdWantEnginePreview, opt-in. |
| Economy / prices | economy, prices | prices.ts, state.ts, industry.ts, companies.ts | 95 | — (shares n/a, removed upstream 14.0) | Exact prices/inflation/income; S4 added the valuations + bankruptcy clock + CmdBuyCompany; K4 added CmdSetCompanyMaxLoan + engine previews. |
| Subsidies | subsidy | subsidy.ts | 70 | CmdCreateSubsidy (GS), town-cargo house-scan + percent-transported throttle | List window exists. K4: town↔town passenger + town-source cargo variants (opt-in, `subsidyVariantsEnabled`), matching upstream's 1/8+1/16+1/16 monthly roll. |
| Cargo distribution | linkgraph/ (8), cargomonitor | linkgraph.ts, link_refresh.ts, station.ts | 90 | MCF tuning depth, cargomonitor | **S1** demand/MCF/flow solver, **D2** link refresher (predicted links, per-edge travel time); UI S2 + D4. |
| Towns | town_cmd, townname | town.ts, town_tiers.ts | 75 | **CmdRenameTown/Expand/Delete/PlaceHouse ✗**, growth bridges (T7) | Cities/layouts/multi-tile (T5-6); spec 10. |
| Industries | industry_cmd | industry.ts, data/industries.ts | 75 | non-temperate rosters, SetProduction (editor/GS) | Temperate + dynamic; production model. |
| Objects | object_cmd | build_hq only | 25 | **generic objects ✗** (lighthouse/transmitter/2 cmds) | HQ via build_hq. |
| Disasters | disaster_vehicle | disasters.ts | 75 | some sub-type choreography | Scheduler + subsidence (P17c); spec 21. |
| Signs / land | signs_cmd, misc_cmd | signs.ts, commands/signs.ts | 75 | **CmdMoveSign ✗** | Signs + owned-land (B6). |
| Cheats / console | cheat, console_cmds | cheats.ts, console.ts | 75 | some console cmds, cheat-window cheats | Money cheat + console (P17b); spec 20. |
| Company | company_cmd | state.ts, companies.ts | 90 | allowlist/network ctrl actions, HQ relocate (shares n/a, removed upstream 14.0) | S4: registry, bankruptcy clock, takeover rotation, buyout, face/colour/rename/give-money. K4: CmdSetCompanyMaxLoan, engine previews. |
| Groups | group_cmd | — | none | **whole subsystem ✗** (8 cmds) | Fleet grouping absent. |
| Timetable (player edit) | timetable_cmd | timetable.ts, timetable_edit.ts, commands/timetable.ts | 90 | per-leg speed *enforcement*, unbunching | S5: 5 edit commands, timetabled/measured split, autofill, WC_VEHICLE_TIMETABLE. |

---

## 3. Save/load · rendering · MP · scripting · NewGRF (unchanged from v1)

| subsystem | ported % | key missing |
|---|---|---|
| Native save format | full | — (own versioned format, hash-guarded) |
| Upstream .sav import | 25 | slice 2: OTTX/LZMA, vehicles/orders/companies/industries payloads |
| Sprite decode / palette | full | — (LZ + DOS palette, P14d/g) |
| Viewport / drawing / font | N/A | Three.js reimpl, not native blitter/FreeType |
| Sound / music | 50 / oos | music (MIDI jukebox) out-of-scope |
| Network transport | 25 | most of network/ (lobby, master, admin, content, chat, desync log) |
| AI/GS framework | 75 | AI config UI, multi-slot. **GS goals/story/league runtime shipped P3** (23 commands + `gs_host.ts`); tutorial P4 |
| Script VM / API | 25 | Squirrel ScriptAPI (we use QuickJS + JS API — intentional); the *sandbox* is still the recorded deferral |
| NewGRF loading / actions | 75 | Action A/B/C, sound Act11, houses/industries/objects features. **Shipped since v2**: Action 5 overrides + container-v1 (P2/D10), Action 14 params (P1), vehicle Action 1/2/3 + callbacks + sprite stacking (D1/D9), cargo classes + translation table (D6), sprite layouts (D7), station tile layouts + prop 0x1A (D8/D11), station variables + Action 2/3 resolution (D12) |

---

## 4. Corrections to v1 (A/B-era claims found wrong)

The file-count method produced these errors, now fixed:
1. **Canals/locks "absent"** → **present** (P7c: `src/sim/water.ts` `buildCanal`/`buildLock`, commands `build_canal`/`build_lock`). Water row 50→75. Only `CmdBuildShipDepot` remains ✗.
2. **Water row understated** — v1 "no canal build"; actually only ship-depots-as-water-tiles missing.
3. **Objects "none"** → **25** — HQ placement exists (`build_hq`); only *generic* objects (object_cmd's 2 cmds) absent.

All other v1 subsystem assessments held under function-level scrutiny. The v1 *summary* whole-subsystem-absence list was correct **except** canals (remove from the list).

---

## 5. Summary & re-ranked backlog

**Sim-core parity high** (most subsystems 50–full). Corrected whole-subsystem absences (canals removed) — **status re-checked 2026-08-02 at v0.79.0-d12**:
- ~~`linkgraph/` — **cargodist absent** (biggest sim-feel gap)~~ — **shipped S1** (solver) + **D2** (link refresher); UI S2 + D4.
- ~~**autoreplace** (3 cmds), **vehicle groups** (8 cmds)~~ — shipped v0.41.1 / v0.41.0.
- ~~**company shares** (CmdBuyShareInCompany / CmdSellShareInCompany)~~ — **intentionally absent, not a gap**: upstream deleted the whole share mechanic in 14.0 (`CMD_BUY_SHARE_IN_COMPANY`/`CMD_SELL_SHARE_IN_COMPANY` and both handlers are gone; grepping `BuyShareInCompany|SellShareInCompany|CMD_BUY_SHARE|CMD_SELL_SHARE` across `ref/openttd/src` at the pinned 15.3 commit `14ec60f2` returns zero matches). There is no upstream source to port at the pinned version, so this row does not need re-opening. Bankruptcy, buyout and the face/colour/rename/give-money commands shipped in S4 (v0.61.0-s4); max-loan and give-money's remaining validation gaps closed in K4.
- ~~**generic objects** (2 cmds)~~ — shipped S6.
- ~~**vehicle-management commands**~~ — shipped v0.40.0; only **CmdConvertRoad** remains of that cluster (convert-rail shipped S6, and D5 extended it over tunnels/bridges).
- ~~`.sav` import **slice 2**~~ — shipped S6; **OTTX (lzma) still unsupported**, and imported vehicles/orders are counted but not placed.
- ~~**aircraft-tick FTA integration**~~ — shipped S3.

**Genuinely open, in scope**: `CmdConvertRoad`, the rename family (station/town/depot/engine), `CmdRemoveRoadStop`, `CmdOpenCloseAirport`, `CmdMoveRailVehicle`, `CmdForceTrainProceed`, `.sav` OTTX. (Company shares are **not** in this list — upstream removed the mechanic in 14.0; see §2's Company/Economy rows.)

**Intentional substitutions** (not missing): Three.js vs blitters; QuickJS+JS vs Squirrel; own save vs SlXvXX; A* vs YAPF; TS strings vs lang/string-id.

**Re-ranked code backlog** (gameplay impact × effort; own future phases, not this run):

| # | Item | upstream | impact | effort | notes |
|---|---|---|---|---|---|
| ~~1~~ | ~~Cargodist / linkgraph~~ | linkgraph/ (8) | H | L | **shipped S1 (v0.58.0-s1)** — demand/MCF/flow solver; **D2 (v0.69.0-d2)** added the link refresher (predicted links, per-edge travel time). UI S2 + D4. |
| — | ~~Vehicle-management commands [pV]~~ | rename/refit/service-int/mass/reverse/turn (~10) | — | — | **done v0.40.0** — spec 35; convert-rail/road remains (row 11). |
| ~~3~~ | ~~Aircraft-tick FTA integration~~ | aircraft_cmd/airport_movement | M | M | **shipped S3 (v0.60.0-s3)** — the 7 FTA tables drive live movement. |
| — | ~~Vehicle groups [pX]~~ | group_cmd (8) | — | — | **done v0.41.0** — spec 37; save v7. |
| — | ~~Autoreplace [pY]~~ | autoreplace_cmd (3) | — | — | **done v0.41.1** — spec 38; the P11d map is now an ALL_GROUP rule. |
| ~~6~~ | ~~Company bankruptcy / buyout~~ | CmdBuyCompany + company_cmd | M | M | **shipped S4 (v0.61.0-s4)** — registry, clock, offer rotation, buyout, face/livery/rename/give-money; WC_BUY_COMPANY unblocked. |
| ~~7~~ | ~~Player timetable editing~~ | timetable_cmd (5) | M | S | **shipped S5 (v0.62.0-s5)** — 5 commands, the timetabled/measured split, autofill and WC_VEHICLE_TIMETABLE. |
| ~~8~~ | ~~.sav import slice 2~~ | saveload/ | M | M | vehicles/orders/companies for full import. **slice 1 shipped E4, slice 2 shipped S6 (v0.63.0-s6)** — stations/industries/companies; vehicles + orders counted but not placed; OTTX (lzma) still unsupported. |
| ~~9~~ | ~~Generic objects~~ | object_cmd (2) | L | S | lighthouse/transmitter; unblocks WC_BUILD_OBJECT. **shipped S6 (v0.63.0-s6)** — the five original specs + placement + the object pool. |
| ~~10~~ | ~~Ship depots~~ | CmdBuildShipDepot | L | S | last water-build gap. **shipped S6 (v0.63.0-s6)** — two-tile depots keeping their water class. |
| ~~11~~ | ~~Convert rail, move-sign~~ | CmdConvertRail, CmdMoveSign | L | S | small orphan commands. **shipped S6 (v0.63.0-s6)** — the area walk + the upgrade-vs-rebuild pricing; **D5** extended the walk over tunnels and bridges. **`CmdConvertRoad` was never shipped** and stays open. |

Cross-ref: GAP_SCREENS.md v2 backlog covers the UI-side; code items 2/4/5/7 directly unblock its rows 6/10/18 and the vehicle-management feature top-tier.

**All 11 rows are struck as of 2026-08-02 (v0.79.0-d12)** — RUN S closed rows 1/3/6/7/8/9/10/11 and RUN D extended 1 and 11. The successor backlog is the "Genuinely open, in scope" list in §5 above, none of which is dense enough to rank here.

---

## 6. v3 cross-ref — Roadmap v4 (2026-07-30)

RUN S in `docs/ROADMAP.md` (Roadmap v4) is this backlog's execution track — each surviving row maps to one RUN S phase card, sized/scoped there:

| Row | Item | Roadmap v4 phase |
|---|---|---|
| ~~1~~ | ~~Cargodist / linkgraph~~ | **S1** (solver, shipped v0.58.0-s1) + **S2** (smallmap LINKSTATS + legend, v0.59.0-s2); **D2** link refresher, **D4** main-viewport overlay |
| ~~3~~ | ~~Aircraft-tick FTA integration~~ | **S3 shipped v0.60.0-s3** |
| ~~6~~ | ~~Company bankruptcy / buyout~~ | **S4 shipped v0.61.0-s4** |
| ~~7~~ | ~~Player timetable editing~~ | **S5 shipped v0.62.0-s5** |
| ~~8~~ | ~~`.sav` import slice 2~~ | **S6 shipped v0.63.0-s6** |
| ~~9~~ | ~~Generic objects~~ | **S6** (also unblocks the `WC_BUILD_OBJECT` picker, folded into RUN U's **U3** build-picker phase) shipped v0.63.0-s6 |
| ~~10~~ | ~~Ship depots~~ | **S6** shipped v0.63.0-s6 |
| ~~11~~ | ~~Convert rail, move-sign~~ | **S6** shipped v0.63.0-s6 (+ **D5** for tunnel/bridge spans) |

All 8 rows are covered by RUN S (S1–S6); none deferred further. RUN P's **P1** additionally depends on none of these rows (NewGRF param application is independent of sim-command completeness) but is sequenced after RUN S per the locked priority order (visual → windows/UX → sim completion → NewGRF → GS/tutorial).

---

## 7. v4 status — superseded, see §8

The v4 section (written 2026-08-02 at v0.79.0-d12) claimed **124 registered
commands**, **save version 11**, **2326 tests**, **76 specs**, and listed four
open items. Every one of those five numbers moved before v1.0.0 shipped, and
two of the four items closed. Rather than leave a section that reads as current
and is not, its corrected content is §8; the numbers above are kept only as a
record of what the doc said when.

Specifically wrong at v1.0.0, and corrected in §8:

- **"The rename family (4 commands)"** — the family is *registered*, all nine of
  it: `rename_company`, `rename_president` (`commands/company.ts:103,111`),
  `rename_sign` (`commands/signs.ts:15`), `rename_station`, `rename_waypoint`
  (`commands/station.ts:40,45`), `rename_town` (`commands/town.ts:24`),
  `rename_depot`, `rename_engine`, `rename_vehicle`
  (`commands/vehicle_manage.ts:38,43,59`). Q6 built the dialogs, Q10 registered
  the last of them. `node tools/gap-audit.mjs` has reported them closed since.
- **"`.sav` OTTX/lzma"** — `src/sim/lzma.ts` ships the decoder (spec 88). What
  remains is narrower than the row says: placing imported *vehicles and orders*,
  which is R10.

## 8. v5 status (2026-08-03, at v1.1.0-r1)

Counts re-taken from the tree at this commit, by the audit tool rather than by
reading: **147 registered commands**, **save version 14**, **3577 tests**,
**101 specs** in `docs/spec/`.

`tools/gap-audit.mjs` was rewritten in R1. The Q10 version matched window rows
by *substring*: any `✗` row containing a four-letter word that appeared anywhere
inside a module filename was declared closed — so the prose line "Command tally
(v2, at the F run)" closed itself against `window_buildvehicle` (it contains
"build"), and `picker_bridge` swallowed six unrelated rows. It reported 72 rows
closed; 27 of those were false. The tool now uses an explicit `WC_* → module`
id-map, checks each mapped file exists (a stale map entry fails the run rather
than passing silently), classifies four-column feature rows as human-check, and
skips prose outright. At this commit it reports 45 command rows closed, 9
command rows open, 61 windows shipped, 19 windows open with the phase that
closes each, and 37 feature rows for a human.

Whole-subsystem absences remaining, in descending density:
1. **NewGRF features beyond vehicles/stations** — houses, industries, objects,
   canals, airports. The Action 0/1/2/3 machinery is general (D7-D12); each
   feature needs its own property table and variable scope. (Largely closed by
   RUN D/Q — see specs 80–85, 92–95; what is left is per-feature parity depth,
   not machinery.)
2. **Script sandbox** — the QuickJS host runs trusted scripts only; untrusted GS
   execution is the recorded deferral from P3.
3. Placing imported `.sav` vehicles and orders (R10).

(Company shares stay dropped from this list — upstream removed
`CmdBuyShareInCompany`/`CmdSellShareInCompany` in 14.0; nothing to port at the
pinned 15.3 commit.)
