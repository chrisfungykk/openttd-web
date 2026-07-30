# 35 — Vehicle-management commands

Upstream: `ref/openttd` @ 15.3 (`14ec60f2`). Covers the GAP_CODE v2 backlog row 2
("vehicle-management commands — the densest individually-shippable code cluster"):
rename, service interval, mass start/stop, depot sell-all, reverse train, turn
road vehicle, and refit.

All of these are *management* commands: they mutate per-vehicle fields that no
existing corpus run sets, so the pinned determinism snapshots stay byte-identical
until a command actually creates the state (command-created ⇒ opt-in by use), and
the newly hashed fields are guarded on "differs from default".

---

## 1. Vehicle names — `CmdRenameVehicle`

`src/vehicle_cmd.cpp:1078-1101`

```
Vehicle *v = Vehicle::GetIfValid(veh_id);
if (v == nullptr || !v->IsPrimaryVehicle()) return CMD_ERROR;
CheckOwnership(v->owner);
bool reset = text.empty();
if (!reset) {
  if (Utf8StringLength(text) >= MAX_LENGTH_VEHICLE_NAME_CHARS) return CMD_ERROR;
  if (!flags.Test(AutoReplace) && !IsUniqueVehicleName(text)) return STR_ERROR_NAME_MUST_BE_UNIQUE;
}
if (Execute) { reset ? v->name.clear() : v->name = text; }
```

Rules ported:
- empty text ⇒ **reset** to the default (engine) name.
- length ≥ `MAX_LENGTH_VEHICLE_NAME_CHARS` (32, `vehicle_type.h`) ⇒ reject.
- name must be **unique across all the company's vehicles** (`IsUniqueVehicleName`,
  `vehicle.cpp`) ⇒ reject duplicates.
- Free (`CommandCost()`, no expense).

Not ported: owner check (single company pre-multi-company), the AutoReplace flag
exemption (autoreplace does not name vehicles here).

## 2. Service interval — `CmdChangeServiceInt`

`src/vehicle_cmd.cpp:1116-1140`

```
is_percent = is_custom ? is_percent : company->settings.vehicle.servint_ispercent;
if (is_custom) {
  if (serv_int != GetServiceIntervalClamped(serv_int, is_percent)) return CMD_ERROR;
} else {
  serv_int = CompanyServiceInterval(company, v->type);
}
if (Execute) { v->SetServiceInterval(serv_int); v->SetServiceIntervalIsCustom(is_custom);
               v->SetServiceIntervalIsPercent(is_percent); }
```

`GetServiceIntervalClamped` — `src/order_cmd.cpp:1865-1875`:

| units    | min | max |
|---|---|---|
| percent  | `MIN_SERVINT_PERCENT` 5 | `MAX_SERVINT_PERCENT` 90 |
| days     | `MIN_SERVINT_DAYS` 30 | `MAX_SERVINT_DAYS` 800 |

(`src/order_func.h:29-45`. The wallclock/minutes branch — `MIN_SERVINT_MINUTES` 1 /
`MAX_SERVINT_MINUTES` 30 — is for wallclock-unit games; we run calendar/day units,
so the days branch is canonical here.)

`CompanyServiceInterval` — `src/company_cmd.cpp:1280-1290` → the per-company
default per vehicle type, defaults from `src/table/settings/company_settings.ini:93-150`
and `src/order_func.h:29-32`:

| type | default (days) |
|---|---|
| train    | `DEF_SERVINT_DAYS_TRAINS` 150 |
| road     | `DEF_SERVINT_DAYS_ROADVEH` 150 |
| aircraft | `DEF_SERVINT_DAYS_AIRCRAFT` 100 |
| ship     | `DEF_SERVINT_DAYS_SHIPS` 360 |

`DEF_SERVINT_PERCENT` = 50 (`order_func.h:43`), `servint_ispercent` default `false`
(`company_settings.ini:85-90`).

Note: `is_custom == false` ⇒ the passed `serv_int` is **ignored** and replaced by
the company default; the custom flag clears. Validation only applies on the custom
path — a non-custom call can never fail on range.

## 3. Mass start/stop — `CmdMassStartStopVehicle`

`src/vehicle_cmd.cpp:666-690`

```
for (const Vehicle *v : list) {
  if (v->vehstatus.Test(VehState::Stopped) != do_start) continue;   // already in target state
  if (!vehicle_list_window && !v->IsChainInDepot()) continue;       // depot mode: only in-depot
  Command<CMD_START_STOP_VEHICLE>::Do(flags, v->index, false);      // "just try, don't care"
}
```

Two source modes:
- **list-window mode** (`vehicle_list_window` set): every vehicle in the sorted list;
  tile ignored.
- **depot mode**: the tile must be a depot owned by the company; only vehicles
  whose whole chain is in that depot.

