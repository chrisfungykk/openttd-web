/**
 * Road commands: build/remove road, depot, bay stop, RV buy/orders.
 */

import { registerCommand } from '../command';
import {
  RoadBits, makeBayStop, makeRoadCrossing, makeDriveThroughStop, makeRoadNormal,
  getDisallowedRoadDirections, setDisallowedRoadDirections, isRoadTile, getRoadBits,
  isRoadStop, isDriveThroughStop, getDriveThroughAxis,
} from '../road';
import { makeClear, ClearGround } from '../clear';
import {
  RATING_ROAD_DOWN_STEP_INNER, RATING_ROAD_DOWN_STEP_EDGE, RATING_ROAD_MINIMUM,
} from '../town_authority';
import { CA_BUS } from '../station';
import type { GameMap } from '../map';

/**
 * V5: rating decrease for removing a town-owned road (road_cmd.cpp:282-300).
 * n = directions where this tile connects to a neighbour; if ≥2 such bits and
 * one matches the removed bits it's an inner road (−50), else edge (−18).
 */
function roadRemovalRating(map: GameMap, tile: number, remove: RoadBits): number {
  const present = getRoadBits(map, tile);
  const x = map.tileX(tile), y = map.tileY(tile);
  // [bit, dx, dy, opposite bit] (road_cmd.cpp:285-288).
  const dirs: Array<[RoadBits, number, number, RoadBits]> = [
    [RoadBits.NE, -1, 0, RoadBits.SW],
    [RoadBits.SE, 0, 1, RoadBits.NW],
    [RoadBits.SW, 1, 0, RoadBits.NE],
    [RoadBits.NW, 0, -1, RoadBits.SE],
  ];
  let n = 0;
  for (const [bit, dx, dy, opp] of dirs) {
    if (!(present & bit)) continue;
    if (!map.isValidXY(x + dx, y + dy)) continue;
    const nt = map.tileXY(x + dx, y + dy);
    if (isRoadTile(map, nt) && (getRoadBits(map, nt) & opp)) n |= bit;
  }
  const inner = (n & (n - 1)) !== 0 && (n & remove) !== 0; // KillFirstBit(n)!=0
  return inner ? RATING_ROAD_DOWN_STEP_INNER : RATING_ROAD_DOWN_STEP_EDGE;
}

