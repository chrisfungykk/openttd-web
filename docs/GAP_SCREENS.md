# GAP_SCREENS.md — Screen/window-level parity vs OpenTTD 15.3

Comparison of every upstream window class (`WC_*`, from `ref/openttd/src/window_type.h`, 110 entries) against our UI inventory. Upstream pin: 15.3 `14ec60f2` (see PROVENANCE.md). 67 upstream `*_gui.cpp` files back these windows.

**Method**: status decided from the `WC_` name + our known inventory (`src/ui/pix/*`, `src/ui/*`); no `*_gui.cpp` body reads. Status vocabulary: **done** (functional equivalent shipped), **partial** (some coverage, gaps noted), **missing** (no equivalent), **out-of-scope** (owner-asset / native-platform / upstream-internal, N/A for a browser reimpl).

Our files: pix engine windows live in `src/ui/pix/`, HTML console windows in `src/ui/` (`toolbar.ts` window host, `landing.ts`, `perf_hud.ts`, `windows.ts`).

---

## Core chrome

| WC id | upstream gui | ours | status | notes |
|---|---|---|---|---|
| WC_MAIN_WINDOW | main_gui.cpp | src/render (3D viewport) | done | Three.js isometric world view. |
| WC_MAIN_TOOLBAR | toolbar_gui.cpp | src/ui/menubar.ts + toolbar.ts | **done** | ~~partial~~ → unified top menubar (Build/Windows/View/Game) (pC v0.38.2). |
| WC_STATUS_BAR | statusbar_gui.cpp | src/ui/toolbar.ts (status bar) | done | Date/money/speed + message ticker. |
| WC_SMALLMAP | smallmap_gui.cpp | src/ui/minimap_modes.ts | done | Minimap, 7 modes. |
| WC_EXTRA_VIEWPORT | viewport_gui.cpp | — | missing | Secondary detached viewport window. |
| WC_TOOLTIPS | misc_gui.cpp | (native title attrs) | partial | Browser tooltips only; no rich hover panel. |
| WC_ERRMSG | error_gui.cpp | src/ui (openErrorWindow) | done | Error popup. |
| WC_DROPDOWN_MENU | dropdown.cpp | src/ui/menubar.ts | **done** | ~~missing~~ → HTML dropdown menus (pC v0.38.2). |
| WC_OSK | osk_gui.cpp | (native keyboard) | out-of-scope | On-screen keyboard; browser has native input. |
| WC_QUERY_STRING | misc_gui.cpp | (browser prompt) | partial | Text entry via native prompt, no styled window. |
| WC_CONFIRM_POPUP_QUERY | misc_gui.cpp | (browser confirm) | partial | Yes/no via native confirm. |
| WC_TOOLTIPS | misc_gui.cpp | — | partial | (see above) |
| WC_INVALID | — | — | out-of-scope | Sentinel, not a window. |
| WC_NONE | — | — | out-of-scope | Sentinel, not a window. |

---

## Build & terraform

| WC id | upstream gui | ours | status | notes |
|---|---|---|---|---|
| WC_BUILD_TOOLBAR | rail/road/dock/airport_gui.cpp | src/ui/pix/toolbar_{rail,road,water,air,land}.ts | done | Per-mode build strips. |
| WC_SCEN_BUILD_TOOLBAR | toolbar_gui.cpp | src/ui/pix/toolbar_editor.ts | done | Scenario editor toolbar. |
| WC_BUILD_SIGNAL | rail_gui.cpp | (inline in toolbar_rail) | partial | Signal build inline; no signal-type picker window. |
| WC_BUILD_STATION | station_gui.cpp | (inline in sub-toolbars) | partial | Station placement inline; no layout picker. |
| WC_BUILD_DEPOT | depot_gui.cpp | (inline) | partial | Depot placement inline; no orientation picker window. |
| WC_BUILD_WAYPOINT | waypoint_gui.cpp | (inline) | partial | Waypoint placement inline; no type picker. |
| WC_BUILD_BRIDGE | bridge_gui.cpp | (inline) | partial | Bridge build inline; no bridge-type selection list. |
| WC_BUILD_TREES | tree_gui.cpp | src/ui/pix/toolbar_land.ts (partial) | partial | Tree placement in land toolbar; no dedicated tree picker. |
| WC_BUILD_VEHICLE | build_vehicle_gui.cpp | src/ui/pix/window_hangar.ts + depot | partial | Depot/hangar build lists; no full buy-vehicle window with spec preview. |
| WC_BUILD_INDUSTRY | industry_gui.cpp | src/ui/pix/toolbar_editor.ts (partial) | partial | Industry funding via editor; no player fund-industry window. |
| WC_BUILD_OBJECT | object_gui.cpp | — | missing | Object (lighthouse/transmitter) placement. |
| WC_BUILD_HOUSE | (house picker) | — | missing | Editor house placement. |
| WC_FOUND_TOWN | town_gui.cpp | src/ui/pix/toolbar_editor.ts (partial) | partial | Found-town in editor; no player found-town window. |
| WC_SCEN_LAND_GEN | genworld_gui.cpp | src/ui/landing.ts (partial) | partial | Landscape gen at landing; no in-editor land-gen toolbar. |
| WC_GENERATE_LANDSCAPE | genworld_gui.cpp | src/ui/landing.ts | done | New-game generation + heightmap. |
| WC_SELECT_STATION | station_gui.cpp | (auto-join) | partial | Auto-join to nearest; no adjacent-station picker. |