The `Stopped != do_start` guard means starting only touches stopped vehicles and
stopping only touches running ones — the operation is idempotent. Individual
failures are ignored (`return CommandCost()` regardless).

## 4. Depot sell-all — `CmdDepotSellAllVehicles`

`src/vehicle_cmd.cpp:700-730`

```
if (!IsDepotTile(tile) || !IsTileOwner(tile, _current_company)) return CMD_ERROR;
BuildDepotVehicleList(vehicle_type, tile, &list, &list);
for (const Vehicle *v : list) {
  ret = Command<CMD_SELL_VEHICLE>::Do(flags, v->index, true, false, INVALID_CLIENT_ID);
  if (ret.Succeeded()) { cost.AddCost(ret.GetCost()); had_success = true; }
  else last_error = ret;
}
```

Expense type `EXPENSES_NEW_VEHICLES`; the accumulated cost is the summed refund of
every vehicle in the depot. If nothing sold, the last error propagates.

## 5. Reverse train — `CmdReverseTrainDirection`

`src/train_cmd.cpp:2076-2140`

Whole-train branch (`reverse_single_veh == false`):
```
if (!v->IsPrimaryVehicle()) return CMD_ERROR;
if (v->vehstatus.Test(VehState::Crashed) || v->breakdown_ctr != 0) return CMD_ERROR;
if (Execute) {
  if (current_order.IsType(OT_LOADING)) { ...LeaveStation() unless last part is at the same station }
  v->force_proceed = TFP_NONE;
  if (accel model != AM_ORIGINAL && v->cur_speed != 0) v->flags.Flip(Reversing);   // slow down first
  else { v->cur_speed = 0; SetLastSpeed(); ReverseTrainDirection(v); }             // flip now
}
```

Single-unit branch (`reverse_single_veh`): flips one unit's `Flipped` flag; rejects
multiheaded/articulated units and requires the train be **stopped in a depot**
(`STR_ERROR_TRAINS_CAN_ONLY_BE_ALTERED_INSIDE_A_DEPOT`). Presentation-only for us
(we have no per-unit sprite direction) — recorded, not ported.

Our `TrainManager.reverse(train)` (P4) already implements the immediate
`ReverseTrainDirection` half (reverse the remaining path + `reverseTrackdir` each
piece + zero the speed). The command adds the upstream **guards** (crashed /
broken-down reject) and the realistic-accel **deferred** reverse (flag set, flip
applied when the train reaches speed 0).

## 6. Turn road vehicle — `CmdTurnRoadVeh`

`src/roadveh_cmd.cpp:362-392`

```
if (!v->IsPrimaryVehicle()) return CMD_ERROR;
if (v->vehstatus.Any({Stopped, Crashed}) || v->breakdown_ctr != 0 || v->overtaking != 0 ||
    v->state == RVSB_WORMHOLE || v->IsInDepot() || v->current_order.IsType(OT_LOADING)) return CMD_ERROR;
if (IsNormalRoadTile(v->tile) && GetDisallowedRoadDirections(v->tile) != DRD_NONE) return CMD_ERROR;
if (IsTileType(v->tile, MP_TUNNELBRIDGE) && DirToDiagDir(v->direction) == GetTunnelBridgeDirection(v->tile)) return CMD_ERROR;
if (Execute) v->reverse_ctr = 180;
```

`reverse_ctr = 180` is a **countdown**, not an instant flip: the RV turns at the
next opportunity within 180 ticks. Rejects: stopped, crashed, broken down,
overtaking, in a wormhole (tunnel/bridge middle), in a depot, loading, on a
one-way road tile, or entering a tunnel/bridge head in its own direction.

## 7. Refit — `CmdRefitVehicle`

`src/vehicle_cmd.cpp:493-560` + `RefitVehicle` `:362-470` + `GetRefitCost` `:305-340`.

Guards (`:493-525`):
- vehicle must be a company-buildable type; ships/aircraft refit only the front unit.
- refit is only legal **stopped in a depot** (or auto-refit while loading, or a free
  wagon chain) — `STR_ERROR_TRAIN_MUST_BE_STOPPED_INSIDE_DEPOT + type`.
- crashed ⇒ `STR_ERROR_VEHICLE_IS_DESTROYED`.
- `new_cargo_type >= NUM_CARGO` ⇒ error.

Per-unit loop (`RefitVehicle` `:381-445`):
```
if (!e->CanCarryCargo()) continue;                                  // no capacity: skip
refittable = HasBit(e->info.refit_mask, new_cargo_type);
if (!refittable && v->cargo_type != new_cargo_type) { count old capacity; continue; }
amount = e->DetermineCapacity(v, &mail_capacity);
total_capacity += amount; cargo_capacities[new_cargo_type] += amount;
cost.AddCost(GetRefitCost(v, v->engine_type, new_cargo_type, subtype, &auto_refit_allowed));
```

