# Spec 32 — Airport layouts + FSM depth (B7)

Upstream `ref/openttd` @ `14ec60f2`: `src/airport.h`, `src/table/airport_defaults.h` (layouts), `src/airport_movement.h` (FSM tables), `src/aircraft_cmd.cpp`.

## Layouts

`src/sim/data/airports.ts` `AIRPORT_SPECS` — footprint (w×h) + parking capacity (terminals + helipads) per type. Representative of the upstream set:

| id | name | w×h | terminals | helipads |
|----|------|-----|-----------|----------|
| 0 | Small | 4×3 | 2 | 1 |
| 1 | City | 6×6 | 3 | 0 |
| 2 | Metropolitan | 6×6 | 3 | 0 |
| 3 | International | 7×7 | 6 | 2 |
| 4 | Commuter | 5×4 | 3 | 2 |
| 5 | Heliport | 1×1 | 0 | 1 |
| 6 | Helidepot | 2×2 | 0 | 1 |

`buildAirport(x, y, type=0)` builds the type's W×H flat-clear footprint and records the type in `WaterAirManager.airportType` (type 0 = the original Small, so existing `build_airport {x,y}` is unchanged). Command `build_airport {x, y, type}`.

## FSM depth — terminal capacity (opt-in)

`airportCapacity(typeId)` = `numTerminals + numHelipads` (min 1). When `WaterAirManager.airportFsmDepthEnabled` is set, a landing plane parks only if a terminal is free (`parked < capacity`); otherwise it releases the runway and keeps circling until one frees — producing airport congestion (e.g. an International without enough terminals, or a single-slot heliport). **Default off** so the aircraft FSM stays byte-identical (determinism); enable per test/scenario. Full per-type `airport_movement.h` movement tables (individual terminal/taxiway nodes) remain a documented deferral — this models the capacity effect, not the tile-level taxi paths.

## Hangar window

`ui/pix/window_hangar.ts` lists aircraft grouped by airport (`WaterAirManager.aircraftAt(sid)`). Air toolbar (`ui/pix/toolbar_air.ts`) picks the layout type + opens the hangar list.

## Tests

`test/sim/airports_b7.test.ts`: each type builds its W×H footprint + records the type; `airportCapacity` values; the terminal gate caps concurrently-parked aircraft (3 planes into a capacity-1 heliport → never more than 1 parked at once).

## V3 — Airport taxi-node FSM (movement data + AirportFTA)

Source: `ref/openttd/src/table/airport_movement.h` (movement data + FTA buildup
tables), `src/airport.h:61-130` (`AirportMovementStates`, `AirportBlock`),
`src/aircraft_cmd.cpp` (`AirportMove`/`AircraftController`).

### Model

Each airport is a **finite-state graph** (AirportFTA). A plane sits on a *state*
(node); each tick it tries to advance toward the next node on the path to its
current heading (HANGAR / TERMn / TAKEOFF / LANDING / …). An advance is gated on
a **block** (a shared resource): the plane may only move into the next node if
that node's block is free (not reserved by another plane), whereupon it reserves
it and releases the ones it no longer occupies. Contention (runway/terminal/
taxiway) emerges purely from block reservations — no capacity counter.

### Movement states (`airport.h:63-89`)

`TO_ALL=0 HANGAR=1 TERM1=2 TERM2=3 TERM3=4 … TAKEOFF=10 STARTTAKEOFF=11
ENDTAKEOFF=12 HELITAKEOFF=13 FLYING=14 LANDING=15 ENDLANDING=16 HELILANDING=17
HELIENDLANDING=18 … TERMGROUP=255` (look for a free terminal in a group).

### Blocks (`airport.h:90-130`, bit indices)

`Term1=0 Term2=1 … Helipad1=6 Helipad2=7 RunwayInOut/RunwayIn/AirportBusy=8
RunwayOut=9 TaxiwayBusy=10 OutWay=11 InWay=12 AirportEntrance=13 … Nothing=30`.
The **country** airport uses one shared `AirportBusy` block for the whole taxi +
runway system → strictly one plane moving through it at a time; `Term1`/`Term2`
are independent terminal blocks.

