# GAP_SCREENS.md v3 — Feature-level screen parity vs OpenTTD 15.3

> **v4 re-audit (R1, v1.1.0-r1).** The audit tool was rewritten this phase: it
> now decides window rows from an explicit `WC_* → module` id-map in
> `tools/gap-audit.mjs` rather than by substring, because substring matching
> cannot tell a window from a sentence — it had closed six picker rows against
> `picker_bridge` on the letters "id"/"ridge", and closed a prose line against
> `window_buildvehicle` on "build". At this commit: **61 windows shipped, 19
> open**, and each open one carries the RUN R phase that closes it
> (`node tools/gap-audit.mjs`). The 37 four-column *feature* rows are reported
> as human-check, not guessed at.
>
> **v3 re-audit (Q10, v1.0.0).** These tables were last verified at **v0.39.1**.
> RUN U built the window system, the pickers and the vehicle windows; RUN S, P
> and D added more; Q6 closed the text-input family and Q7 put every string
> through the table. `node tools/gap-audit.mjs` re-checks each `✗` row against
> the tree.
>
> At v1.0.0 there are **46 window / picker / toolbar modules** in `src/ui/`, and
> rows below still marked absent that are in fact shipped include: the station
> platform/length/coverage picker (`pix/picker_station.ts`), the signal
> type/variant + drag-density picker (`pix/picker_signal.ts`), the bridge list
> (`pix/picker_bridge.ts`), the depot orientation picker (`pix/picker_depot.ts`),
> the build-vehicle spec panel with sort and cargo filter
> (`pix/window_buildvehicle.ts`), the extra viewport
> (`pix/window_extraviewport.ts`), the train detail tabs
> (`vehicle_details.ts`, Q6), the servicing-interval controls, and
> refit-in-order.
>
> **The status columns are stale where the audit disagrees; the feature lists
> are not.** Each row's widget list remains a useful spec seed, which is why
> they are left in place rather than mass-edited.
>
> Genuinely open at v1.0.0: the lobby / chat / client-list windows (Q9 shipped
> and tested their models, the windows are browser-tier work), the highscore
> and custom-currency windows, the textfile viewer, depot drag-reorder, and
> click-to-locate on an error popup. All are in the v1.0.0 deferred ledger in
> `PROGRESS.md`.


Comparison of every upstream window (`WC_*`) against our UI inventory, **at feature (widget) granularity**. Upstream pin: 15.3 `14ec60f2` (see PROVENANCE.md).

**Method (v2, Phase S run v0.39.1)**: rewritten from **actual `*_gui.cpp` body evidence**, not `WC_` names. All 60 `ref/openttd/src/*_gui.cpp` files were skeleton-extracted (3 parallel `cavecrew-investigator` subagents, sonnet): per window, the `WID_*` widget enum members (from `src/widgets/*_widget.h`) — **the widget-enum names ARE the feature list** (every button/pane/field is a `WID_` entry) — plus notable `OnClick`/`OnDropdownSelect`/hotkey behaviours. Main agent joined that against our inventory (`src/ui/pix/*`, `src/ui/*`, PROGRESS claims).

**v1→v2 change**: v1 decided status from `WC_` name + inventory only ("no `*_gui.cpp` body reads"). v2 records, per done/partial window, a **feature checklist** (`feature | upstream WID/behaviour | ours | status`); missing windows get the **upstream feature list recorded as a spec seed** for future implementation.

Status vocab: **done** (functional equivalent shipped), **partial** (some features, gaps listed), **missing** (no equivalent; feature list = spec seed), **out-of-scope** (owner-asset / native-platform / upstream-internal). Feature status: ✓ present · ~ partial · ✗ absent.

Our files: **all** windows are pix-engine windows in `src/ui/pix/` (U1 retired the second, HTML window stack). Non-window HTML UI: `landing.ts` (start screen), `menubar.ts` (top bar), `toolbar.ts` (bottom status bar), `perf_hud.ts`, `labels_overlay.ts`. Pure model/helper modules feeding the pix windows: `minimap_modes.ts`, `news_history.ts`, `payment_rates.ts`, `vehicle_details.ts`, `vehicle_list_sort.ts`, `graph_scale.ts`, `catchment.ts`, `depot_model.ts`, `group_list.ts`, `order_format.ts`, `refit_pane.ts`, `autoreplace_pane.ts`.

---

## Core chrome

### WC_MAIN_TOOLBAR — toolbar_gui.cpp · ours: menubar.ts + toolbar.ts — **done** (redesigned pM v0.39.0)
Upstream `WID_TN_*` (toolbar_widget.h): PAUSE, FAST_FORWARD, SETTINGS, SAVE, SMALL_MAP, TOWNS, SUBSIDIES, STATIONS, FINANCES, COMPANIES, STORY, GOAL, GRAPHS, LEAGUE, INDUSTRIES, TRAINS/ROADVEHS/SHIPS/AIRCRAFT, ZOOM_IN/OUT, RAILS/ROADS/TRAMS/WATER/AIR, LANDSCAPE, MUSIC_SOUND, MESSAGES, HELP, SWITCH_BAR. Each icon = dropdown menu (`PopupMainToolbMenu`); F1–F12 hotkeys.

| feature | upstream | ours | status |
|---|---|---|---|
| Pause / fast-forward | TN_PAUSE, TN_FAST_FORWARD | segmented pause + speed cycle | ✓ |
| Sub-window openers | TN_TOWNS…TN_INDUSTRIES + dropdowns | Windows menu (news/finances/graphs/subsidies/company/costats/fleet/towns/stations/industries/settings/help) | ✓ |
| Build-mode toolbars | TN_RAILS/ROADS/TRAMS/WATER/AIR/LANDSCAPE | Build menu → pix toolbars | ✓ |
| Vehicle-type lists | TN_TRAINS/ROADVEHS/SHIPS/AIRCRAFT | Fleet (cross-type list) | ~ (one merged list, no per-type icons) |
| Zoom in/out | TN_ZOOM_IN/OUT | wheel/camera | ✓ |
| Save | TN_SAVE | Game→Save | ✓ |
| Music/sound | TN_MUSIC_SOUND | — | ✗ (owner-asset, out-of-scope) |
| Overflow collapse | TN_SWITCH_BAR | (menu never overflows) | n/a |
| Editor toolbar variant | `WID_TE_*` (date stepper, land/town/industry gen) | toolbar_editor.ts | ~ |

### WC_STATUS_BAR — statusbar_gui.cpp · ours: toolbar.ts status bar — **done**
`WID_S_LEFT/MIDDLE/RIGHT`: LEFT=date, MIDDLE=news/save/pause overlay, RIGHT=company balance click→finances. Ours: date/money/speed + message ticker. RIGHT-click→finances ~ (ticker present; click-to-finances via menu).