export function registerRoadCommands(): void {
  registerCommand('build_road', (state, cmd) => {
    const res = state.roadBuilder.build(
      Number(cmd.payload['tile']),
      Number(cmd.payload['bits']) as RoadBits,
      true,
    );
    if (res.ok) state.spend(res.cost);
  });

  registerCommand('build_crossing', (state, cmd) => {
    const tile = Number(cmd.payload['tile']);
    const axis = Number(cmd.payload['axis'] ?? 0);
    makeRoadCrossing(state.map, tile, axis, 1);
    state.spend(state.roadBuilder.pieceCost());
  });

  registerCommand('build_tram', (state, cmd) => {
    const res = state.roadBuilder.buildTram(
      Number(cmd.payload['tile']),
      Number(cmd.payload['bits']) as RoadBits,
      true,
    );
    if (res.ok) state.spend(res.cost);
  });

  registerCommand('remove_road', (state, cmd) => {
    const tile = Number(cmd.payload['tile']);
    const bits = Number(cmd.payload['bits']) as RoadBits;
    // V5: a town-owned road (owner 0) removal costs local-authority rating
    // (road_cmd.cpp:279-300). Computed before removal; applied (guarded on
    // vanilla towns) after a successful remove.
    const wasTownRoad = isRoadTile(state.map, tile) && (state.map.m1[tile]! & 0x1f) === 0;
    const dec = wasTownRoad ? roadRemovalRating(state.map, tile, bits) : 0;
    const res = state.roadBuilder.remove(tile, bits, true);
    if (res.ok) {
      state.spend(res.cost);
      if (wasTownRoad) state.townManager.applyConstructionRating(tile, dec, RATING_ROAD_MINIMUM);
    }
  });

  registerCommand('build_road_depot', (state, cmd) => {
    const res = state.roadBuilder.buildDepot(
      Number(cmd.payload['tile']),
      Number(cmd.payload['dir']),
      state.nextDepotId++,
      true,
    );
    if (res.ok) state.spend(res.cost);
  });

  registerCommand('build_bay_stop', (state, cmd) => {
    const tile = Number(cmd.payload['tile']);
    const isTruck = cmd.payload['truck'] === 1;
    const dir = Number(cmd.payload['dir'] ?? 0);
    // Bay stop cost: PR_BUILD_STATION_BUS/TRUCK 200 → 150
    //
    // R5 (spec 103 §5): a stop adjacent to an existing station joins it rather
    // than making a second one. Upstream finds-or-creates the station once
    // (`BuildStationPart`, station_cmd.cpp:687) and adds every tile of the area
    // to it, so two adjacent bay stops are one station with two stops; ours
    // registered per stop, giving two stations with two names and two
    // catchments. The gap was the registration, never the tile write.
    const st = state.stationManager.registerOrJoin(tile, CA_BUS);
    makeBayStop(state.map, tile, st.id, isTruck, dir);
    state.spend(state.prices.computeBase(200));
  });

  // B3: drive-through road stop — RVs drive straight through along `axis`.
  registerCommand('build_drive_through_stop', (state, cmd) => {
    const tile = Number(cmd.payload['tile']);
    const isTruck = cmd.payload['truck'] === 1;
    const axis = Number(cmd.payload['axis'] ?? 0) & 1;
    // R5: joins an adjacent station, as the bay stop above now does.
    const st = state.stationManager.registerOrJoin(tile, CA_BUS);
    makeDriveThroughStop(state.map, tile, st.id, isTruck, axis);
    state.spend(state.prices.computeBase(200));
  });

  /**
   * K1: CmdRemoveRoadStop (station_cmd.cpp:2230-2330, RemoveRoadStop). Cost is
   * flat PR_CLEAR_STATION_BUS/TRUCK (both base 50, table/pricebase.h:48-49,66)
   * regardless of truck/bus. A drive-through stop restores a plain straight
   * road tile along its stored axis; a bay stop reverts to plain grass, since
   * a bay stop's road access comes from the surrounding tiles, not itself.
   * This sim registers every road stop as its own 1-tile Station (no joining,
   * see build_bay_stop/build_drive_through_stop), so the tile is simply
   * dropped from platformTiles and the Station entry removed once empty —
   * written this way (rather than assuming 1 tile) to not bake in that
   * invariant where it isn't actually enforced anywhere.
   */
  registerCommand('remove_road_stop', (state, cmd) => {
    const tile = Number(cmd.payload['tile']);
    const map = state.map;
    if (!isRoadStop(map, tile)) return;

    const st = state.stationManager.stationAt(tile);
    if (isDriveThroughStop(map, tile)) {
      const axis = getDriveThroughAxis(map, tile);
      makeRoadNormal(map, tile, axis === 1 ? RoadBits.X : RoadBits.Y);
    } else {
      makeClear(map, tile, ClearGround.Grass, 0);
    }
    if (st) {
      st.platformTiles = st.platformTiles.filter((pt) => pt !== tile);
      if (st.platformTiles.length === 0) state.stationManager.stations.delete(st.id);
    }
    state.spend(state.prices.computeBase(50));
  });

  // B3: one-way road — cycle DisallowedRoadDirections none→SB→NB→both→none.
  registerCommand('toggle_road_oneway', (state, cmd) => {
    const tile = Number(cmd.payload['tile']);
    const drd = getDisallowedRoadDirections(state.map, tile);
    setDisallowedRoadDirections(state.map, tile, (drd + 1) & 0x3);
  });

  // B5: road/tram tunnel + bridge.
  registerCommand('build_road_tunnel', (state, cmd) => {
    const res = state.tunnelBridge.buildRoadTunnel(
      Number(cmd.payload['tile']),
      cmd.payload['tram'] === 1,
      true,
    );
    if (res.ok) state.spend(res.cost);
  });

  registerCommand('build_road_bridge', (state, cmd) => {
    const res = state.tunnelBridge.buildRoadBridge(
      Number(cmd.payload['start']),
      Number(cmd.payload['end']),
      Number(cmd.payload['bridgeType'] ?? 0),
      cmd.payload['tram'] === 1,
      true,
    );
    if (res.ok) state.spend(res.cost);
  });

  registerCommand('buy_rv', (state, cmd) => {
    const res = state.roadVehicles.buy(Number(cmd.payload['depot']), Number(cmd.payload['engine']));
    if (res.ok) state.spend(res.cost);
  });

  registerCommand('set_rv_stops', (state, cmd) => {
    const stops = String(cmd.payload['stops'] ?? '')
      .split(';')
      .filter((s) => s.length > 0)
      .map(Number);
    state.roadVehicles.setStops(Number(cmd.payload['rv']), stops);
  });
}