---

## Company & finance

| WC id | upstream gui | ours | status | notes |
|---|---|---|---|---|
| WC_FINANCES | company_gui.cpp | src/ui/toolbar.ts (finances window) | done | Balance sheet + loan. |
| WC_COMPANY | company_gui.cpp | src/ui (company window) | done | Company info. |
| WC_INCOME_GRAPH | graph_gui.cpp | src/ui/pix/window_graph.ts | done | UI-I4 graph. |
| WC_OPERATING_PROFIT | graph_gui.cpp | src/ui/pix/window_graph.ts | done | UI-I4 graph. |
| WC_DELIVERED_CARGO | graph_gui.cpp | src/ui/pix/window_graph.ts | done | UI-I4 graph. |
| WC_COMPANY_VALUE | graph_gui.cpp | src/ui/pix/window_graph.ts | done | UI-I4 graph. |
| WC_PERFORMANCE_HISTORY | graph_gui.cpp | src/ui/pix/window_graph.ts | done | UI-I4 graph. |
| WC_PERFORMANCE_DETAIL | graph_gui.cpp | src/ui/pix/window_companystats.ts | partial | Rating breakdown shown; no interactive detail rows. |
| WC_COMPANY_LEAGUE | league_gui.cpp | src/ui/pix/window_companystats.ts (partial) | partial | Company ranking shown in stats; no standalone league table. |
| WC_PAYMENT_RATES | graph_gui.cpp | src/ui/payment_rates.ts | **done** | ~~missing~~ → cargo payment-rates graph (pD4 v0.38.6). |
| WC_GRAPH_LEGEND | graph_gui.cpp | src/ui/pix/chart.ts (legend) | **done** | ~~partial~~ → legend click-to-exclude (pD1 v0.38.3). |
| WC_COMPANY_COLOUR | company_gui.cpp | — | missing | Livery selection. |
| WC_COMPANY_MANAGER_FACE | company_gui.cpp | — | missing | Face designer. |
| WC_COMPANY_INFRASTRUCTURE | company_gui.cpp | — | missing | Infrastructure counts/costs window. |
| WC_BUY_COMPANY | company_gui.cpp | — | missing | Buyout dialog (no bankruptcy/buyout sim yet). |
| WC_CUSTOM_CURRENCY | settings_gui.cpp | — | missing | Custom currency editor. |

---

## Vehicles

| WC id | upstream gui | ours | status | notes |
|---|---|---|---|---|
| WC_TRAINS_LIST | train_gui.cpp | src/ui/pix/window_list.ts | done | Cross-type fleet list. |
| WC_ROADVEH_LIST | roadveh_gui.cpp | src/ui/pix/window_list.ts | done | Fleet list. |
| WC_SHIPS_LIST | ship_gui.cpp | src/ui/pix/window_list.ts | done | Fleet list. |
| WC_AIRCRAFT_LIST | aircraft_gui.cpp | src/ui/pix/window_list.ts | done | Fleet list. |
| WC_VEHICLE_DETAILS | vehicle_gui.cpp | src/ui/pix/window_vehicledetails.ts | **done** | ~~partial~~ → RV/ship/aircraft panes + actions (pD2 v0.38.4). |
| WC_VEHICLE_ORDERS | order_gui.cpp | src/ui/pix/window_orders.ts | done | Interactive order editing (UI-I4). |
| WC_VEHICLE_VIEW | vehicle_gui.cpp | — | missing | Per-vehicle follow-cam window. |
| WC_VEHICLE_DEPOT | depot_gui.cpp | src/ui/pix/window_hangar.ts | partial | Hangar list; no full depot window (sell/clone/service rows). |
| WC_VEHICLE_REFIT | vehicle_gui.cpp | — | missing | Cargo refit (autorefit sim partial). |
| WC_VEHICLE_TIMETABLE | timetable_gui.cpp | (sim only) | partial | Timetable sim exists; no edit pane. |
| WC_REPLACE_VEHICLE | autoreplace_gui.cpp | — | missing | Autoreplace (autoreplace sim absent). |
| WC_ENGINE_PREVIEW | engine_gui.cpp | — | missing | New-engine offer popup. |

