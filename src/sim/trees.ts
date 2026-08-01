/**
 * Trees — placement, worldgen, growth.
 *
 * Upstream: ref/openttd @ 15.3, src/tree_cmd.cpp + src/tree_map.h.
 * Spec: docs/spec/04-trees-tileloop.md
 *
 * P2 scope: temperate-first; arctic snow / tropic desert ground transitions
 * arrive with the climate pass (P8). Growth/spread logic is complete.
 */

import { GameMap, Slope, TileType, TropicZone } from './map';
import type { Randomizer } from './random';
import {
  ClearGround,
  getClearDensity,
  getClearGround,
  isSnowTile,
  makeClear,
  makeSnow,
} from './clear';
import type { LandscapeType } from './tgp';

/** tree_map.h:26-44 */
export const TREE_TEMPERATE = 0x00;
export const TREE_SUB_ARCTIC = 0x0c;
export const TREE_RAINFOREST = 0x14;
export const TREE_CACTUS = 0x1b;
export const TREE_SUB_TROPICAL = 0x1c;
export const TREE_TOYLAND = 0x20;
export const TREE_INVALID = 0xff;

const TREE_COUNT_TEMPERATE = TREE_SUB_ARCTIC - TREE_TEMPERATE; // 12
const TREE_COUNT_SUB_ARCTIC = TREE_RAINFOREST - TREE_SUB_ARCTIC; // 8
const TREE_COUNT_RAINFOREST = TREE_CACTUS - TREE_RAINFOREST; // 7
const TREE_COUNT_SUB_TROPICAL = TREE_TOYLAND - TREE_SUB_TROPICAL; // 4
const TREE_COUNT_TOYLAND = 9;

/** tree_map.h TreeGround. */
export enum TreeGround {
  Grass = 0,
  Rough = 1,
  SnowDesert = 2,
  Shore = 3,
  RoughSnow = 4,
}

/** TreeGrowthStage. */
export enum TreeGrowth {
  Growing1 = 0,
  Growing2 = 1,
  Growing3 = 2,
  Grown = 3,
  Dying1 = 4,
  Dying2 = 5,
  Dead = 6,
}

const DEFAULT_TREE_STEPS = 1000; // tree_cmd.cpp:47
const DEFAULT_RAINFOREST_TREE_STEPS = 15000; // :48

// --- Tile accessors (tree_map.h) -----------------------------------------

export function getTreeType(map: GameMap, t: number): number {
  return map.m3[t]!;
}
export function getTreeCount(map: GameMap, t: number): number {
  return ((map.m5[t]! >> 6) & 0x3) + 1;
}
export function addTreeCount(map: GameMap, t: number, d: number): void {
  map.m5[t] = map.m5[t]! + (d << 6);
}
export function getTreeGrowth(map: GameMap, t: number): TreeGrowth {
  return (map.m5[t]! & 0x7) as TreeGrowth;
}
export function setTreeGrowth(map: GameMap, t: number, g: TreeGrowth): void {
  map.m5[t] = (map.m5[t]! & 0xf8) | g;
}
export function addTreeGrowth(map: GameMap, t: number, d: number): void {
  map.m5[t] = map.m5[t]! + d;
}
export function getTreeGround(map: GameMap, t: number): TreeGround {
  return ((map.m2[t]! >> 6) & 0x7) as TreeGround;
}
export function getTreeDensity(map: GameMap, t: number): number {
  return (map.m2[t]! >> 4) & 0x3;
}
export function setTreeGroundDensity(map: GameMap, t: number, g: TreeGround, d: number): void {
  map.m2[t] = (g << 6) | (d << 4);
}

/** MakeTree — tree_map.h:244-256. */
export function makeTree(
  map: GameMap,
  t: number,
  type: number,
  count: number,
  growth: TreeGrowth,
  ground: TreeGround,
  density: number,
): void {
  map.setTileType(t, TileType.Trees);
  map.m1[t] = 0;
  map.m2[t] = (ground << 6) | (density << 4);
  map.m3[t] = type;
  map.m4[t] = 0;
  map.m5[t] = (count << 6) | growth;
  map.m6[t] = 0;
  map.m7[t] = 0;
  map.m8[t] = 0;
}

