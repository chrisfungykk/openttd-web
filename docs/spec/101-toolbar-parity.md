# Spec 101 — Main toolbar parity (icon strip)

Upstream pin: OpenTTD 15.3 `14ec60f2` (PROVENANCE.md).
Sources: `src/widgets/toolbar_widget.h`, `src/toolbar_gui.cpp`.

## 0. Why this replaces the text menubar

`src/ui/menubar.ts` shipped four text dropdown heads — Build, Windows, View,
Game — with 60-odd items across them. Functionally it reached everything;
structurally it is a different window. Upstream's main toolbar is a **flat strip
of 30 icon buttons**, most of which open a dropdown, and the button *positions*
are part of how the game is read: pause is always leftmost, the four vehicle-list
buttons are always adjacent, the build tools are always the same six slots near
the right. A player who knows OpenTTD knows where to click without reading.

The decision at the v1.0.0 review was icon-toolbar parity. This spec is the
button order, the per-button dropdown contents and the dispatch mapping.

## 1. Button order — `WID_TN_*`

`toolbar_widget.h:14`, and the full-width arrangement `arrange_all[]` at
`toolbar_gui.cpp:1772-1803`. The arrangement is *computed*, not a static nested
array: `NWidgetMainToolbarContainer::GetButtonArrangement` picks one of
`arrange14`…`arrange20`/`arrange_all` by available width
(`toolbar_gui.cpp:1513-1820`), and the narrow arrangements split the strip into
two pages toggled by `WID_TN_SWITCH_BAR`.

Order (30 buttons, one row, no separators upstream):

| # | widget | group |
|---|---|---|
| 0 | `WID_TN_PAUSE` | game control |
| 1 | `WID_TN_FAST_FORWARD` | game control |
| 2 | `WID_TN_SETTINGS` | game control |
| 3 | `WID_TN_SAVE` | game control |
| 4 | `WID_TN_SMALL_MAP` | info |
| 5 | `WID_TN_TOWNS` | info |
| 6 | `WID_TN_SUBSIDIES` | info |
| 7 | `WID_TN_STATIONS` | info |
| 8 | `WID_TN_FINANCES` | info |
| 9 | `WID_TN_COMPANIES` | info |
| 10 | `WID_TN_STORY` | info |
| 11 | `WID_TN_GOAL` | info |
| 12 | `WID_TN_GRAPHS` | info |
| 13 | `WID_TN_LEAGUE` | info |
| 14 | `WID_TN_INDUSTRIES` | info |
| 15 | `WID_TN_TRAINS` (= `WID_TN_VEHICLE_START`) | vehicles |
| 16 | `WID_TN_ROADVEHS` | vehicles |
| 17 | `WID_TN_SHIPS` | vehicles |
| 18 | `WID_TN_AIRCRAFT` | vehicles |
| 19 | `WID_TN_ZOOM_IN` | view |
| 20 | `WID_TN_ZOOM_OUT` | view |
| 21 | `WID_TN_RAILS` (= `WID_TN_BUILDING_TOOLS_START`) | build |
| 22 | `WID_TN_ROADS` | build |
| 23 | `WID_TN_TRAMS` | build |
| 24 | `WID_TN_WATER` | build |
| 25 | `WID_TN_AIR` | build |
| 26 | `WID_TN_LANDSCAPE` | build |
| 27 | `WID_TN_MUSIC_SOUND` | meta |
| 28 | `WID_TN_MESSAGES` | meta |
| 29 | `WID_TN_HELP` | meta |

`WID_TN_SWITCH_BAR` is the overflow toggle and is not in `arrange_all`.

**Our deviation, recorded:** we render the same 30 in the same order, but insert
**visual group gaps** at the five group boundaries above. Upstream has no gaps
because its buttons are a fixed 22px sprite grid where adjacency reads clearly;
at our 30px hit targets on a wide browser window the flat strip reads as an
undifferentiated wall. The gaps are CSS margin only — no button moves relative to
its neighbours, so the positional memory the parity exists to serve is intact.

`_toolbar_button_procs[]` (`toolbar_gui.cpp:1944`) is indexed by widget id, i.e.
the click handler order mirrors the enum exactly.

## 2. Dropdown contents

