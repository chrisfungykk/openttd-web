# Spec 22 — Timetables + auto-separation

Upstream: ref/openttd @ 15.3. Canonical after write.

Port of the vehicle timetable mechanic: per-order timetabled travel/wait times,
a signed lateness counter, an early-arrival departure hold (the actual gameplay
effect), and start-tick distribution for auto-separation of vehicles sharing a
route.

Sources:
- `src/order_base.h:48,53-54` — Order `wait_time` (u16), `travel_time` (u16),
  `flags` (bit 3 = wait_timetabled, bit 7 = travel_timetabled).
- `src/order_base.h:189-200` — `IsWaitTimetabled` / `IsTravelTimetabled` /
  `GetTimetabledWait` / `GetTimetabledTravel` / `GetWaitTime` / `GetTravelTime`.
- `src/order_base.h:288-289,415-421` — `OrderList::timetable_duration`,
  `total_duration`, `IsCompleteTimetable()`, `GetTimetableTotalDuration()`.
- `src/base_consist.h:37-39,22-24` — `current_order_time`, `lateness_counter`
  (signed), `timetable_start`; VehicleFlags TimetableStarted(3), Autofill(4).
- `src/timetable_cmd.cpp:469-575` — `UpdateVehicleTimetable(v, travelling)`.
- `src/timetable_cmd.cpp:351-405` — `CmdSetTimetableStart` (auto-separation).
- `src/vehicle.cpp:2411-2418`, `src/economy.cpp:1858` — early-departure hold.
- `src/train_cmd.cpp:4124` — `current_order_time++` each tick.
- `src/order_cmd.cpp:486-494` — `OrderList::IsCompleteTimetable`.

## Data

Per order (our `TrainOrder`):
- `travelTime?: number` — timetabled travel ticks. Present ⇒ travel-timetabled.
- `waitTime?: number` — timetabled wait ticks. Present ⇒ wait-timetabled.

Presence models the upstream flag bits (bit 7 / bit 3). We do not model a
timetabled-but-zero entry (rare; a 0 value with the flag set) — a set value is
the timetable; absence is untimetabled.

Accessors:
- `getTimetabledTravel(o) = o.travelTime ?? 0`
- `getTimetabledWait(o) = o.waitTime ?? 0`

Per vehicle (our `Train`):
- `currentOrderTime` — ticks elapsed in the current order (u32-ish, ++ / tick).
- `latenessCounter` — signed ticks late (negative = early).
- `timetableStart` — global tick counter when the timetable begins (0 = unset).
- `timetableStarted` — VehicleFlag::TimetableStarted.

Order list:
- `timetableTotalDuration(orders)` = `IsCompleteTimetable` ? Σ(wait+travel) over
  non-conditional orders : `null` (INVALID_TICKS). `IsCompleteTimetable` = every
  non-conditional order has **both** `travelTime` and `waitTime` set
  (order_cmd.cpp:486; conditional orders skipped).

## current_order_time

`current_order_time++` every tick a vehicle is actively on an order
(train_cmd.cpp:4124). Our port: increment for every train in state Moving or
Loading, once per `TrainManager.tick()`, when timetables are enabled.

## UpdateVehicleTimetable(train, travelling) — timetable_cmd.cpp:469-575

`travelling` = true when a travel leg just finished (arrival), false when a wait
leg just finished (departure). We have no implicit/auto orders, so
`first_manual_order = 0` and `cur_real_order_index = currentOrder`.

```
time_taken = train.currentOrderTime
train.currentOrderTime = 0
order = train.orders[train.currentOrder]           // real current order
if !order: return

just_started = false
// arriving at the first destination (index 0) after a travel leg
if train.currentOrder == 0 && travelling:
  just_started = !train.timetableStarted
  if train.timetableStart != 0:
    train.latenessCounter = ttCounter - train.timetableStart     // :498
    train.timetableStart = 0
  train.timetableStarted = true

if !train.timetableStarted: return                 // :506
if just_started: return                            // :518 (no autofill in port)

timetabled = travelling ? getTimetabledTravel(order) : getTimetabledWait(order)  // :550

// early-but-untimetabled wait still updates lateness while early
if timetabled == 0 && (travelling || train.latenessCounter >= 0): return         // :556

train.latenessCounter -= (timetabled - time_taken)                               // :558

// keep lateness bounded to one timetable cycle
if train.latenessCounter > timetabled:                                           // :565
  cycle = timetableTotalDuration(train.orders)
  if cycle != null && train.latenessCounter > cycle:
    train.latenessCounter %= cycle
```

`ttCounter` = the global monotonic tick (our `hooks.currentTick()` = `sim.tick`).