/**
 * U3 (spec 49 §5): one offset of the quasi-normal distribution
 * `PlaceTreeGroupAroundTile` uses (tree_cmd.cpp:431-436) — the four bytes of one
 * random word are summed, scaled by `radius / 512`, and shifted to a range of
 * `[-radius, radius)`. Pure in the random word so the distribution is
 * oracle-testable and the caller owns the draw source.
 */
export function forestOffset(rand: number, radius: number): number {
  const r = rand >>> 0;
  const dist = (r & 0xff) + ((r >>> 8) & 0xff) + ((r >>> 16) & 0xff) + ((r >>> 24) & 0xff);
  return Math.trunc((dist * radius) / 512) - radius;
}

// --- Logic ----------------------------------------------------------------

export class TreeManager {
  constructor(
    private map: GameMap,
    private rng: Randomizer,
    private landscape: LandscapeType = 'temperate',
  ) {}

  /**
   * V4: the effective snow line, set by the owner (GameState) on arctic maps.
   * Upstream reads `GetSnowLine()` globally (landscape.cpp:602-609).
   */
  snowLine = 0;

  /** GetRandomTreeType — tree_cmd.cpp:130-149. */
  randomTreeType(tile: number, seed: number): number {
    switch (this.landscape) {
      case 'temperate':
        return Math.trunc((seed * TREE_COUNT_TEMPERATE) / 256) + TREE_TEMPERATE;
      case 'arctic':
        return Math.trunc((seed * TREE_COUNT_SUB_ARCTIC) / 256) + TREE_SUB_ARCTIC;
      case 'tropic':
        switch (this.map.getTropicZone(tile)) {
          case TropicZone.Normal:
            return Math.trunc((seed * TREE_COUNT_SUB_TROPICAL) / 256) + TREE_SUB_TROPICAL;
          case TropicZone.Desert:
            return seed > 12 ? TREE_INVALID : TREE_CACTUS;
          default:
            return Math.trunc((seed * TREE_COUNT_RAINFOREST) / 256) + TREE_RAINFOREST;
        }
      case 'toyland':
        return Math.trunc((seed * TREE_COUNT_TOYLAND) / 256) + TREE_TOYLAND;
    }
  }

  /** CanPlantTreesOnTile — tree_cmd.cpp:59-71. */
  canPlantOnTile(t: number, allowDesert: boolean): boolean {
    const type = this.map.getTileType(t);
    if (type === TileType.Water) {
      // Upstream: IsCoast && !IsSlopeWithOneCornerRaised. P2 water encoding:
      // m5=1 marks shore; one-corner-raised shores excluded.
      if (this.map.m5[t] !== 1) return false;
      const { slope } = this.map.tileSlope(t);
      const oneCorner = slope === Slope.N || slope === Slope.E || slope === Slope.S || slope === Slope.W;
      return !oneCorner;
    }
    if (type === TileType.Clear) {
      const g = getClearGround(this.map, t);
      return g !== ClearGround.Fields && g !== ClearGround.Rocks && (allowDesert || g !== ClearGround.Desert);
    }
    return false;
  }

  /** PlantTreesOnTile — tree_cmd.cpp:84-117. */
  plantTreesOnTile(t: number, treetype: number, count: number, growth: TreeGrowth): void {
    let ground: TreeGround;
    let density = 3;

    const type = this.map.getTileType(t);
    if (type === TileType.Water) {
      ground = TreeGround.Shore;
    } else {
      const cg = getClearGround(this.map, t);
      // Upstream keys the snowy case off IsSnowTile (the m3 overlay bit),
      // not a ground value — tree_cmd.cpp:84-117 / clear_map.h:28-32.
      if (isSnowTile(this.map, t)) {
        ground = cg === ClearGround.Rough ? TreeGround.RoughSnow : TreeGround.SnowDesert;
      } else if (cg === ClearGround.Grass) {
        ground = TreeGround.Grass;
      } else if (cg === ClearGround.Rough) {
        ground = TreeGround.Rough;
      } else {
        ground = TreeGround.SnowDesert;
      }
      if (cg !== ClearGround.Rough) density = getClearDensity(this.map, t);
    }

    makeTree(this.map, t, treetype, count, growth, ground, density);
  }

