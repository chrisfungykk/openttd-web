/**
 * Tool action registry — maps a tool kind to a dry-run estimate + a commit
 * command, over the existing single-tile sim commands. Reuses each builder's
 * execute=false path for cost/validity (no new command-layer flag).
 * Spec docs/spec/31-build-tools.md §3,4. Later phases extend TOOL_ACTIONS.
 */

import type { Simulation } from '../../sim';
import { Slope } from '../../sim/map';
import type { PlaceMethod } from './place';

type SimState = Simulation['state'];
export type ToolOpts = Record<string, number>;

export interface Estimate {
  ok: boolean;
  cost: number;
  // `| undefined` so the sim builders' {ok,cost,error?} results assign directly.
  error?: string | undefined;
}

export interface Cmd {
  type: string;
  payload: Record<string, number | string>;
}

export interface ToolAction {
  method: PlaceMethod;
  /** Per-tile dry-run (tile = TileIndex). */
  estimate?: (state: SimState, tile: number, opts: ToolOpts) => Estimate;
  /** Per-tile commit command (tile = TileIndex). */
  command?: (tile: number, opts: ToolOpts) => Cmd;
  /** Whole-rect dry-run (grid coords). */
  rectEstimate?: (
    state: SimState,
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    opts: ToolOpts,
  ) => Estimate;
  /** Whole-rect commit (grid coords). */
  rectCommand?: (
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    opts: ToolOpts,
  ) => Cmd;
}

const ALL_SLOPE = Slope.N | Slope.W | Slope.E | Slope.S;

export const TOOL_ACTIONS: Record<string, ToolAction> = {
  // Raise / lower a single tile corner-set (opts.up: 1 raise, 0 lower).
  terraform: {
    method: 'point',
    estimate: (s, tile, o) => s.terraformer.terraform(tile, ALL_SLOPE, o.up === 1, false),
    command: (tile, o) => ({
      type: 'terraform',
      payload: { tile, slope: ALL_SLOPE, up: o.up ?? 1 },
    }),
  },

  // Level an area to a common height (mode: 1 raise / -1 lower / 0 level).
  level: {
    method: 'rect',
    rectEstimate: (s, x0, y0, x1, y1, o) =>
      s.terraformer.levelLand(x0, y0, x1, y1, (o.mode ?? 0) as 0 | 1 | -1, false),
    rectCommand: (x0, y0, x1, y1, o) => ({
      type: 'level_land',
      payload: { x0, y0, x1, y1, mode: o.mode ?? 0 },
    }),
  },

  // Clear/demolish (grass + trees for now; faithful CmdLandscapeClear in B2).
  clear: {
    method: 'rect',
    command: (tile) => ({ type: 'clear_land', payload: { tile } }),
  },
};