---

## World objects

| WC id | upstream gui | ours | status | notes |
|---|---|---|---|---|
| WC_TOWN_DIRECTORY | town_gui.cpp | src/ui (town directory) | done | Town list. |
| WC_TOWN_VIEW | town_gui.cpp | src/ui/pix/window_townview.ts | done | Per-town view. |
| WC_TOWN_AUTHORITY | town_gui.cpp | src/ui/pix/window_townauthority.ts | done | Local authority + actions. |
| WC_TOWN_CARGO_GRAPH | town_gui.cpp | — | missing | Town cargo-supplied graph. |
| WC_STATION_LIST | station_gui.cpp | src/ui (station list) | done | Station list. |
| WC_STATION_VIEW | station_gui.cpp | src/ui/pix/window_stationview.ts | done | Station cargo/ratings. |
| WC_WAYPOINT_VIEW | waypoint_gui.cpp | src/ui/pix/window_signs.ts (partial) | partial | Waypoint rename only; no full view. |
| WC_INDUSTRY_DIRECTORY | industry_gui.cpp | src/ui (industry directory) | done | Industry list. |
| WC_INDUSTRY_VIEW | industry_gui.cpp | src/ui/pix/window_industryview.ts | done | Per-industry production. |
| WC_INDUSTRY_PRODUCTION | industry_gui.cpp | (in industryview) | partial | Production shown; no editor production-override pane. |
| WC_INDUSTRY_CARGOES | industry_gui.cpp | — | missing | Cargo-flow chain diagram. |
| WC_LAND_INFO | misc_gui.cpp | src/ui/pix/window_landinfo.ts | done | Tile info popup. |
| WC_SIGN_LIST | signs_gui.cpp | src/ui/pix/window_signs.ts | done | Sign list + rename. |
| WC_BUS_STATION | station_gui.cpp | (inline build) | partial | Bus-stop placement inline; no picker. |
| WC_TRUCK_STATION | station_gui.cpp | (inline build) | partial | Truck-stop placement inline; no picker. |

---

## Game meta & options

| WC id | upstream gui | ours | status | notes |
|---|---|---|---|---|
| WC_NEWS_WINDOW | news_gui.cpp | src/ui (news window) | done | News popups. |
| WC_MESSAGE_HISTORY | news_gui.cpp | src/ui/news_history.ts | **done** | ~~partial~~ → scrollable history list, row reopens item (pD3 v0.38.5). |
| WC_SUBSIDIES_LIST | subsidy_gui.cpp | src/ui (subsidies window) | done | Subsidy list. |
| WC_GAME_OPTIONS | settings_gui.cpp | src/ui (settings window) | partial | Core settings; not full options tree. |
| WC_CHEATS | cheat_gui.cpp | (console commands) | partial | Cheats via console; no cheat window. |
| WC_CONSOLE | console_gui.cpp | src/ui/toolbar.ts (console) | done | Dev console. |
| WC_SAVELOAD | fios_gui.cpp | src/ui (download/upload) | partial | Browser file save/load; no in-game file browser. |
| WC_SAVE_PRESET | fios_gui.cpp | — | missing | Settings-preset save. |
| WC_SELECT_GAME | intro_gui.cpp | src/ui/landing.ts | done | Main/intro menu. |
| WC_HELPWIN | help_gui.cpp | src/ui (help) | done | Help window. |
| WC_TEXTFILE | textfile_gui.cpp | — | missing | README/changelog viewer. |
| WC_HIGHSCORE | highscore_gui.cpp | — | missing | High-score table. |
| WC_ENDSCREEN | highscore_gui.cpp | — | missing | End-of-game screen. |
| WC_SET_DATE | date_gui.cpp | — | missing | Date picker (timetable start). **Phase D optional.** |
| WC_TRANSPARENCY_TOOLBAR | transparency_gui.cpp | — | missing | Transparency toggles. **Phase D optional.** |
| WC_MODAL_PROGRESS | genworld_gui.cpp | (landing spinner) | partial | Gen progress via landing UI; no generic modal-progress window. |
| WC_FRAMERATE_DISPLAY | framerate_gui.cpp | src/ui/perf_hud.ts | done | Perf HUD. |
| WC_FRAMETIME_GRAPH | framerate_gui.cpp | src/ui/perf_hud.ts | done | Frametime graph in HUD. |
| WC_SCREENSHOT | screenshot_gui.cpp | (browser capture) | out-of-scope | Native screenshot; browser has its own. |
| WC_MUSIC_WINDOW | music_gui.cpp | — | out-of-scope | Owner-asset MIDI jukebox. |
| WC_MUSIC_TRACK_SELECTION | music_gui.cpp | — | out-of-scope | Owner-asset MIDI playlist. |
| WC_BOOTSTRAP | bootstrap_gui.cpp | — | out-of-scope | First-run base-set download; N/A (assets bundled). |