  /** PlaceTree — tree_cmd.cpp:161-178. r = a full Random() draw. */
  placeTree(t: number, r: number): void {
    const type = this.randomTreeType(t, (r >>> 24) & 0xff);
    if (type === TREE_INVALID) return;
    this.plantTreesOnTile(t, type, (r >>> 22) & 0x3, Math.min((r >>> 16) & 0x7, 6) as TreeGrowth);
    const ground = getTreeGround(this.map, t);
    if (ground !== TreeGround.SnowDesert && ground !== TreeGround.RoughSnow && ground !== TreeGround.Shore) {
      setTreeGroundDensity(this.map, t, ((r >>> 28) & 0x1) as TreeGround, 3);
    }
  }

  /** ScaleBySize — map_func.h:340-345. */
  private scaleBySize(n: number): number {
    const shift = this.map.logX + (31 - Math.clz32(this.map.sizeY)) - 12;
    return Math.ceil((n << shift) / 16);
  }

  /** GetTileZ equivalent for tree gen — min corner height. */
  private tileZ(t: number): number {
    return this.map.tileSlope(t).minH;
  }

  /** PlaceTreeAtSameHeight — tree_cmd.cpp:330-352. */
  private placeTreeAtSameHeight(tile: number, height: number): void {
    for (let i = 0; i < DEFAULT_TREE_STEPS; i++) {
      const r = this.rng.next();
      const x = ((r & 0x1f) >>> 0) - 16;
      const y = (((r >>> 8) & 0x1f) >>> 0) - 16;
      const tx = this.map.tileX(tile) + x;
      const ty = this.map.tileY(tile) + y;
      if (!this.map.isValidXY(tx, ty)) continue;
      if (Math.abs(x) + Math.abs(y) > 16) continue;
      const cur = this.map.tileXY(tx, ty);
      if (!this.canPlantOnTile(cur, true)) continue;
      if (Math.abs(this.tileZ(cur) - height) > 2) continue;
      this.placeTree(cur, r);
      break;
    }
  }

  /** PlaceTreesRandomly — tree_cmd.cpp:359-410 (improved placer). */
  placeTreesRandomly(): void {
    let i = this.scaleBySize(DEFAULT_TREE_STEPS);
    do {
      const r = this.rng.next();
      const tile = r & (this.map.size - 1); // WrapToMap
      if (this.canPlantOnTile(tile, true)) {
        this.placeTree(tile, r);
        // improved placer: cluster by height
        const ht = this.tileZ(tile);
        let j = ht * 2;
        while (j--) {
          this.placeTreeAtSameHeight(tile, ht);
        }
      }
    } while (--i);

    // Rainforest pass — tree_cmd.cpp:392-406.
    if (this.landscape === 'tropic') {
      let k = this.scaleBySize(DEFAULT_RAINFOREST_TREE_STEPS);
      do {
        const r = this.rng.next();
        const tile = r & (this.map.size - 1); // RandomTileSeed
        if (
          this.map.getTropicZone(tile) === TropicZone.Rainforest &&
          this.canPlantOnTile(tile, false)
        ) {
          this.placeTree(tile, r);
        }
      } while (--k);
    }
  }

  /**
   * GenerateTrees — tree_cmd.cpp:469-493, TP_IMPROVED default.
   * Group placement (star polygons) simplified: upstream uses float sin/cos
   * for the grove shape (visual only, no game-state effect beyond placement);
   * we keep the identical RNG draw count for the harmonics to stay
   * stream-compatible, then use the same point-in-polygon test.
   */
  generateTrees(): void {
    const rounds = this.landscape === 'arctic' ? 4 : 2;
    const numGroups =
      this.landscape !== 'toyland' ? this.scaleBySize(((this.rng.next() & 0x1f) >>> 0) + 25) : 0;

    if (numGroups !== 0) this.placeTreeGroups(numGroups);

    for (let i = 0; i < rounds; i++) {
      this.placeTreesRandomly();
    }
  }

