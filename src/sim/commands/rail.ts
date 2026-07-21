/**
 * Rail commands: build/remove track, depot, tunnel, bridge.
 * Mirrors upstream CMD_BUILD_SINGLE_RAIL / CMD_REMOVE_SINGLE_RAIL /
 * CMD_BUILD_TRAIN_DEPOT / CMD_BUILD_TUNNEL / CMD_BUILD_BRIDGE.
 */

import { registerCommand } from '../command';
import type { Track, RailType } from '../rail';
import { RATING_TUNNEL_BRIDGE_UP_STEP, RATING_MAXIMUM } from '../town_authority';

export function registerRailCommands(): void {
  registerCommand('build_rail', (state, cmd) => {
    const res = state.rail.buildSingleRail(
      Number(cmd.payload['tile']),
      Number(cmd.payload['railtype']) as RailType,
      Number(cmd.payload['track']) as Track,
      true,
    );
    if (res.ok) state.money -= res.cost;
  });

  registerCommand('remove_rail', (state, cmd) => {
    const res = state.rail.removeSingleRail(
      Number(cmd.payload['tile']),
      Number(cmd.payload['track']) as Track,
      true,
    );
    if (res.ok) state.money -= res.cost;
  });

  registerCommand('build_rail_depot', (state, cmd) => {
    const res = state.rail.buildDepot(
      Number(cmd.payload['tile']),
      Number(cmd.payload['railtype']) as RailType,
      Number(cmd.payload['dir']),
      state.nextDepotId++,
      true,
    );
    if (res.ok) state.money -= res.cost;
  });

  registerCommand('build_tunnel', (state, cmd) => {
    const tile = Number(cmd.payload['tile']);
    const res = state.tunnelBridge.buildTunnel(tile, Number(cmd.payload['railtype']) as RailType, true);
    if (res.ok) {
      state.money -= res.cost;
      // T1 item 5: bridging/tunnelling near a town raises its rating (tunnelbridge_cmd.cpp:444).
      state.townManager.applyConstructionRating(tile, RATING_TUNNEL_BRIDGE_UP_STEP, RATING_MAXIMUM);
    }
  });

  registerCommand('build_bridge', (state, cmd) => {
    const start = Number(cmd.payload['start']);
    const res = state.tunnelBridge.buildBridge(
      start,
      Number(cmd.payload['end']),
      Number(cmd.payload['bridgeType']),
      Number(cmd.payload['railtype']) as RailType,
      true,
    );
    if (res.ok) {
      state.money -= res.cost;
      state.townManager.applyConstructionRating(start, RATING_TUNNEL_BRIDGE_UP_STEP, RATING_MAXIMUM);
    }
  });
}