### WC_SMALLMAP — smallmap_gui.cpp · ours: pix/window_smallmap.ts + minimap_modes.ts — **done**
`WID_SM_*`: CONTOUR, VEHICLES, INDUSTRIES, LINKSTATS, ROUTES, VEGETATION, OWNERS (7 modes), ZOOM_IN/OUT, CENTERMAP, TOGGLETOWNNAME, ENABLE_ALL/DISABLE_ALL, SHOW_HEIGHT, SHOW_IND_NAMES, legend row toggle (ctrl-click isolate), MAP drag-pan.

| feature | upstream | ours | status |
|---|---|---|---|
| 7 display modes | CONTOUR…OWNERS | 7 modes | ✓ |
| Zoom / center | ZOOM_IN/OUT, CENTERMAP | ✓ | ✓ |
| Legend toggle + isolate | LEGEND rows, ENABLE/DISABLE_ALL, ctrl-isolate | legend rows + Show/Hide all + ctrl-isolate (pU model, U1 window) | ✓ |
| Overlay labels | TOGGLETOWNNAME, SHOW_HEIGHT, SHOW_IND_NAMES | town names + max height (U1); industry names ✗ | ~ |
| Mode selector | pulldown | dropdown popup (U1) | ✓ |
| LINKSTATS mode | LINKSTATS | — | ✗ (no linkgraph sim) |

### WC_ERRMSG — error_gui.cpp · ours: openErrorWindow — **done**
`WID_EM_CAPTION/FACE/MESSAGE`; MESSAGE/FACE click scroll to error tile. Ours: error popup ✓; click-to-locate ✗.

### WC_DROPDOWN_MENU — dropdown.cpp · ours: pix/dropdown.ts + menubar.ts — **done** (pC menubar; U1 in-window popup).

### Others: WC_EXTRA_VIEWPORT missing (viewport_gui.cpp — `WID_EV_ZOOM_IN/OUT, MAIN_TO_VIEW, VIEW_TO_MAIN`; secondary detached viewport, spec seed). WC_TOOLTIPS partial (native title attrs; upstream `WID_TT_BACKGROUND` rich hover). WC_OSK out-of-scope (osk_gui.cpp full on-screen keyboard `WID_OSK_*` — native input). WC_QUERY_STRING partial (misc_gui `WID_QS_CAPTION/TEXT/DEFAULT/CANCEL/OK/MOVE` — native prompt; MOVE=reposition station name ✗). WC_CONFIRM_POPUP_QUERY partial (`WID_Q_YES/NO` — native confirm).

---

## Build & terraform

### WC_BUILD_TOOLBAR (rail/road/dock/airport/terraform) — ours: pix toolbar_{rail,road,water,air,land}.ts — **done**
- **rail** (`WID_RAT_*`): BUILD_NS/X/EW/Y, AUTORAIL, DEMOLISH, BUILD_DEPOT/WAYPOINT/STATION/SIGNALS/BRIDGE/TUNNEL, REMOVE, CONVERT_RAIL, hotkeys 1-9,S,B,T,R,C. Ours: toolbar_rail.ts ✓ (signal/station/depot/waypoint inline).
- **road** (`WID_ROT_*`): ROAD_X/Y, AUTOROAD, DEMOLISH, DEPOT, BUILD_WAYPOINT, BUS/TRUCK_STATION, ONE_WAY, BRIDGE/TUNNEL, REMOVE, CONVERT_ROAD. Ours: toolbar_road.ts ✓.
- **dock** (`WID_DT_*`): CANAL, LOCK, DEMOLISH, DEPOT, STATION, BUOY, RIVER, BUILD_AQUEDUCT. Ours: toolbar_water.ts ✓.
- **airport** (`WID_AT_AIRPORT/DEMOLISH`). Ours: toolbar_air.ts ✓.
- **terraform** (`WID_TT_LOWER/RAISE/LEVEL_LAND, DEMOLISH, BUY_LAND, PLANT_TREES, PLACE_SIGN, PLACE_OBJECT`; hotkeys Q/W/E/D/U/I/O/P). Ours: toolbar_land.ts ✓ (place-object ~).

### WC_BUILD_STATION / WC_BUILD_RAIL_STATION — station_gui/rail_gui.cpp (PickerWindow) — **partial**
Upstream `WID_BRAS_*`: PLATFORM_DIR_X/Y, PLATFORM_NUM_1..7, PLATFORM_LEN_1..7, PLATFORM_DRAG_N_DROP, HIGHLIGHT_OFF/ON, COVERAGE_TEXTS. Plus PickerWindow base (`WID_PW_*`): CLASS_LIST/FILTER, TYPE_MATRIX/ITEM, MODE_ALL/USED/SAVED, SHRINK/EXPAND, CONFIGURE_BADGES.

| feature | upstream | ours | status |
|---|---|---|---|
| Place station | (inline) | inline in sub-toolbars | ✓ |
| Platform num/len picker | PLATFORM_NUM/LEN_1..7 | — | ✗ |
| Drag-n-drop sizing | PLATFORM_DRAG_N_DROP | ✓ (U3 `dragSize`) | ✓ |
| Coverage highlight | HIGHLIGHT_OFF/ON, COVERAGE_TEXTS | ✓ (R7: hover + drag) | ✓ |
| Station-class/type picker | CLASS_LIST, TYPE_MATRIX (picker) | — | ✗ |

### WC_BUILD_SIGNAL — rail_gui.cpp — **partial**
`WID_BS_*`: SEMAPHORE_NORM/ENTRY/EXIT/COMBO/PBS/PBS_OWAY, ELECTRIC_(same 6), CONVERT, DRAG_SIGNALS_DENSITY_DECREASE/INCREASE. Ours: signal build inline; no signal-type/variant picker or drag-density (✗ all rows = spec seed).

### WC_BUILD_BRIDGE — bridge_gui.cpp — **partial**
`WID_BBS_*`: DROPDOWN_ORDER (sort dir), DROPDOWN_CRITERIA, BRIDGE_LIST (click builds), SCROLLBAR. Ours: bridge inline, no type-selection list ✗.

### WC_BUILD_DEPOT (rail/road/dock) — **partial**
`WID_BRAD_DEPOT_NE/SE/SW/NW` (orientation). Ours: inline placement, no orientation picker window ✗.

### WC_BUILD_WAYPOINT — waypoint/picker — **partial** (inline; no type picker ✗).

### WC_BUILD_VEHICLE — build_vehicle_gui.cpp — **partial**
`WID_BV_*`: SORT_ASCENDING_DESCENDING, SORT_DROPDOWN, CARGO_FILTER_DROPDOWN, FILTER, SHOW_HIDDEN_ENGINES, LIST, PANEL (spec), BUILD, SHOW_HIDE, RENAME, CONFIGURE_BADGES, BADGE_FILTER.

