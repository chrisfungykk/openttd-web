# Spec 103 — The last sim command gaps

Upstream pin: OpenTTD 15.3 `14ec60f2` (PROVENANCE.md).
Sources: `src/waypoint_cmd.cpp`, `src/station_cmd.cpp`, `src/order_backup.cpp`,
`src/settings.cpp`, `src/settings_type.h`, `src/order_type.h`, `src/ship_cmd.cpp`,
`src/aircraft_cmd.cpp`.

## 0. What is left, and why each one is left

R1's audit reports nine upstream commands with no counterpart here. Six are out
of scope by design — `CmdChangeBankBalance` and `CmdCreateSubsidy` and
`CmdCustomNewsItem` are GS-only, `CmdCompanyCtrl` and `CmdCompanyAllowListCtrl`
are multiplayer administration (R6), and `CmdSetVehicleVisibility` is a
client-side preference in `engine_list.ts` rather than a command at all.

The other three are real gameplay gaps, and this phase closes them, plus two
model gaps the audit's command-shaped lens could not see:

| gap | why it is a gap |
|---|---|
| `CmdBuildRoadWaypoint` | rail waypoints and buoys exist; road vehicles cannot be routed via a marker |
| `CmdClearOrderBackup` | K3 stashes a sold vehicle's orders and nothing can discard the stash |
| `CmdChangeCompanySetting` | our settings are global; upstream's autorenew + service intervals are per company |
| ship/aircraft depot orders | `serviceInterval` has been saved since pV and read by a stopgap (spec 96 §5) |
| bay-stop `Station` registration | a bay stop registers a `Station` but never joins an adjacent one |

## 1. `CmdBuildRoadWaypoint` (`waypoint_cmd.cpp:342`)

A road waypoint is **a drive-through road stop that is a waypoint rather than a
station**. That is the whole idea, and it is why the command lives next to
`CmdBuildRailWaypoint` while sharing almost none of its body.

Differences from the rail version, which our `buildRailWaypoint`
(`station.ts:359`) already models:

| | rail (`:208`) | road (`:342`) |
|---|---|---|
| substrate | existing plain rail (`IsValidTileForWaypoint`) | any tile a drive-through stop can occupy |
| tile write | `MakeRailWaypoint` | `MakeDriveThroughRoadStop(..., StationType::RoadWaypoint, ...)` |
| area field | `wp->train_station` | `wp->road_waypoint_area` |
| owner | `GetTileOwner(start_tile)` — inherits the track's | `_current_company`, unconditionally |
| flag | — | `SetBit(wp->waypoint_flags, WPF_ROAD)` |
| facilities | `StationFacility::Train` | `{BusStop, TruckStop}` |
| cost | `PR_BUILD_WAYPOINT_RAIL` per non-waypoint tile | `PR_BUILD_STATION_TRUCK` via `CalculateRoadStopCost` |
| replace | n/a | `RemoveRoadWaypointStop` on an existing road-waypoint tile |

Shared shape (both): validate axis, reject a span whose *other* axis is not 1,
cap `count` at `station_spread`, find a joining or recently-deleted waypoint,
allocate the spec index, and only then execute.

**What we port.** Our waypoints are 1-tile and unjoined (`buildRailWaypoint`
takes a single tile), and this follows that: `build_road_waypoint {tile, axis}`
places a single drive-through road-waypoint tile and registers a `Waypoint` with
`kind: 'road'`. The multi-tile span, the join-to-adjacent search and the NewGRF
road-stop spec are the same deferral the rail version already carries, recorded
in `station.ts` rather than re-argued here.

The tile must be plain road or clear (a drive-through stop lays its own road, as
`CmdBuildRoadStop` does: `if (road_rt == INVALID_ROADTYPE && RoadTypeIsRoad(rt))
road_rt = rt`). Building on an existing road waypoint replaces it.

