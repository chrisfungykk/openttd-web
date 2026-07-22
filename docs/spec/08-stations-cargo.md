# Spec 08 — Stations, cargo, payment, finances

Upstream: ref/openttd @ 15.3. Canonical after write.

## Cargo specs (table/cargo_const.h:58-100) — temperate subset P6

MK(bt, label, colour, **weight**(1/16 t per unit), **mult**(freight? weight mult /256), **initial_payment**, **td1**, **td2**, freight, tae, ...)

| Cargo | weight | initial_payment | td1 | td2 | freight |
|---|---|---|---|---|---|
| passengers | 1 | 3185 | 0 | 24 | no |
| coal | 16 | 5916 | 7 | 255 | yes |
| mail | 4 | 4550 | 20 | 90 | no |
| oil | 16 | 4437 | 25 | 255 | yes |
| livestock | 3 | 4322 | 4 | 18 | yes |
| goods | 8 | 6144 | 5 | 28 | yes |
| grain | 16 | 4778 | 4 | 40 | yes |
| wood | 16 | 5005 | 15 | 255 | yes |
| iron_ore | 16 | 5120 | 9 | 255 | yes |
| steel | 16 | 5688 | 7 | 255 | yes |
| valuables | 2 | 7509 | 1 | 32 | yes |

current_payment = initial_payment × inflation_payment >> 16 (economy.cpp:798; initial inflation 1<<16 ⇒ = initial_payment).

## Payment (economy.cpp:965-1025 GetTransportedGoodsIncome)

```
MIN_TF=31, MAX_TF=255, FRAC_BITS=4, FRAC=16
p1 = td1, p2 = td2 (per cargo)
over1 = max(transit - p1, 0); over2 = max(over1 - p2, 0)
over_max = MIN_TF - MAX_TF (= -224)
if p2 > 224: over_max += transit - p1
else:        over_max += 2*(transit - p1) - p2
if over_max > 0:
  tf = max(2*31*16*16 / (over_max + 32), 1)     # fixed point 4 bits
  income = (dist * tf * num) * payment >> 25     # BigMulS shift 21+4
else:
  tf = max(255 - over1 - over2, 31)
  income = (dist * tf * num) * payment >> 21
```
BigMulS = i64 multiply then arithmetic >> shift (economy.cpp:81-84). dist = Manhattan distance source-station-sign → dest-station-sign (DistanceManhattan). transit_periods = cargo aging periods (upstream: incremented every 185 ticks (CARGO_AGING_TICKS = 185? verify: Ticks::CARGO_AGING_TICKS = 185) per in-transit unit → we track per-load in days: periods = trunc(ticks_in_transit / 185)).

## Station tile encoding (station_map.h:717-748)

MakeStation: type MP_STATION; m2=station_id; m5=section(gfx); m6 bits 3..6 = StationType (Rail=0? StationType enum: Rail, Airport, Truck, Bus, Oilrig, Dock, RailWaypoint...verify order at implementation — Rail first). Rail station: m5 = axis (0=X along +x? StationGfx section + axis; base gfx 0/1 = X/Y axis platform), m8=railtype. Reservation: m6 bit 2 (SetRailStationReservation... upstream HasStationReservation GB(m6,2,1)).

## Stations (P6 model)

Station entity: id, name, sign tile (north-most platform tile), owner, platforms (list of rail tiles), catchment radius 4 (CA_TRAIN upstream station_type... verify CA_TRAIN=4), cargo waiting per type, rating per type.
Build: CmdBuildRailStation — platforms×length tiles, axis; cost = PR_BUILD_STATION_RAIL(100)×tiles? — verify pricebase: PR_BUILD_STATION_RAIL 100. Clear + foundation like rail. P6: flat-land requirement.

## Cargo generation (P6 stub — houses arrive P8)

Since towns/industries land P8/P9, P6 generates cargo at stations from surrounding "source" tiles synthetically? NO — plan gate says "cargo generation (houses/industry stubs)". Implement: manual cargo source stub attachable to a station (test fixture) + tile-based generators: any grass tile in catchment produces small passenger trickle (deterministic per-day formula documented as stub, replaced in P8). Ratings + payment fully real.

## Station rating (economy.cpp / station_cmd.cpp GetTargetRating — port at implementation)

P6 subset: rating from wait time + amount waiting + speed/age of last vehicle; exact byte-table port from station_cmd.cpp UpdateStationRating. Rating affects generated amount share and decay.

## Loading

Train at platform with station order: load waiting cargo into capacity (per wagon cargo type match), unload cargo destined elsewhere (P6: all cargo pays on delivery at any other station — cargodist P11 refines). Loading speed: upstream load_amount per cargo (5 default from engines MT macro) units per 40-tick load cycle... verify VEHICLE_LOAD... P6: load_amount units per cycle of 36 ticks (LOAD_SPEED... upstream: cyclical every 40 ticks? port constant at implementation: `Ticks::CARGO_AGING_TICKS`? no — loading happens per tick group; use upstream `LoadUnloadVehicle` cadence: every 40 ticks (VEHICLE_LENGTH*5)? — implement 40-tick cycles, document).

## Finances

Company: money (start 100000... upstream: 2×max_loan/3? default start money = max_loan... actual: money = max_loan (300000) as loan taken? Upstream company start: money=max_loan? — c->money = _settings.difficulty.max_loan? verify company_cmd: money = max_loan? Actually money == max_loan and current_loan == max_loan... implement: money=300000, loan=300000, LOAN_INTERVAL=10000, loan interest yearly (P9 inflation full pass). Expenses ledger by category.

## B4 — Station join + spread + waypoints + buoys (2026-07-22)

**Join / adjacent-extend**: `StationManager.build` auto-joins an existing same-owner rail station orthogonally adjacent to any new platform tile (shares its id + entity; appends tiles), else creates a new one (`findAdjacentRailStation`). Mirrors upstream auto-join on adjacency.

**Spread limit**: the combined footprint (existing + new tiles) must fit within `STATION_SPREAD` (12) × 12 tiles (`withinSpread`), else the build is refused — `_settings_game.station.station_spread`.

**Rail waypoints** (`makeRailWaypoint`, StationType.RailWaypoint gfx marker): a 1-tile orderable marker on plain rail (`buildRailWaypoint`, rejects depots/non-rail). **Water buoys** (`makeBuoy`, StationType.Buoy) on water (`buildBuoy`). Both take an id from the shared station pool and are recorded in `StationManager.waypoints` (orderable). Routing vehicles *via* a waypoint/buoy (order integration) is a later refinement; B4 delivers the buildable, identified markers + join/spread fidelity. New encodings + commands are inert in the replay corpus → determinism byte-identical.
