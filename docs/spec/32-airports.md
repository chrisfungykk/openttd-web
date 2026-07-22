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
