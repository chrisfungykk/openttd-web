# 106 — Gameplay windows (R7)

Upstream pinned at OpenTTD 15.3, commit `14ec60f2` (see PROVENANCE.md).

RUN R's gap audit leaves sixteen windows open. Three of them are whole windows
that do not exist here at all (`WC_WAYPOINT_VIEW`, `WC_TOWN_CARGO_GRAPH`,
`WC_INDUSTRY_PRODUCTION`); the rest of R7's list is *panes and controls missing
from windows we already have*, which the audit reports as feature rows rather
than window rows because a window-shaped check cannot see them.

This spec covers both kinds. Section 1 and 2 are sim-side: the two graphs need
history the simulation was not keeping, and history is not a UI concern. The
rest is presentation over readers and commands that already exist.

---

## 1. Town cargo supply history — `Town::supplied`

**Upstream:** `town.h:109`, `town.h:119-135`, `town_cmd.cpp:537-549`,
`town_cmd.cpp:4135`, `graph_gui.cpp:1887`, `graph_gui.cpp:1926-1940`,
`misc/history_type.hpp:43`.

Upstream keeps, per town and per cargo, a `HistoryData` of

```cpp
supplied.history[THIS_MONTH].production  += amount;
supplied.history[THIS_MONTH].transported += MoveGoodsToStation(...);
```

— `town_cmd.cpp:547-549`. **Two numbers, incremented at the same call site.**
`production` is what the houses generated; `transported` is what a station
actually accepted. `MoveGoodsToStation` returns what it moved, so when no
station is in range the second stays zero while the first still rises.

That gap is the entire content of the window: `TownCargoGraphWindow`
(`graph_gui.cpp:1926-1940`) emits *two* `DataSet`s per cargo, one per
`range_bit`, sharing a colour and an exclude bit. A single "supplied" total
would draw one line and answer nothing.

### Port

`src/sim/town.ts`:

```ts
export interface TownSupply { production: number; transported: number }
```

on `Town`:

- `suppliedThisMonth: Map<string, TownSupply>` — the open month.
- `suppliedHistory: Map<string, TownSupply>[]` — newest first; `[0]` is last
  month, bounded at `TOWN_HISTORY_RECORDS = 25` (`HISTORY_RECORDS`,
  `misc/history_type.hpp:43` — this month plus 24 back).

Credited in `deliverToStation`, which is this port's `MoveGoodsToStation` call
site: `production` always, `transported` only when a station was found. Rolled
at the month boundary in `monthlyUpdate` (`RotateHistory`, `town_cmd.cpp:4135`).

The rollover **moves** the map rather than copying it — the next month allocates
fresh `TownSupply` rows, so nothing can reach back and mutate a closed month.

**Unconditional**, not gated on `newTownsEnabled`. This is observational history
for a graph, not the T2 service-growth input (`cargoServedThisMonth`, which
keeps its flag). A flag that changes what a graph *shows* is a different thing
from a flag that changes how a town *grows*.

## 2. Industry production history

**Upstream:** `industry.h` `produced[].history`, `industry_cmd.cpp`
`ProduceIndustryGoods`, `graph_gui.cpp` `IndustryProductionGraphWindow`,
same `HISTORY_RECORDS` bound.

`src/sim/industry.ts` had no history at all. `waiting[]` is a *level*: it rises
on production and falls on collection, so its value at any instant is neither
figure the graph wants.

On `Industry`:

- `producedThisMonth: number[]` / `transportedThisMonth: number[]`, parallel to
  `produces`.
- `history: { produced, transported }[][]`, newest first, bounded at
  `Industry.HISTORY_RECORDS = 25`.
- `closeMonth()` pushes and resets.

Accumulation: the production tick adds `waiting[i] - before` (the *delta*, since
`waiting` is a level); station collection adds the collected amount to
`transportedThisMonth[i]`.

`closeMonth()` runs for **every** industry at the top of `monthlyUpdate`, not
only for those that produced. An industry that produced nothing this month still
has a graph, and skipping it would leave a stale month at `history[0]` — the
window would show last month's figures labelled as this month's.

## 3. The two graph windows

