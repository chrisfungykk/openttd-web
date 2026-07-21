/**
 * Landscape commands: terraform, level, plant trees, clear.
 * Mirrors upstream CMD_TERRAFORM_LAND / CMD_LEVEL_LAND / CMD_PLANT_TREE /
 * CMD_LANDSCAPE_CLEAR command surface (P2 subset).
 */

import { registerCommand } from '../command';
import { Slope, TileType } from '../map';
import { clearTileClearCost, ClearGround, makeClear } from '../clear';
import { TreeGrowth, TREE_INVALID, getTreeCount, addTreeCount } from '../trees';
import {
  RATING_TREE_UP_STEP, RATING_TREE_DOWN_STEP, RATING_TREE_MAXIMUM, RATING_TREE_MINIMUM,
} from '../town_authority';

export function registerLandscapeCommands(): void {
  registerCommand('terraform', (state, cmd) => {
    const tile = Number(cmd.payload['tile']);
    const slope = Number(cmd.payload['slope']) as Slope;
    const up = cmd.payload['up'] === 1;
    const res = state.terraformer.terraform(tile, slope, up, true);
    if (res.ok) state.money -= res.cost;
  });

  registerCommand('level_land', (state, cmd) => {
    const res = state.terraformer.levelLand(
      Number(cmd.payload['x0']),
      Number(cmd.payload['y0']),
      Number(cmd.payload['x1']),
      Number(cmd.payload['y1']),
      Number(cmd.payload['mode']) as 0 | 1 | -1,
      true,
    );
    if (res.ok) state.money -= res.cost;
  });

  registerCommand('plant_tree', (state, cmd) => {
    const tile = Number(cmd.payload['tile']);
    const requested = Number(cmd.payload['type'] ?? TREE_INVALID);
    const map = state.map;
    const type = map.getTileType(tile);

    if (type === TileType.Trees) {
      // tree_cmd.cpp:520-540 — add to existing, 2× cost
      if (getTreeCount(map, tile) < 4) {
        addTreeCount(map, tile, 1);
        state.money -= state.prices.get('buildTrees') * 2;
        // T1 item 5: planting raises the local town's rating (tree_cmd.cpp:591).
        state.townManager.applyConstructionRating(tile, RATING_TREE_UP_STEP, RATING_TREE_MAXIMUM);
      }
      return;
    }

    if (!state.trees.canPlantOnTile(tile, false)) return;

    let cost = 0;
    // Fields/rocks cleared first (tree_cmd.cpp:574-587)
    if (type === TileType.Clear) {
      cost += clearTileClearCost(map, tile, state.prices);
    }

    let treetype = requested;
    if (treetype === TREE_INVALID) {
      treetype = state.trees.randomTreeType(tile, (state.rng.random.next() >>> 24) & 0xff);
      if (treetype === TREE_INVALID) return;
    }
    state.trees.plantTreesOnTile(tile, treetype, 0, TreeGrowth.Growing1);
    cost += state.prices.get('buildTrees');
    state.money -= cost;
    // T1 item 5: planting raises the local town's rating (tree_cmd.cpp:591).
    state.townManager.applyConstructionRating(tile, RATING_TREE_UP_STEP, RATING_TREE_MAXIMUM);
  });

  registerCommand('clear_land', (state, cmd) => {
    const tile = Number(cmd.payload['tile']);
    const map = state.map;
    const type = map.getTileType(tile);
    let cost = 0;
    if (type === TileType.Clear) {
      cost = clearTileClearCost(map, tile, state.prices);
      makeClear(map, tile, ClearGround.Grass, 0);
    } else if (type === TileType.Trees) {
      cost = state.prices.get('clearTrees');
      makeClear(map, tile, ClearGround.Grass, 3);
      // T1 item 5: clearing trees lowers the local town's rating (tree_cmd.cpp:724).
      state.townManager.applyConstructionRating(tile, RATING_TREE_DOWN_STEP, RATING_TREE_MINIMUM);
    } else {
      return;
    }
    state.money -= cost;
  });
}
