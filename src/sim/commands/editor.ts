/**
 * Scenario-editor commands (E3). In editor mode there is no company: towns and
 * industries are placed by hand, and all construction is free (GameState.spend
 * no-ops). Mirrors the OTTD scenario-editor command surface (CMD_FOUND_TOWN /
 * CMD_BUILD_INDUSTRY run as OWNER_NONE, editor toolbars in *_gui.cpp).
 */

import { registerCommand } from '../command';

export function registerEditorCommands(): void {
  // Toggle editor mode (free construction + hand placement). Idempotent.
  registerCommand('set_editor_mode', (state, cmd) => {
    state.editorMode = Number(cmd.payload['on']) === 1;
  });

  // Found a town at a tile (CmdFoundTown). Editor-only hand placement.
  registerCommand('place_town', (state, cmd) => {
    state.townManager.foundTown(Number(cmd.payload['tile']));
  });

  // Build an industry of the given spec at (x,y) (CmdBuildIndustry).
  registerCommand('place_industry', (state, cmd) => {
    state.industryManager.build(
      String(cmd.payload['specId']),
      Number(cmd.payload['x']),
      Number(cmd.payload['y']),
    );
  });
}
