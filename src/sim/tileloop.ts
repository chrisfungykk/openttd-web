/**
 * RunTileLoop — Galois LFSR tile iteration.
 *
 * Upstream: ref/openttd @ 15.3, src/landscape.cpp:798-836.
 * Spec: docs/spec/04-trees-tileloop.md
 *
 * Every tile's loop proc runs once per 256 ticks, in a deterministic
 * pseudorandom order with tiny state (one tile index).
 */

import { GameMap, TileType } from './map';
import {
  ClearGround,
  addClearCounter,
  addClearDensity,
  getClearCounter,
  getClearDensity,
  getClearGround,
  getFieldType,
  isSnowTile,
  makeClear,
  setClearCounter,
  setFieldType,
  updateFences,
} from './clear';
import {
  RailGroundType, TrackBits, getRailGroundType, getTrackBits, isPlainRail, setRailGroundType,
} from './rail';
import { DIAGDIR_DELTAS } from './trackdir';
import { tileLoopClearAlps, tileLoopClearDesert } from './climate';
import type { LandscapeType } from './tgp';

export const TILE_UPDATE_FREQUENCY_LOG = 8; // landscape.cpp:89
export const TILE_UPDATE_FREQUENCY = 1 << TILE_UPDATE_FREQUENCY_LOG;

/** landscape.cpp:808-810 — maximal-length LFSR feedback terms, 12..24 bit. */
const FEEDBACKS = [
  0xd8f, 0x1296, 0x2496, 0x4357, 0x8679, 0x1030e, 0x206cd, 0x403fe, 0x807b8,
  0x1004b2, 0x2006a8, 0x4004b2, 0x800b87,
] as const;

export type TileLoopProc = (tile: number, tick: number) => void;

export class TileLoop {
  /** LFSR state; can't be 0. Persisted in saves (upstream _cur_tileloop_tile). */
  cur = 1;
  private readonly feedback: number;

  constructor(private map: GameMap) {
    const logY = 31 - Math.clz32(map.sizeY);
    this.feedback = FEEDBACKS[map.logX + logY - 12]!;
  }

  /**
   * One tick's worth of tile updates: size >> 8 tiles.
   * @param procs per-TileType loop procs (missing = no-op).
   */
  run(tick: number, procs: Partial<Record<TileType, TileLoopProc>>): void {
    let count = this.map.size >> TILE_UPDATE_FREQUENCY_LOG;
    let tile = this.cur;

    if (tick % TILE_UPDATE_FREQUENCY === 0) {
      procs[this.map.getTileType(0)]?.(0, tick);
      count--;
    }

    while (count-- > 0) {
      procs[this.map.getTileType(tile)]?.(tile, tick);
      tile = ((tile >>> 1) ^ (-(tile & 1) & this.feedback)) >>> 0;
    }

    this.cur = tile;
  }
}

/** Climate context for the clear tile loop (V4) — see docs/spec/45-climate.md. */
export interface ClimateContext {
  landscape: LandscapeType;
  /** Effective snow line height; only read on arctic maps. */
  snowLine: number;
  /**
   * K1: opt-in gate for UpdateFences (farmland) and TileLoop_Track fences
   * (rail). Off by default — new mechanic, must not change existing replays.
   */
  fencesEnabled?: boolean;
}

/**
 * TileLoop_Clear — clear_cmd.cpp:258-314, full port.
 *
 * Per-climate ground transition first (arctic snow, tropic desert), then the
 * counter-driven grass regrowth / field cycle. Consumes no RNG: the upstream
 * `Random()` draws in this proc live in the editor branch and the ambient
 * sound branch, neither of which we run.
 */