**Refit cost** — `GetRefitCost` `:305-340` + `GetRefitCostFactor` `:273-293`:
```
cost_factor = (v == nullptr || v->cargo_type != new_cargo_type) ? e->info.refit_cost : 0;
base_price  = ship: PR_BUILD_VEHICLE_SHIP | road: PR_BUILD_VEHICLE_ROAD
            | aircraft: PR_BUILD_VEHICLE_AIRCRAFT
            | train: (wagon ? PR_BUILD_VEHICLE_WAGON : PR_BUILD_VEHICLE_TRAIN), cost_factor <<= 1
cost = GetPrice(base_price, cost_factor, grf, -10)     // economy.cpp:949 → (_price[base]*factor) >> 10
```
Refitting to the cargo the vehicle already carries is **free** (factor 0).

The default (non-NewGRF) `EngineInfo.refit_cost` is **0** for every original
engine — `MT/MM/MW/MR/MS/MA` in `src/table/engines.h:29-91` all pass literal `0`
for `refit_cost`. So with the original roster every refit costs 0 and
`auto_refit_allowed` is true (`:292` `*auto_refit_allowed = e->info.refit_cost == 0`).
The cost formula is ported anyway (NewGRF rosters set it, P14).

**Refit mask** — `CalculateRefitMasks`, `src/newgrf.cpp:647-770`. With no NewGRF
cargo properties the engine gets a default *class* mask, then
`refit_mask = ((mask & ~not_mask) ^ 0) & _cargo_mask` minus `ctt_exclude_mask`:

| engine kind | cargo_allowed | cargo_disallowed |
|---|---|---|
| aircraft | Passengers, Mail, Armoured, Express | Liquid |
| ship, default cargo = passengers (ferry) | Passengers | — |
| ship, default cargo = oil (tanker) | Liquid | — |
| ship, other (cargo ship, non-toyland) | Mail, Armoured, Express, Bulk, PieceGoods | Liquid, Passengers |
| train engine (non-wagon) | Passengers, Mail, Armoured, Express, Bulk, PieceGoods, Liquid | — |
| train wagon / road vehicle | per `_default_refit_masks` row matched on **climate + default cargo label** | idem |

`_default_refit_masks` (`newgrf.cpp:677-690`), temperate rows:

| default cargo | allowed classes | disallowed classes |
|---|---|---|
| passengers | Passengers | — |
| mail | Mail | — |
| valuables | Armoured | Liquid |
| coal | Bulk | — |
| oil | Liquid | — |
| goods | PieceGoods, Express | Liquid, Passengers |

Wagons/road vehicles additionally get `ctt_exclude_mask = original_known_cargoes`
(`:739`) — i.e. **all original cargoes are excluded** because "all original cargoes
have specialised vehicles" — with the engine's own default cargo cleared from the
exclusion (`:746`). Net effect on the original temperate roster: a wagon/RV is
refittable **only to its own default cargo**, i.e. the original game has no
meaningful wagon refitting; train *engines* (which carry nothing) and ships/aircraft
carry the real masks.

Cargo classes come from `src/table/cargo_const.h:57-86` (`MK` rows, last column).
Temperate set:

| cargo | classes |
|---|---|
| passengers | Passengers |
| coal | Bulk, NonPotable |
| mail | Mail |
| oil | Liquid, NonPotable |
| livestock | PieceGoods, NonPotable |
| goods | Express |
| grain | Bulk, Potable |
| wood | PieceGoods |
| iron_ore | Bulk, NonPotable |
| steel | PieceGoods |
| valuables | Armoured |

## 8. Our command surface

| upstream | our command | payload |
|---|---|---|
| `CmdRenameVehicle` | `vehicle_rename` | `kind, id, name` |
| `CmdChangeServiceInt` | `vehicle_service_int` | `kind, id, interval, custom, percent` |
| `CmdMassStartStopVehicle` | `vehicle_mass_start_stop` | `kind, start, tile?` (depot mode) or `all=1` |
| `CmdDepotSellAllVehicles` | `depot_sell_all` | `kind, tile` |
| `CmdReverseTrainDirection` | `train_reverse` | `id` |
| `CmdTurnRoadVeh` | `rv_turn` | `id` |
| `CmdRefitVehicle` | `vehicle_refit` | `kind, id, cargo` |

## 9. Determinism guards

New per-vehicle state: `name` (string), `serviceInterval`/`servintIsCustom`/
`servintIsPercent`, `reverseCtr` (RV), `reversingFlag` (train), `refitCargo`.
Each is hashed **only when it differs from the default** (`name !== ''`,
`servintIsCustom`, `reverseCtr > 0`, `refitCargo !== null`), exactly like the
existing breakdown/timetable/crash guards, so every pinned corpus hash is
unchanged until a management command is actually issued.
