/**
 * Canal + lock build commands (P7c) — CmdBuildCanal / CmdBuildLock
 * (water_cmd.cpp). Deterministic; charge state.money on success.
 */

import { registerCommand } from '../command';

export function registerWaterCommands(): void {
  registerCommand('build_canal', (state, cmd) => {
    const tile = Number(cmd.payload['tile']);
    const res = state.water.buildCanal(tile, true);
    if (res.ok) state.money -= res.cost;
  });

  registerCommand('build_lock', (state, cmd) => {
    const tile = Number(cmd.payload['tile']);
    const dir = Number(cmd.payload['dir'] ?? 0);
    const res = state.water.buildLock(tile, dir, true);
    if (res.ok) state.money -= res.cost;
  });
}
