/**
 * Station + order + finance commands.
 * Mirrors CMD_BUILD_RAIL_STATION / order commands / CMD_INCREASE_LOAN.
 */

import { registerCommand } from '../command';
import { GameState } from '../state';
import type { TrainOrder } from '../train';

export function registerStationCommands(): void {
  registerCommand('build_station', (state, cmd) => {
    const res = state.stationManager.build(
      Number(cmd.payload['x']),
      Number(cmd.payload['y']),
      Number(cmd.payload['axis']),
      Number(cmd.payload['platforms'] ?? 1),
      Number(cmd.payload['length'] ?? 1),
      Number(cmd.payload['railtype'] ?? 0),
      true,
    );
    if (res.ok) state.spend(res.cost);
  });

  // B4: orderable rail waypoint + water buoy.
  registerCommand('build_rail_waypoint', (state, cmd) => {
    const res = state.stationManager.buildRailWaypoint(
      Number(cmd.payload['tile']),
      Number(cmd.payload['axis'] ?? 0),
      true,
    );
    if (res.ok) state.spend(res.cost);
  });

  /**
   * R5 (spec 103 §1): `CmdBuildRoadWaypoint` (waypoint_cmd.cpp:342). The last
   * of the three genuinely-open gameplay commands the R1 audit named — road
   * vehicles had no orderable marker at all, while rail had one and ships had
   * buoys.
   */
  registerCommand('build_road_waypoint', (state, cmd) => {
    const res = state.stationManager.buildRoadWaypoint(
      Number(cmd.payload['tile']),
      Number(cmd.payload['axis'] ?? 0),
      true,
    );
    if (res.ok) state.spend(res.cost);
  });

  registerCommand('build_buoy', (state, cmd) => {
    const res = state.stationManager.buildBuoy(Number(cmd.payload['tile']), true);
    if (res.ok) state.spend(res.cost);
  });

  // CmdRenameStation (station_cmd.cpp:4449-4493) — K2.
  registerCommand('rename_station', (state, cmd) => {
    state.stationManager.renameStation(Number(cmd.payload['id']), String(cmd.payload['name'] ?? ''));
  });

  // CmdRenameWaypoint (waypoint_cmd.cpp:560-610) — K2.
  registerCommand('rename_waypoint', (state, cmd) => {
    state.stationManager.renameWaypoint(Number(cmd.payload['id']), String(cmd.payload['name'] ?? ''));
  });

  registerCommand('set_orders', (state, cmd) => {
    const list = String(cmd.payload['orders'] ?? '')
      .split(';')
      .filter((s) => s.length > 0)
      .map((s): TrainOrder => {
        const [type, val] = s.split(':');
        return { type: type === 'd' ? 'goto_depot' : 'goto_station', tile: Number(val) };
      });
    state.trainManager.setOrders(Number(cmd.payload['train']), list);
  });

  registerCommand('increase_loan', (state) => {
    const step = GameState.LOAN_INTERVAL;
    if (state.loan + step <= state.maxLoan) {
      state.loan += step;
      state.money += step;
    }
  });

  registerCommand('repay_loan', (state) => {
    const step = GameState.LOAN_INTERVAL;
    if (state.loan >= step && state.money >= step) {
      state.loan -= step;
      state.spend(step);
    }
  });
}
