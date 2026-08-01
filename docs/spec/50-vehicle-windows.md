# 50 — Vehicle windows (U4)

Upstream pin: OpenTTD 15.3 (`14ec60f2`). Sources:
`src/build_vehicle_gui.cpp:104-108` (the persisted sort/filter state),
`:112-440` (the eleven engine sorters), `:441-540` (`_engine_sort_functions` +
`_engine_sort_listing` per vehicle type), `:623-700` (`DrawRailEnginePurchaseInfo`),
`:679-720` (`DrawRoadVehPurchaseInfo`), `:878-940` (`DrawVehiclePurchaseInfo`),
`:1420-1600` (list generation + `show_hidden_engines`),
`src/vehicle_gui.cpp` (`VehicleViewWindow`, `WID_VV_*`),
`src/widgets/vehicle_widget.h:14-33` (`WID_VV_*`),
`src/order_gui.cpp` (shared-order list, `WID_O_*`).

This phase flips the GAP_SCREENS `WC_BUILD_VEHICLE` "✗" rows (spec panel, sort,
cargo filter, show/hide, rename) and adds `WC_VEHICLE_VIEW` (row 12 of the
backlog table).

---

## 1. Engine sorting (`build_vehicle_gui.cpp:112-440`)

Upstream has eleven sorters; which of them a vehicle type offers is
`_engine_sort_listing` (`:491-540`):

| # | criterion | trains | road | ships | aircraft |
|---|---|---|---|---|---|
| 0 | Engine ID (`list_position`) | ✓ | ✓ | ✓ | ✓ |
| 1 | Cost | ✓ | ✓ | ✓ | ✓ |
| 2 | Max speed | ✓ | ✓ | ✓ | ✓ |
| 3 | Power | ✓ | ✓ | — | — |
| 4 | Tractive effort | ✓ | ✓ | — | — |
| 5 | Intro date | ✓ | ✓ | ✓ | ✓ |
| 6 | Name | ✓ | ✓ | ✓ | ✓ |
| 7 | Running cost | ✓ | ✓ | ✓ | ✓ |
| 8 | Power / running cost | ✓ | ✓ | — | — |
| 9 | Reliability | ✓ | ✓ | ✓ | ✓ |
| 10 | Cargo capacity | ✓ | ✓ | ✓ | ✓ |

**Every** sorter falls back to `EngineNumberSorter` on a tie (`:136`, `:178`,
`:196` …) — that is what makes the order total, and it is the property the
oracle pins. `_engine_sort_direction` (`:104`) flips the comparison rather than
reversing the list, which matters exactly because of the tie-break: descending is
*not* the reverse of ascending for tied entries.

`EnginePowerVsRunningCostSorter` (`:278-310`) is the one with real structure:

- both running costs zero → compare powers, tie-break on id;
- only `a`'s is zero → `a` wins regardless of direction (`return !dir`);
- only `b`'s is zero → `b` wins (`return dir`);
- otherwise compare `power / running_cost`, with `v_a == v_b == 0` falling back
  to the *reversed* running-cost sorter (`:307` — upstream keeps the old wagon
  ordering this way), and any other tie to the id.

**Rail lists sort in two blocks.** `GenerateBuildTrainList` (`:1437-1446`) runs
`TrainEnginesThenWagonsSorter` (`:340-349`) first, then two
`EngList_SortPartial` calls — one over the engines, one over the wagons. So a
wagon never sorts above an engine no matter the criterion, and crucially the
split is direction-*independent*: upstream sets `_engine_sort_direction = false`
for that first pass (`:1438`), so a descending list still has its wagons last.

Our engine specs already carry every field these need (`data/rail_engines.ts`
`costFactor` / `maxSpeed` / `power` / `weight` / `runningCostFactor` /
`capacity` / `introDate`, plus `engineBuyCost` / `engineRunningCost`). Tractive
effort has no field: upstream derives it from weight and a per-railtype
coefficient (`GetDisplayMaxTractiveEffort` = `weight * 10 * te_coefficient / 256`
with the default coefficient 0.3·256), so `tractiveEffort` is computed from
`weight` and documented as the default-coefficient case (§6).