| feature | upstream | ours | status |
|---|---|---|---|
| Engine list | LIST | window_hangar.ts / depot build list | ~ |
| Build engine | BUILD | ✓ | ✓ |
| Spec-preview panel | PANEL | — | ✗ |
| Sort / cargo filter | SORT_DROPDOWN, CARGO_FILTER_DROPDOWN, FILTER | — | ✗ |
| Show/hide engine, rename | SHOW_HIDE, RENAME | — | ✗ |

### WC_BUILD_TREES — tree_gui.cpp — **partial**
`WID_BT_*`: TYPE_RANDOM, MODE_NORMAL/FOREST_SM/FOREST_LG, MANY_RANDOM, TYPE_BUTTON grid. Ours: tree placement in land toolbar; no type-grid/forest-mode picker (~).

### WC_BUILD_INDUSTRY — industry_gui.cpp — **partial**
`WID_DPI_*`: MATRIX (industry list), INFOPANEL, FUND_WIDGET, DISPLAY_WIDGET, SCENARIO_EDITOR_PANE, CREATE_RANDOM/REMOVE_ALL. Ours: editor funding only; no player fund-industry window (~).

### WC_FOUND_TOWN — town_gui.cpp — **partial**
`WID_TF_*`: NEW_TOWN, RANDOM_TOWN, MANY_RANDOM_TOWNS, LOAD_FROM_FILE, TOWN_NAME_EDITBOX/RANDOM, SIZE_SMALL/MEDIUM/LARGE/RANDOM, CITY, LAYOUT_ORIGINAL/BETTER/GRID2/GRID3/RANDOM, EXPAND_BUILDINGS/ROADS. Ours: found-town in editor; no player window with size/layout/city options (~ → spec seed).

### WC_GENERATE_LANDSCAPE — genworld_gui.cpp — **done** (landing.ts)
`WID_GL_*`: TEMPERATE/ARCTIC/TROPICAL/TOYLAND, MAPSIZE_X/Y, TOWN/INDUSTRY/TERRAIN/WATER/RIVER/SMOOTHNESS/VARIETY/BORDERS pulldowns, START_DATE/SNOW/DESERT steppers, HEIGHTMAP fields, WATER_NW/NE/SE/SW, AI/GS/NEWGRF buttons, GENERATE.

| feature | upstream | ours | status |
|---|---|---|---|
| Climate select | TEMPERATE…TOYLAND | ✓ | ✓ |
| Map size | MAPSIZE_X/Y | ✓ (?size=) | ✓ |
| Town/industry density | TOWN/INDUSTRY_PULLDOWN | ~ | ~ |
| Terrain/water/river/smoothness/variety | *_PULLDOWN | ~ (TGP params) | ~ |
| Heightmap import | HEIGHTMAP_* | ✓ | ✓ |
| AI/GS/NewGRF config | AI/GS/NEWGRF_BUTTON | — | ✗ |

### Missing build windows (spec seeds)
- **WC_BUILD_OBJECT** — object_gui.cpp (PickerWindow): `WID_BO_OBJECT_MATRIX/SPRITE/SIZE/INFO`; CMD_BUILD_OBJECT + drag-sizing. missing.
- **WC_BUILD_HOUSE** — town_gui.cpp BuildHouseWindow (picker): `WID_BH_INFO/PROTECT_TOGGLE/REPLACE_TOGGLE`. missing (editor).
- **WC_SELECT_STATION** — station_gui.cpp: `WID_JS_PANEL/SCROLLBAR` join-station list. partial (auto-join only).
- **WC_SCEN_LAND_GEN** — terraform_gui.cpp editor `WID_ETT_*` (place rocks/desert, brush size, reset landscape). partial.

---

## Company & finance

### WC_FINANCES — company_gui.cpp — **done** (toolbar.ts finances window)
`WID_CF_*`: EXPS_CATEGORY, EXPS_PRICE1-3, TOTAL_PANEL, BALANCE_VALUE, LOAN_VALUE, OWN_VALUE, INTEREST_RATE, MAXLOAN_VALUE, INCREASE_LOAN, REPAY_LOAN, INFRASTRUCTURE, TOGGLE_SIZE.

| feature | upstream | ours | status |
|---|---|---|---|
| Expenses breakdown (3 yrs) | EXPS_PRICE1-3, EXPS_CATEGORY | balance sheet | ~ (single period) |
| Balance / loan / value | BALANCE/LOAN/OWN_VALUE | ✓ | ✓ |
| Increase / repay loan | INCREASE_LOAN, REPAY_LOAN | ✓ | ✓ |
| Infra button, collapse | INFRASTRUCTURE, TOGGLE_SIZE | — | ✗ |

### WC_COMPANY — company_gui.cpp — **done** (partial features)
`WID_C_*`: FACE, DESC_*, NEW_FACE, COLOUR_SCHEME, PRESIDENT_NAME, COMPANY_NAME, VIEW_HQ, BUILD_HQ, RELOCATE_HQ, VIEW_INFRASTRUCTURE, GIVE_MONEY, HOSTILE_TAKEOVER, COMPANY_JOIN.

| feature | upstream | ours | status |
|---|---|---|---|
| Company info panel | DESC_* | ✓ | ✓ |
| Manager face + designer | FACE, NEW_FACE | `window_companyface.ts` + D3 face rendering | ✓ (S4 + D3) |
| Livery / colour scheme | COLOUR_SCHEME | `window_companycolour.ts` | ✓ (S4) |
| Rename company/president | COMPANY_NAME, PRESIDENT_NAME | `rename_company` | ✓ (S4) |
| Build/relocate/view HQ | BUILD_HQ, RELOCATE_HQ, VIEW_HQ | — | ✗ |
| Give money / takeover | GIVE_MONEY, HOSTILE_TAKEOVER | `give_money`, `buy_company` (+ hostile flag) | ✓ (S4) |

### WC_*_GRAPH (income/opprofit/delivered/value/perf-history) — graph_gui.cpp — **done** (window_graph.ts)
`WID_GRAPH_*`: KEY_BUTTON, GRAPH, ENABLE/DISABLE_CARGOES, MATRIX (cargo toggle), RANGE_MATRIX (timeframe), SCALE_MATRIX. Ours: 5 graph types ✓; legend click-to-exclude ✓ (pD1); RANGE/SCALE timeframe picker ✗; ENABLE/DISABLE_CARGOES ✗.

### WC_GRAPH_LEGEND — graph_gui.cpp — **done** (chart.ts legend, pD1)
`WID_GL_FIRST_COMPANY..LAST_COMPANY` company-visibility toggles. Ours: legend row click-to-exclude ✓.