**The orders side is the point.** A waypoint that cannot be ordered is a
decoration; `kind: 'road'` joins `'rail'` and `'buoy'` in the same
`waypoints` map, so `order_insert` with a waypoint destination already works —
what is new is that a road vehicle's pathfinder must accept one. Ours routes
road vehicles tile-to-tile (`road.ts`), and a drive-through waypoint tile is a
road tile, so it is passable by construction: the waypoint is a *named* road
tile the order list can point at.

## 2. `CmdClearOrderBackup` (`order_backup.cpp:132`)

```cpp
CommandCost CmdClearOrderBackup(DoCommandFlags flags, TileIndex tile, ClientID user_id)
{
	/* No need to check anything. If the tile or user don't exist we just ignore it. */
	if (flags.Test(DoCommandFlag::Execute)) OrderBackup::ResetOfUser(tile == 0 ? INVALID_TILE : tile, user_id);
	return CommandCost();
}
```

`ResetOfUser(tile, user)` (`:118`) deletes every backup matching the user, and
matching the tile *unless* the tile is `INVALID_TILE`, which means "all of that
user's". Note the argument massage: `tile == 0` becomes `INVALID_TILE`, so
passing tile 0 clears everything rather than clearing tile 0 — tile 0 is the
map corner and never holds a depot.

**Ours has no user.** K3's backup (`order_backup.ts`) is keyed by tile only,
because there is no per-command client identity in this sim; the header there
already records that. So `clear_order_backup {tile}` clears the stash when the
tile matches, and clears it unconditionally when `tile` is absent or 0 — the
same two behaviours from the same argument, minus the dimension we do not have.

`TrainManager.orderBackup` is a single slot rather than a pool (`train.ts:442`),
so "delete every match" is "clear the slot if it matches".

## 3. `CmdChangeCompanySetting` (`settings.cpp:1796`)

```cpp
	const SettingDesc *sd = GetCompanySettingFromName(name);
	if (sd == nullptr) return CMD_ERROR;
	if (!sd->IsIntSetting()) return CMD_ERROR;
	if (flags.Test(DoCommandFlag::Execute)) {
		sd->AsIntSetting()->ChangeValue(&Company::Get(_current_company)->settings, value);
	}
```

`CompanySettings` (`settings_type.h:609`) is small and complete:

```cpp
struct CompanySettings {
	bool engine_renew;            ///< is autorenew enabled
	int16_t engine_renew_months;  ///< months before/after max age to renew
	uint32_t engine_renew_money;  ///< minimum money before autorenew is used
	bool renew_keep_length;       ///< sell wagons if autoreplace lengthened the train
	VehicleDefaultSettings vehicle;
};
struct VehicleDefaultSettings {
	bool servint_ispercent;
	uint16_t servint_trains, servint_roadveh, servint_aircraft, servint_ships;
};
```

Nine fields. We already have every one of them — as *globals*: the autoreplace
renew flags (pY, `autoreplace.ts`) and the per-type service-interval defaults
(pV, `vehicle_manage.ts` `DEF_SERVINT_DAYS`). What is missing is the per-company
dimension.

**Port**: a `CompanySettings` record on `Company`, defaulted from the same
constants so a single-company game is unchanged, and
`change_company_setting {name, value}` writing into the local company's copy.
The name is validated against an explicit allowlist of the nine — upstream
resolves it through the settings table, and an unknown name is `CMD_ERROR`
there, so an allowlist is the same guarantee without a settings registry.

Readers move from the global to `company.settings` with a fallback, so nothing
breaks while the callers migrate.

## 4. Ship and aircraft depot orders

`OrderDepotTypeFlag` (`order_type.h:107`):

```cpp
enum class OrderDepotTypeFlag : uint8_t {
	Service = 0,       ///< because of the servicing limit
	PartOfOrders = 1,  ///< because of a regular order
};
enum class OrderDepotActionFlag : uint8_t {
	Halt = 0, NearestDepot = 1, Unbunch = 2,
};
```

