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
import { ClearGround, getClearDensity, getClearGround } from './clear';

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

/**
 * TileLoop_Clear grass regrowth (clear_cmd.cpp TileLoop_Clear, simplified to
 * the temperate path): bare/partial grass grows toward density 3; other
 * grounds' transitions (snow, desert cycles, field farming) arrive P8/P9.
 * Upstream grows when update counter cycles — approximated per visit here,
 * matching the every-256-ticks cadence.
 */
export function clearTileLoop(map: GameMap, t: number, tick: number): void {
  const ground = getClearGround(map, t);
  if (ground !== ClearGround.Grass) return;
  const density = getClearDensity(map, t);
  if (density < 3) {
    const cycle = (11 * map.tileX(t) + 9 * map.tileY(t) + (tick >>> 8)) >>> 0;
    if ((cycle & 7) === 7) {
      map.m5[t] = (map.m5[t]! & 0xfc) | (density + 1);
    }
  }
}