---

## Goals & story (Game Script)

| WC id | upstream gui | ours | status | notes |
|---|---|---|---|---|
| WC_GOALS_LIST | goal_gui.cpp | — | missing | GS goals window (GS framework P15 exists, no GUI). |
| WC_GOAL_QUESTION | goal_gui.cpp | — | missing | GS question dialog. |
| WC_STORY_BOOK | story_gui.cpp | — | missing | GS story book. |

---

## Multiplayer

MP transport exists (P16b lockstep + ws relay); no lobby/chat UI yet — all missing.

| WC id | upstream gui | ours | status | notes |
|---|---|---|---|---|
| WC_NETWORK_WINDOW | network/network_gui.cpp | — | missing | Server browser / lobby. |
| WC_CLIENT_LIST | network/network_gui.cpp | — | missing | Connected-clients list. |
| WC_NETWORK_STATUS_WINDOW | network/network_gui.cpp | — | missing | Connection-progress window. |
| WC_SEND_NETWORK_MSG | network/network_chat_gui.cpp | — | missing | Chat entry. |
| WC_NETWORK_ASK_RELAY | network/network_gui.cpp | — | missing | Relay-consent dialog. |
| WC_NETWORK_ASK_SURVEY | network/network_gui.cpp | — | missing | Survey-consent dialog. |

---

## NewGRF

Sim-side GRF loading exists (P14a-h); no management GUI — all missing.

| WC id | upstream gui | ours | status | notes |
|---|---|---|---|---|
| WC_NEWGRF_INSPECT | newgrf_debug_gui.cpp | — | missing | NewGRF object inspector. |
| WC_GRF_PARAMETERS | newgrf_gui.cpp | — | missing | GRF param editor + load order. |
| WC_SPRITE_ALIGNER | newgrf_debug_gui.cpp | — | missing | Sprite-align debug tool. |

---

## AI / Game Script management

AI framework (P15) exists; no GUI — all missing.

| WC id | upstream gui | ours | status | notes |
|---|---|---|---|---|
| WC_SCRIPT_LIST | script/script_gui.cpp | — | missing | AI/GS selection list. |
| WC_SCRIPT_SETTINGS | script/script_gui.cpp | — | missing | AI/GS parameters. |
| WC_SCRIPT_DEBUG | script/script_gui.cpp | — | missing | AI/GS debug console. |

---

## Cargo distribution (link graph)

No cargodist/linkgraph subsystem (see GAP_CODE.md) — window is missing by absence of the feature.

| WC id | upstream gui | ours | status | notes |
|---|---|---|---|---|
| WC_LINKGRAPH_LEGEND | linkgraph/linkgraph_gui.cpp | — | missing | Cargo-flow overlay legend; no linkgraph sim. |

---

## Upstream gui files with no distinct `WC_` window

Not every `*_gui.cpp` maps 1:1 to a window class; these back shared/embedded widgets, already covered above, or are pure helpers: `dropdown.cpp` (→ WC_DROPDOWN_MENU), `picker_gui.cpp` (shared picker base for build/tree/object/house/station), `settingentry_gui.cpp` (settings-row widget inside WC_GAME_OPTIONS), `newgrf_badge_gui.cpp` (badge widget), `engine_gui.cpp` (shared engine-list widget), `network_content_gui.cpp` (BaNaNaS content download — out-of-scope, assets bundled), `terraform_gui.cpp` (terraform toolbar, folded into our land strip), `misc_gui.cpp` (LAND_INFO/QUERY/TOOLTIPS/ERRMSG — split above), `intro_gui.cpp` (SELECT_GAME/landing), `airport_gui.cpp`/`dock_gui.cpp` (build strips). No separate rows needed.

