/**
 * Road commands: build/remove road, depot, bay stop, RV buy/orders.
 */

import { registerCommand } from '../command';
import {
  RoadBits, makeBayStop, makeRoadCrossing, makeDriveThroughStop,
  getDisallowedRoadDirections, setDisallowedRoadDirections,
} from '../road';

export function registerRoadCommands(): void {
  registerCommand('build_road', (state, cmd) => {
    const res = state.roadBuilder.build(
      Number(cmd.payload['tile']),
      Number(cmd.payload['bits']) as RoadBits,
      true,
    );
    if (res.ok) state.money -= res.cost;
  });

  registerCommand('build_crossing', (state, cmd) => {
    const tile = Number(cmd.payload['tile']);
    const axis = Number(cmd.payload['axis'] ?? 0);
    makeRoadCrossing(state.map, tile, axis, 1);
    state.money -= state.roadBuilder.pieceCost();
  });

  registerCommand('build_tram', (state, cmd) => {
    const res = state.roadBuilder.buildTram(
      Number(cmd.payload['tile']),
      Number(cmd.payload['bits']) as RoadBits,
      true,
    );
    if (res.ok) state.money -= res.cost;
  });

  registerCommand('remove_road', (state, cmd) => {
    const res = state.roadBuilder.remove(
      Number(cmd.payload['tile']),
      Number(cmd.payload['bits']) as RoadBits,
      true,
    );
    if (res.ok) state.money -= res.cost;
  });

  registerCommand('build_road_depot', (state, cmd) => {
    const res = state.roadBuilder.buildDepot(
      Number(cmd.payload['tile']),
      Number(cmd.payload['dir']),
      state.nextDepotId++,
      true,
    );
    if (res.ok) state.money -= res.cost;
  });

  registerCommand('build_bay_stop', (state, cmd) => {
    const tile = Number(cmd.payload['tile']);
    const isTruck = cmd.payload['truck'] === 1;
    const dir = Number(cmd.payload['dir'] ?? 0);
    // Bay stop cost: PR_BUILD_STATION_BUS/TRUCK 200 → 150
    const st = state.stationManager.register([tile]);
    makeBayStop(state.map, tile, st.id, isTruck, dir);
    state.money -= state.prices.computeBase(200);
  });

  // B3: drive-through road stop — RVs drive straight through along `axis`.
  registerCommand('build_drive_through_stop', (state, cmd) => {
    const tile = Number(cmd.payload['tile']);
    const isTruck = cmd.payload['truck'] === 1;
    const axis = Number(cmd.payload['axis'] ?? 0) & 1;
    const st = state.stationManager.register([tile]);
    makeDriveThroughStop(state.map, tile, st.id, isTruck, axis);
    state.money -= state.prices.computeBase(200);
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
    if (res.ok) state.money -= res.cost;
  });

  registerCommand('build_road_bridge', (state, cmd) => {
    const res = state.tunnelBridge.buildRoadBridge(
      Number(cmd.payload['start']),
      Number(cmd.payload['end']),
      Number(cmd.payload['bridgeType'] ?? 0),
      cmd.payload['tram'] === 1,
      true,
    );
    if (res.ok) state.money -= res.cost;
  });

  registerCommand('buy_rv', (state, cmd) => {
    const res = state.roadVehicles.buy(Number(cmd.payload['depot']), Number(cmd.payload['engine']));
    if (res.ok) state.money -= res.cost;
  });

  registerCommand('set_rv_stops', (state, cmd) => {
    const stops = String(cmd.payload['stops'] ?? '')
      .split(';')
      .filter((s) => s.length > 0)
      .map(Number);
    state.roadVehicles.setStops(Number(cmd.payload['rv']), stops);
  });
}
