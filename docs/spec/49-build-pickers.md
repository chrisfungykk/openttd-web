# 49 — Build pickers (U3)

Upstream pin: OpenTTD 15.3 (`14ec60f2`). Sources:
`src/rail_gui.cpp:196-230` (station size), `:355-395` (station placement +
coverage), `:415-440` (drag-signal density), `:1490-1660` (`BuildSignalWindow`),
`src/signal_type.h:22-33` (`SignalType`, `SignalVariant`),
`src/bridge_gui.cpp:88-175,262-300` (bridge list + sorters),
`src/tree_gui.cpp:60-260` (`BuildTreesWindow`), `src/tree_cmd.cpp:422-455`
(`PlaceTreeGroupAroundTile`), `src/table/tree_land.h:13-14` (per-climate tree
range), `src/industry_gui.cpp:520-600` (fund-industry panel),
`src/industry_cmd.cpp:3203-3208` (`GetConstructionCost`),
`src/town_gui.cpp:1090-1290` (`FoundTownWindow`),
`src/town_cmd.cpp:2089-2101` (initial size), `:2205-2260` (`CmdFoundTown`
restrictions + price table), `src/station.cpp:366-381` (`GetCatchmentRect`,
already ported in pU as `src/ui/catchment.ts`).

This phase flips the GAP_SCREENS rows under `WC_BUILD_STATION`,
`WC_BUILD_SIGNAL`, `WC_BUILD_BRIDGE`, `WC_BUILD_DEPOT`, `WC_BUILD_TREES`,
`WC_BUILD_INDUSTRY` and `WC_FOUND_TOWN` from ✗/~ to ✓.

---

## 1. Rail station picker (`WID_BRAS_*`)

Upstream keeps the selection in client settings, not the window
(`rail_gui.cpp:209-216`): `station_numtracks` (platforms, 1-7),
`station_platlength` (1-7), `station_dragdrop`, `station_show_coverage`. The
placement path reads them at click time (`:196-230`), so the picker is pure
state plus a tool-opts projection.

```
platforms ∈ [1,7]   numtracks
length    ∈ [1,7]   platlength
axis      ∈ {0,1}   PLATFORM_DIR_X / _Y
dragdrop  bool      PLATFORM_DRAG_N_DROP — size comes from the drag rect
coverage  bool      HIGHLIGHT_OFF / _ON
```

`stationToolOpts` maps that state onto our existing `station` tool's opts
(`{axis, platforms, length}`), which the FSM already consumes — no new command.

**Drag-n-drop.** With `dragdrop` set upstream switches the placement method from
a point to a rect (`:365-375`) and derives `numtracks`/`platlength` from the
selected rect, swapped when the axis is Y (`:205-213`):

```
w = |x1 - x0| + 1 ; h = |y1 - y0| + 1
axis X : platforms = h, length = w
axis Y : platforms = w, length = h
```

Both are clamped to `[1,7]`. `dragSize` is that function, pure.

**Coverage.** `station_show_coverage` draws the catchment rect the station
*would* have. The rect maths are already ported (`catchmentRect`,
`src/ui/catchment.ts`, from `station.cpp:366-381`); U3 adds `plannedCatchment`,
which builds the tile list a not-yet-built station would occupy from
`(x, y, axis, platforms, length)` and runs it through the same function, so the
preview and the built overlay cannot drift.

## 2. Signal picker (`WID_BS_*`)

Twelve buttons: 6 signal types × 2 variants, laid out as one row per variant
(`rail_gui.cpp:1547-1553`). Type is `widget % SIGTYPE_END`, variant is
`SIG_SEMAPHORE` for the first row and `SIG_ELECTRIC` for the second — upstream
notes the variant order is *reversed* relative to the widgets
(`:1552`, `:1575-1576`).

`SignalType` (`signal_type.h:22-33`): `BLOCK 0, ENTRY 1, EXIT 2, COMBO 3, PBS 4,
PBS_ONEWAY 5`. `SignalVariant`: `ELECTRIC 0, SEMAPHORE 1`. Both already exist in
`src/sim/signals.ts`.

**Drag density** (`WID_BS_DRAG_SIGNALS_DENSITY_*`, `:1595-1607`): an integer in
`[1,20]`, decremented/incremented one at a time, with the buttons disabled at
each end (`:1627-1628`). It is the `spacing` our `build_signal_line` command
already takes (`commands/drag.ts:151`), so again no new command.

`CONVERT` toggles convert-mode; our signal tool has no convert action yet
(convert-rail is RUN S6), so the button is present and its state tracked, but
flagged as inert — §8.

## 3. Bridge list (`WID_BBS_*`)

`BuildBridgeWindow` lists every bridge type available for the span and builds on
click (`bridge_gui.cpp:262-300`). Three sorters (`:95-110`): index, price,
speed — plus an ascending/descending toggle (`DROPDOWN_ORDER`). The row string
is `material — speed — cost` (`:139-155`), with the speed omitted when the spec
has no meaningful limit.

Availability is our `BRIDGE_SPECS` (`src/sim/tunnelbridge.ts:36-49`) filtered by
`year ≤ current`, `minLength ≤ len ≤ maxLength`. Cost is the spec's `price`
through `calcBridgeLenCostFactor` — the same pipeline the build command uses,
so the listed price is the charged price.

`bridgeCandidates` is that filter + sort, pure.

## 4. Depot orientation (`WID_BRAD_*`)

Four buttons, `DiagDirection` order `NE 0, SE 1, SW 2, NW 3`. Our `rail_depot`
and `road_depot` tools already take `{dir}`; the picker is the missing UI. Ships
have no orientation upstream (`WC_BUILD_DEPOT` for docks is a single button), so
the water toolbar keeps its plain button.