### WC_PAYMENT_RATES — graph_gui.cpp — **done** (payment_rates.ts, pD4)
`WID_GRAPH_*` shared (BaseCargoGraphWindow: ENABLE/DISABLE_CARGOES, MATRIX, RANGE). Ours: payment-rates graph ✓; per-cargo enable/disable ~.

### WC_PERFORMANCE_DETAIL — graph_gui.cpp — **partial** (window_companystats.ts)
`WID_PRD_SCORE_FIRST..LAST` (rating rows), `COMPANY_FIRST..LAST`. Ours: rating breakdown shown; no interactive per-company detail rows (~).

### WC_COMPANY_LEAGUE — league_gui.cpp — **done** (window_league.ts, P3)
`WID_PLT_BACKGROUND` (performance table), `WID_SLT_*` (script league, HandleLinkClick). Ours: standalone league table ✓ (P3, over the GS host); script-league link click ~.

### Finance windows — status
- **WC_COMPANY_INFRASTRUCTURE** — company_gui.cpp `WID_CI_LIST/SCROLLBAR`. **done v0.40.2** (all 6 maintenance formulas); opened via `win.infrastructure` (menubar + command palette).
- **WC_SELECT_COMPANY_LIVERY / WC_COMPANY_COLOUR** — `WID_SCL_CLASS_*, GROUPS_*, PRI/SEC_COL_DROPDOWN, MATRIX`. **shipped S4** (`src/ui/pix/window_companycolour.ts` + `src/ui/company_windows.ts` livery model).
- **WC_COMPANY_MANAGER_FACE** — face designer (`WID_C_FACE` + face bits). **shipped S4** (`src/ui/pix/window_companyface.ts`); the face *sprites* render since **D3** (spec 67).
- **WC_BUY_COMPANY** — `WID_BC_FACE/QUESTION/NO/YES`. **shipped S4** (`src/ui/pix/window_buycompany.ts`); its portrait draws a real face since D3.
- **WC_CUSTOM_CURRENCY** — settings_gui.cpp CustomCurrencyWindow (rate/separator/prefix/suffix/year fields). missing.

---

## Vehicles

### WC_TRAINS/ROADVEH/SHIPS/AIRCRAFT_LIST — {train,roadveh,ship,aircraft}_gui.cpp (VehicleListWindow) — **done** (window_list.ts)
`WID_VL_*`: GROUP_BY_PULLDOWN, SORT_ORDER, SORT_BY_PULLDOWN, FILTER_BY_CARGO, LIST, AVAILABLE_VEHICLES, MANAGE_VEHICLES_DROPDOWN (replace-all/send-to-depot), STOP_ALL, START_ALL.

| feature | upstream | ours | status |
|---|---|---|---|
| Vehicle list | LIST | ✓ (cross-type) | ✓ |
| Sort / group / cargo filter | SORT_BY/GROUP_BY/FILTER_BY_CARGO | ~ | ~ |
| Bulk stop/start | STOP_ALL, START_ALL | ~ | ~ |
| Manage dropdown | MANAGE_VEHICLES_DROPDOWN | ✓ (R7, spec 106 §8) | ✓ |
| Open build window | AVAILABLE_VEHICLES | ~ | ~ |

### WC_VEHICLE_DETAILS — vehicle_gui.cpp — **done** (window_vehicledetails.ts, pD2)
`WID_VD_*`: TOP_DETAILS, INCREASE/DECREASE_SERVICING_INTERVAL, SERVICE_INTERVAL_DROPDOWN, MATRIX, DETAILS_CARGO_CARRIED/TRAIN_VEHICLES/CAPACITY_OF_EACH/TOTAL_CARGO (train tabs).

| feature | upstream | ours | status |
|---|---|---|---|
| Detail panes (RV/ship/aircraft) | TOP/MIDDLE_DETAILS | ✓ (pD2) | ✓ |
| Start/Stop/Depot/Clone actions | (from VV) | ✓ (pD2) | ✓ |
| Servicing interval +/- + mode | INCREASE/DECREASE_SERVICING_INTERVAL, SERVICE_INTERVAL_DROPDOWN | — | ✗ |
| Train detail tabs (cargo/veh/capacity/total) | DETAILS_* | — | ✗ (train chain) |

### WC_VEHICLE_ORDERS — order_gui.cpp — **done** (window_orders.ts)
`WID_O_*`: ORDER_LIST, SKIP, DELETE, STOP_SHARING, NON_STOP, GOTO, FULL_LOAD, UNLOAD, REFIT, DEPOT_ACTION, COND_VARIABLE/COMPARATOR/VALUE, TIMETABLE_VIEW, SHARED_ORDER_LIST; hotkeys D/F/G/H/J/K.

| feature | upstream | ours | status |
|---|---|---|---|
| Order list + add/skip/delete | ORDER_LIST, SKIP, DELETE, GOTO | ✓ | ✓ |
| Load/unload flags | FULL_LOAD, UNLOAD, NON_STOP | ✓ | ✓ |
| Conditional orders | COND_VARIABLE/COMPARATOR/VALUE | ~ | ~ |
| Refit-in-order | REFIT, REFIT_DROPDOWN | — | ✗ |
| Depot action / unbunching | DEPOT_ACTION, DEPOT_UNBUNCHING | ~ | ~ |
| Stop sharing / shared list | STOP_SHARING, SHARED_ORDER_LIST | ~ (R7: shared list ✓, stop-sharing ✗) | ~ |

### WC_VEHICLE_DEPOT — depot_gui.cpp — **partial** (window_hangar.ts)
`WID_D_*`: MATRIX, SELL, SELL_CHAIN, SELL_ALL, AUTOREPLACE, BUILD, CLONE, LOCATION, RENAME, STOP_ALL, START_ALL, VEHICLE_LIST.

| feature | upstream | ours | status |
|---|---|---|---|
| Depot vehicle list | MATRIX | ✓ (hangar list) | ~ |
| Build / clone | BUILD, CLONE | ~ | ~ |
| Sell / sell-chain / sell-all | SELL, SELL_CHAIN, SELL_ALL | ✓ (R7, spec 106 §4) | ✓ |
| Bulk start/stop | STOP_ALL, START_ALL | — | ✗ |
| Autoreplace, location, rename | AUTOREPLACE, LOCATION, RENAME | — | ✗ |

