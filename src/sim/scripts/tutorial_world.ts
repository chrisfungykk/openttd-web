/**
 * The tutorial's view of the world (P4, spec 64 §2).
 *
 * Kept apart from `tutorial.ts` so the step machine stays pure and testable
 * against a plain snapshot, while this one knows where each number lives.
 */

import { TileType } from '../map';
import type { GameState } from '../state';
import type { TutorialWorld } from './tutorial';

export { tickTutorial, startTutorial, stopTutorial, currentHighlight } from './tutorial';

/**
 * Count the rail tiles the player has laid.
 *
 * A full-map scan, but the tutorial ticks monthly and stops after step 1, so it
 * runs a handful of times on an opt-in path — cheaper than threading a counter
 * through every rail command for a number nothing else needs. Memoised on the
 * tick so a same-tick re-read is free.
 */
let railCache: { tick: number; count: number } = { tick: -1, count: 0 };

function railTiles(state: GameState): number {
  if (railCache.tick === state.tick) return railCache.count;
  let n = 0;
  const map = state.map;
  for (let t = 0; t < map.size; t++) {
    if (map.getTileType(t) === TileType.Railway) n++;
  }
  railCache = { tick: state.tick, count: n };
  return n;
}

/** Snapshot the world for the tutorial's predicates. */
export function tutorialWorld(state: GameState): TutorialWorld {
  const trains = [...state.trainManager.trains.values()];
  return {
    railTiles: railTiles(state),
    stations: state.stationManager.stations.size,
    depots: state.nextDepotId - 1,
    vehicles: trains.length,
    vehiclesWithOrders: trains.filter((t) => t.orders.length > 0).length,
    // The last completed quarter's net, as the ledger records it.
    lastQuarterIncome: (state.ledger.old[0]?.income ?? 0) + (state.ledger.old[0]?.expenses ?? 0),
  };
}
