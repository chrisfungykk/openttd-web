# 57 — Aircraft FTA movement (S3)

Upstream pin: OpenTTD 15.3 (`14ec60f2`). Sources:
`src/airport.h:62-90` (`AirportMovementStates`),
`src/aircraft_cmd.cpp:1772-1795` (`_aircraft_state_handlers`),
`:1824-1868` (`AirportMove`), `:1870-1920` (`AirportHasBlock`),
`:1922-1990` (`AirportSetBlocks`), `:1550-1760` (the individual state handlers),
`:2020-2080` (`AirportFindFreeTerminal` / `AirportFindFreeHelipad`),
`src/table/airport_movement.h` (the seven FTA tables, transcribed in V3–V3d).

GAP_CODE row 3. All seven FTA graphs, the block enum and the reservation
primitive were transcribed and unit-tested in V3–V3d
(`src/sim/data/airport_fta.ts`), but **nothing ever drove them**: the live
aircraft tick is a four-state loop — `AtStop → TakingOff → Cruising → Landing` —
that acquires one shared runway block and ignores the graph entirely. This phase
wires the tick onto the FTA.

---

## 1. The movement states (`airport.h:62-90`)

Twenty-two states, dispatched through `_aircraft_state_handlers`
(`aircraft_cmd.cpp:1772-1795`). The ones with distinct behaviour are:

```
TO_ALL 0   HANGAR 1   TERM1..TERM6 2-7   HELIPAD1..2 8-9
TAKEOFF 10  STARTTAKEOFF 11  ENDTAKEOFF 12  HELITAKEOFF 13
FLYING 14   LANDING 15  ENDLANDING 16  HELILANDING 17  HELIENDLANDING 18
TERM7 19    TERM8 20    HELIPAD3 21
```

Every `TERMn`/`HELIPADn` shares `AircraftEventHandler_AtTerminal`, which is why
the graph can have eight terminals without eight handlers.

## 2. `AirportMove` (`:1824-1868`)

The core loop, and the part that matters most:

```
current = layout[v->pos]
if current->heading == v->state:      # arrived somewhere meaningful
    run the state handler; return true
v->previous_pos = v->pos
if current has one choice:            # unconditional edge
    if AirportSetBlocks(...): v->pos = current->next_position
    return false
for each row at this position:        # heading-specific, else TO_ALL
    if v->state == row->heading or row->heading == TO_ALL:
        if AirportSetBlocks(...): v->pos = row->next_position
        return false
```

Two properties fall out of that and are what the oracle pins:

1. **Arrival is `heading == state`, not "no more edges".** A plane sitting at
   TERM1 with state TERM1 runs the terminal handler every tick; the same plane
   with state TAKEOFF walks straight through.
2. **A blocked move does not advance but still returns.** `AirportSetBlocks`
   failing leaves `pos` unchanged — the plane *waits on the node*, which is
   exactly the queueing behaviour the phase is supposed to produce.

`ftaRow` and `ftaAdvance` (ported V3) already implement the row selection and
the block reservation; S3 adds the state dispatch around them.

## 3. Terminal allocation (`:2020-2080`)

`AirportFindFreeTerminal` walks the terminal groups and takes the first whose
block is free, setting the plane's state to that terminal's heading.
`AirportFindFreeHelipad` does the same for helipads. A plane that finds none
stays where it is and retries — which, combined with §2's wait-on-node, is what
makes aircraft *queue* rather than teleport.

## 4. What this replaces

The pre-S3 tick modelled the airport as one runway lock plus an optional
terminal-count gate (`airportFsmDepthEnabled`, B7). Under `airportFtaEnabled`
the tick now:

- keeps a per-plane FTA cursor (`pos`, `state`, `held`) instead of a `VState`
  alone;
- advances it once per tick through `ftaAdvance`, so a plane crosses the graph
  node by node and holds real blocks along the way;
- maps the cursor's state back onto the coarse `VState` the renderer and the
  rest of the sim already read, so nothing outside the aircraft tick changes.

That last point is what keeps the change contained: `VState` stays the public
shape, and the FTA is the mechanism underneath it.

**Both flags remain opt-in and default off**, so the determinism corpus is
untouched. `airportFsmDepthEnabled` (B7's capacity gate) is subsumed by the FTA
path when both are on — the graph's terminal blocks *are* the capacity model.

## 5. Deferred, documented

- **Per-tile aircraft position.** Upstream's FTA nodes carry map coordinates and
  the plane interpolates between them (`AircraftController`). Ours advances the
  cursor but keeps the existing coarse position model, so a taxiing plane
  changes node without a visibly different screen path. Wiring node coordinates
  into the renderer is a V-run presentation change, not a sim one.
- **Helicopter-specific states.** `HELITAKEOFF` / `HELILANDING` /
  `HELIENDLANDING` are dispatched, but our aircraft model has no helicopter
  flag, so every plane takes the fixed-wing path where the graph offers both.
- **`AirportHasBlock`'s look-ahead.** Upstream checks the *next* node's blocks
  before moving and additionally handles the "same block, so of course we can
  move" case (`:1875-1880`). `ftaAdvance` already skips the reservation when the
  move's block equals the held one, which is the same optimisation; the
  multi-block look-ahead across a whole terminal group is not ported.
- **Crash-on-taxi.** `MaybeCrashAirplane` is rolled on landing only, as before.