## 5. Tree picker (`WID_BT_*`)

Per-climate tree range (`table/tree_land.h:13-14`):

| landscape | base | count |
|---|---|---|
| temperate | 0 | 12 |
| arctic | 12 | 8 |
| tropic | 20 | 12 |
| toyland | 32 | 9 |

`treeRange(landscape)` returns `{base, count}`; toyland's 9 types lay out 3×3,
everything else 4 across (`tree_gui.cpp:262-264`). `TREE_INVALID` (0xff) is the
"random type" button (`:177-179`).

**Planting modes** (`PlantingMode`, `:85-89`): `NORMAL`, `FOREST_SM`,
`FOREST_LG`. Normal mode drags a rect (`:216-218`); the forest modes place a
group per click. Upstream restricts the forest modes to the scenario editor
(`:193-201` assert `GM_EDITOR`) and we keep that restriction.

**Forest groups** (`PlaceTreeGroupAroundTile`, `tree_cmd.cpp:422-455`):
`FOREST_SM` is radius 5 / count 5, `FOREST_LG` radius 12 / count 12
(`tree_gui.cpp:135-136`). Each of `count` attempts picks an offset from a
quasi-normal distribution built out of one random word:

```
dist = byte0 + byte1 + byte2 + byte3        // four bytes of one Random()
scu  = dist * radius / 512
ofs  = scu - radius                          // range [-radius, radius)
```

Two independent draws give `xofs`/`yofs`. Upstream uses `InteractiveRandom`
(explicitly *not* the game RNG — hence its `GM_EDITOR` assert); ours runs on the
editor's existing command path with the offsets computed by `forestOffsets`, a
pure function of a supplied random word, so the sim stays deterministic and the
distribution is oracle-testable.

## 6. Fund industry (`WID_DPI_*`)

A list of fundable industries, an info panel (cost + accepts + produces) and a
FUND button (`industry_gui.cpp:520-600`). Construction cost
(`industry_cmd.cpp:3203-3208`):

```
cost = (_price[PR_BUILD_INDUSTRY] * cost_multiplier) >> 8
```

`PR_BUILD_INDUSTRY` base is `1000000` (`table/pricebase.h:59`), so the price key
joins `PRICE_BASE` as `buildIndustry`. `PR_BUILD_INDUSTRY_RAW` (`:69`, base
`8000000`) only applies when `raw_industry_construction == 1`, a setting we do
not have; §8.

The window itself is climate-filtered (`appearCreation[landscape] > 0`) — an
industry that cannot appear in this climate is not fundable. Funding routes
through the existing `place_industry` command, which becomes non-editor-only
(§7).

## 7. Found town (`WID_TF_*`)

Size `TSZ_SMALL 0, TSZ_MEDIUM 1, TSZ_LARGE 2, TSZ_RANDOM 3` (`town_type.h:22-27`),
a city flag, and layout `TL_ORIGINAL 0, TL_BETTER_ROADS 1, TL_2X2_GRID 2,
TL_3X3_GRID 3, TL_RANDOM 4` (`:82-88`).

**Initial size** (`town_cmd.cpp:2090-2093`):

```
x = size * 16 + 3                 // 3, 19, 35 for small/medium/large
x = (Random() & 0xF) + 8          // when TSZ_RANDOM → 8..23
if (city) x *= initial_city_size
```

then `num_houses += x` and `GrowTown` runs `x * 4` times (`:2095-2101`). Our
`foundTown` currently hard-codes 12 grow passes (`town.ts:438`); U3 parameterises
it with the upstream formula behind the existing opt-in flag, so a default
`place_town` keeps its present behaviour byte-for-byte.

**Player restrictions** (`:2205-2211`): outside the editor a player may not found
a `TSZ_LARGE` town and may not use a random location. Both are enforced in the
picker *and* in the command.

**Price** (`:2232-2240`): `_price[PR_BUILD_TOWN] * price_mult[city][size]` with

```
price_mult[0] = { 15, 25, 40, 25 }   // town
price_mult[1] = { 20, 35, 55, 35 }   // city
```

`PR_BUILD_TOWN` base is `1000000` (`table/pricebase.h:70`), joining `PRICE_BASE`
as `buildTown`.

## 8. Deferred, documented

- **NewGRF station/object classes.** Upstream's `PickerWindow` base
  (`WID_PW_CLASS_LIST` / `TYPE_MATRIX` / `MODE_ALL/USED/SAVED` / badge filters)
  exists to select among NewGRF-provided station, object, house and waypoint
  *types*. We have exactly one type of each, so the class/type matrix would list
  a single row. It lands with P2 (NewGRF sprites) rather than here.
- **`WID_BS_CONVERT`.** The signal-convert action needs a convert command
  (RUN S6, alongside convert-rail/road). The button is drawn and its state
  tracked; clicking it toggles a flag no tool reads yet.
- **`raw_industry_construction`.** `PR_BUILD_INDUSTRY_RAW` and the "prospect"
  funding mode both hang off a setting we do not model; fund cost always uses
  `PR_BUILD_INDUSTRY`.
- **Town name editbox / `LOAD_FROM_FILE` / `EXPAND_BUILDINGS|ROADS`.** The name
  box needs a text-entry widget the pix engine does not have (U5's settings tree
  is where an editbox first pays for itself); the expand buttons are editor
  tools over a `GrowTown` entry point we do not expose as a command.
- **`WC_BUILD_OBJECT` / `WC_BUILD_HOUSE`.** Generic objects are RUN S6 (the sim
  has no object tiles yet), and the house picker is an editor tool over the same
  missing surface.