`CheckIfShipNeedsService` (`ship_cmd.cpp:203`) reads
`Company::settings.vehicle.servint_ships`, finds the closest depot, and issues
`v->current_order.MakeGoToDepot(depot->index, OrderDepotTypeFlag::Service)`.
`CheckIfAircraftNeedsService` (`:413`) is the same with one twist: an aircraft
can only be sent to an airport that **has a hangar**
(`st->airport.HasHangar() && CanVehicleUseStation(v, st)`), and if the current
order is already a depot order that is no longer reachable it is downgraded to
`MakeDummy()` rather than left dangling.

Both then arrive through the same door: `VehicleEnterDepot`.

**What Q4 shipped and what this replaces.** Spec 96 §5 serviced a ship *where it
stood* if it was at a stop, and said plainly that the real thing needs "a
depot-order model these two types do not have". This adds that model: a
`goto_depot` order for ships and aircraft, routed to the nearest ship depot or
hangar, arriving through the existing `serviceShip` / `serviceAircraft`.

`serviceIntervalsEnabled` stays the gate, so the flag-off tick is still
byte-identical and the Q4 stopgap's behaviour is what an un-flagged game gets.

## 5. Bay-stop `Station` registration

`CmdBuildRoadStop` (`station_cmd.cpp:2071`) does, per tile:

```cpp
	RoadStop *road_stop = new RoadStop(cur_tile);
	RoadStop **currstop = FindRoadStopSpot(is_truck_stop, st);
	*currstop = road_stop;
	if (is_truck_stop) st->truck_station.Add(cur_tile); else st->bus_station.Add(cur_tile);
	st->AddFacility(is_truck_stop ? TruckStop : BusStop, cur_tile);
	st->rect.BeforeAddTile(cur_tile, StationRect::ADD_TRY);
```

with the station itself found or created by `BuildStationPart` (`:687`), which
reuses a nearby *deleted* station when `reuse` is set and otherwise allocates.

Ours (`commands/road.ts:94`) calls `state.stationManager.register([tile])` —
always a fresh one-tile station. So two adjacent bay stops are two stations
with two names and two catchments, where upstream gives one station with two
stops. That is the gap: not the tile write, the **registration**.

**Port**: `register` gains a join step — a new stop tile adjacent to an existing
station of the same owner extends that station instead of creating one, which is
`BuildStationPart`'s `reuse` path narrowed to adjacency (we have no
`distant_join` setting and no station-spread rectangle). The facility bits go on
so `AddFacility`'s effect is visible to the station view R7 builds.

## 6. Save v16

New persisted state: the per-company `settings` record (§3), the `'road'`
waypoint kind (§1), and ship/aircraft depot orders (§4). All additive — a v15
save loads with global defaults, no road waypoints and no depot orders, which is
exactly the state it was saved in.

## 7. Determinism

Additive commands and one changed *registration path*. Nothing here alters an
existing RNG draw:

- road waypoints and `clear_order_backup` are new command types absent from
  every replay;
- company settings default to the same constants the globals hold, so a
  single-company game computes identically;
- depot orders sit behind `serviceIntervalsEnabled`, already opt-in;
- bay-stop joining changes which `Station` a tile belongs to, and station ids
  are hashed — so a **replay that builds two adjacent bay stops** will differ.
  That is a real behaviour change and the reason this phase still proves two-run
  agreement rather than assuming it.

## 8. Tests

- **Road waypoint**: places a drive-through waypoint tile, registers a
  `kind: 'road'` waypoint, is orderable, replaces an existing one, and refuses a
  tile a drive-through stop could not occupy.
- **Order backup**: `clear_order_backup {tile}` clears a matching stash and
  leaves a non-matching one; with no tile it clears unconditionally; a cleared
  stash does not restore onto the next vehicle built at that depot.
- **Company settings**: the nine names round-trip, an unknown name is rejected,
  a second company's value is independent, and the defaults match the globals
  they replace.
- **Depot orders**: a ship past its interval routes to the nearest depot and is
  serviced on arrival; an aircraft only routes to an airport with a hangar;
  neither happens with the flag off.
- **Bay stops**: two adjacent bay stops are one station with both facilities;
  two distant ones are two stations.
- **Save v16** round-trip for all of the above; **two-run replay agreement**.