  /** PlaceTreeGroups — tree_cmd.cpp:290-324. */
  private placeTreeGroups(numGroups: number): void {
    const GROVE_RADIUS = 16;
    const GROVE_SEGMENTS = 16;
    let n = numGroups;
    do {
      const centerTile = this.rng.next() & (this.map.size - 1);

      // CreateRandomStarShapedPolygon: 4 harmonics, phase from Random()
      const PHASE_DIVISOR = 0x7fffffff / (Math.PI * 2);
      const harmonics = [
        { amplitude: GROVE_RADIUS / 2, phase: this.rng.next() / PHASE_DIVISOR, frequency: 1 },
        { amplitude: GROVE_RADIUS / 4, phase: this.rng.next() / PHASE_DIVISOR, frequency: 2 },
        { amplitude: GROVE_RADIUS / 8, phase: this.rng.next() / PHASE_DIVISOR, frequency: 3 },
        { amplitude: GROVE_RADIUS / 16, phase: this.rng.next() / PHASE_DIVISOR, frequency: 4 },
      ];
      const shape: Array<{ x: number; y: number }> = [];
      let theta = 0;
      const step = (Math.PI * 2) / GROVE_SEGMENTS;
      for (let s = 0; s < GROVE_SEGMENTS; s++) {
        let deviation = 0;
        for (const h of harmonics) {
          deviation += Math.sin((theta + h.phase) * h.frequency) * h.amplitude;
        }
        const adjustedRadius = GROVE_RADIUS / 2 + deviation / 2;
        shape.push({ x: Math.trunc(Math.cos(theta) * adjustedRadius), y: Math.trunc(Math.sin(theta) * adjustedRadius) });
        theta += step;
      }

      for (let i = 0; i < DEFAULT_TREE_STEPS; i++) {
        const r = this.rng.next();
        const x = (r & 0x1f) - GROVE_RADIUS;
        const y = ((r >>> 8) & 0x1f) - GROVE_RADIUS;
        const cx = this.map.tileX(centerTile) + x;
        const cy = this.map.tileY(centerTile) + y;
        if (!this.map.isValidXY(cx, cy)) continue;
        const cur = this.map.tileXY(cx, cy);
        if (!this.canPlantOnTile(cur, true)) continue;
        if (!this.pointInStarPolygon(x, y, shape)) continue;
        this.placeTree(cur, r);
      }
    } while (--n);
  }

  /** IsPointInStarShapedPolygon — tree_cmd.cpp:251-282. */
  private pointInStarPolygon(x: number, y: number, shape: Array<{ x: number; y: number }>): boolean {
    const inTriangle = (
      px: number, py: number,
      v1: { x: number; y: number }, v2: { x: number; y: number }, v3: { x: number; y: number },
    ): boolean => {
      const s = (v1.x - v3.x) * (py - v3.y) - (v1.y - v3.y) * (px - v3.x);
      const t = (v2.x - v1.x) * (py - v1.y) - (v2.y - v1.y) * (px - v1.x);
      if ((s < 0) !== (t < 0) && s !== 0 && t !== 0) return false;
      const d = (v3.x - v2.x) * (py - v2.y) - (v3.y - v2.y) * (px - v2.x);
      return (d < 0) === (s + t <= 0);
    };
    for (let i = 0; i < shape.length; i++) {
      const v1 = shape[i]!;
      const v2 = shape[(i + 1) % shape.length]!;
      if (inTriangle(x, y, v1, v2, { x: 0, y: 0 })) return true;
    }
    return false;
  }

  /**
   * TileLoopTreesDesert — tree_cmd.cpp:748-773. Desert-zoned tree tiles hold
   * the snow/desert ground art; rainforest only plays ambient sound upstream.
   */
  private tileLoopTreesDesert(t: number): void {
    if (this.map.getTropicZone(t) !== TropicZone.Desert) return;
    if (getTreeGround(this.map, t) !== TreeGround.SnowDesert) {
      setTreeGroundDensity(this.map, t, TreeGround.SnowDesert, 3);
    }
  }

  /** TileLoopTreesAlps — tree_cmd.cpp:775-804. */
  private tileLoopTreesAlps(t: number): void {
    const k = this.tileZ(t) - this.snowLine + 1;

    if (k < 0) {
      switch (getTreeGround(this.map, t)) {
        case TreeGround.SnowDesert:
          setTreeGroundDensity(this.map, t, TreeGround.Grass, 3);
          break;
        case TreeGround.RoughSnow:
          setTreeGroundDensity(this.map, t, TreeGround.Rough, 3);
          break;
        default:
          return;
      }
      return;
    }

    const density = Math.min(k, 3);
    const ground = getTreeGround(this.map, t);
    if (ground !== TreeGround.SnowDesert && ground !== TreeGround.RoughSnow) {
      const tg = ground === TreeGround.Rough ? TreeGround.RoughSnow : TreeGround.SnowDesert;
      setTreeGroundDensity(this.map, t, tg, density);
    } else if (getTreeDensity(this.map, t) !== density) {
      setTreeGroundDensity(this.map, t, ground, density);
    }
  }