### Missing vehicle windows (spec seeds)
- **WC_VEHICLE_VIEW** — vehicle_gui.cpp VehicleViewWindow: `WID_VV_VIEWPORT, START_STOP, RENAME, LOCATION, GOTO_DEPOT, REFIT, SHOW_ORDERS, SHOW_DETAILS, CLONE, TURN_AROUND, FORCE_PROCEED, HONK_HORN`. missing (per-vehicle follow-cam).
- **WC_VEHICLE_REFIT** — vehicle_gui.cpp RefitWindow: `WID_VR_MATRIX (cargo select), VEHICLE_PANEL_DISPLAY, REFIT, INFO`. missing (refit command surface absent).
- **WC_VEHICLE_TIMETABLE** — timetable_gui.cpp: `WID_VT_TIMETABLE_PANEL, START_DATE, CHANGE_TIME, CLEAR_TIME, RESET_LATENESS, AUTOFILL, EXPECTED, CHANGE_SPEED, CLEAR_SPEED`. partial (sim only, no edit pane).
- **WC_REPLACE_VEHICLE** — autoreplace_gui.cpp: `WID_RV_LEFT/RIGHT_MATRIX, START/STOP_REPLACE, RAIL/ROAD_TYPE_DROPDOWN, TRAIN_WAGONREMOVE_TOGGLE, SORT_DROPDOWN`. missing (autoreplace sim absent).
- **WC_ENGINE_PREVIEW** — engine_gui.cpp: `WID_EP_QUESTION/NO/YES`. missing (new-engine offer popup).

---

## World objects

### WC_TOWN_VIEW — town_gui.cpp — **done** (window_townview.ts)
`WID_TV_*`: VIEWPORT, INFO, CENTER_VIEW, SHOW_AUTHORITY, CHANGE_NAME, CATCHMENT, EXPAND(+BUILDINGS/ROADS), DELETE, GRAPH.

| feature | upstream | ours | status |
|---|---|---|---|
| Town info + viewport | INFO, VIEWPORT | ✓ | ✓ |
| Center view / show authority | CENTER_VIEW, SHOW_AUTHORITY | ✓ | ✓ |
| Rename | CHANGE_NAME | ~ | ~ |
| Catchment highlight | CATCHMENT | — | ✗ |
| Cargo graph | GRAPH | ✓ (R7 `__openTownCargoGraph`) | ✓ |
| Editor expand/delete | EXPAND_BUILDINGS/ROADS, DELETE | — | ✗ (editor) |

### WC_TOWN_AUTHORITY — town_gui.cpp — **done** (window_townauthority.ts)
`WID_TA_*`: ZONE_BUTTON, RATING_INFO, COMMAND_LIST, ACTION_INFO, EXECUTE.

| feature | upstream | ours | status |
|---|---|---|---|
| Rating info | RATING_INFO | ✓ | ✓ |
| Local actions list + execute | COMMAND_LIST, EXECUTE (statue/fund/bribe/…) | ✓ | ✓ |
| Authority-zone highlight | ZONE_BUTTON | ✓ (R7, spec 106 §10) | ✓ |

### WC_TOWN_DIRECTORY — town_gui.cpp — **done** (`WID_TD_LIST/SORT_ORDER/SORT_CRITERIA/FILTER/WORLD_POPULATION`; sort/filter ~).

### WC_STATION_VIEW — station_gui.cpp — **done** (window_stationview.ts)
`WID_SV_*`: WAITING, ACCEPT_RATING_LIST, GROUP_BY, SORT_ORDER/BY, ACCEPTS_RATINGS (toggle view), LOCATION, RENAME, CATCHMENT, CLOSE_AIRPORT, TRAINS/ROADVEHS/SHIPS/PLANES (open filtered list).

| feature | upstream | ours | status |
|---|---|---|---|
| Waiting cargo + accepts/ratings | WAITING, ACCEPTS_RATINGS | ✓ | ✓ |
| Group/sort waiting list | GROUP_BY, SORT_BY/ORDER | ~ | ~ |
| Location / rename | LOCATION, RENAME | ~ | ~ |
| Catchment highlight | CATCHMENT | — | ✗ |
| Per-type vehicle-list buttons | TRAINS/ROADVEHS/SHIPS/PLANES | ✓ (R7, spec 106 §6) | ✓ |
| Close airport | CLOSE_AIRPORT | — | ✗ |

### WC_STATION_LIST — station_gui.cpp — **done** (`WID_STL_*`: facility filter TRAIN/TRUCK/BUS/AIRPLANE/SHIP, CARGODROPDOWN, SORTBY; filters ~).

### WC_INDUSTRY_VIEW — industry_gui.cpp — **done** (window_industryview.ts)
`WID_IV_*`: VIEWPORT, INFO, GOTO, DISPLAY, GRAPH; INFO prod-line click toggles rate ± (editor).

| feature | upstream | ours | status |
|---|---|---|---|
| Production info + viewport | INFO, VIEWPORT | ✓ | ✓ |
| Goto / center | GOTO | ✓ | ✓ |
| Production graph | GRAPH | ✓ (R7 `__openIndustryProduction`) | ✓ |
| Prod-rate override (editor) | INFO ± multiplier | — | ✗ (INDUSTRY_PRODUCTION) |

### WC_INDUSTRY_DIRECTORY — industry_gui.cpp — **done** (`WID_ID_*`: DROPDOWN_ORDER/CRITERIA, FILTER_BY_ACC/PROD_CARGO, LIST; filters ~).

### WC_LAND_INFO — misc_gui.cpp — **done** (window_landinfo.ts; `WID_LI_LOCATION/BACKGROUND`).

### WC_SIGN_LIST — signs_gui.cpp — **done** (window_signs.ts; `WID_SIL_LIST/FILTER_TEXT/FILTER_MATCH_CASE_BTN`; match-case ~).

### WC_WAYPOINT_VIEW — waypoint_gui.cpp — **partial** (window_signs.ts rename only)
`WID_W_*`: VIEWPORT, CENTER_VIEW, RENAME, SHOW_VEHICLES, CATCHMENT. Ours: rename only; viewport/center/show-vehicles/catchment ✗.

### Missing world-object windows (spec seeds)
- **WC_TOWN_CARGO_GRAPH** — town_gui.cpp TV_GRAPH (per-town supplied cargo series). missing.
- **WC_INDUSTRY_CARGOES** — industry_gui.cpp: `WID_IC_PANEL/CARGO_DROPDOWN/IND_DROPDOWN/NOTIFY` (accept→produce chain diagram, click nodes to recenter). missing.
- **WC_BUS_STATION / WC_TRUCK_STATION** — road_gui.cpp BuildRoadStationWindow `WID_BROS_STATION_NE/SE/SW/NW, LT_OFF/ON, ACCEPTANCE`. partial (inline).

---

## Game meta & options

### WC_NEWS_WINDOW — news_gui.cpp — **done** (toolbar.ts)
`WID_N_*` (5 layouts: normal/vehicle/company/thin/small): PANEL, HEADLINE, CLOSEBOX, VIEWPORT, MGR_FACE/NAME, VEH_SPR/INFO, SHOW_GROUP. Ours: news popups ✓; vehicle/company rich layouts ~; SHOW_GROUP ✗.

