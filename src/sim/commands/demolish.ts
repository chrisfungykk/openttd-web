/**
 * Generic demolish (B2) — CmdLandscapeClear: dispatch a single-tile clear by
 * tile type to the matching remover, with refunds, house rating+permission, and
 * industry protection. Area demolish is the FSM's rect drag calling this per
 * tile. Ports landscape.cpp:679 `CmdLandscapeClear` + the per-type ClearTile_*
 * procs (clear/rail/road/town/industry). Spec docs/spec/31-build-tools.md §8.
 *
 * Determinism: `demolish` is a new command type, submitted only from the
 * demolish tool. It reuses existing removers (no new hashed state) and is absent
 * from the pinned replay corpus, so the snapshot stays byte-identical.
 */

import { registerCommand } from '../command';
import { TileType } from '../map';
import { getTrackBits, type Track } from '../rail';
import { getRoadBits } from '../road';
import { clearTileClearCost, ClearGround, makeClear } from '../clear';
import { RATING_TREE_DOWN_STEP } from '../town_authority';

// The tree-clear rating floor (matches landscape.ts clear_land).
const RATING_TREE_MINIMUM = -1000;

export function registerDemolishCommands(): void {
  registerCommand('demolish', (state, cmd) => {
    const tile = Number(cmd.payload['tile']);
    const m = state.map;
    const type = m.getTileType(tile);
    let ok = false;
    let cost = 0;

    switch (type) {
      case TileType.Clear:
        cost = clearTileClearCost(m, tile, state.prices);
        makeClear(m, tile, ClearGround.Grass, 0);
        ok = true;
        break;

      case TileType.Trees:
        cost = state.prices.get('clearTrees');
        makeClear(m, tile, ClearGround.Grass, 3);
        state.townManager.applyConstructionRating(tile, RATING_TREE_DOWN_STEP, RATING_TREE_MINIMUM);
        ok = true;
        break;

      case TileType.Railway: {
        // Remove every track present on the tile (ClearTile_Track); refund each.
        const bits = getTrackBits(m, tile);
        for (let tr = 0; tr <= 5; tr++) {
          if (bits & (1 << tr)) {
            const r = state.rail.removeSingleRail(tile, tr as Track, true);
            if (r.ok) {
              cost += r.cost;
              ok = true;
            }
          }
        }
        break;
      }

      case TileType.Road: {
        const r = state.roadBuilder.remove(tile, getRoadBits(m, tile), true);
        if (r.ok) {
          cost = r.cost;
          ok = true;
        }
        break;
      }

      case TileType.House: {
        // Local-authority permission + rating penalty (ClearTile_Town). Refusal
        // leaves the tile intact and charges nothing.
        const r = state.townManager.clearHouseTile(tile, 1);
        if (r.ok) {
          cost = r.cost;
          ok = true;
        }
        break;
      }

      case TileType.Industry:
        // Industries are protected (ClearTile_Industry): cannot be demolished.
        return;

      default:
        // Station / water / tunnel-bridge / void: no generic remover yet — the
        // structure must be removed with its own tool (later B-phases).
        return;
    }

    if (ok) state.money -= cost;
  });
}