Per `toolbar_gui.cpp`. "—" = the button acts directly, no dropdown.

| button | upstream | entries |
|---|---|---|
| PAUSE | `1904` | — (toggles) |
| FAST_FORWARD | `1912` | — (toggles) |
| SETTINGS | `267-300` `ToolbarOptionsClick` | game options · AI settings\* · GS settings\* · NewGRF settings · sandbox\* · transparency · ─ · town names · station names · station-name filters (train/lorry/bus/ship/plane/ghost) · waypoints · signs · competitor signs · full animation · full detail · transparent buildings · transparent signs |
| SAVE | `371-376` `ToolbarSaveClick` | save game · load game · quit game · ─ · exit |
| SMALL_MAP | `431-440` `ToolbarMapClick` | map of world · extra viewport · linkgraph legend · sign list |
| TOWNS | `481-491` `ToolbarTownClick` | town directory · found town† · place house† |
| SUBSIDIES | `515-519` | subsidies |
| STATIONS | `534-538` → `PopupMainCompanyToolbMenu` `162-192` | per-company station lists |
| FINANCES | `554-558` → same | per-company finances |
| COMPANIES | `574-578` → same, `167-176` | client list · spectate · per-company |
| STORY | `610-614` → `177-179` | spectator · per-company |
| GOAL | `630-634` → `181-183` | spectator · per-company |
| GRAPHS | `679-694` `ToolbarGraphsClick` | operating profit · income · delivered cargo · performance history · company value · cargo payment rates |
| LEAGUE | `696-705` → `AddDropDownLeagueTableOptions` `664-677` | league table · detailed performance rating · highscore\* |
| INDUSTRIES | `738-747` `ToolbarIndustryClick` | industry directory · industry chain · fund new industry\* |
| TRAINS/ROADVEHS/SHIPS/AIRCRAFT | `767-854` → `PopupMainCompanyToolbMenu` | per-company vehicle list of that type |
| ZOOM_IN / ZOOM_OUT | `858-874` | — (direct viewport zoom) |
| RAILS | `878-895` | `GetRailTypeDropDownList()` — railtypes, not strings |
| ROADS | `899-916` | `GetRoadTypeDropDownList(RTTB_ROAD)` |
| TRAMS | `920-937` | `GetRoadTypeDropDownList(RTTB_TRAM)` |
| WATER | `941-958` | waterways construction (single icon item) |
| AIR | `962-979` | airport construction (single icon item) |
| LANDSCAPE | `983-1007` `ToolbarForestClick` | landscaping · plant trees · place sign |
| MUSIC_SOUND | `1011-1015` | sound/music window |
| MESSAGES | `1030-1034` | last message · message history · delete all messages |
| HELP | `1065-1079` `ToolbarHelpClick` | land block info · help · ─ · toggle console · AI debug · screenshot · framerate · about · (+4 developer-tools entries) |

\* conditional on settings/network state. † gated on `_settings_game` flags.

**Our per-company menus collapse to one entry.** `PopupMainCompanyToolbMenu`
builds a row per company because upstream lets you open *any* company's station
list, finances, story, goals and vehicle lists. We have a single local company in
single-player and the multiplayer company model is R6; until then those five
buttons open the local company's window directly rather than a one-row dropdown,
which is what the row would have done anyway. Recorded here so the difference is
a decision and not a discovery.

## 3. Dispatch

Every button and every menu entry resolves to an id in the existing
`CommandActions` map (`src/app/main.ts`), the same map that already feeds the
hotkey registry and the command palette. Nothing gains a second dispatch path:

- The toolbar constructor throws on a missing hook, exactly as `menubar.ts:55`
  did. A button that names an action nothing implements fails at boot, in dev,
  rather than silently doing nothing on click — the failure mode Q10 found on
  `CmdRenameVehicle`.
- `openOnce` dedupe is unchanged, so clicking a button twice focuses the window
  rather than stacking a second copy.
- Hotkeys are untouched. `commands_table.ts` already binds F1–F12 to the same
  ids upstream binds them to (`toolbar_gui.cpp:2118-2157`), so the icon strip and
  the function keys agree by construction.

New action ids this spec adds, all thin wrappers over what exists:

| id | behaviour |
|---|---|
| `win.trains` / `win.roadvehs` / `win.ships` / `win.aircraft` | the fleet list pre-filtered to one `VehicleType` |
| `build.tram` | the road toolbar, tram mode pre-selected |
| `win.story` | existing story book |
| `win.goal` | existing goals window |
| `win.league` | existing league window (already present) |
| `win.industrydir` | industry directory |
| `game.load` | the slots browser (`game.slots`) |
| `news.last` / `news.history` / `news.deleteAll` | message menu |
| `help.landinfo` / `help.console` / `help.about` / `help.framerate` | help menu |
| `view.zoomIn` / `view.zoomOut` | already present |

## 4. Per-type vehicle lists

Upstream has four windows (`WC_TRAINS_LIST`, `WC_ROADVEH_LIST`, `WC_SHIPS_LIST`,
`WC_AIRCRAFT_LIST`), all instances of one `VehicleListWindow`
(`vehicle_gui.cpp`) parameterised by `VehicleType`. Ours is one
`window_list.ts` fed by `game_windows.ts`'s `__openFleet` snapshot, which already
walks all four managers and tags each row with `kind`.

The four buttons therefore pass a **type filter** into the same opener, and the
window's `openOnce` key includes the type so the four can be open at once — which
is what four upstream windows means. A fifth id (`win.fleet`, no filter) keeps
the cross-type list that has existed since UI2; upstream has no equivalent and it
stays because the palette and the hotkey table already reference it.

## 5. Folded-in gaps

Four rows the review listed separately are cheapest to close here, because each
is a button on a toolbar this phase is already rewriting:

1. **Autorail** — `toolbar_rail.ts:57` binds the "Auto" button to
   `setTool('rail', {track:0})`, i.e. it silently builds a straight X-axis track.
   Upstream's autorail (`rail_gui.cpp` `BuildRailToolbar` → `HT_RAIL`) picks the
   track piece from the drag's dominant axis per tile. Our `lineAuto` place
   method (`src/app/tools/place.ts:48`) already computes that axis, and
   `build_rail_line` (`commands/drag.ts:56`) already derives `Track.X`/`Track.Y`
   from it for multi-tile drags. So autorail is a *tool option*, not a new
   command: `rail` with `auto: 1` means "ignore the toolbar's track piece even
   for a single tile, take the axis". One-tile drags fall back to X, as upstream
   does when the drag has no direction yet.
2. **Road convert** — `convert_road` is registered
   (`sim/commands/objects.ts:101`) and has no button anywhere. It gets one on the
   road toolbar next to the existing rail-convert row.
3. **Water aqueduct + river** — `build_aqueduct` (`commands/water.ts:26`) and
   `build_river` (`commands/editor.ts:93`) are both registered;
   `toolbar_water.ts` offers canal/lock/dock/buoy/depot and neither of these.
   River placement is editor-only upstream, so it is gated on editor mode.
4. **`build.editor` keycode** — the action exists and `commands_table.ts` gives
   it no default binding, so it is palette-only. It gets `Ctrl+E`.

The road **waypoint** button is *not* folded in: it needs
`CmdBuildRoadWaypoint`, which does not exist yet. That is R5, and the button
lands with the command.

## 6. Layout / responsive

`gestures.ts`'s three-mode breakpoint stays. The strip's own behaviour:

- **wide** — all 30 buttons, group gaps, labels off (icons only, as upstream).
- **tablet** — group gaps collapse to 0; icons unchanged.
- **narrow** — the strip scrolls horizontally rather than paging. Upstream's
  `WID_TN_SWITCH_BAR` two-page split exists because a fixed-size SDL window
  cannot scroll; a browser can, and a scroll keeps every button one gesture away
  instead of two. Recorded as a deliberate deviation.

## 7. Verification

- `test/ui/toolbar_parity.test.ts` — pure model tests: the 30-button order
  matches the table in §1 by id; every button and menu entry names an action id;
  group boundaries fall where §1 says; no duplicate ids.
- The constructor's fail-loud check is exercised by a test that omits a hook and
  expects a throw.
- On-device (`/browse`): the strip renders, every dropdown opens, and each of the
  four vehicle buttons opens a list filtered to its type.
- No sim change, no determinism impact, no save bump.
