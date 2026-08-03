/**
 * Drag-build commands (B1): build/remove a straight LINE of rail, road/tram,
 * or signals in ONE command with a single accumulated cost and per-tile skip
 * (build what you can; the command succeeds if at least one tile was placed).
 *
 * Ports the CmdBuildRailroadTrack / CmdBuildLongRoad / CmdBuildSignalTrack
 * line-walk + "skip-and-succeed-if-any" semantics (rail_cmd.cpp:873,1255,
 * road_cmd.cpp:966,1063) over the existing single-tile builders. Straight
 * (X/Y-axis) lines only — diagonal autorail lines are a later refinement.
 *
 * Determinism: these are new command types, submitted only when the user drags.
 * They add no new hashed state and are absent from the pinned replay corpus, so
 * the determinism snapshot stays byte-identical.
 */

import { registerCommand } from '../command';
import { Track } from '../rail';
import { RoadBits } from '../road';
import type { RailType } from '../rail';
import type { SignalType } from '../signals';
import type { GameMap } from '../map';

/**
 * Tiles along the straight drag from `start` to `end`, plus the axis. Mirrors
 * the FSM's lineAuto: pick the dominant axis (|dy| < |dx| → horizontal) and walk
 * it, holding the other coordinate at the start.
 */
export function straightLineTiles(
  map: GameMap,
  start: number,
  end: number,
): { tiles: number[]; horizontal: boolean } {
  const sx = start % map.sizeX;
  const sy = (start / map.sizeX) | 0;
  const ex = end % map.sizeX;
  const ey = (end / map.sizeX) | 0;
  const horizontal = Math.abs(ey - sy) < Math.abs(ex - sx);
  const tiles: number[] = [];
  if (horizontal) {
    const step = ex >= sx ? 1 : -1;
    for (let x = sx; ; x += step) {
      if (map.isValidXY(x, sy)) tiles.push(map.tileXY(x, sy));
      if (x === ex) break;
    }
  } else {
    const step = ey >= sy ? 1 : -1;
    for (let y = sy; ; y += step) {
      if (map.isValidXY(sx, y)) tiles.push(map.tileXY(sx, y));
      if (y === ey) break;
    }
  }
  return { tiles, horizontal };
}

export function registerDragCommands(): void {
  registerCommand('build_rail_line', (state, cmd) => {
    const { tiles, horizontal } = straightLineTiles(
      state.map,
      Number(cmd.payload['start']),
      Number(cmd.payload['end']),
    );
    const railtype = 0 as RailType;
    // A single tile uses the toolbar-selected piece; a line derives from the
    // axis. R2 (spec 101 §5.1): under autorail (`auto`) even a single tile takes
    // the axis, which for a zero-length drag is X — the same first piece
    // upstream's HT_RAIL draws before the drag has a direction. Absent from
    // older replays, where it reads 0 and the behaviour is unchanged.
    const auto = Number(cmd.payload['auto'] ?? 0) !== 0;
    const track: Track =
      tiles.length <= 1 && !auto
        ? ((Number(cmd.payload['track'] ?? 0)) as Track)
        : horizontal
          ? Track.X
          : Track.Y;
    let total = 0;
    let had = false;
    for (const t of tiles) {
      const r = state.rail.buildSingleRail(t, railtype, track, true);
      if (r.ok) {
        total += r.cost;
        had = true;
      }
    }
    if (had) state.spend(total);
  });

  registerCommand('remove_rail_line', (state, cmd) => {
    const { tiles, horizontal } = straightLineTiles(
      state.map,
      Number(cmd.payload['start']),
      Number(cmd.payload['end']),
    );
    const track: Track = horizontal ? Track.X : Track.Y;
    let total = 0;
    let had = false;
    for (const t of tiles) {
      const r = state.rail.removeSingleRail(t, track, true);
      if (r.ok) {
        total += r.cost;
        had = true;
      }
    }
    if (had) state.spend(total);
  });

  registerCommand('build_long_road', (state, cmd) => {
    const { tiles, horizontal } = straightLineTiles(
      state.map,
      Number(cmd.payload['start']),
      Number(cmd.payload['end']),
    );
    const bits = (horizontal ? RoadBits.X : RoadBits.Y) as RoadBits;
    const tram = cmd.payload['tram'] === 1;
    let total = 0;
    let had = false;
    for (const t of tiles) {
      const r = tram
        ? state.roadBuilder.buildTram(t, bits, true)
        : state.roadBuilder.build(t, bits, true);
      if (r.ok) {
        total += r.cost;
        had = true;
      }
    }
    if (had) state.spend(total);
  });

  registerCommand('remove_long_road', (state, cmd) => {
    const { tiles, horizontal } = straightLineTiles(
      state.map,
      Number(cmd.payload['start']),
      Number(cmd.payload['end']),
    );
    const bits = (horizontal ? RoadBits.X : RoadBits.Y) as RoadBits;
    let total = 0;
    let had = false;
    for (const t of tiles) {
      const r = state.roadBuilder.remove(t, bits, true);
      if (r.ok) {
        total += r.cost;
        had = true;
      }
    }
    if (had) state.spend(total);
  });

  registerCommand('build_signal_line', (state, cmd) => {
    const { tiles, horizontal } = straightLineTiles(
      state.map,
      Number(cmd.payload['start']),
      Number(cmd.payload['end']),
    );
    const track: Track = horizontal ? Track.X : Track.Y;
    const sigtype = Number(cmd.payload['sigtype'] ?? 0) as SignalType;
    const oneway = cmd.payload['oneway'] === 1;
    const spacing = Math.max(1, Number(cmd.payload['spacing'] ?? 1));
    let total = 0;
    let had = false;
    for (let i = 0; i < tiles.length; i += spacing) {
      const r = state.signals.build(tiles[i]!, track, sigtype, oneway, true);
      if (r.ok) {
        total += r.cost;
        had = true;
      }
    }
    if (had) state.spend(total);
  });

  /**
   * K1: CmdRemoveSignalTrack (rail_cmd.cpp:1500-1527) — thin wrapper around
   * CmdSignalTrackHelper with remove=true, signal_density=1 (every tile, no
   * skipping), so unlike build_signal_line there is no spacing parameter.
   */
  registerCommand('remove_signal_line', (state, cmd) => {
    const { tiles, horizontal } = straightLineTiles(
      state.map,
      Number(cmd.payload['start']),
      Number(cmd.payload['end']),
    );
    const track: Track = horizontal ? Track.X : Track.Y;
    let total = 0;
    let had = false;
    for (const t of tiles) {
      const r = state.signals.remove(t, track, true);
      if (r.ok) {
        total += r.cost;
        had = true;
      }
    }
    if (had) state.spend(total);
  });
}
