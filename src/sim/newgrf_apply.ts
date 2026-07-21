/**
 * NewGRF → live game wiring — P14h. Loads a GRF and applies its Action 0 train
 * property overrides to the roster the simulation buys engines from, so a loaded
 * GRF actually changes vehicle behaviour in play.
 *
 * Ties the P14a-f NewGRF stack into the running sim. Non-train features + sprite/
 * VarAction2 graphics wiring are follow-ups.
 */

import { RAIL_ENGINES } from './data/rail_engines';
import { applyTrainOverrides, parseGrf, type GrfInfo } from './newgrf';
import type { GameState } from './state';

/**
 * Parse `grfBuf` and, unless the GRF disabled itself, swap the train roster used by
 * the sim to one with the GRF's engine overrides applied. Returns the parse info.
 */
export function applyGrfToState(state: GameState, grfBuf: Uint8Array): GrfInfo {
  const info = parseGrf(grfBuf, RAIL_ENGINES);
  if (!info.disabled && info.trainOverrides.size > 0) {
    state.trainManager.roster = applyTrainOverrides(RAIL_ENGINES, info.trainOverrides);
  }
  // Record the loaded GRF so save/load can reproduce the roster on restore.
  state.loadedGrfs.push(grfBuf);
  return info;
}