### Country airfield FTA (`airport_movement.h:424-451`)

`AirportFTAbuildup` rows = `{ state, heading_match, block_to_reserve, next_state }`;
multiple rows per state are conditional transitions matched against the plane's
heading (the `TO_ALL` row is the fallback). Nodes 0–21 (movement data
`_airport_moving_data_country[22]`, airport_movement.h:46-69):

```
 0 HANGAR                    → 1
 1 TERMGROUP(AirportBusy)    → 0; HANGAR→0; TERM1(Term1)→2; TERM2→4; HELITAKEOFF→19; TO_ALL→6
 2 TERM1(Term1)              → 1
 3 TERM2(Term2)              → 5
 4 TERMGROUP(AirportBusy)    → 0; TERM2→5; HANGAR→1; TAKEOFF→6; HELITAKEOFF→1
 5 TERMGROUP(AirportBusy)    → 0; TERM2(Term2)→3; TO_ALL→4
 6 TO_ALL(AirportBusy)       → 7    (going for takeoff)
 7 TAKEOFF(AirportBusy)      → 8
 8 STARTTAKEOFF              → 9
 9 ENDTAKEOFF                → 0    (airborne; leaves airport)
10 FLYING                    → 15; LANDING→11; HELILANDING→20
11 LANDING(AirportBusy)      → 12
12 TO_ALL(AirportBusy)       → 13
13 ENDLANDING(AirportBusy)   → 14; TERM2→5; TO_ALL→14
14 TO_ALL(AirportBusy)       → 1
15..18 TO_ALL (holding pattern in air) → 16→17→18→10
19 HELITAKEOFF               → 0
20 HELILANDING(AirportBusy)  → 21
21 HELIENDLANDING(AirportBusy)→ 1
```

The single `AirportBusy` reservation on states 1,4,5,6,7,11,12,13,14 is the
country airport's contention: a landing plane (10→11) can only take the block
when no plane is taxiing/taking-off, else it stays in the 15→18 holding loop.

### Implementation plan (opt-in `airportFsmDepthEnabled`)

Port the FTA rows + block set per airport into `src/sim/data/airports.ts`; give
each airport station a `reservedBlocks` bitset; drive the aircraft state advance
from the FTA (reserve-or-wait), replacing the B7 terminal-capacity approximation.
Determinism-safe (guarded on the existing flag). The visual node positions
(`_airport_moving_data_*`) wire to the renderer as a follow-on. Slice order:
country (1 runway / 2 terminals / 1 block) → commuter/city → international/metro
→ heliport/helidepot.

## V6a — FTA runway-block integration

The V3 FTA engine (`airport_fta.ts`, `AirportBlocks`) is wired into the aircraft
tick behind `WaterAirManager.airportFtaEnabled` (opt-in, default off). When on,
takeoff/landing acquire the shared runway block `BLOCK_AIRPORT_BUSY` via a
per-station `AirportBlocks` reservation (`acquireRunway`/`releaseRunway`) instead
of the legacy `runwayBusy` single-holder map, so two planes serialise on the
runway through the real block model (aircraft_cmd.cpp AirportMove reservation).

Each plane carries `ftaHeld` (the block it occupies, `BLOCK_NONE` = none), hashed
only when the flag is on (guarded → corpus byte-identical) and persisted in the
save; `rebuildAirportReservations()` re-reserves blocks from the loaded planes on
restore so a mid-runway reservation survives a save-load.

**Documented follow-on**: full node-by-node taxi (per-terminal blocks, the
movement-position tables → renderer taxi paths). The current integration is the
runway-contention subset — the determinism-relevant shared-block serialisation —
using the engine's `AirportBlocks` primitive; per-terminal routing + visible
taxiing between FTA nodes remain a dedicated follow-on per the V3 slice order.