Both go over the existing `openGraph(mgr, title, provider, format?)`
(`src/ui/pix/window_graph.ts`), which already carries the legend-click
hide/show and the months/quarters/years scale cycler.

- `WC_TOWN_CARGO_GRAPH` — two series per cargo the town has ever supplied
  (`graph_gui.cpp:1887` builds the cargo set from `t->supplied`, so a cargo with
  no history contributes no series at all). Produced solid, transported paired.
- `WC_INDUSTRY_PRODUCTION` — the same shape per produced cargo.

Series values run **oldest-first** (the chart's x-axis is time), so the
newest-first history is reversed on read.

## 4. Depot window: drag-reorder and sell-chain

**Upstream:** `depot_gui.cpp:571` (`DepotClick`, `MODE_DRAG_VEHICLE` →
`SetObjectToPlaceWnd(… HT_DRAG …)` at :592), `depot_gui.cpp:1019`
(`OnMouseDrag`), `depot_gui.cpp:1070` (`OnDragDrop` → `TrainDepotMoveVehicle`),
`depot_gui.cpp:1099-1110` (sell dispatch), `depot_gui.cpp:72,783`
(`WID_D_SELL_CHAIN`).

Two behaviours:

- **Drag-reorder.** Press a row, drop it on another; `OnDragDrop` on
  `WID_D_MATRIX` calls `TrainDepotMoveVehicle` to move the dragged vehicle to
  the drop target's position in the consist.
- **Sell chain.** `depot_gui.cpp:1109`:
  ```cpp
  bool sell_cmd = (v->type == VEH_TRAIN && (widget == WID_D_SELL_CHAIN || _ctrl_pressed));
  ```
  One boolean argument to `CMD_SELL_VEHICLE` decides whether the wagon goes
  alone or takes everything behind it. **Trains only** — the flag is guarded on
  `VEH_TRAIN`, because no other vehicle type has a chain to sell. Ctrl-clicking
  the plain sell button does the same thing as the dedicated button.

## 5. Error window: locate the failing tile

**Upstream:** `error_gui.cpp:82-91` (`ErrorMessageData` ctor), `error_gui.cpp:138-161`
(`OnInitialPosition`), `error_gui.cpp:239`, `viewport.cpp:2601`
(`SetRedErrorSquare`).

**Divergence, stated plainly.** RUN R's plan asks for "error dialog
click-to-locate". Upstream has no such click: `ErrmsgWindow` defines no
`OnClick` at all. What it does is store the failing tile's world position in
`ErrorMessageData::position` — used to *place the window* near the fault
(`OnInitialPosition`) — and separately paint a red square on that tile via
`SetRedErrorSquare`, cleared when the window closes (`error_gui.cpp:239`).

So the mechanism upstream relies on is "the error is already on screen, and
marked". Ours is a 3D viewport that may not be looking anywhere near the fault,
which is why the plan asks for the click. We implement **both halves**: the
window carries the tile, and clicking it scrolls the viewport there.

Port: `openErrorWindow` takes an optional `tile` and an `onLocate` callback. An
error that carries no tile keeps today's behaviour exactly, so every existing
call site is unaffected — and there are a dozen of them.

## 6. Station view: per-type buttons and accepts/ratings

**Upstream:** `station_gui.cpp:839` (`WID_SV_ACCEPTS_RATINGS`),
`station_gui.cpp:845` (`WID_SV_CATCHMENT`), `station_gui.cpp:1962-1966`
(catchment click → `SetViewportCatchmentStation`), `station_gui.cpp:1979-1993`
(accepts/ratings flip), `station_gui.cpp:1354,1437` (catchment cleared on close).

The catchment toggle already exists here (`ctx.highlightStation`). Missing:

- The four per-type buttons (`WID_SV_TRAINS`/`ROADVEHS`/`SHIPS`/`PLANES`) that
  open a vehicle list filtered to that type at this station.
- `WID_SV_ACCEPTS_RATINGS` — one panel showing *either* what the station accepts
  *or* its per-cargo ratings, not both. Upstream flips the panel and the button
  caption together.

Note `station_gui.cpp:1354`: the catchment highlight is cleared when the window
closes. A highlight outliving its window is a highlight nothing can turn off.

## 7. Station placement: drag-sizing and coverage preview

**Upstream:** `rail_gui.cpp:723-729` (`OnPlaceDrag` → `VpSelectTilesWithMethod`),
`rail_gui.cpp:937-943` (`HandleStationPlacement`), `rail_gui.cpp:1148`
(coverage size), `rail_gui.cpp:1169-1170` (`DrawStationCoverageAreaText`).

Drag-sizing, `rail_gui.cpp:940-943`:

```cpp
uint numtracks  = ta.w;
uint platlength = ta.h;
if (_settings_client.gui.station_dragdrop) { ... }
if (axis == AXIS_X) Swap(numtracks, platlength);
```

The dragged rectangle's width and height *are* the track count and platform
length — and they **swap on axis**, because a north-south station's "length"
runs along the other map axis. Getting that backwards builds a 1×7 station where
the player dragged 7×1.

Coverage preview, `rail_gui.cpp:1148`:

```cpp
SetTileSelectBigSize(-rad, -rad, 2 * rad, 2 * rad);
```

— the selection is grown by the catchment radius in every direction, gated on
the `station_show_coverage` setting, so the player sees what the station *would*
serve before committing. `DrawStationCoverageAreaText` names the cargoes.

## 8. Vehicle list: manage dropdown

**Upstream:** `vehicle_gui.cpp:526-551` (`BuildActionDropdownList`),
`vehicle_gui.cpp:2162-2163` (open), `vehicle_gui.cpp:2189-2207`
(`OnDropdownSelect`).

The action enum: `ADI_REPLACE`, `ADI_ADD_SHARED`, `ADI_REMOVE_ALL`,
`ADI_CREATE_GROUP`, `ADI_SERVICE`, `ADI_DEPOT`. `ADI_SERVICE` and `ADI_DEPOT`
both issue `CMD_SEND_VEHICLE_TO_DEPOT` (differing in the service-only flag);
`ADI_CREATE_GROUP` issues `CMD_ADD_VEHICLE_GROUP`; `ADI_REPLACE` opens a window
rather than issuing anything.

The scope is what the list currently shows, not the whole fleet. That is the
point of the control: the filter is the selection.

## 9. Orders: shared-vehicle list

**Upstream:** `order_gui.cpp:1610,1685` (`WID_O_SHARED_ORDER_LIST` widget),
`order_gui.cpp:1316` (click), `vehicle_gui.cpp:2305`:

```cpp
ShowVehicleListWindowLocal(…, VL_SHARED_ORDERS, …, v->FirstShared()->index);
```

Keyed on `FirstShared()`, not on the clicked vehicle: a shared order list has
one canonical owner, so every vehicle in the group opens the *same* window
rather than one window each. `VL_SHARED_ORDERS` is special-cased through the
list window (`vehicle_gui.cpp:1915,1923,2018,2094,2236` — no cargo filter).

## 10. Town authority: zone highlight

**Upstream:** `town_gui.cpp:141` (`WID_TA_ZONE_BUTTON`), `town_gui.cpp:281-291`
(`OnClick`), `town.h:153` (`bool show_zone`), `viewport.cpp:1094,1110`.

`show_zone` is a **NOSAVE runtime flag** on the town — a view state, not game
state, so it does not belong in a save and does not affect the simulation. The
button flips it and the viewport's tile loop reads it.

Distinct from `WID_TV_CATCHMENT` on the town *view* window
(`town_gui.cpp:372,495`), which is the station-catchment-style highlight. Two
different overlays on two different windows.

## 11. Waypoint view window

**Upstream:** `waypoint_gui.cpp:201-215` (widgets), `waypoint_gui.cpp:133-155`
(`OnClick`), `waypoint_gui.cpp:221-226` (`WC_WAYPOINT_VIEW` desc).

Widgets: `WID_W_CAPTION`, `WID_W_RENAME`, `WID_W_CENTER_VIEW`, `WID_W_VIEWPORT`,
`WID_W_CATCHMENT`, `WID_W_SHOW_VEHICLES`.

Waypoints exist in the sim (rail, buoy, and — new in R5 — road) and are
orderable, but nothing opens a window on one. The upstream window is shared
between buoys and rail waypoints; there is no "convert" action in it.