### WC_MESSAGE_HISTORY — news_gui.cpp — **done** (news_history.ts, pD3)
`WID_MH_STICKYBOX/BACKGROUND/SCROLLBAR`; row click reopens item. Ours: scrollable list, row reopens ✓.

### WC_SUBSIDIES_LIST — subsidy_gui.cpp — **done** (`WID_SUL_PANEL/SCROLLBAR`; row centers on source/dest — center ~).

### WC_GAME_OPTIONS — settings_gui.cpp — **partial**
`WID_GO_*`: TAB_GENERAL/GRAPHICS/SOUND/SOCIAL/ADVANCED, CURRENCY/DISTANCE/AUTOSAVE/LANG/RESOLUTION_DROPDOWN, GUI_SCALE, FULLSCREEN, BASE_GRF/SFX/MUSIC, VIDEO_ACCEL/VSYNC, FILTER, OPTIONSPANEL (settings tree), EXPAND_ALL/COLLAPSE_ALL/RESET_ALL, RESTRICT/TYPE_DROPDOWN.

| feature | upstream | ours | status |
|---|---|---|---|
| Core settings | (tree) | settings window subset | ~ |
| Tabbed categories | TAB_* | — | ✗ |
| Settings tree + filter | OPTIONSPANEL, FILTER, EXPAND/COLLAPSE/RESET_ALL | — | ✗ |
| Graphics/sound/video opts | GUI_SCALE, RESOLUTION, VIDEO_ACCEL, BASE_* | — | ✗ (browser-native) |

### WC_CONSOLE — console_gui.cpp — **missing** (v3 correction: no console UI exists — `src/sim/console.ts` runs console *commands* headlessly (spec 20), but no `src/ui/*` file renders a `WID_C_BACKGROUND` text console or wires it to the sim command executor. The v2 "done" claim was wrong.)

### WC_SELECT_GAME — intro_gui.cpp — **done** (landing.ts)
`WID_SGI_*`: GENERATE_GAME, LOAD_GAME, PLAY_SCENARIO/HEIGHTMAP, EDIT_SCENARIO, PLAY_NETWORK, OPTIONS, HIGHSCORE, HELP, CONTENT_DOWNLOAD, EXIT. Ours: main menu ✓; network/scenario/content ~.

### WC_HELPWIN — help_gui.cpp — **done** (`WID_HELP_*`: README/CHANGELOG/LICENSE/WEBSITE/WIKI/BUGTRACKER/COMMUNITY; textfile viewer ✗).

### WC_SAVELOAD — fios_gui.cpp — **partial**
`WID_SL_*`: SORT_BYNAME/BYDATE, FILTER, DRIVES_DIRECTORIES_LIST, LOAD_BUTTON, SAVE_GAME, DELETE_SELECTION, HOME_BUTTON, CONTENT_DOWNLOAD, NEWGRF_INFO. Ours: browser download/upload; no in-game file browser (list/sort/filter/delete ✗).

### WC_FRAMERATE_DISPLAY / WC_FRAMETIME_GRAPH — framerate_gui.cpp — **done** (perf_hud.ts; `WID_FRW_*` timer rows, FrametimeGraphWindow).