---

## Summary counts

Counts after the Phase C menubar + Phase D quick-wins (7 rows advanced to **done**: MAIN_TOOLBAR, DROPDOWN_MENU, GRAPH_LEGEND, VEHICLE_DETAILS, MESSAGE_HISTORY, PAYMENT_RATES):

| Status | Count | Notes |
|---|---|---|
| **done** | 39 | Core chrome, unified menubar, graphs (+payment rates, legend-exclude), fleet/detail panes, orders, news history, landing. |
| **partial** | 26 | Build-picker windows inline, settings subset, browser-backed save/query. |
| **missing** | 37 | MP (6), NewGRF (3), AI/GS (3), goals/story (3), autoreplace/refit, buyout. |
| **out-of-scope** | 8 | Music (2), OSK, screenshot, bootstrap, 2 sentinels, content-download. |
| **total** | 110 | |

(Counts approximate — a few `WC_` share a gui file; duplicate WC_TOOLTIPS row is a single window.)

Dominant missing clusters: **Multiplayer UI**, **NewGRF management UI**, **AI/GS management UI**, **Game-Script goals/story** — all "framework exists, no GUI" and large (own phases later). The high-value *individually shippable* gaps are the graph/detail-pane items.

## Quick-win candidates feeding Phase D

Small, existing-seam, UI-only / read-only-sim (determinism byte-identical):

1. **WC_GRAPH_LEGEND** partial → done — chart legend click-to-exclude (`src/ui/pix/chart.ts`, hit-test in `onClickAt`).
2. **WC_VEHICLE_DETAILS** partial → done — RV/ship/aircraft detail panes + Start/Stop/Depot/Clone (commands exist).
3. **WC_MESSAGE_HISTORY** partial → done — news-history list window via `openListWindow` over the news archive.
4. **WC_PAYMENT_RATES** missing → done — payment-rates graph from ported cargo-income formula.
5. Optional: **WC_SET_DATE** (timetable-start date picker) or **WC_TRANSPARENCY_TOOLBAR**.

See "Ranked backlog" section below for impact × effort scoring.

---

## Ranked backlog (impact × effort)

Effort S/M/L; impact H/M/L. UI-only / read-only-sim items are determinism byte-identical. Phase-D quick-wins marked **[pD]** with their tag.

| # | Item | WC | impact | effort | notes |
|---|---|---|---|---|---|
| 1 | Chart legend click-to-exclude **[pD1 ✓ v0.38.3]** | GRAPH_LEGEND | M | S | legend hit-test in graph postDraw. |
| 2 | RV/ship/aircraft detail panes **[pD2 ✓ v0.38.4]** | VEHICLE_DETAILS | M | S | per-type rows + start/stop/depot/clone. |
| 3 | Message/news history window **[pD3 ✓ v0.38.5]** | MESSAGE_HISTORY | M | S | list over news archive. |
| 4 | Payment-rates graph **[pD4 ✓ v0.38.6]** | PAYMENT_RATES | M | S | sample ported cargo-income formula. |
| 5 | Timetable-start date picker | SET_DATE | L | S | wraps existing CmdSetTimetableStart. |
| 6 | Transparency toggles | TRANSPARENCY_TOOLBAR | L | S | render-layer opacity flags. |
| 7 | Company infrastructure window | COMPANY_INFRASTRUCTURE | M | M | counts + upkeep from sim. |
| 8 | Vehicle refit pane | VEHICLE_REFIT | M | M | needs refit command surface. |
| 9 | Build-vehicle spec-preview window | BUILD_VEHICLE | H | M | full buy window w/ engine stats. |
| 10 | Town cargo graph | TOWN_CARGO_GRAPH | L | M | per-town supplied series. |
| 11 | Industry cargo-chain diagram | INDUSTRY_CARGOES | M | M | flow graph of accept/produce. |
| 12 | Autoreplace window | REPLACE_VEHICLE | H | L | blocked on autoreplace sim (see GAP_CODE). |
| 13 | Multiplayer lobby/chat UI | NETWORK_* (6) | H | L | transport exists; needs full UI phase. |
| 14 | NewGRF management UI | NEWGRF/GRF_PARAMS (3) | M | L | sim GRF loading exists; needs GUI phase. |
| 15 | AI/GS management UI | SCRIPT_* (3) | M | L | framework exists; needs GUI phase. |
| 16 | Goals / story book | GOALS/STORY (3) | M | L | blocked on GS runtime. |

Rows 1-4 delivered in this run (Phase D). Rows 5+ are future phases.
