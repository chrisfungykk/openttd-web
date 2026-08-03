/**
 * Scenario-editor commands (E3) + the U3 player-facing founding commands.
 *
 * In editor mode there is no company: towns and industries are placed by hand,
 * and all construction is free (`GameState.spend` no-ops). Mirrors the OTTD
 * command surface (`CmdFoundTown` / `CmdBuildIndustry` run as OWNER_NONE,
 * editor toolbars in *_gui.cpp).
 *
 * U3 (spec 49 §6-§7) makes both available to a *player* with their upstream
 * costs and restrictions: `CmdFoundTown` (town_cmd.cpp:2205-2240) charges
 * `PR_BUILD_TOWN × price_mult[city][size]` and refuses a large town outside the
 * editor; `CmdBuildIndustry` (industry_cmd.cpp:2146 + :3203-3208) charges
 * `(PR_BUILD_INDUSTRY × cost_multiplier) >> 8`.
 */

import { registerCommand } from '../command';
import { INDUSTRY_SPECS } from '../data/industries';
import { TileType } from '../map';
import { makeRiver } from '../water';

/** `price_mult[city][size]` — town_cmd.cpp:2232-2236. */
const TOWN_PRICE_MULT: readonly (readonly number[])[] = [
  [15, 25, 40, 25],
  [20, 35, 55, 35],
];

export function registerEditorCommands(): void {
  // Toggle editor mode (free construction + hand placement). Idempotent.
  registerCommand('set_editor_mode', (state, cmd) => {
    state.editorMode = Number(cmd.payload['on']) === 1;
  });

  // Found a town at a tile (CmdFoundTown). Without a `size` payload this is the
  // pre-U3 editor placement, unchanged and free.
  registerCommand('place_town', (state, cmd) => {
    const tile = Number(cmd.payload['tile']);
    if (cmd.payload['size'] === undefined) {
      state.townManager.foundTown(tile);
      return;
    }
    const size = Number(cmd.payload['size']);
    const city = Number(cmd.payload['city'] ?? 0) === 1;
    const layout = Number(cmd.payload['layout'] ?? 0);
    // town_cmd.cpp:2207 — a player may not found a large town.
    if (!state.editorMode && size === 2) return;
    const cost = state.prices.get('buildTown') * (TOWN_PRICE_MULT[city ? 1 : 0]![size] ?? 25);
    if (!state.editorMode && cost > state.money) return;
    const town = state.townManager.foundTown(tile, { size, city, layout });
    if (town) state.spend(cost);
  });

  // Build an industry of the given spec at (x,y) (CmdBuildIndustry). Free in
  // the editor; a player pays the spec's construction cost (U3).
  registerCommand('place_industry', (state, cmd) => {
    const specId = String(cmd.payload['specId']);
    const x = Number(cmd.payload['x']);
    const y = Number(cmd.payload['y']);
    if (state.editorMode) {
      state.industryManager.build(specId, x, y);
      return;
    }
    const spec = INDUSTRY_SPECS.find((s) => s.id === specId);
    if (!spec) return;
    // IndustrySpec::GetConstructionCost — industry_cmd.cpp:3203-3208.
    const cost = (state.prices.get('buildIndustry') * spec.costMultiplier) >> 8;
    if (cost > state.money) return;
    if (state.industryManager.build(specId, x, y)) state.spend(cost);
  });

  /* --------------------------------------------------- Q8 (spec 99) */

  /**
   * `CmdPlaceHouse` (town_cmd.cpp) — drop one house of a chosen type on a
   * tile, editor only.
   *
   * Upstream restricts this to the scenario editor because a house placed
   * outside a town's growth loop has no `Town` to belong to; ours picks the
   * nearest town for the same reason, and refuses when there is none — a
   * house with no town would break every per-town count that reads it.
   */
  registerCommand('place_house', (state, cmd) => {
    if (!state.editorMode) return;
    const tile = Number(cmd.payload['tile']);
    const houseId = Number(cmd.payload['house'] ?? 0);
    state.townManager.placeHouse(tile, houseId);
  });

  /**
   * Paint a river tile. Editor only, and `WaterClass.River` rather than
   * `Canal`: a river is not owned, does not charge for its tiles, and floods
   * differently — writing a canal here would look identical and behave wrong.
   */
  registerCommand('build_river', (state, cmd) => {
    if (!state.editorMode) return;
    const tile = Number(cmd.payload['tile']);
    if (state.map.getTileType(tile) !== TileType.Clear) return;
    makeRiver(state.map, tile);
  });

  /**
   * The scenario's starting year (`_settings_game.game_creation.starting_year`).
   *
   * Editor only, and it moves the *calendar* rather than ageing anything: a
   * scenario says when play begins, and vehicles or towns built in the editor
   * are not retroactively aged to match.
   */
  registerCommand('set_start_year', (state, cmd) => {
    if (!state.editorMode) return;
    const year = Number(cmd.payload['year']);
    if (!Number.isFinite(year) || year < 1000 || year > 5000) return;
    state.economy.year = Math.trunc(year);
    state.townManager.currentYear = state.economy.year;
  });
}
