# 36 — Depot bulk actions · company infrastructure · refit pane

Upstream: `ref/openttd` @ 15.3 (`14ec60f2`). Covers the GAP_SCREENS v2 backlog
rows **6** (depot window sell/clone/bulk), **9** (company infrastructure window)
and **10** (vehicle refit pane) — all three unblocked by the pV command surface
(spec 35).

---

## 1. Depot window — `WID_D_*` (`widgets/depot_widget.h:14-33`)

Full widget list: `CAPTION, SELL, SHOW_SELL_CHAIN, SELL_CHAIN, SELL_ALL,
AUTOREPLACE, MATRIX, V_SCROLL, SHOW_H_SCROLL, H_SCROLL, BUILD, CLONE, LOCATION,
SHOW_RENAME, RENAME, VEHICLE_LIST, STOP_ALL, START_ALL`.

| widget | command | ours |
|---|---|---|
| `WID_D_SELL` | `CMD_SELL_VEHICLE` | `sell_train` (pre-existing) |
| `WID_D_SELL_ALL` | `CmdDepotSellAllVehicles` | `depot_sell_all` (pV) |
| `WID_D_START_ALL` / `STOP_ALL` | `CmdMassStartStopVehicle` (depot mode) | `vehicle_mass_start_stop{tile}` (pV) |
| `WID_D_CLONE` | `CmdCloneVehicle` | `vehicle_clone` (UI-I5) |
| `WID_D_RENAME` | `CmdRenameVehicle` | `vehicle_rename` (pV) |
| `WID_D_BUILD` | `CmdBuildVehicle` | `buy_vehicle` / `buy_rv` |
| `WID_D_LOCATION` | scroll to tile | camera centre |
| `WID_D_MATRIX` / `VEHICLE_LIST` | list of vehicles in the depot | list rows |
| `WID_D_AUTOREPLACE` | opens `WC_REPLACE_VEHICLE` | ✗ (backlog row 18, blocked on autoreplace sim) |
| `SELL_CHAIN` / `H_SCROLL` | wagon-chain sell / horizontal consist scroll | ✗ (needs per-wagon selection) |

Depot mode for the bulk commands is the upstream restriction at
`vehicle_cmd.cpp:683`: only vehicles whose whole chain is in **that** depot.

## 2. Company infrastructure window — `WID_CI_LIST` (`company_widget.h:123-127`)

`company_gui.cpp:1596-1682` builds a sectioned list; each row is
`(name, count, monthly maintenance cost)` and the window ends with the summed
total when `economy.infrastructure_maintenance` is on.

Sections in order, each emitted only when its total is non-zero:

1. **Rail** (`:1602-1618`) — one row per rail type with a non-zero count, then a
   **Signals** row.
2. **Road** (`:1620-1632`) — one row per (non-tram) road type.
3. **Tram** (`:1634-1646`) — one row per tram type.
4. **Water** (`:1648-1656`) — canals (docks count as stations).
5. **Stations** (`:1658-1674`) — station tiles, then airports.
6. **Total** (`:1676-1680`).

### Maintenance formulas

All are integer, all use `IntSqrt` (`core/math_func.cpp:42-62` — bitwise integer
square root **with arithmetic rounding to nearest**: `if (num > res) res++`).

| kind | formula | source |
|---|---|---|
| rail | `(price[INFRA_RAIL] * mult * num * (1 + IntSqrt(total_rail))) >> 11` | `rail.h:483-487` |
| signals | `(price[INFRA_RAIL] * 15 * num * (1 + IntSqrt(num))) >> 8` | `rail.h:494-497` |
| road/tram | `(price[INFRA_ROAD] * mult * num * (1 + IntSqrt(total_of_that_kind))) >> 12` | `road_func.h:125-129` |
| water | `(price[INFRA_WATER] * num * (1 + IntSqrt(num))) >> 6` | `water.h:53-56` |
| stations | `(price[INFRA_STATION] * num * (1 + IntSqrt(num))) >> 7` | `station_func.h:60-63` |
| airports | `Σ price[INFRA_AIRPORT] * spec.maintenance_cost, then >> 3` | `station.cpp:713-724` |

Note the rail/road scaling uses the **type total**, not the per-type count, so
mixing types raises the cost of each — while signals/water/stations scale on
their own count.

Price bases (`table/pricebase.h:77-81`, `PCAT_RUNNING`):

| price | base |
|---|---|
| `PR_INFRASTRUCTURE_RAIL` | 10 |
| `PR_INFRASTRUCTURE_ROAD` | 10 |
| `PR_INFRASTRUCTURE_WATER` | 8 |
| `PR_INFRASTRUCTURE_STATION` | 100 |
| `PR_INFRASTRUCTURE_AIRPORT` | 5000 |

Maintenance multipliers — rail `table/railtypes.h:85,187,285,383` = **8 / 12 / 16 / 24**
(same as the build-cost multipliers); road `table/roadtypes.h:71` = **16**, tram
`:152` = **24**.

## 3. Vehicle refit pane — `WID_VR_*` (`vehicle_widget.h:35-45`)

`CAPTION, VEHICLE_PANEL_DISPLAY, SHOW_HSCROLLBAR, HSCROLLBAR, SELECT_HEADER,
MATRIX, SCROLLBAR, INFO, REFIT`.

- `WID_VR_MATRIX` lists one row per refit option — the cargoes in the vehicle's
  refit mask (spec 35 §7).
- `WID_VR_INFO` (`vehicle_gui.cpp:1006-1013, 1111-1117`) shows the **capacity and
  cost** of the highlighted option, obtained by running the refit command with
  `DoCommandFlag::QueryCost` — i.e. a dry run: same computation, no mutation.
- `WID_VR_REFIT` posts the real `CMD_REFIT_VEHICLE`.

Our equivalent: the refit options come from `refitMask`, and the query-cost row
is computed by the same `refitCost`/`refitCostFactor` pipeline the command uses,
so the preview can never disagree with the applied result. The `REFIT` button
enqueues the pV `vehicle_refit` command.

Not ported: subtype selection (`RefitOption.subtype` — NewGRF-only; the original
roster has no subtypes) and the per-wagon `num_vehicles` selection from the
consist display (needs the horizontal wagon picker, `SHOW_HSCROLLBAR`).

## 4. Determinism

All three are windows over existing commands: the infrastructure counts and the
refit preview are **read-only** derivations, and every action routes through an
already-registered command. No new sim state, no hash change.
