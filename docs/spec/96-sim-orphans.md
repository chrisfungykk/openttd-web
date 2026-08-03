# 96 — Sim orphans: shared orders, refit bounds, breakdown settings (Q4)

Upstream: `ref/openttd` @ 15.3, commit `14ec60f2` (PROVENANCE.md).

Six items K3, K5, K7 and the ONEOFF list left behind. They have nothing in
common except that each is a small, self-contained hole in an otherwise
finished subsystem — which is exactly why they were deferred and exactly why
they need closing before v1.0.0.

---

## §1 — Shared-order identity does not survive save/load

K3 implemented sharing the honest way (orders_edit.ts:124-163): two `Train`s
hold **the same array object**, so a mutation through either is instantly
visible to the other, which is precisely what upstream's `OrderList` pointer
does. The comment says so:

> Sharing here *is* two `Train`s holding the exact same `orders` array by
> reference … no separate list registry needed.

That is correct in memory and **silently wrong across a save**. `save.ts:295`
writes `orders: t.orders` per train and `:636` reads it back into a fresh
array per train, so two vehicles that shared before the save do not share
after it. Nothing errors; the orders simply stop being linked, and the next
edit through one vehicle no longer reaches the other.

Upstream serialises the `OrderList` as its own pool with vehicles holding a
reference (`REF_ORDERLIST`, 1-based, 0 = null) — which our own `.sav` importer
already reproduces (`sav_import.ts:488-497`: two vehicles with the same
`ordersRef` get the same array). So the shape is already in the tree; the
native save is the one place that lost it.

**Fix**: give the native save the same indirection. Emit a de-duplicated
`orderLists` array plus a per-train `ordersRef`, and on load hand the same
array object to every train that names the same index. Save **v14**, because
the on-disk shape of a train record changes.

Pre-v14 saves keep working by falling back to the inline `orders` field, which
means they load with sharing lost — the state they were saved in. Inventing
sharing on load would be worse than reproducing the old behaviour.

---

## §2 — `CmdOrderRefit` cargo bounds

`CmdOrderRefit` (order_cmd.cpp:1634-1673) validates its cargo id. Ours does
not, and says why (orders_edit.ts:170-176):

> No central cargo-id registry exists in this sim … so unlike upstream we don't
> bounds-check the cargo id — any non-empty string is accepted.

That was true when K3 shipped. `CARGO_SPECS` (data/cargo.ts) is a registry, and
`resolveCargo` already maps `mixed:` role names against the climate — so the
join exists now and the check can be real: a cargo id that no spec names is
rejected rather than stored and later ignored.

The `NoLoad` rule stays as K3 ported it (:1650): a no-load stop never loads
anything, so a refit there could never apply.

---

## §3 — The `skipTo` remap on `.sav` import

K7 dropped orders it cannot model (`OT_GOTO_DEPOT`, `OT_LOADING`,
`OT_LEAVESTATION`, `OT_DUMMY`, `OT_GOTO_WAYPOINT`, `OT_IMPLICIT`,
`OT_NOTHING`) and recorded the consequence honestly (sav_import.ts:320-323):

> Dropping an order here does not renumber any conditional order's `skipTo`
> elsewhere in the same list — a documented gap (spec 88 §4).

A conditional order's `skipTo` is an **index into the order list**. Drop order
3 of 8 and every `skipTo` above 3 now points one place too far — so an
imported train jumps to the wrong order, which is worse than not importing the
conditional at all.

**Fix**: build the list in two passes. First pass decides which source indices
survive and records the old→new mapping; second pass rewrites every surviving
conditional's `skipTo` through it. A `skipTo` that pointed *at* a dropped order
resolves to the next surviving order, matching what `orders_edit.ts:57-58`
already does when a targeted order is deleted in play.

---

## §4 — Ship and aircraft breakdown settings

`WaterAirManager.enableBreakdowns` exists (watervehicles.ts:363-368) and
initialises every existing ship and aircraft. **No settings key reaches it.**
`set_setting` (commands/settings.ts:24-31) has `breakdowns` for trains and
`rvBreakdowns` for road vehicles and nothing for water or air, so the feature
is reachable only from a test.

K5's breakdown parity audit found the model already correct for all four types;
this is the switch it needs. Adding `waBreakdowns` matches the existing naming
and the existing on/off shape.

---

## §5 — Depot-service order routing for ships and aircraft

Trains have `goto_depot` orders and a service path (`train.ts:815-822, 1125`).
Ships and aircraft carry a `serviceInterval` (watervehicles.ts:131, 195) that
**nothing reads** — there is no order type that sends them anywhere, so the
interval counts down against nothing.

This is the ONEOFF item, and the minimum honest version of it is: a ship or
aircraft whose service interval has elapsed routes to its depot/hangar at the
end of its current stop list, then resumes. Not the full
`CheckIfShipNeedsService`/`CheckIfAircraftNeedsService` order machinery — those
need an order model these two vehicle types do not have — but enough that the
interval is not decorative.

---

## §6 — Bay-stop `Station` registration

`build_bay_stop` (commands/road.ts:94-102) calls
`state.stationManager.register([tile])` and `makeBayStop`, which is right. The
recorded doubt was whether the `Station` entry is *removed* correctly when the
last platform tile goes, and the removal path already says it does not assume
one tile (`:121-124`). Q4 verifies rather than rewrites: a test that builds,
removes and asserts the station is gone, guarded so a behaviour change would be
visible.

---

## §7 — Determinism

§1 changes the save format (v14) but not the simulation, so replays are
untouched. §2 rejects input that previously stored a value nothing read. §3
only affects `.sav` import, which is outside the replay corpus. §4 is a new
settings key wiring an existing opt-in. §5 is the only one that moves the
sim, and it rides its own flag.
