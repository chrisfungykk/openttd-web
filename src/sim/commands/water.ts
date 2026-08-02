/**
 * Canal + lock build commands (P7c) — CmdBuildCanal / CmdBuildLock
 * (water_cmd.cpp). Deterministic; charge state.money on success.
 */

import { registerCommand } from '../command';

export function registerWaterCommands(): void {
  registerCommand('build_canal', (state, cmd) => {
    const tile = Number(cmd.payload['tile']);
    const res = state.water.buildCanal(tile, true);
    if (res.ok) state.spend(res.cost);
  });

  registerCommand('build_lock', (state, cmd) => {
    const tile = Number(cmd.payload['tile']);
    const dir = Number(cmd.payload['dir'] ?? 0);
    const res = state.water.buildLock(tile, dir, true);
    if (res.ok) state.spend(res.cost);
  });

  // K1: CmdBuildBridge (TRANSPORT_WATER) — an aqueduct, carrying a canal over
  // a valley. See TunnelBridgeBuilder.buildAqueduct for the water-specific
  // divergences from a rail/road bridge (no bridge-type spec, flat land at
  // either end rejected, flat PR_BUILD_AQUEDUCT pricing).
  registerCommand('build_aqueduct', (state, cmd) => {
    const res = state.tunnelBridge.buildAqueduct(
      Number(cmd.payload['start']),
      Number(cmd.payload['end']),
      true,
    );
    if (res.ok) state.spend(res.cost);
  });

  registerCommand('remove_aqueduct', (state, cmd) => {
    const res = state.tunnelBridge.removeAqueduct(Number(cmd.payload['tile']), true);
    if (res.ok) state.spend(res.cost);
  });
}
