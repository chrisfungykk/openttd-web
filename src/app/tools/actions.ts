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
  /** Whole-rect commit (grid coords). `toTile` maps grid (x,y) → TileIndex. */
  rectCommand?: (
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    opts: ToolOpts,
    toTile: (x: number, y: number) => number,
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

  // --- Rail (U2c): drives existing single-tile rail commands. ---
  rail: {
    method: 'point',
    estimate: (s, tile, o) => s.rail.buildSingleRail(tile, 0, (o.track ?? 0) as never, false),
    command: (tile, o) => ({
      type: 'build_rail',
      payload: { tile, railtype: 0, track: o.track ?? 0 },
    }),
  },
  rail_remove: {
    method: 'point',
    estimate: (s, tile, o) => s.rail.removeSingleRail(tile, (o.track ?? 0) as never, false),
    command: (tile, o) => ({ type: 'remove_rail', payload: { tile, track: o.track ?? 0 } }),
  },
  rail_depot: {
    method: 'point',
    estimate: (s, tile, o) => s.rail.buildDepot(tile, 0, o.dir ?? 0, 0, false),
    command: (tile, o) => ({
      type: 'build_rail_depot',
      payload: { tile, railtype: 0, dir: o.dir ?? 0 },
    }),
  },
  signal: {
    method: 'point',
    estimate: (s, tile, o) =>
      s.signals.build(tile, o.track ?? 0, (o.sigtype ?? 0) as never, o.oneway === 1, false),
    command: (tile, o) => ({
      type: 'build_signal',
      payload: { tile, track: o.track ?? 0, sigtype: o.sigtype ?? 0, oneway: o.oneway ?? 0 },
    }),
  },
  signal_remove: {
    method: 'point',
    estimate: (s, tile, o) => s.signals.remove(tile, o.track ?? 0, false),
    command: (tile, o) => ({ type: 'remove_signal', payload: { tile, track: o.track ?? 0 } }),
  },
  // Station: a single whole command placed at the clicked tile (opts set the
  // axis / platforms / length from the picker).
  station: {
    method: 'point',
    rectEstimate: (s, x0, y0, _x1, _y1, o) =>
      s.stationManager.build(
        x0,
        y0,
        o.axis ?? 0,
        o.platforms ?? 1,
        o.length ?? 1,
        0,
        false,
      ),
    rectCommand: (x0, y0, _x1, _y1, o) => ({
      type: 'build_station',
      payload: {
        x: x0,
        y: y0,
        axis: o.axis ?? 0,
        platforms: o.platforms ?? 1,
        length: o.length ?? 1,
        railtype: 0,
      },
    }),
  },
  // Tunnel is single-tile (auto-finds the exit).
  tunnel: {
    method: 'point',
    estimate: (s, tile) => s.tunnelBridge.buildTunnel(tile, 0, false),
    command: (tile) => ({ type: 'build_tunnel', payload: { tile, railtype: 0 } }),
  },
  // Bridge spans a line drag from start to end tile.
  bridge: {
    method: 'lineAuto',
    rectEstimate: (s, x0, y0, x1, y1, o) =>
      s.tunnelBridge.buildBridge(
        s.map.tileXY(x0, y0),
        s.map.tileXY(x1, y1),
        o.bridgeType ?? 0,
        0,
        false,
      ),
    rectCommand: (x0, y0, x1, y1, o, toTile) => ({
      type: 'build_bridge',
      payload: {
        start: toTile(x0, y0),
        end: toTile(x1, y1),
        bridgeType: o.bridgeType ?? 0,
        railtype: 0,
      },
    }),
  },

  // --- Road / tram (U2d). bits default 15 = fully-connected tile. ---
  road: {
    method: 'point',
    estimate: (s, tile, o) => s.roadBuilder.build(tile, (o.bits ?? 15) as never, false),
    command: (tile, o) => ({ type: 'build_road', payload: { tile, bits: o.bits ?? 15 } }),
  },
  road_remove: {
    method: 'point',
    estimate: (s, tile, o) => s.roadBuilder.remove(tile, (o.bits ?? 15) as never, false),
    command: (tile, o) => ({ type: 'remove_road', payload: { tile, bits: o.bits ?? 15 } }),
  },
  tram: {
    method: 'point',
    estimate: (s, tile, o) => s.roadBuilder.buildTram(tile, (o.bits ?? 15) as never, false),
    command: (tile, o) => ({ type: 'build_tram', payload: { tile, bits: o.bits ?? 15 } }),
  },
  road_depot: {
    method: 'point',
    estimate: (s, tile, o) => s.roadBuilder.buildDepot(tile, o.dir ?? 0, 0, false),
    command: (tile, o) => ({
      type: 'build_road_depot',
      payload: { tile, dir: o.dir ?? 0 },
    }),
  },
  // Bay stop (bus/truck) — no execute=false path, so no estimate (commit only).
  bay_stop: {
    method: 'point',
    command: (tile, o) => ({
      type: 'build_bay_stop',
      payload: { tile, truck: o.truck ?? 0, dir: o.dir ?? 0 },
    }),
  },

  // --- Landscape (U2d). Trees have no clean dry-run → commit only. ---
  tree: {
    method: 'rect',
    command: (tile) => ({ type: 'plant_tree', payload: { tile } }),
  },

  // --- Water (U2d). ---
  canal: {
    method: 'rect',
    estimate: (s, tile) => s.water.buildCanal(tile, false),
    command: (tile) => ({ type: 'build_canal', payload: { tile } }),
  },
  lock: {
    method: 'point',
    estimate: (s, tile, o) => s.water.buildLock(tile, o.dir ?? 0, false),
    command: (tile, o) => ({ type: 'build_lock', payload: { tile, dir: o.dir ?? 0 } }),
  },
  // Dock / airport have no execute=false path → commit only.
  dock: {
    method: 'point',
    command: (tile) => ({ type: 'build_dock', payload: { tile } }),
  },
  airport: {
    method: 'point',
    rectCommand: (x0, y0) => ({ type: 'build_airport', payload: { x: x0, y: y0 } }),
  },
};
