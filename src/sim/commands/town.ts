/**
 * Town authority action command (P10b) — CmdDoTownAction (town_cmd.cpp:3400+),
 * routed through the deterministic command system so bribe RNG draws are
 * replay/lockstep-consistent. Company 1 (the single player company).
 */

import { registerCommand } from '../command';
import type { TownAction } from '../town_authority';

export function registerTownCommands(): void {
  registerCommand('town_action', (state, cmd) => {
    const townId = Number(cmd.payload['town']);
    const action = Number(cmd.payload['action']) as TownAction;
    const town = state.townManager.towns.get(townId);
    if (!town) return;
    const tm = state.townManager;
    const cost = tm.townActionCost(action);
    if (state.money < cost) return; // can't afford
    const applied = tm.doTownAction(town, action, 1);
    if (applied !== null) state.spend(applied);
  });

  // CmdRenameTown (town_cmd.cpp:3065-3110) — K2.
  registerCommand('rename_town', (state, cmd) => {
    state.townManager.renameTown(Number(cmd.payload['town']), String(cmd.payload['name'] ?? ''));
  });
}
