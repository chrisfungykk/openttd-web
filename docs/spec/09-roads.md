# Spec 09 — Roads & road vehicles

Upstream: ref/openttd @ 15.3. Canonical after write.

## RoadBits (road_type.h:56-68)

NW=1, SW=2, SE=4, NE=8. X = SW|NE (10), Y = NW|SE (5). Full = 15.
Piece = half-tile stub from center to an edge; RV path curves through combos.

## Road tile encoding (road_map.h:620-693)

- Normal: MP_ROAD; m2=town id; m3 = tram bits; m5 = road bits | RoadTileType::Normal(0)<<6; m8 roadtype bits (SetRoadTypes: m4 road_rt, m8 bits 6..11 tram_rt — port: m4 = road type, m8 high bits tram type).
- Depot: m5 = Depot(2? RoadTileType: Normal=0, Crossing=1, Depot=2)<<6 | dir; m2 = depot id.
- Crossing: P3 deferred item — MP_ROAD Crossing type with rail axis in m5 bit 0. **P7 implements level crossings** (rail_cmd MP_ROAD case + crossing encoding).

RoadTileType (road_map.h): Normal=0, Crossing=1, Depot=2 (m5 bits 7..6).

## Costs

PR_BUILD_ROAD=95 (pricebase.h:13) → default 71/piece-pair? RoadBuildCost = _price[PR_BUILD_ROAD] × roadtype cost mult /16? — upstream RoadBuildCost(rt) = (_price[PR_BUILD_ROAD] * GetRoadTypeInfo(rt)->cost_multiplier) >> 4; road cost mult 8, tram 16 (table/roadtypes.h — verify at implementation). PR_BUILD_DEPOT_ROAD=500→375. PR_BUILD_STATION_BUS/TRUCK=200→150. PR_CLEAR_ROAD=40→30.

## Road vehicles (engines.h:673-767 + MR rows 116-203)

88 RVs: id 0-6 buses, 7-87 trucks (3 generations per cargo). ROV(image, cost_factor, running_cost, sfx, max_speed, capacity, weight(0.25t units? weight in 1/4 t — upstream GetWeight()/4?), power). Note: RV weight is in units of 1/4 ton (roadveh cached weight sums raw); speed unit same km/h-ish as trains halved? — RV max_speed stored ×2 (roadveh speed unit = 0.5 km/h-ish; GetDisplaySpeed /2). Port: keep raw values, movement divides by 2.
MR: intro/life/base_life/cargo/climates rows 116-203 (engine ids offset: RV engine id = row − 116).
Buy cost: PR_BUILD_VEHICLE_ROAD (5000? pricebase — verify: PR_BUILD_VEHICLE_ROAD row) × cost_factor >> 8. Running: PR_RUNNING_ROADVEH (base — verify).

## Movement (P7 model)

Same advance-unit model as trains on the road graph: piece = half-tile edge-to-center segments; trackdir equivalent = (entry edge, exit edge) pairs within a tile. RV speed halved vs displayed (upstream cur_speed /2 semantics). Simplified-but-faithful: reuse train piece model with X/Y/corner pieces derived from road bits; one-way roads restrict trackdirs (m3 disallowed directions on normal road: GetDisallowedRoadDirections m5 bits... DRD in m5? upstream: one-way state in m5 bits 4..5 for straight X/Y roads).
Overtaking/articulated/trams deferred within P7 to "documented deferrals" if session budget forces; core: road build + RV drives route between two bay stops.

## Stops (station_map)

Bay stop: StationType Truck(3)/Bus(4)... verify enum — station part of MP_STATION with gfx = direction; drive-through gfx ≥ 4. Catchment: CA_BUS 3, CA_TRUCK 3.

## B3 — Drive-through stops + one-way roads (2026-07-22)

**Drive-through road stops** (`station_map.h:796` MakeDriveThroughRoadStop). Station tile encoding: `m5 = 4 + axis` (gfx 4=Y, 5=X); `isDriveThroughStop` = station-type bus/truck AND gfx ≥ 4 (bay = gfx < 4). RVs drive straight through along the stop's axis; the pathfinder treats it as passable and only connects neighbours along that axis. `build_drive_through_stop {tile, truck, axis}`.

**One-way roads** (`road_map.h:285` DisallowedRoadDirections). Stored in normal-road `m5` bits 4-5 (free — road bits are m5[0:3], type m5[6:7]): DRD_NONE=0, SOUTHBOUND=1 (blocks the +axis / increasing-coordinate direction), NORTHBOUND=2 (blocks −axis), BOTH=3. `toggle_road_oneway {tile}` cycles 0→1→2→3→0 (upstream uses XOR; our cycle is the UI-button equivalent). Default is 0 on every road (`makeRoadNormal`), so existing roads are unaffected → determinism snapshot byte-identical.

**RV pathfinding respect** — the RV route BFS skips an edge that leaves a tile against its one-way restriction (`oneWayBlocks`), and only traverses a drive-through stop along its axis. Trams ignore one-way (upstream; not yet modelled here as trams don't share the RV BFS). Effect-faithful to `drd_to_multiplier` trackdir masking (`road_cmd.cpp:2151`).

## B5 — Road/tram bridges + tunnels (2026-07-22)

The rail `TunnelBridgeBuilder.buildTunnel`/`buildBridge` were refactored into shared `tunnelCore`/`bridgeCore` taking a carriageway-cost fn + a head-maker; rail keeps its wrappers (behaviour byte-identical, rail tests unchanged). New road wrappers:

- `buildRoadTunnel(start, isTram, execute)` / `buildRoadBridge(start, end, bridgeType, isTram, execute)` — carriageway cost per tile = `buildRoad` (95); heads encoded via `makeRoadTunnel`/`makeRoadBridgeRamp` (TransportType.Road in m5[2:3], tram flag in m3[0]) + the length-factored `BRIDGE_SPECS[bridgeType]` price.
- `getTransportType`, `isRoadTunnelBridge`, `getOtherTunnelBridgeEnd` (walks the head's facing dir to the paired head).
- **RV traversal**: the route BFS treats road tunnel/bridge heads as passable and jumps head-to-head across the span (`getOtherTunnelBridgeEnd`). Bridge-type selection is a road-toolbar cycle over the 12 `BRIDGE_SPECS` tiers.

Commands `build_road_tunnel` / `build_road_bridge`. New encodings + commands inert in the replay corpus → determinism byte-identical.
