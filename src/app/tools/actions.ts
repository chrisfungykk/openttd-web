/**
 * Tool action registry — maps a tool kind to a dry-run estimate + a commit
 * command, over the existing single-tile sim commands. Reuses each builder's
 * execute=false path for cost/validity (no new command-layer flag).
 * Spec docs/spec/31-build-tools.md §3,4. Later phases extend TOOL_ACTIONS.
 */

import type { Simulation } from '../../sim';
import { Slope } from '../../sim/map';
import { straightLineTiles } from '../../sim/commands/drag';
import { INDUSTRY_SPECS } from '../../sim/data/industries';
import { dragSize } from '../../ui/pickers/station_picker';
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

/**
 * Estimate a straight drag line by dry-running a per-tile builder along it.
 * `ok` = at least one tile is buildable (matches the command's succeed-if-any),
 * cost = sum of buildable tiles. Used for the ghost colour + cost readout.
 */
function lineEstimate(
  s: SimState,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  perTile: (s: SimState, tile: number, horizontal: boolean, single: boolean) => Estimate,
): Estimate {
  const { tiles, horizontal } = straightLineTiles(s.map, s.map.tileXY(x0, y0), s.map.tileXY(x1, y1));
  const single = tiles.length <= 1;
  let cost = 0;
  let ok = false;
  let error: string | undefined;
  for (const t of tiles) {
    const e = perTile(s, t, horizontal, single);
    if (e.ok) {
      cost += e.cost;
      ok = true;
    } else {
      error = error ?? e.error;
    }
  }
  return ok ? { ok, cost } : { ok: false, cost, error };
}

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

  // Generic demolish (B2): dispatches by tile type — clear/trees, own rail/road
  // (refund), houses (rating+permission); industries protected. Area = rect drag.
  clear: {
    method: 'rect',
    command: (tile) => ({ type: 'demolish', payload: { tile } }),
  },

  // --- Rail. B1: single-command drag lines (single click = 1 tile). ---
  rail: {
    method: 'lineAuto',
    // R2 (spec 101 §5.1): `auto` is autorail — take the track piece from the
    // drag's dominant axis even for a single tile, instead of the toolbar's
    // selected piece. Upstream's HT_RAIL does the same; the axis is already
    // computed by `lineAuto` and by `straightLineTiles`, so autorail is a tool
    // option rather than a new command. A one-tile drag has no direction yet,
    // so it falls back to X — which is what upstream draws first too.
    rectEstimate: (s, x0, y0, x1, y1, o) =>
      lineEstimate(s, x0, y0, x1, y1, (st, t, horiz, single) =>
        st.rail.buildSingleRail(
          t, 0,
          (single && !o.auto ? (o.track ?? 0) : horiz ? 0 : 1) as never,
          false,
        ),
      ),
    rectCommand: (x0, y0, x1, y1, o, toTile) => ({
      type: 'build_rail_line',
      payload: {
        start: toTile(x0, y0), end: toTile(x1, y1),
        track: o.track ?? 0, auto: o.auto ?? 0,
      },
    }),
  },
  rail_remove: {
    method: 'lineAuto',
    rectEstimate: (s, x0, y0, x1, y1) =>
      lineEstimate(s, x0, y0, x1, y1, (st, t, horiz) =>
        st.rail.removeSingleRail(t, (horiz ? 0 : 1) as never, false),
      ),
    rectCommand: (x0, y0, x1, y1, _o, toTile) => ({
      type: 'remove_rail_line',
      payload: { start: toTile(x0, y0), end: toTile(x1, y1) },
    }),
  },
  rail_depot: {
    method: 'point',
    estimate: (s, tile, o) => s.rail.buildDepot(tile, 0, o.dir ?? 0, 0, false),
    command: (tile, o) => ({
      type: 'build_rail_depot',
      payload: { tile, railtype: 0, dir: o.dir ?? 0 },
    }),
  },
  // B1: drag signals along a track with auto-fill spacing.
  signal: {
    method: 'lineAuto',
    rectEstimate: (s, x0, y0, x1, y1, o) =>
      lineEstimate(s, x0, y0, x1, y1, (st, t, horiz) =>
        st.signals.build(t, horiz ? 0 : 1, (o.sigtype ?? 0) as never, o.oneway === 1, false),
      ),
    rectCommand: (x0, y0, x1, y1, o, toTile) => ({
      type: 'build_signal_line',
      payload: {
        start: toTile(x0, y0),
        end: toTile(x1, y1),
        sigtype: o.sigtype ?? 0,
        oneway: o.oneway ?? 0,
        spacing: o.spacing ?? 1,
      },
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
  // B5: road/tram tunnel (single-tile) + bridge (line drag).
  road_tunnel: {
    method: 'point',
    estimate: (s, tile, o) => s.tunnelBridge.buildRoadTunnel(tile, o.tram === 1, false),
    command: (tile, o) => ({
      type: 'build_road_tunnel',
      payload: { tile, tram: o.tram ?? 0 },
    }),
  },
  road_bridge: {
    method: 'lineAuto',
    rectEstimate: (s, x0, y0, x1, y1, o) =>
      s.tunnelBridge.buildRoadBridge(
        s.map.tileXY(x0, y0),
        s.map.tileXY(x1, y1),
        o.bridgeType ?? 0,
        o.tram === 1,
        false,
      ),
    rectCommand: (x0, y0, x1, y1, o, toTile) => ({
      type: 'build_road_bridge',
      payload: {
        start: toTile(x0, y0),
        end: toTile(x1, y1),
        bridgeType: o.bridgeType ?? 0,
        tram: o.tram ?? 0,
      },
    }),
  },

  // B4: orderable rail waypoint (on plain rail) + water buoy (on water).
  rail_waypoint: {
    method: 'point',
    estimate: (s, tile, o) => s.stationManager.buildRailWaypoint(tile, o.axis ?? 0, false),
    command: (tile, o) => ({
      type: 'build_rail_waypoint',
      payload: { tile, axis: o.axis ?? 0 },
    }),
  },
  buoy: {
    method: 'point',
    estimate: (s, tile) => s.stationManager.buildBuoy(tile, false),
    command: (tile) => ({ type: 'build_buoy', payload: { tile } }),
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

  // --- Road / tram. B1: drag lays a straight connected line (axis bits). ---
  road: {
    method: 'lineAuto',
    rectEstimate: (s, x0, y0, x1, y1) =>
      lineEstimate(s, x0, y0, x1, y1, (st, t, horiz) =>
        st.roadBuilder.build(t, (horiz ? 10 : 5) as never, false),
      ),
    rectCommand: (x0, y0, x1, y1, _o, toTile) => ({
      type: 'build_long_road',
      payload: { start: toTile(x0, y0), end: toTile(x1, y1) },
    }),
  },
  road_remove: {
    method: 'lineAuto',
    rectEstimate: (s, x0, y0, x1, y1) =>
      lineEstimate(s, x0, y0, x1, y1, (st, t, horiz) =>
        st.roadBuilder.remove(t, (horiz ? 10 : 5) as never, false),
      ),
    rectCommand: (x0, y0, x1, y1, _o, toTile) => ({
      type: 'remove_long_road',
      payload: { start: toTile(x0, y0), end: toTile(x1, y1) },
    }),
  },
  tram: {
    method: 'lineAuto',
    rectEstimate: (s, x0, y0, x1, y1) =>
      lineEstimate(s, x0, y0, x1, y1, (st, t, horiz) =>
        st.roadBuilder.buildTram(t, (horiz ? 10 : 5) as never, false),
      ),
    rectCommand: (x0, y0, x1, y1, _o, toTile) => ({
      type: 'build_long_road',
      payload: { start: toTile(x0, y0), end: toTile(x1, y1), tram: 1 },
    }),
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
  // B3: drive-through stop (bus/truck) along an axis; RVs pass through.
  drive_through_stop: {
    method: 'point',
    command: (tile, o) => ({
      type: 'build_drive_through_stop',
      payload: { tile, truck: o.truck ?? 0, axis: o.axis ?? 0 },
    }),
  },
  // B3: one-way road — cycles the tile's DisallowedRoadDirections.
  road_oneway: {
    method: 'point',
    command: (tile) => ({ type: 'toggle_road_oneway', payload: { tile } }),
  },

  // --- Landscape (U2d). Trees have no clean dry-run → commit only. ---
  tree: {
    method: 'rect',
    command: (tile) => ({ type: 'plant_tree', payload: { tile } }),
  },

  // --- B6: signs + land purchase. ---
  sign: {
    method: 'point',
    command: (tile) => ({ type: 'place_sign', payload: { tile, text: 'Sign' } }),
  },
  buy_land: {
    method: 'rect',
    estimate: (s, tile) => ({ ok: !s.land.isOwned(tile), cost: s.prices.computeBase(200) }),
    command: (tile) => ({ type: 'buy_land', payload: { tile } }),
  },
  // W4: place the company HQ.
  hq: {
    method: 'point',
    command: (tile) => ({ type: 'build_hq', payload: { tile } }),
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
    rectCommand: (x0, y0, _x1, _y1, o) => ({
      type: 'build_airport',
      payload: { x: x0, y: y0, type: o.type ?? 0 },
    }),
  },

  // U3 (spec 49 §1): drag-n-drop station sizing (`PLATFORM_DRAG_N_DROP`). The
  // rect the user drags *is* the station: `dragSize` (rail_gui.cpp:205-213)
  // derives platforms/length from it, swapped by axis and clamped to 1..7.
  station_drag: {
    method: 'rect',
    rectEstimate: (s, x0, y0, x1, y1, o) => {
      const axis = (o.axis ?? 0) as 0 | 1;
      const { platforms, length } = dragSize(axis, x0, y0, x1, y1);
      // The drag rect can start at any corner; the station always builds from
      // its north-west tile, as the point tool does.
      return s.stationManager.build(
        Math.min(x0, x1), Math.min(y0, y1), axis, platforms, length, 0, false,
      );
    },
    rectCommand: (x0, y0, x1, y1, o) => {
      const axis = (o.axis ?? 0) as 0 | 1;
      const { platforms, length } = dragSize(axis, x0, y0, x1, y1);
      return {
        type: 'build_station',
        payload: {
          x: Math.min(x0, x1), y: Math.min(y0, y1),
          axis, platforms, length, railtype: 0,
        },
      };
    },
  },

  // U3 (spec 49 §5): forest-group planting. The picker's forest modes place a
  // group per click rather than dragging a rect, so this is a point tool over
  // the `plant_forest` command.
  tree_forest: {
    method: 'point',
    command: (tile, o) => ({
      type: 'plant_forest',
      payload: {
        tile,
        radius: o.radius ?? 5,
        count: o.count ?? 5,
        type: o.type ?? 0xff,
      },
    }),
  },

  // --- E3: scenario editor hand-placement (free in editor mode). ---
  // U3 (spec 49 §7): the found-town window supplies size / city / layout; the
  // command falls back to its pre-U3 seeding when they are absent, so the
  // editor's plain button is unchanged.
  // Q8 (spec 99): the editor's house and river brushes. Both are point tools
  // and both refuse outside editor mode in the command, so an accidental
  // binding in a normal game is a no-op rather than an error.
  place_house: {
    method: 'point',
    command: (tile, o) => ({ type: 'place_house', payload: { tile, house: o.house ?? 0 } }),
  },
  build_river: {
    // A free-direction line, because a river is a line: painting one tile at
    // a time would be unusable for the thing this tool exists to draw.
    method: 'lineAuto',
    command: (tile) => ({ type: 'build_river', payload: { tile } }),
  },
  place_town: {
    method: 'point',
    command: (tile, o) =>
      o.size === undefined
        ? { type: 'place_town', payload: { tile } }
        : {
            type: 'place_town',
            payload: { tile, size: o.size, city: o.city ?? 0, layout: o.layout ?? 0 },
          },
  },
  // S6 (spec 60 §1): place a generic object (transmitter / lighthouse). Opts
  // carry the ObjectType id; scenario-only specs are enforced by the command.
  build_object: {
    method: 'point',
    rectCommand: (x0, y0, _x1, _y1, o) => ({
      type: 'build_object',
      payload: { x: x0, y: y0, type: o.type ?? 0, view: o.view ?? 0 },
    }),
  },
  // S6: a two-tile ship depot along the dragged axis.
  build_ship_depot: {
    method: 'point',
    rectCommand: (x0, y0, _x1, _y1, o) => ({
      type: 'build_ship_depot',
      payload: { x: x0, y: y0, axis: o.axis ?? 0 },
    }),
  },
  // S6: convert every rail tile in the dragged box to the chosen type.
  convert_rail: {
    method: 'rect',
    rectCommand: (x0, y0, x1, y1, o) => ({
      type: 'convert_rail',
      payload: { x0, y0, x1, y1, type: o.type ?? 0 },
    }),
  },
  // R2 (spec 101 §5.2): `convert_road` has been registered since K1
  // (sim/commands/objects.ts:101) and had no button anywhere. `rtt` picks road
  // (0) or tram (1); the command walks the box and validates ownership.
  convert_road: {
    method: 'rect',
    rectCommand: (x0, y0, x1, y1, o) => ({
      type: 'convert_road',
      payload: { x0, y0, x1, y1, rtt: o.rtt ?? 0 },
    }),
  },
  // R2 (spec 101 §5.3): likewise `build_aqueduct` (sim/commands/water.ts:26).
  // A canal carried over a valley is a line between two ramps, so it drags like
  // a bridge rather than placing per tile.
  aqueduct: {
    method: 'lineAuto',
    rectEstimate: (s, x0, y0, x1, y1) =>
      s.tunnelBridge.buildAqueduct(s.map.tileXY(x0, y0), s.map.tileXY(x1, y1), false),
    rectCommand: (x0, y0, x1, y1, _o, toTile) => ({
      type: 'build_aqueduct',
      payload: { start: toTile(x0, y0), end: toTile(x1, y1) },
    }),
  },
  place_industry: {
    method: 'point',
    // spec chosen via the editor toolbar → EDITOR_INDUSTRY_SPECS[o.spec].
    rectCommand: (x0, y0, _x1, _y1, o) => ({
      type: 'place_industry',
      payload: { x: x0, y: y0, specId: EDITOR_INDUSTRY_SPECS[o.spec ?? 0] ?? 'coal_mine' },
    }),
  },
  // U3 (spec 49 §6): fund an industry from the fund window. Opts carry an index
  // into the *full* INDUSTRY_SPECS list (the editor toolbar's own tool indexes
  // its shorter hand-placement subset instead).
  fund_industry: {
    method: 'point',
    rectCommand: (x0, y0, _x1, _y1, o) => ({
      type: 'place_industry',
      payload: {
        x: x0,
        y: y0,
        specId: INDUSTRY_SPECS[o.spec ?? 0]?.id ?? 'coal_mine',
      },
    }),
  },
};

/** E3: the industries the editor toolbar can hand-place (by `o.spec` index). */
export const EDITOR_INDUSTRY_SPECS = [
  'coal_mine', 'power_station', 'sawmill', 'forest', 'oil_refinery',
  'farm', 'factory', 'steel_mill', 'oil_wells', 'bank',
] as const;