Autofill (VehicleFlag::AutofillTimetable, timetable_cmd.cpp:508-545) is **not**
ported — a documented deferral. The remeasure-wait branch (:509-516) is autofill-
adjacent and likewise omitted; our port always compares against the set
`timetabled` values.

## Early-departure hold — vehicle.cpp:2411, economy.cpp:1858

A vehicle keeps loading/waiting until:
```
wait_time = max(getTimetabledWait(order) - train.latenessCounter, 0)
leave when: currentOrderTime >= wait_time   (and loading otherwise finished)
```
- Early (lateness < 0): wait_time = timetabledWait + |lateness| → holds longer.
- Late  (lateness > 0): wait_time = timetabledWait − lateness → leaves sooner.

This is the entire visible effect: vehicles arriving early are held, so a route's
vehicles spread out toward even spacing. When `timetabledWait = 0` and
`lateness = 0`, `wait_time = 0` → departs as soon as loading is done (unchanged).

## Auto-separation — CmdSetTimetableStart, timetable_cmd.cpp:377-405

Given a shared-order group (our port: an explicit list of train ids on the same
route) and a `startTick`:
```
total_duration = timetableTotalDuration(orders)   // must be complete (non-null)
vehs = group sorted by VehicleTimetableSorter      // by cur_real_order_index
num_vehs = vehs.length
for idx, w in vehs:
  w.latenessCounter = 0
  w.timetableStarted = false
  w.timetableStart = startTick + Math.trunc(idx * total_duration / num_vehs)   // :400
```
Multiply-then-divide (integer) to reduce rounding, exactly as upstream. Each
vehicle then computes a different `latenessCounter` on its first arrival at order
0 (`ttCounter - timetableStart`), yielding evenly staggered holds.

`VehicleTimetableSorter` (timetable_cmd.cpp) sorts by `cur_real_order_index` with
a −1 adjustment for vehicles not currently loading at their ordered station. Our
port has no OT_LOADING/non-stop distinction to reproduce that adjustment exactly,
so we sort by `(currentOrder, id)` ascending — deterministic and stable.
Documented simplification.

## Opt-in / determinism

Timetables are **off by default** (`TrainManager.timetablesEnabled = false`).
When off, none of the above runs and the load/depart path is byte-identical to
pre-P11e; timetable state is excluded from `sim.hash()` (guarded, like
breakdowns P4c). Enable via `enableTimetables()`. Per-order `travelTime`/
`waitTime` serialise with the order list automatically; vehicle-level counters
+ the enabled flag are added to save/load in P13b.

## Units

`travel_time` / `wait_time` / `current_order_time` / `lateness_counter` are in
**ticks** (15.3 stores ticks directly; GUI divides by TICKS_PER_SECOND=37 for the
seconds display, timer_game_tick.h:75-76). No day/tick scaling in the model.

## Order editing (UI-I4)

The interactive order editor (order_cmd.cpp) is `src/sim/orders_edit.ts` (pure)
behind the commands in `src/sim/commands/orders.ts`:

- **order_insert** (CmdInsertOrder) — splice at `at`; orders at/after shift up, so
  `currentOrder` and every conditional `skipTo ≥ at` advance by one.
- **order_delete** (CmdDeleteOrder / DeleteOrderFromAllVehicles) — splice out `at`;
  `currentOrder > at` decrements (wrapping to 0 if it runs off the end);
  conditional targets `> at` decrement, a target `== at` resets to 0.
- **order_move** (CmdMoveOrder) — remove+reinsert; `currentOrder` and conditional
  targets are remapped (`remapIndex`) so they keep pointing at the same logical
  order. The window Up/Down buttons issue adjacent moves.
- **order_set_flags** (CmdModifyOrder MOF_LOAD/MOF_UNLOAD) — set a goto_station
  load-unload flag; full-load↔no-load and no-unload↔transfer are mutually
  exclusive (opposite load/unload modes).
- **order_skip_to** (CmdSkipToOrder) — set `currentOrder` to a valid index.

**Determinism**: command-created, integer, no-RNG. Nothing runs unless an
`order_*` command is submitted, so the replay corpus is byte-identical; the
edited `orders` array serialises through the existing v6 save path unchanged.

**Documented out**: full-load-any / forced-unload / refit / non-stop / conditional
`OT_CONDITIONAL` variable-set beyond the existing model; depot-service flag (our
goto_depot order has no service-vs-stop field); insert-stop via a viewport
station pick (the window offers select + delete/move/skip/flag; programmatic
`order_insert` carries the tile) — a UI-I4 follow-on.