  /**
   * TileLoop_Trees growth/spread — tree_cmd.cpp:830-946.
   * @param tick current tick counter (upstream TimerGameTick::counter).
   */
  tileLoop(t: number, tick: number): void {
    // Climate ground transition first — tree_cmd.cpp:830-840. Shore ground
    // goes to the water tile loop upstream; we have no tree-shore water proc.
    if (getTreeGround(this.map, t) !== TreeGround.Shore) {
      if (this.landscape === 'tropic') {
        this.tileLoopTreesDesert(t);
      } else if (this.landscape === 'arctic') {
        this.tileLoopTreesAlps(t);
      }
    }

    const cycle = (11 * this.map.tileX(t) + 9 * this.map.tileY(t) + (tick >>> 8)) >>> 0;

    // Grass regrowth under trees every 8th processing
    if ((cycle & 7) === 7 && getTreeGround(this.map, t) === TreeGround.Grass) {
      const density = getTreeDensity(this.map, t);
      if (density < 3) setTreeGroundDensity(this.map, t, TreeGround.Grass, density + 1);
    }

    const TREE_UPDATE_FREQUENCY = 16;
    if (cycle % TREE_UPDATE_FREQUENCY !== TREE_UPDATE_FREQUENCY - 1) return;

    const growth = getTreeGrowth(this.map, t);
    if (growth === TreeGrowth.Grown) {
      const choice = this.rng.next() & 0x7;
      if (choice === 0) {
        addTreeGrowth(this.map, t, 1);
      } else if (choice === 1 && getTreeCount(this.map, t) < 4) {
        addTreeCount(this.map, t, 1);
        setTreeGrowth(this.map, t, TreeGrowth.Growing1);
      } else if (choice === 1 || choice === 2) {
        // case 2, and case 1 fallthrough when tile is full (tree_cmd.cpp:881)
        const treetype = getTreeType(this.map, t);
        // TileOffsByDir: 8 directions (direction order N,NE,E,SE,S,SW,W,NW)
        const DIR_OFFSETS: ReadonlyArray<readonly [number, number]> = [
          [-1, -1], [-1, 0], [-1, 1], [0, 1], [1, 1], [1, 0], [1, -1], [0, -1],
        ];
        const dir = this.rng.next() % 8;
        const [dx, dy] = DIR_OFFSETS[dir]!;
        const nx = this.map.tileX(t) + dx;
        const ny = this.map.tileY(t) + dy;
        if (!this.map.isValidXY(nx, ny)) return;
        const nt = this.map.tileXY(nx, ny);
        if (!this.canPlantOnTile(nt, false)) return;
        if (
          this.map.getTileType(nt) === TileType.Clear &&
          getClearGround(this.map, nt) === ClearGround.Grass &&
          getClearDensity(this.map, nt) !== 3
        ) {
          return;
        }
        this.plantTreesOnTile(nt, treetype, 0, TreeGrowth.Growing1);
      } else {
        return;
      }
    } else if (growth === TreeGrowth.Dead) {
      if (getTreeCount(this.map, t) > 1) {
        addTreeCount(this.map, t, -1);
        setTreeGrowth(this.map, t, TreeGrowth.Grown);
      } else {
        const ground = getTreeGround(this.map, t);
        if (ground === TreeGround.Grass) {
          makeClear(this.map, t, ClearGround.Grass, getTreeDensity(this.map, t));
        } else if (ground === TreeGround.Rough) {
          makeClear(this.map, t, ClearGround.Rough, 3);
        } else {
          // Snow or desert — tree_cmd.cpp:927-935.
          const density = getTreeDensity(this.map, t);
          if (this.landscape === 'tropic') {
            makeClear(this.map, t, ClearGround.Desert, density);
          } else {
            makeClear(this.map, t, ClearGround.Grass, 3);
            makeSnow(this.map, t, density);
          }
        }
      }
    } else {
      addTreeGrowth(this.map, t, 1);
    }
  }
}
