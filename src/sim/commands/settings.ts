/**
 * Settings command (UI-I5) — routes the opt-in-mechanic toggles through the
 * command stream instead of mutating GameState directly from the settings
 * window. Direct mutation (windows_w.ts) bypassed replay/lockstep and risked
 * multiplayer desync; a command is recorded + replayed like any other. The
 * corpus contains no `set_setting`, so determinism stays byte-identical.
 */

import { registerCommand } from '../command';

export function registerSettingsCommands(): void {
  // set_setting {key, value: 0|1}
  registerCommand('set_setting', (state, cmd) => {
    const key = String(cmd.payload['key']);
    const on = Number(cmd.payload['value']) === 1;
    switch (key) {
      case 'breakdowns':
        state.trainManager.breakdownsEnabled = on;
        break;
      case 'airportFsm':
        state.waterAir.airportFsmDepthEnabled = on;
        break;
      case 'townBuilds':
        state.townManager.townBuildsEnabled = on;
        // Give towns a visible 2×2 grid layout when town-builds turn on
        // (matches the prior window behaviour, now inside the command).
        if (on) for (const t of state.townManager.towns.values()) t.layout = 2;
        break;
    }
  });
}