export function clearTileLoop(map: GameMap, t: number, climate: ClimateContext): void {
  switch (climate.landscape) {
    case 'tropic':
      tileLoopClearDesert(map, t);
      break;
    case 'arctic':
      tileLoopClearAlps(map, t, climate.snowLine);
      break;
    default:
      break;
  }

  if (isSnowTile(map, t)) return;

  switch (getClearGround(map, t)) {
    case ClearGround.Grass: {
      if (getClearDensity(map, t) === 3) return;
      // 8 visits (~2048 ticks) per density level.
      if (getClearCounter(map, t) < 7) {
        addClearCounter(map, t, 1);
        return;
      }
      setClearCounter(map, t, 0);
      addClearDensity(map, t, 1);
      break;
    }

    case ClearGround.Fields: {
      // K1: UpdateFences (clear_cmd.cpp:170-184) — always runs first,
      // unconditionally, before the counter/early-return logic below, matching
      // upstream TileLoop_Clear's CLEAR_FIELDS case ordering. Opt-in.
      if (climate.fencesEnabled) updateFences(map, t);
      if (getClearCounter(map, t) < 7) {
        addClearCounter(map, t, 1);
        return;
      }
      setClearCounter(map, t, 0);

      // Upstream also keeps a field alive while an industry owns it
      // (GetIndustryIndexOfField); we have no field ownership yet.
      const fieldType = getFieldType(map, t);
      if (fieldType >= 7) {
        makeClear(map, t, ClearGround.Grass, 2);
      } else {
        setFieldType(map, t, fieldType < 8 ? fieldType + 1 : 0);
      }
      break;
    }

    default:
      return;
  }
}

/**
 * K1: TileLoop_Track — rail_cmd.cpp:2591-2718, fence half.
 *
 * Barren -> Grass unconditionally on first visit (any rail tile, not just
 * plain track). Fence recompute only for plain/signalled track that was
 * already non-Barren. Per edge (NE/SE/SW/NW): no fence where track occupies
 * that "3-way" bundle of the edge; otherwise fence unless the neighbour tile
 * is itself Fields-less-relevant — matches upstream's OR-condition (off-map,
 * House, Industry, Road, Object-not-owned-land, TunnelBridge, or a different
 * owner). TileType.Object never occurs on any tile in this sim currently
 * (kept for fidelity, dead in practice). HalfTileWater bails to upstream's
 * TileLoop_Water, which this sim has no model for, so we just stop.
 */
const TRACK_BIT_3WAY: readonly TrackBits[] = [
  TrackBits.X | TrackBits.Upper | TrackBits.Right, // NE
  TrackBits.Y | TrackBits.Lower | TrackBits.Right, // SE
  TrackBits.X | TrackBits.Lower | TrackBits.Left, // SW
  TrackBits.Y | TrackBits.Upper | TrackBits.Left, // NW
];

const FENCE_TABLE: Record<number, RailGroundType> = {
  0: RailGroundType.Grass,
  1: RailGroundType.FenceNE,
  2: RailGroundType.FenceSE,
  4: RailGroundType.FenceSW,
  8: RailGroundType.FenceNW,
  5: RailGroundType.FenceNESW, // NE|SW
  10: RailGroundType.FenceSENW, // SE|NW
  3: RailGroundType.FenceVert1, // NE|SE
  9: RailGroundType.FenceHoriz2, // NE|NW
  6: RailGroundType.FenceHoriz1, // SE|SW
  12: RailGroundType.FenceVert2, // SW|NW
};

export function trackFenceTileLoop(map: GameMap, t: number): void {
  const oldGround = getRailGroundType(map, t);
  if (oldGround === RailGroundType.HalfTileWater) return; // no TileLoop_Water model

  let newGround = RailGroundType.Grass;

  if (isPlainRail(map, t) && oldGround !== RailGroundType.Barren) {
    const rail = getTrackBits(map, t);
    let fences = 0;
    const x = map.tileX(t);
    const y = map.tileY(t);
    for (let d = 0; d < 4; d++) {
      if ((rail & TRACK_BIT_3WAY[d]!) !== 0) continue;

      const [dx, dy] = DIAGDIR_DELTAS[d]!;
      const nx = x + dx;
      const ny = y + dy;
      let fenced: boolean;
      if (!map.isValidXY(nx, ny)) {
        fenced = true;
      } else {
        const nt = map.tileXY(nx, ny);
        const nType = map.getTileType(nt);
        fenced = nType === TileType.House
          || nType === TileType.Industry
          || nType === TileType.Road
          || nType === TileType.Object // structurally unreachable today, kept for fidelity
          || nType === TileType.TunnelBridge
          || map.m1[nt] !== map.m1[t];
      }
      if (fenced) fences |= 1 << d;
    }
    newGround = FENCE_TABLE[fences] ?? RailGroundType.Grass;
  }

  if (newGround !== oldGround) setRailGroundType(map, t, newGround);
}