## 2. Cargo filter + hidden engines

`CargoFilterCriteria` (`cargotype.h`): `CF_ANY` shows everything, `CF_NONE` shows
engines that carry nothing, and a cargo id shows engines that can carry it. The
list generator also skips `IsVariantHidden` engines unless `show_hidden_engines`
(`:1460`), and the state for both persists per vehicle type (`:105-108`).

We have no NewGRF variants, so "hidden" is a *player* flag (upstream's
`WID_BV_SHOW_HIDE` toggles exactly that for the selected engine) held in
`localStorage['ottd.hiddenEngines']` — presentation-only, never in the sim hash.

## 3. Purchase-info panel (`:623-940`)

`DrawVehiclePurchaseInfo` dispatches by type; the shared skeleton for a rail
engine (`:623-677`) is, in order:

```
Cost: <cost>   Weight: <weight>t
Railtype: <name>
Speed: <max speed>   Power: <power>hp
Max. tractive effort: <te>          (skipped for maglev / original accel model)
Running cost: <cost>/yr             (skipped when running_cost_class is invalid)
Capacity: <capacity> <cargo>
Design: <intro year>   Life: <life> years
Reliability: <max reliability>%
```

Road vehicles drop the railtype row (`:679-700`); ships and aircraft drop power
and tractive effort too. `purchaseInfoLines` produces exactly these rows from a
spec, omitting the same ones upstream omits.

## 4. Vehicle view window (`WID_VV_*`)

`vehicle_widget.h:14-33`: a viewport plus the action row — `START_STOP`,
`CENTER_MAIN_VIEW` (our "Locate"), `GOTO_DEPOT`, `REFIT`, `SHOW_ORDERS`,
`SHOW_DETAILS`, `CLONE`, and the per-type extras `TURN_AROUND` (road) /
`FORCE_PROCEED` (train).

We have no render-to-texture viewport, so the "viewport" is a **follow-cam**:
selecting a vehicle pins the main camera to it each frame until dismissed. That
is the same information the upstream widget conveys, through the camera we
already have. Every action maps to a command that already exists (P-run vehicle
management): `start_stop_vehicle`, `send_to_depot`, `clone_vehicle`,
`reverse_train`, `turn_roadvehicle`.

Which buttons a type gets (`vehicle_gui.cpp`): trains additionally show
`FORCE_PROCEED` and reverse; road vehicles show turn-around; ships and aircraft
show neither.

## 5. Shared-order list

`order_gui.cpp`'s shared-order button opens the vehicle list filtered to vehicles
sharing an order list. Our `VehicleGroupBy.SharedOrders` (ported pU in
`vehicle_list_sort.ts`) already groups by that key, so U4 adds the *entry point*
(a button on the orders window) rather than a new grouping.

## 6. Deferred, documented

- **Engine preview / exclusive offers.** `WC_ENGINE_PREVIEW` is the "a
  manufacturer offers you exclusive use" news flow; it needs the engine-preview
  state machine in `engine.cpp` (`EnginePreviewCompany`, the 20-day offer), which
  our engine model does not have.
- **Real tractive-effort coefficients.** Upstream reads
  `RailTypeInfo::acceleration_type` per railtype and NewGRF-overridable
  `te_coefficient` per engine. Our specs carry neither, so §1's derivation uses
  the default 0.3 coefficient for every engine and the sorter is exact only
  relative to that.
- **`WID_BV_CONFIGURE_BADGES` / `BADGE_FILTER`.** Badges are a NewGRF feature
  (P1/P2).
- **Refit-in-order.** `CmdOrderRefit` needs the order payload to carry a cargo,
  which our order model does not yet have; the standalone refit pane (pW) covers
  depot refits.
- **Vehicle rename** is wired through the existing `rename_vehicle` command, but
  needs a text-entry widget the pix engine still lacks (spec 49 §8 flagged the
  same gap for the town-name box) — the button is present and disabled.
