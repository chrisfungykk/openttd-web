/**
 * Trackdir model — track pieces with directions.
 *
 * Upstream: ref/openttd @ 15.3
 *   src/track_type.h (Trackdir enum: X_NE=0, Y_SE=1, UPPER_E=2, LOWER_E=3,
 *   RIGHT_S=4, LEFT_S=5, X_SW=8, Y_NW=9, UPPER_W=10, LOWER_W=11,
 *   RIGHT_N=12, LEFT_N=13)
 *   src/table/track_data.h (all mapping tables — ported verbatim)
 *   src/vehicle_base.h:28-29 (TILE_AXIAL_DISTANCE 192, TILE_CORNER_DISTANCE 128)
 */

import { Slope } from './map';
import { TrackBits } from './rail';

export type Trackdir = number;
export const INVALID_TRACKDIR = 0xff;

/** DiagDirection: NE=0 SE=1 SW=2 NW=3. */
export const DIAGDIR_DELTAS: ReadonlyArray<readonly [number, number]> = [
  [-1, 0],
  [0, 1],
  [1, 0],
  [0, -1],
];

/** TrackdirToTrack: trackdir & 7. ReverseTrackdir: ^ 8. */
export const trackdirToTrack = (td: Trackdir): number => td & 7;
export const reverseTrackdir = (td: Trackdir): Trackdir => td ^ 8;
export const trackdirToTrackBits = (td: Trackdir): TrackBits => (1 << (td & 7)) as TrackBits;

/** _trackdir_to_exitdir — track_data.h:47-50. */
export const TRACKDIR_TO_EXITDIR: readonly number[] = [
  0, 1, 0, 1, 2, 1, 0, 0,
  2, 3, 3, 2, 3, 0,
];

/**
 * _exitdir_reaches_trackdirs — track_data.h:13-18.
 * Trackdirs reachable when entering the next tile moving in diagdir.
 * Trackdir numbering: track (X=0,Y=1,UPPER=2,LOWER=3,LEFT=4,RIGHT=5) + 8 for
 * reverse direction — so LEFT_S=4, RIGHT_S=5, LEFT_N=12, RIGHT_N=13.
 */
export const EXITDIR_REACHES_TRACKDIRS: readonly (readonly Trackdir[])[] = [
  [0, 3, 12], // NE: X_NE, LOWER_E, LEFT_N
  [1, 4, 2], // SE: Y_SE, LEFT_S, UPPER_E
  [8, 10, 5], // SW: X_SW, UPPER_W, RIGHT_S
  [9, 13, 11], // NW: Y_NW, RIGHT_N, LOWER_W
];

/** 8-way vehicle Direction per trackdir (N=0 NE=1 E=2 SE=3 S=4 SW=5 W=6 NW=7). */
export const TRACKDIR_TO_DIRECTION: readonly number[] = [
  1, 3, 2, 2, 4, 4, 0, 0,
  5, 7, 6, 6, 0, 0,
];

/**
 * Advance cost to traverse a piece, in GetAdvanceDistance units
 * (192 per step axial, 256 per step corner-crossing; X/Y = 16 steps,
 * corner pieces = 8 steps).
 */
export function pieceAdvanceCost(td: Trackdir): number {
  const track = td & 7;
  return track <= 1 ? 16 * 192 : 8 * 256;
}

/** YAPF path cost per piece (pathfinder_type.h:16-19). */
export function pieceYapfCost(td: Trackdir): number {
  const track = td & 7;
  return track <= 1 ? 100 : 71;
}

/**
 * _uphill_trackdirs — track_data.h:87-119. Indexed by slope; bitmask of
 * trackdirs that go uphill on that slope. Stored as arrays of trackdirs.
 */
const UPHILL: ReadonlyArray<readonly Trackdir[]> = (() => {
  const t: Trackdir[][] = Array.from({ length: 31 }, () => []);
  t[Slope.W] = [8, 9]; // X_SW, Y_NW
  t[Slope.S] = [8, 1]; // X_SW, Y_SE
  t[Slope.S | Slope.W] = [8];
  t[Slope.E] = [0, 1]; // X_NE, Y_SE
  t[Slope.S | Slope.E] = [1];
  t[Slope.N] = [0, 9];
  t[Slope.N | Slope.W] = [9];
  t[Slope.N | Slope.E] = [0];
  t[Slope.Steep | Slope.S | Slope.W | Slope.E] = [8, 1]; // STEEP_S
  t[Slope.Steep | Slope.N | Slope.S | Slope.W] = [8, 9]; // STEEP_W
  t[Slope.Steep | Slope.N | Slope.W | Slope.E] = [0, 9]; // STEEP_N
  t[Slope.Steep | Slope.N | Slope.S | Slope.E] = [0, 1]; // STEEP_E
  return t;
})();

/** Slope direction for a vehicle on `slope` moving along `td`: +1 up, -1 down, 0 level. */
export function slopeDirOfTrackdir(slope: Slope, td: Trackdir): number {
  const list = UPHILL[slope];
  if (!list) return 0;
  if (list.includes(td)) return 1;
  if (list.includes(reverseTrackdir(td))) return -1;
  return 0;
}
