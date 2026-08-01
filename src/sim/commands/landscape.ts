/**
 * Landscape commands: terraform, level, plant trees, clear.
 * Mirrors upstream CMD_TERRAFORM_LAND / CMD_LEVEL_LAND / CMD_PLANT_TREE /
 * CMD_LANDSCAPE_CLEAR command surface (P2 subset).
 */

import { registerCommand } from '../command';
import { Slope, TileType } from '../map';
import { clearTileClearCost, ClearGround, makeClear } from '../clear';
import {
  TreeGrowth, TREE_INVALID, TREE_CACTUS, getTreeCount, addTreeCount, setTreeGrowth,
  forestOffset,
} from '../trees';
import {
  RATING_TREE_UP_STEP, RATING_TREE_DOWN_STEP, RATING_TREE_MAXIMUM, RATING_TREE_MINIMUM,
} from '../town_authority';

export function registerLandscapeCommands(): void {
  registerCommand('terraform', (state, cmd) => {
    const tile = Number(cmd.payload['tile']);
    const slope = Number(cmd.payload['slope']) as Slope;
    const up = cmd.payload['up'] === 1;
    const res = state.terraformer.terraform(tile, slope, up, true);
    if (res.ok) state.spend(res.cost);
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
    if (res.ok) state.spend(res.cost);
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
        state.spend(state.prices.get('buildTrees') * 2);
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
    state.spend(cost);
    // T1 item 5: planting raises the local town's rating (tree_cmd.cpp:591).
    state.townManager.applyConstructionRating(tile, RATING_TREE_UP_STEP, RATING_TREE_MAXIMUM);
  });

  /**
   * U3 (spec 49 §5): plant a forest group around a tile —
   * `PlaceTreeGroupAroundTile` (tree_cmd.cpp:422-455). `count` attempts, each
   * offset by a quasi-normal draw of range [-radius, radius); an existing tree
   * tile gains a tree, an empty plantable one gets a fully-grown group.
   *
   * Upstream draws from `InteractiveRandom` (and asserts editor mode because of
   * it). Ours uses the same randomizer, which *is* part of our hashed state — so
   * the same seed and command stream still reproduce byte-identically, and the
   * draw source stays faithful.
   */
  registerCommand('plant_forest', (state, cmd) => {
    const tile = Number(cmd.payload['tile']);
    const radius = Math.max(1, Number(cmd.payload['radius'] ?? 5));
    const count = Math.max(1, Number(cmd.payload['count'] ?? 5));
    const requested = Number(cmd.payload['type'] ?? TREE_INVALID);
    const map = state.map;
    const rng = state.rng.interactiveRandom;

    let treetype = requested;
    if (treetype === TREE_INVALID) {
      // tree_gui.cpp:132-134 — a random type within the climate's range.
      treetype = state.trees.randomTreeType(tile, (rng.next() >>> 24) & 0xff);
      if (treetype === TREE_INVALID) return;
    }

    let cost = 0;
    for (let i = 0; i < count; i++) {
      const ox = forestOffset(rng.next(), radius);
      const oy = forestOffset(rng.next(), radius);
      const x = map.tileX(tile) + ox;
      const y = map.tileY(tile) + oy;
      if (!map.isValidXY(x, y)) continue; // upstream's TileAddWrap → INVALID_TILE
      const t = map.tileXY(x, y);
      if (map.getTileType(t) === TileType.Trees) {
        if (getTreeCount(map, t) === 4) continue;
        addTreeCount(map, t, 1);
        setTreeGrowth(map, t, TreeGrowth.Growing1);
        cost += state.prices.get('buildTrees') * 2;
      } else if (state.trees.canPlantOnTile(t, treetype === TREE_CACTUS)) {
        if (map.getTileType(t) === TileType.Clear) {
          cost += clearTileClearCost(map, t, state.prices);
        }
        state.trees.plantTreesOnTile(t, treetype, 0, TreeGrowth.Grown);
        cost += state.prices.get('buildTrees');
      }
    }
    if (cost > 0) state.spend(cost);
  });

  /**
   * U3 (spec 49 §5): `WID_BT_MANY_RANDOM` — scatter trees over the whole map
   * (tree_gui.cpp:182-186 → `PlaceTreesRandomly`, tree_cmd.cpp:359-410, already
   * ported as `TreeManager.placeTreesRandomly`). Editor-only, like upstream's
   * button, and free.
   */
  registerCommand('plant_many_random', (state) => {
    if (!state.editorMode) return;
    state.trees.placeTreesRandomly();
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
    state.spend(cost);
  });
}
