# 59 — Timetable editing (S5)

Upstream pin: OpenTTD 15.3 (`14ec60f2`). Sources:
`src/timetable_cmd.cpp:40-55` (`GetDateFromStartTick`),
`:57-119` (`ChangeTimetable`), `:121-215` (`CmdChangeTimetable`),
`:217-249` (`CmdBulkChangeTimetable`), `:251-301` (`CmdSetVehicleOnTime`),
`:303-338` (`VehicleTimetableSorter`), `:340-410` (`CmdSetTimetableStart`),
`:412-450` (`CmdAutofillTimetable`), `:452-575` (`UpdateVehicleTimetable`),
`src/timetable_gui.cpp:120-172` (`FillTimetableArrivalDepartureTable`),
`:390-420` (row strings), `src/order_type.h:186-191` (`ModifyTimetableFlags`),
`src/timetable.h:18` (`MAX_TIMETABLE_START_YEARS`),
`src/gfx_type.h:370` (`MILLISECONDS_PER_TICK = 27`).

GAP_CODE row 7. The timetable *engine* landed in P11e/V1
(`src/sim/timetable.ts`: `ttUpdate`, `ttWaitRemaining`, `ttSetStart`,
`ttTotalDuration`) — but nothing can edit a timetable. Every leg time is set by
the vehicle actually running it. S5 adds the five edit commands, the autofill
mode the engine never had, and `WC_VEHICLE_TIMETABLE`.

Editing lands behind the existing `timetablesEnabled` flag; commands are no-ops
while it is off, so the determinism corpus is untouched.

---

## 1. `ModifyTimetableFlags` (`order_type.h:186-191`)

```
MTF_WAIT_TIME 0   MTF_TRAVEL_TIME 1   MTF_TRAVEL_SPEED 2   MTF_END 3
```

`data = 0` clears a time; `data = UINT16_MAX` clears a speed limit. The command
maps `max_speed == 0` to `UINT16_MAX` on the way in (`:159`), so "0" means
"no limit" from the UI's point of view.

## 2. Timetabled vs estimated (`:57-119`)

Each leg carries *two* numbers, and this is the distinction the whole feature
turns on:

- **the time** (`GetWaitTime` / `GetTravelTime`) — what the vehicle will
  actually use, whether the player set it or the vehicle measured it;
- **the timetabled flag** (`IsWaitTimetabled` / `IsTravelTimetabled`) — whether
  that number was *intended* rather than observed.

`ChangeTimetable` maintains two running sums off that split:

```
total_delta     = val - order.GetWaitTime()                     # always
timetable_delta = (timetabled ? val : 0) - order.GetTimetabledWait()
```

`GetTimetabledWait()` returns the wait time **only when the flag is set**, else
0. So `UpdateTotalDuration` tracks what a lap really takes and
`UpdateTimetableDuration` tracks what the player asked for; a timetable is
"complete" exactly when every leg is flagged.

Our model stores `travelTimes[i]`/`waitTimes[i]` with 0 meaning untimetabled,
which conflates the two. S5 adds explicit `travelTimetabled[]`/`waitTimetabled[]`
flag arrays so a *measured* 40-tick leg is distinguishable from a *timetabled*
one — without that, autofill cannot tell what it may overwrite.

## 3. `CmdChangeTimetable` (`:121-215`)

Validation, in order:

```
vehicle exists and is primary; you own it
order exists and is not OT_IMPLICIT
mtf < MTF_END
wait time may only change on OT_GOTO_STATION (and not a no-destination
    non-stop order) or OT_CONDITIONAL       → STR_ERROR_TIMETABLE_ONLY_WAIT_AT_STATIONS
travel time may not change on OT_CONDITIONAL
max speed may not change on OT_CONDITIONAL, nor on aircraft at all
```

The execute step has a subtlety worth keeping: a value is written *either* when
it differs *or* when it is non-zero and not yet flagged — that second clause is
how the UI confirms an estimated time as a timetabled one without changing it
(`:186`, `:194`).

Every write invalidates depot-unbunching data for the whole shared-order group
(`:207-211`).

## 4. `CmdBulkChangeTimetable` (`:217-249`)

Applies the same `(mtf, data)` to every non-implicit order by *calling*
`CmdChangeTimetable` per order — so all of §3's per-order validation still runs
and an order that rejects the change is simply skipped, not fatal.

## 5. `CmdSetVehicleOnTime` (`:251-301`)

Alone: `lateness_counter = 0`, and it errors if the timetable has not started
(`STR_ERROR_TIMETABLE_NOT_STARTED`).

For a group it is *not* "zero everyone": it finds the **most late** vehicle and
subtracts that from every vehicle's counter. The whole group therefore keeps its
relative spacing and only the worst offender lands exactly on time — zeroing
each vehicle would destroy the separation `CmdSetTimetableStart` set up.