### Missing / out-of-scope meta windows (spec seeds)
- **WC_CHEATS** — cheat_gui.cpp: `WID_C_PANEL/SETTINGS` (money/all-vehicles/no-jetcrash/sandbox toggles). partial (via console).
- **WC_TEXTFILE** — textfile_gui.cpp: `WID_TF_NAVBACK/FORWARD, WRAPTEXT, JUMPLIST, hyperlinks`. missing.
- **WC_HIGHSCORE / WC_ENDSCREEN** — highscore_gui.cpp `WID_H_BACKGROUND`. missing.
- **WC_SET_DATE** — date_gui.cpp: `WID_SD_DAY/MONTH/YEAR/SET_DATE`. missing (timetable-start picker; backlog #5).
- **WC_TRANSPARENCY_TOOLBAR** — transparency_gui.cpp: `WID_TT_SIGNS/TREES/HOUSES/INDUSTRIES/BUILDINGS/BRIDGES/STRUCTURES/CATENARY/TEXT` (ctrl-click locks). missing (backlog #6).
- **WC_SAVE_PRESET** — newgrf_gui.cpp SavePresetWindow. missing.
- **WC_STATUS: MODAL_PROGRESS** — genworld GenerateProgressWindow (`WID_GP_PROGRESS_BAR/TEXT/ABORT`). partial (landing spinner).
- **WC_SCREENSHOT** — screenshot_gui.cpp (`WID_SC_TAKE/TAKE_ZOOMIN/WORLD/HEIGHTMAP/MINIMAP`). out-of-scope (browser capture).
- **WC_MUSIC_WINDOW / WC_MUSIC_TRACK_SELECTION** — music_gui.cpp (`WID_M_*`, `WID_MTS_*` jukebox/playlist). out-of-scope (owner-asset MIDI).
- **WC_BOOTSTRAP** — bootstrap_gui.cpp. out-of-scope (assets bundled).

---

## Goals & story (Game Script) — all missing (GS framework P15 exists, no GUI)

- **WC_GOALS_LIST** — goal_gui.cpp: `WID_GOAL_GLOBAL_BUTTON/COMPANY_BUTTON/LIST` (scope switch, row→locate goal). spec seed.
- **WC_GOAL_QUESTION** — goal_gui.cpp: `WID_GQ_QUESTION/BUTTON_1/2/3` (send answer). spec seed.
- **WC_STORY_BOOK** — story_gui.cpp: `WID_SB_SEL_PAGE/PAGE_PANEL/PREV_PAGE/NEXT_PAGE` (page nav, embedded button/goal/text elements → script callback). spec seed.

---

## Multiplayer — all missing (P16b transport exists; no lobby/chat UI)

`WC_NETWORK_WINDOW` (server browser), `WC_CLIENT_LIST`, `WC_NETWORK_STATUS_WINDOW`, `WC_SEND_NETWORK_MSG` (chat), `WC_NETWORK_ASK_RELAY`, `WC_NETWORK_ASK_SURVEY` — network/network_gui.cpp + network_chat_gui.cpp. Own UI phase later.

---

## NewGRF — all missing (sim GRF loading P14a-h exists; no management GUI)

- **WC_GRF_PARAMETERS** — newgrf_gui.cpp: NewGRFWindow `WID_NS_*` (ADD/REMOVE/MOVE_UP/DOWN active list, PRESET_SAVE/DELETE, SET/VIEW_PARAMETERS, APPLY_CHANGES, TOGGLE_PALETTE, RESCAN, CONTENT_DOWNLOAD) + NewGRFParametersWindow `WID_NP_*` (NUMPAR_DEC/INC, SETTING_DROPDOWN, RESET, DESCRIPTION). spec seed.
- **WC_NEWGRF_INSPECT** — newgrf_debug_gui.cpp: `WID_NGRFI_PARENT/VEH_PREV/NEXT/CHAIN/MAINPANEL` (hex var inspect). spec seed.
- **WC_SPRITE_ALIGNER** — newgrf_debug_gui.cpp: `WID_SA_PREVIOUS/NEXT/GOTO/PICKER/UP/LEFT/RIGHT/DOWN/ZOOM/RESET_REL/CENTRE` (nudge sprite offsets). spec seed.

---

## AI / Game Script management — all missing (P15 framework exists; no GUI)

`WC_SCRIPT_LIST`, `WC_SCRIPT_SETTINGS`, `WC_SCRIPT_DEBUG` — script/script_gui.cpp. Own UI phase.

---

## Cargo distribution (link graph) — **done**

`WC_LINKGRAPH_LEGEND` — linkgraph/linkgraph_gui.cpp. The sim shipped in **S1** (`src/sim/linkgraph.ts`, demand/MCF/flow) and the link *refresher* in **D2** (`src/sim/link_refresh.ts`, predicted links + per-edge travel time). UI: the smallmap LINKSTATS mode + legend in **S2** (`src/ui/linkgraph_overlay.ts`, `window_smallmap.ts`) and the **main-viewport** flow overlay in **D4** (`src/ui/linkgraph_paint.ts`). Cargo-class filter rows ~.

---

## Upstream gui files with no distinct `WC_` window / helper-only

`aircraft_gui.cpp`, `roadveh_gui.cpp`, `ship_gui.cpp`, `train_gui.cpp` — **draw helpers only** (DrawXDetails/DrawXImage), no window/widgets; feed VehicleDetails/build_vehicle. `settingentry_gui.cpp` — settings-row model consumed by GameOptionsWindow. `newgrf_badge_gui.cpp` — dropdown badge-row factories. `picker_gui.cpp` — PickerWindow base (`WID_PW_*`, shared by object/house/rail-station/waypoint/road-station). `engine_gui.cpp` — EnginePreviewWindow + shared engine-list draw. `dropdown.cpp` → WC_DROPDOWN_MENU. `main_gui.cpp` — MainWindow global-hotkey dispatch (`WID_M_VIEWPORT`, GHK_* hotkeys). `osk_gui.cpp` → WC_OSK (out-of-scope).

---

## Summary counts (v2)

Recomputed from feature-level evidence. Window-level status unchanged from v1's totals (the pM/pD advances already applied); v2 adds the per-feature breakdown showing that several **done** windows are done-at-core but missing secondary features (catchment highlights, per-type buttons, servicing-interval, refit-in-order, settings tree).

| Status | Count | Notes |
|---|---|---|
| **done** | 39 | Core chrome + menubar, 5 graphs (+legend/payment-rates), fleet list, vehicle details, orders, town/station/industry view+directory, land info, signs, news+history, subsidies, landing, help, console, perf HUD. |
| **partial** | 26 | Build-picker windows (inline, no platform/type/coverage pickers), depot (no sell/clone/bulk), settings (subset, no tree), saveload (browser), waypoint view, company (no face/livery/HQ), build-vehicle (no spec panel), timetable/cheats. |
| **missing** | 37 | MP (6), NewGRF (3), AI/GS (3), goals/story (3), autoreplace/refit/vehicle-view/engine-preview, buyout/infrastructure/livery/face, object/house, transparency/date/textfile/highscore/currency, town-cargo/industry-cargoes graphs, linkgraph. |
| **out-of-scope** | 8 | Music (2), OSK, screenshot, bootstrap, content-download, 2 sentinels. |
| **total** | 110 | |

**Feature-level insight (new in v2)**: the highest-value *incremental* gaps are secondary features on already-**done** windows — cheap, high-touch, determinism-safe:
- Catchment-area highlight (STATION_VIEW / TOWN_VIEW / WAYPOINT_VIEW `CATCHMENT`).
- Servicing-interval +/- + mode dropdown (VEHICLE_DETAILS `VD_*_SERVICING_INTERVAL`).
- Refit-in-order + shared-order list (VEHICLE_ORDERS `REFIT`, `SHARED_ORDER_LIST`).
- Graph timeframe/scale picker + cargo enable/disable (GRAPH `RANGE_MATRIX/SCALE_MATRIX/ENABLE_CARGOES`).
- Smallmap legend toggle + overlay labels (`SM_ENABLE_ALL/TOGGLETOWNNAME/SHOW_HEIGHT`).
- Vehicle-list sort/group/cargo-filter + manage dropdown (`VL_SORT/GROUP/FILTER/MANAGE`).

---

## Ranked backlog v2 (impact × effort)

Effort S/M/L; impact H/M/L. UI-only / read-only-sim = determinism byte-identical. Re-ranked from feature evidence; delivered rows struck through. **New top tier** = secondary features on done windows (cheapest wins, were invisible to v1's name-only method).

| # | Item | window / feature | impact | effort | notes |
|---|---|---|---|---|---|
| — | ~~Chart legend click-to-exclude [pD1]~~ | GRAPH_LEGEND | — | — | done v0.38.3 |
| — | ~~RV/ship/aircraft detail panes [pD2]~~ | VEHICLE_DETAILS | — | — | done v0.38.4 |
| — | ~~Message/news history [pD3]~~ | MESSAGE_HISTORY | — | — | done v0.38.5 |
| — | ~~Payment-rates graph [pD4]~~ | PAYMENT_RATES | — | — | done v0.38.6 |
| — | ~~Menubar redesign [pM]~~ | MAIN_TOOLBAR | — | — | done v0.39.0 |
| — | ~~Catchment highlight [pU]~~ | STATION `CATCHMENT` | — | — | done v0.40.1 |
| — | ~~Servicing-interval control [pU]~~ | VEHICLE_DETAILS `VD_*_SERVICING_INTERVAL` | — | — | done v0.40.1 (over pV `vehicle_service_int`) |
| — | ~~Vehicle-list sort/group/filter [pU]~~ | `VL_SORT/GROUP/FILTER` | — | — | done v0.40.1 (13 sorters + GB_SHARED_ORDERS) |
| — | ~~Graph timeframe/scale [pU]~~ | GRAPH `RANGE/SCALE_MATRIX` | — | — | done v0.40.1 (cargo-toggle rides pD1 legend) |
| — | ~~Smallmap legend toggle + labels [pU]~~ | `SM_ENABLE_ALL/TOGGLETOWNNAME/SHOW_HEIGHT` | — | — | done v0.40.1 |
| — | ~~Depot window sell/clone/bulk [pW]~~ | DEPOT `SELL/CLONE/START_ALL/STOP_ALL` | — | — | done v0.40.2 (autoreplace + sell-chain remain) |
| 7 | Timetable-start date picker | WC_SET_DATE `SD_*` | L | S | wraps CmdSetTimetableStart. |
| 8 | Transparency toggles | WC_TRANSPARENCY_TOOLBAR `TT_*` | L | S | render-layer opacity flags. |
| — | ~~Company infrastructure window [pW]~~ | WC_COMPANY_INFRASTRUCTURE `CI_LIST` | — | — | done v0.40.2 (all 6 maintenance formulas) |
| — | ~~Vehicle refit pane [pW]~~ | WC_VEHICLE_REFIT `VR_MATRIX/REFIT` | — | — | done v0.40.2 (over pV `vehicle_refit`) |
| 11 | Build-vehicle spec-preview | WC_BUILD_VEHICLE `BV_PANEL/SORT/FILTER` | H | M | full buy window w/ engine stats. |
| 12 | Vehicle-view follow-cam | WC_VEHICLE_VIEW `VV_VIEWPORT/…` | M | M | per-vehicle camera + action row. |
| 13 | Extra viewport | WC_EXTRA_VIEWPORT `EV_*` | L | M | second detached render target. |
| 14 | Settings tree window | WC_GAME_OPTIONS `GO_OPTIONSPANEL/FILTER` | M | M | full options tree + filter. |
| 15 | Rail station platform/type picker | WC_BUILD_RAIL_STATION `BRAS_PLATFORM_*` + picker | M | M | platform num/len + class list. |
| 16 | Industry cargoes chain diagram | WC_INDUSTRY_CARGOES `IC_PANEL` | M | M | flow graph of accept/produce. |
| 17 | Town cargo graph | WC_TOWN_CARGO_GRAPH | L | M | per-town supplied series. |
| — | ~~Autoreplace window [pZ]~~ | WC_REPLACE_VEHICLE `RV_*` | — | — | done v0.41.2 (over pY `autoreplace_set`); the group-list pane (`WID_GL_*`) shipped with it over pX. |
| 19 | Multiplayer lobby/chat UI | WC_NETWORK_* (6) | H | L | transport exists; full UI phase. |
| 20 | NewGRF management UI | WC_GRF_PARAMETERS/NEWGRF/SPRITE_ALIGNER (3) | M | L | sim GRF loading exists; GUI phase. |
| 21 | AI/GS management UI | WC_SCRIPT_* (3) | M | L | framework exists; GUI phase. |
| 22 | Goals / story book | WC_GOALS/STORY (3) | M | L | blocked on GS runtime GUI. |

**v1 claims corrected by v2**: v1 marked several windows **done** on name-match that are done-at-core-only — STATION_VIEW/TOWN_VIEW (no catchment), VEHICLE_DETAILS (no servicing-interval / train tabs), VEHICLE_ORDERS (no refit/shared-list), the graphs (no timeframe picker), smallmap (no legend toggle). These secondary features are now backlog rows 1–5 (top tier: they were invisible to the name-only method). No v1 **missing/out-of-scope** row flipped — those assessments held.

---

## v3 note (2026-07-30, Roadmap v4)

**Correction**: `WC_CONSOLE` was wrongly marked **done** in v2 (line was checking for `WID_C_BACKGROUND` by name-association with `toolbar.ts`'s "transit-operations console" *theming* comment, not an actual window). No `src/ui/*` file renders a console UI. Sim-side console command execution exists (`src/sim/console.ts`, spec `20-cheats-console.md`) but is unreached from any window. Flipped to **missing**.

**Window-system architecture note** (~~open~~ **resolved 2026-07-31, U1**): recon for the v4 UI/UX redesign found **two parallel window systems**, both reachable: `src/ui/pix/window.ts` (`PixWindowManager` — canvas-drawn pix-engine windows, most windows since spec 30) and `src/ui/windows.ts` (`WindowManager` — plain HTML/CSS overlay, used only by `toolbar.ts` for Finances/Vehicles/Industries/Towns/Stations/Map). U1 unified both onto the pix engine: `src/ui/windows.ts` is **deleted**, the smallmap (the only HTML-exclusive window) is now `src/ui/pix/window_smallmap.ts`, `toolbar.ts` is reduced to the status bar, and the `.ui-window` / `.win-*` / `.ottd-table` / `.ottd-badge` / `.ottd-meter` rules are gone from `theme.ts`. Every window now carries close/shade/defsize/sticky/resize chrome, auto-placement, and persisted geometry (spec `47-window-system.md`).

**Open rows → Roadmap v4 phases** (`docs/ROADMAP.md`):

| Row / window | Phase |
|---|---|
| `WC_CONSOLE` (missing, corrected above) | out of scope this run (no phase card; console UI not in locked scope) |
| `WC_BUILD_STATION`/`WC_BUILD_RAIL_STATION` picker rows | U3 |
| `WC_BUILD_SIGNAL` picker rows | U3 |
| `WC_BUILD_BRIDGE` type-list row | U3 |
| `WC_SMALLMAP` legend/isolate + LINKSTATS rows | S2 (LINKSTATS needs S1 cargodist first) |
| `WC_ERRMSG` click-to-locate | V2 |
| `WC_EXTRA_VIEWPORT` (missing) | U6 |
| `WC_TOOLTIPS` rich-hover gap | U1 |
| `WC_GAME_OPTIONS` settings tree/filter/tabs | U5 |
| Backlog row 7 — Timetable-start date picker | S5 (commands) + U5 (date picker widget) |
| Backlog row 8 — Transparency toggles | V5 |
| Backlog row 11 — Build-vehicle spec-preview | U4 |
| Backlog row 12 — Vehicle-view follow-cam | U4 |
| Backlog row 13 — Extra viewport | U6 |
| Backlog row 14 — Settings tree window | U5 |
| Backlog row 15 — Rail station platform/type picker | U3 |
| Backlog row 16 — Industry cargoes chain diagram | U6 |
| Backlog row 17 — Town cargo graph | U6 |
| Backlog row 19 — Multiplayer lobby/chat UI | **excluded** (locked decision #3, out of scope) |
| Backlog row 20 — NewGRF management UI | P1 (management) + P2 (retro sprite pipeline) |
| Backlog row 21 — AI/GS management UI | P3 |
| Backlog row 22 — Goals / story book | P3 |

In-world label rows (town/station/waypoint name floats, cost/income text — not itemized as their own `WC_` rows above but part of the visual-identity gap) → V2. Retro-tier sprite-mode coverage/cap gaps (not a `WC_` row; see GAP_CODE §3 "Sprite decode / palette") → V1a–V1c.