## 6. `CmdSetTimetableStart` (`:340-410`)

Date validation first (`GetDateFromStartTick`, `:45-55` — convert the target
tick to a date via `date + (tick_offset + date_fract) / DAY_TICKS`):

```
0 <= start_date <= MAX_DATE
start_date - today <= 15 years          (MAX_TIMETABLE_START_YEARS)
today - start_date <= DAYS_IN_LEAP_YEAR (i.e. at most 1 year in the past)
timetable_all requires a complete timetable → STR_ERROR_TIMETABLE_INCOMPLETE
timetable_all: start_date + total_duration/DAY_TICKS <= MAX_DATE
```

Then the separation: sort the shared group with `VehicleTimetableSorter` and
give vehicle `idx` a start of `start_tick + idx * total_duration / num_vehs` —
**multiply then divide**, as upstream notes, to keep the rounding error from
accumulating across the group.

`VehicleTimetableSorter` (`:303-338`) orders by "how close to the first station",
and its one non-obvious step is the unsigned underflow: a vehicle that is *not*
loading at its ordered station has not yet reached that timetable entry, so its
order index is decremented — and for order 0 that wraps to `UINT_MAX`, which
deliberately places vehicles *heading for* order 0 ahead of those *arriving at*
it. Ties fall through to raw order index, then time spent in the current order
(higher = closer to its destination), then unit number.

Our port keeps the intent with signed arithmetic and an explicit "heading for
stop 0" bucket, since we have no unsigned `VehicleOrderID`.

## 7. `CmdAutofillTimetable` (`:412-450`)

Turning it on sets `AutofillTimetable`, clears `TimetableStarted`, zeroes
`timetable_start` and `lateness_counter`, and optionally sets
`AutofillPreserveWaitTime`. Times are **not** cleared — they are overwritten as
each order is reached.

Only one vehicle in a shared group may autofill at a time: enabling it on one
explicitly clears the flags on all the others (`:441-447`).

## 8. What autofill does in the tick (`:452-575`)

`UpdateVehicleTimetable` gains the autofill branch our V1 port omitted:

```
autofilling      = AutofillTimetable set
remeasure_wait   = !IsWaitTimetabled() || (autofilling && !AutofillPreserveWaitTime)
if travelling and remeasure_wait: current_order.SetWaitTime(0)
if just_started: return

if not conditional and (travelling or time_taken > wait_time or remeasure_wait):
    time_to_set = CeilDiv(max(time_taken, 1), TICKS_PER_SECOND) * TICKS_PER_SECOND
    if travelling and (autofilling or !IsTravelTimetabled()):
        ChangeTimetable(..., time_to_set, MTF_TRAVEL_TIME, autofilling)
    elif !travelling and (autofilling or !IsWaitTimetabled()):
        ChangeTimetable(..., time_to_set, MTF_WAIT_TIME, autofilling)

if back at the first order while travelling: clear both autofill flags
if autofilling: return          # lateness is not tracked while filling
```

Two things to note. Measured times are **rounded up to whole seconds** —
`TICKS_PER_SECOND = 1000 / MILLISECONDS_PER_TICK = 1000 / 27 = 37`
(`gfx_type.h:370`) — so the GUI never shows a ragged number; and the
`timetabled` argument is `autofilling`, so autofill produces *flagged* times
while ordinary running produces unflagged estimates.

Autofill turns itself off after exactly one complete lap, detected by arriving
back at the first order while travelling — which cannot be the first arrival,
because that path returned at `just_started`.

## 9. `WC_VEHICLE_TIMETABLE` (`timetable_gui.cpp`)

One row per order pair — "Travel for X" / "Stay for Y" — with estimated times
rendered differently from timetabled ones (`:390-420` picks the
`_ESTIMATED` string variants), plus the arrival/departure column filled by
`FillTimetableArrivalDepartureTable` (`:120-172`): walk the orders cyclically
from the current one, accumulating timetabled travel then timetabled wait, and
**stop as soon as a leg's time cannot be determined** — everything after an
unknown leg stays unknown rather than being guessed.

Buttons: change wait/travel/speed, clear the same three, autofill toggle, start
date, "set on time", and the shared-group variants.

## 10. Deferred, documented

- **Unbunching** (`ResetDepotUnbunching`) — we have no unbunching model, so the
  invalidation the commands perform is a no-op here.
- **Conditional orders.** Our order model has no `OT_CONDITIONAL`, so the
  validation branches that mention it are ported as unreachable guards.
- **`MTF_TRAVEL_SPEED` enforcement.** The command stores and validates a
  per-leg speed limit (rejecting it on aircraft, as upstream does), but the
  vehicle tick does not yet cap speed to it; that belongs with the per-leg
  physics rather than with the editor.
- **Implicit orders.** We never create `OT_IMPLICIT` entries, so the skips are
  structural rather than behavioural.
