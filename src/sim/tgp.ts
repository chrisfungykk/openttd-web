/**
 * TGP — OTTD Perlin Noise Landscape Generator port.
 *
 * Upstream: ref/openttd @ 15.3 (14ec60f2), src/tgp.cpp (entire file).
 * Spec: docs/spec/02-tgp.md — all formulas, tables, and RNG consumption
 * order documented there with line citations.
 *
 * Fixed-point Height is int16 with 4 fractional bits; arithmetic must use
 * arithmetic shifts (>>) since heights go negative during generation.
 * int_noise uses 64-bit `long` semantics (BigInt; worldgen only, not hot).
 */

import { GameMap, TileType } from './map';
import type { Randomizer } from './random';
import { Slope } from './map';

// tgp.cpp:154,158
const HEIGHT_DECIMAL_BITS = 4;
const AMPLITUDE_DECIMAL_BITS = 10;
const MAX_TGP_FREQUENCIES = 10; // tgp.cpp:204
const WATER_PERCENT_FACTOR = 1024; // tgp.cpp:206

const I2H = (i: number): number => i << HEIGHT_DECIMAL_BITS;
const H2I = (h: number): number => h >> HEIGHT_DECIMAL_BITS;
const A2H = (a: number): number => a >> (AMPLITUDE_DECIMAL_BITS - HEIGHT_DECIMAL_BITS);

/** Emulate int16 storage (upstream Height = int16_t). */
const toHeight = (v: number): number => (v << 16) >> 16;

// tgp.cpp:209
const WATER_PERCENT = [70, 170, 270, 420] as const;

// tgp.cpp:236-243 — max_height[terrain_type][min(logX,logY)-6]
const MAX_HEIGHT_TABLE = [
  [3, 3, 3, 3, 4, 5, 7], // very flat
  [5, 7, 8, 9, 14, 19, 31], // flat
  [8, 9, 10, 15, 23, 37, 61], // hilly
  [10, 11, 17, 19, 49, 63, 73], // mountainous
  [12, 19, 25, 31, 67, 75, 87], // alpinist
] as const;

// tgp.cpp:273-279 — amplitudes[smoothness][7]
const AMPLITUDE_TABLE = [
  [16000, 5600, 1968, 688, 240, 16, 16], // very smooth
  [24000, 12800, 6400, 2700, 1024, 128, 16], // smooth
  [32000, 19200, 12800, 8000, 3200, 256, 64], // rough
  [48000, 24000, 19200, 16000, 8000, 512, 320], // very rough
] as const;

// tgp.cpp:290
const EXTRAPOLATION_FACTORS = [3.3, 2.8, 2.3, 1.8] as const;

/** BorderFlag bits — landscape_type.h:29-38. */
export const BORDER_NE = 1 << 0;
export const BORDER_SE = 1 << 1;
export const BORDER_SW = 1 << 2;
export const BORDER_NW = 1 << 3;
export const BORDERS_ALL = BORDER_NE | BORDER_SE | BORDER_SW | BORDER_NW;

export type LandscapeType = 'temperate' | 'arctic' | 'tropic' | 'toyland';

export interface TgpSettings {
  /** 0=very flat .. 4=alpinist (custom=5 unsupported until P13 GUI). */
  terrainType: number;
  /** 0..3 water quantity (custom=4 via customSeaLevel). */
  quantitySeaLakes: number;
  /** Custom sea level percent, used when quantitySeaLakes === 4. */
  customSeaLevel?: number;
  /** 0=very smooth .. 3=very rough. */
  smoothness: number;
  /** 0..5 variety distribution. */
  variety: number;
  landscape: LandscapeType;
  /** 0 = auto (no manual clamp). */
  mapHeightLimit: number;
  freeformEdges: boolean;
  /** Bitmask of water borders; BORDERS_ALL unless freeform custom. */
  waterBorders: number;
  /** Worldgen seed (int32). */
  seed: number;
  /** Arctic snow coverage %, 0..100 — tile_type.h:36 (V4, spec 45 §2). */
  snowCoverage: number;
  /** Tropic desert coverage %, 0..100 — tile_type.h:37 (V4, spec 45 §2). */
  desertCoverage: number;
}

export const DEFAULT_TGP: Omit<TgpSettings, 'seed'> = {
  terrainType: 1, // difficulty_settings.ini def=1 (flat)
  quantitySeaLakes: 0, // def=0 (very low)
  smoothness: 1, // world_settings.ini def=1 (smooth)
  variety: 0, // def=0
  landscape: 'temperate',
  mapHeightLimit: 0, // def=0 auto
  freeformEdges: true, // def=true
  waterBorders: BORDERS_ALL,
  snowCoverage: 40, // DEF_SNOW_COVERAGE, tile_type.h:36
  desertCoverage: 50, // DEF_DESERT_COVERAGE, tile_type.h:37
};

/** Working height map: (sizeX+1) x (sizeY+1) grid of fixed-point heights. */
class HeightMap {
  readonly h: Int16Array;
  readonly dimX: number;
  readonly sizeX: number;
  readonly sizeY: number;

  constructor(sizeX: number, sizeY: number) {
    this.sizeX = sizeX;
    this.sizeY = sizeY;
    this.dimX = sizeX + 1;
    this.h = new Int16Array((sizeX + 1) * (sizeY + 1));
  }

  height(x: number, y: number): number {
    return this.h[x + y * this.dimX]!;
  }

  setHeight(x: number, y: number, v: number): void {
    this.h[x + y * this.dimX] = v;
  }

  isValidXY(x: number, y: number): boolean {
    return x >= 0 && x < this.sizeX && y >= 0 && y < this.sizeY;
  }
}

export class TgpGenerator {
  private readonly map: GameMap;
  private readonly s: TgpSettings;
  private readonly rng: Randomizer;
  private hm!: HeightMap;

  constructor(map: GameMap, settings: TgpSettings, rng: Randomizer) {
    this.map = map;
    this.s = settings;
    this.rng = rng;
  }

  /** RandomRange on the game randomizer (random_func.hpp:88-91). */
  private randomRange(limit: number): number {
    return this.rng.nextRange(limit);
  }

  /** tgp.cpp:350-354. */
  private randomHeight(amplitude: number): number {
    return A2H(this.randomRange(2 * amplitude + 1) - amplitude);
  }

  /** tgp.cpp:217-254. */
  private maxHeight(): number {
    const bucket =
      Math.min(31 - Math.clz32(this.map.sizeX), 31 - Math.clz32(this.map.sizeY)) - 6;
    let mh: number = MAX_HEIGHT_TABLE[this.s.terrainType]![bucket]!;
    if (this.s.mapHeightLimit !== 0) mh = Math.min(mh, this.s.mapHeightLimit);
    return I2H(mh);
  }

  /** tgp.cpp:270-309. */
  private getAmplitude(frequency: number): number {
    const table = AMPLITUDE_TABLE[this.s.smoothness]!;
    let index = frequency - MAX_TGP_FREQUENCIES + table.length;
    let amplitude: number = table[Math.max(0, index)]!;
    if (index >= 0) return amplitude;

    const factor = EXTRAPOLATION_FACTORS[this.s.smoothness]!;
    let heightRange = I2H(16);
    do {
      amplitude = Math.trunc(factor * amplitude);
      heightRange <<= 1;
      index++;
    } while (index < 0);

    // C++ integer division and clamp (tgp.cpp:308)
    const clamped = Math.min(Math.max(Math.trunc((this.maxHeight() - heightRange) / heightRange), 0), 1);
    return clamped * amplitude;
  }

  /** tgp.cpp:363-420 — base Perlin noise passes. */
  private heightMapGenerate(): void {
    const hm = this.hm;
    const logMin = Math.min(31 - Math.clz32(this.map.sizeX), 31 - Math.clz32(this.map.sizeY));
    const start = Math.max(MAX_TGP_FREQUENCIES - logMin, 0);
    let first = true;

    for (let frequency = start; frequency < MAX_TGP_FREQUENCIES; frequency++) {
      const amplitude = this.getAmplitude(frequency);
      if (amplitude === 0) continue;

      const step = 1 << (MAX_TGP_FREQUENCIES - frequency - 1);

      if (first) {
        for (let y = 0; y <= hm.sizeY; y += step) {
          for (let x = 0; x <= hm.sizeX; x += step) {
            const height = amplitude > 0 ? this.randomHeight(amplitude) : 0;
            hm.setHeight(x, y, toHeight(height));
          }
        }
        first = false;
        continue;
      }

      // Interpolate height values at odd x, even y tiles
      for (let y = 0; y <= hm.sizeY; y += 2 * step) {
        for (let x = 0; x <= hm.sizeX - 2 * step; x += 2 * step) {
          const h00 = hm.height(x, y);
          const h02 = hm.height(x + 2 * step, y);
          hm.setHeight(x + step, y, toHeight(Math.trunc((h00 + h02) / 2)));
        }
      }

      // Interpolate height values at odd y tiles
      for (let y = 0; y <= hm.sizeY - 2 * step; y += 2 * step) {
        for (let x = 0; x <= hm.sizeX; x += step) {
          const h00 = hm.height(x, y);
          const h20 = hm.height(x, y + 2 * step);
          hm.setHeight(x, y + step, toHeight(Math.trunc((h00 + h20) / 2)));
        }
      }

      // Add noise for next higher frequency
      for (let y = 0; y <= hm.sizeY; y += step) {
        for (let x = 0; x <= hm.sizeX; x += step) {
          hm.setHeight(x, y, toHeight(hm.height(x, y) + this.randomHeight(amplitude)));
        }
      }
    }
  }

  /** tgp.cpp:423-443. */
  private minMaxAvg(): { min: number; max: number } {
    let min = this.hm.height(0, 0);
    let max = min;
    for (const h of this.hm.h) {
      if (h < min) min = h;
      if (h > max) max = h;
    }
    return { min, max };
  }

  /** tgp.cpp:668-703. */
  private adjustWaterLevel(waterPercent: number, hMaxNew: number): void {
    const hm = this.hm;
    const { min: hMin, max: hMax } = this.minMaxAvg();

    // Histogram over [hMin, hMax]
    const hist = new Int32Array(hMax - hMin + 1);
    for (const h of hm.h) hist[h - hMin] = hist[h - hMin]! + 1;

    const desiredWaterTiles = Math.trunc((waterPercent * hm.sizeX * hm.sizeY) / WATER_PERCENT_FACTOR);

    let hWaterLevel = hMin;
    let waterTiles = 0;
    for (; hWaterLevel < hMax; hWaterLevel++) {
      waterTiles += hist[hWaterLevel - hMin]!;
      if (waterTiles >= desiredWaterTiles) break;
    }

    for (let i = 0; i < hm.h.length; i++) {
      const h = hm.h[i]!;
      let nh = Math.trunc((hMaxNew * (h - hWaterLevel)) / (hMax - hWaterLevel)) + I2H(1);
      if (nh < 0) nh = I2H(0);
      if (nh >= hMaxNew) nh = hMaxNew - 1;
      hm.h[i] = toHeight(nh);
    }
  }

  // --- Coast noise (tgp.cpp:896-958) — 64-bit long semantics via BigInt ---

  private intNoise(x: number, y: number, prime: number): number {
    let n = BigInt(x) + BigInt(y) * BigInt(prime) + BigInt(this.s.seed | 0);
    n = BigInt.asIntN(64, (n << 13n) ^ n);
    const v = BigInt.asIntN(64, n * (n * n * 15731n + 789221n) + 1376312589n) & 0x7fffffffn;
    return 1.0 - Number(v) / 1073741824.0;
  }

  private interpolatedNoise(x: number, y: number, prime: number): number {
    const ix = Math.trunc(x);
    const iy = Math.trunc(y);
    const fx = x - ix;
    const fy = y - iy;
    const v1 = this.intNoise(ix, iy, prime);
    const v2 = this.intNoise(ix + 1, iy, prime);
    const v3 = this.intNoise(ix, iy + 1, prime);
    const v4 = this.intNoise(ix + 1, iy + 1, prime);
    const i1 = v1 + fx * (v2 - v1);
    const i2 = v3 + fx * (v4 - v3);
    return i1 + fy * (i2 - i1);
  }

  private perlinCoastNoise2D(x: number, y: number, p: number, prime: number): number {
    let total = 0.0;
    for (let i = 0; i < 6; i++) {
      const frequency = 1 << i;
      const amplitude = Math.pow(p, i);
      total += this.interpolatedNoise((x * frequency) / 64.0, (y * frequency) / 64.0, prime) * amplitude;
    }
    return total;
  }

  /** tgp.cpp:727-780. */
  private coastLines(waterBorders: number): void {
    const hm = this.hm;
    // Upstream smallest_size = min(game_creation.map_x, map_y) — these are
    // log2 map sizes (e.g. 8 for 256), not tile counts (tgp.cpp:729).
    const smallestSize = Math.min(
      31 - Math.clz32(this.map.sizeX),
      31 - Math.clz32(this.map.sizeY),
    );
    const margin = 4;
    const base = Math.trunc((smallestSize * smallestSize) / 64);

    for (let y = 0; y <= hm.sizeY; y++) {
      if (waterBorders & BORDER_NE) {
        let maxX = Math.abs(
          (this.perlinCoastNoise2D(hm.sizeY - y, y, 0.9, 53) + 0.25) * 5 +
            (this.perlinCoastNoise2D(y, y, 0.35, 179) + 1) * 12,
        );
        maxX = Math.max(base + maxX, base + margin - maxX);
        if (smallestSize < 8 && maxX > 5) maxX /= 1.5;
        for (let x = 0; x < maxX; x++) hm.setHeight(x, y, 0);
      }

      if (waterBorders & BORDER_SW) {
        let maxX = Math.abs(
          (this.perlinCoastNoise2D(hm.sizeY - y, y, 0.85, 101) + 0.3) * 6 +
            (this.perlinCoastNoise2D(y, y, 0.45, 67) + 0.75) * 8,
        );
        maxX = Math.max(base + maxX, base + margin - maxX);
        if (smallestSize < 8 && maxX > 5) maxX /= 1.5;
        for (let x = hm.sizeX; x > hm.sizeX - 1 - maxX; x--) hm.setHeight(x, y, 0);
      }
    }

    for (let x = 0; x <= hm.sizeX; x++) {
      if (waterBorders & BORDER_NW) {
        let maxY = Math.abs(
          (this.perlinCoastNoise2D(x, Math.trunc(hm.sizeY / 2), 0.9, 167) + 0.4) * 5 +
            (this.perlinCoastNoise2D(x, Math.trunc(hm.sizeY / 3), 0.4, 211) + 0.7) * 9,
        );
        maxY = Math.max(base + maxY, base + margin - maxY);
        if (smallestSize < 8 && maxY > 5) maxY /= 1.5;
        for (let y = 0; y < maxY; y++) hm.setHeight(x, y, 0);
      }

      if (waterBorders & BORDER_SE) {
        let maxY = Math.abs(
          (this.perlinCoastNoise2D(x, Math.trunc(hm.sizeY / 3), 0.85, 71) + 0.25) * 6 +
            (this.perlinCoastNoise2D(x, Math.trunc(hm.sizeY / 3), 0.35, 193) + 0.75) * 12,
        );
        maxY = Math.max(base + maxY, base + margin - maxY);
        if (smallestSize < 8 && maxY > 5) maxY /= 1.5;
        for (let y = hm.sizeY; y > hm.sizeY - 1 - maxY; y--) hm.setHeight(x, y, 0);
      }
    }
  }

  /** tgp.cpp:783-817. */
  private smoothCoastInDirection(orgX: number, orgY: number, dirX: number, dirY: number): void {
    const hm = this.hm;
    const maxCoastDistFromEdge = 35;
    const maxCoastSmoothDepth = 35;

    let x = orgX;
    let y = orgY;
    let hPrev = I2H(1);

    let ed = 0;
    for (; hm.isValidXY(x, y) && ed < maxCoastDistFromEdge; x += dirX, y += dirY, ed++) {
      if (hm.height(x, y) >= I2H(1)) break;
      if (hm.isValidXY(x + dirY, y + dirX) && hm.height(x + dirY, y + dirX) > 0) break;
      if (hm.isValidXY(x - dirY, y - dirX) && hm.height(x - dirY, y - dirX) > 0) break;
    }

    for (let depth = 0; hm.isValidXY(x, y) && depth <= maxCoastSmoothDepth; depth++, x += dirX, y += dirY) {
      let h = hm.height(x, y);
      h = Math.min(h, hPrev + (4 + depth)); // coast softening formula (tgp.cpp:813)
      hm.setHeight(x, y, toHeight(h));
      hPrev = h;
    }
  }

  /** tgp.cpp:820-833. */
  private smoothCoasts(waterBorders: number): void {
    const hm = this.hm;
    for (let x = 0; x < hm.sizeX; x++) {
      if (waterBorders & BORDER_NW) this.smoothCoastInDirection(x, 0, 0, 1);
      if (waterBorders & BORDER_SE) this.smoothCoastInDirection(x, hm.sizeY - 1, 0, -1);
    }
    for (let y = 0; y < hm.sizeY; y++) {
      if (waterBorders & BORDER_NE) this.smoothCoastInDirection(0, y, 1, 0);
      if (waterBorders & BORDER_SW) this.smoothCoastInDirection(hm.sizeX - 1, y, -1, 0);
    }
  }

  /** tgp.cpp:842-856. */
  private smoothSlopes(dhMax: number): void {
    const hm = this.hm;
    for (let y = 0; y <= hm.sizeY; y++) {
      for (let x = 0; x <= hm.sizeX; x++) {
        const hMax =
          Math.min(hm.height(x > 0 ? x - 1 : x, y), hm.height(x, y > 0 ? y - 1 : y)) + dhMax;
        if (hm.height(x, y) > hMax) hm.setHeight(x, y, toHeight(hMax));
      }
    }
    for (let y = hm.sizeY; y >= 0; y--) {
      for (let x = hm.sizeX; x >= 0; x--) {
        const hMax =
          Math.min(hm.height(x < hm.sizeX ? x + 1 : x, y), hm.height(x, y < hm.sizeY ? y + 1 : y)) + dhMax;
        if (hm.height(x, y) > hMax) hm.setHeight(x, y, toHeight(hMax));
      }
    }
  }

  /** tgp.cpp:460-532. */
  private sineTransform(hMin: number, hMax: number): void {
    const hm = this.hm;
    const HALF_PI = Math.PI / 2;
    for (let i = 0; i < hm.h.length; i++) {
      const h = hm.h[i]!;
      if (h < hMin) continue;

      let f = (h - hMin) / (hMax - hMin);
      switch (this.s.landscape) {
        case 'toyland':
        case 'temperate':
          f = 2 * f - 1;
          f = Math.sin(f * HALF_PI);
          f = 0.5 * (f + 1);
          break;

        case 'arctic': {
          const sineUpperLimit = 0.75;
          const linearCompression = 2;
          if (f >= sineUpperLimit) {
            f = 1.0 - (1.0 - f) / linearCompression;
          } else {
            const m = 1.0 - (1.0 - sineUpperLimit) / linearCompression;
            f = (2.0 * f) / sineUpperLimit - 1.0;
            f = Math.sin(f * HALF_PI);
            f = 0.5 * (f + 1.0) * m;
          }
          break;
        }

        case 'tropic': {
          const sineLowerLimit = 0.5;
          const linearCompression = 2;
          if (f <= sineLowerLimit) {
            f = f / linearCompression;
          } else {
            const m = sineLowerLimit / linearCompression;
            f = 2.0 * ((f - sineLowerLimit) / (1.0 - sineLowerLimit)) - 1.0;
            f = Math.sin(f * HALF_PI);
            f = 0.5 * ((1.0 - m) * f + (1.0 + m));
          }
          break;
        }
      }

      let nh = Math.trunc(f * (hMax - hMin) + hMin);
      if (nh < 0) nh = I2H(0);
      if (nh >= hMax) nh = hMax - 1;
      hm.h[i] = toHeight(nh);
    }
  }

  /** tgp.cpp:550-665. */
  private heightMapCurves(level: number): void {
    const hm = this.hm;
    const mh = this.maxHeight() - I2H(1);
    const HALF_PI = Math.PI / 2;

    const F = (fraction: number): number => Math.trunc(fraction * mh);
    const curveMaps: Array<Array<{ x: number; y: number }>> = [
      [{ x: F(0.0), y: F(0.0) }, { x: F(0.8), y: F(0.13) }, { x: F(1.0), y: F(0.4) }],
      [{ x: F(0.0), y: F(0.0) }, { x: F(0.53), y: F(0.13) }, { x: F(0.8), y: F(0.27) }, { x: F(1.0), y: F(0.6) }],
      [{ x: F(0.0), y: F(0.0) }, { x: F(0.53), y: F(0.27) }, { x: F(0.8), y: F(0.57) }, { x: F(1.0), y: F(0.8) }],
      [{ x: F(0.0), y: F(0.0) }, { x: F(0.4), y: F(0.3) }, { x: F(0.7), y: F(0.8) }, { x: F(0.92), y: F(0.99) }, { x: F(1.0), y: F(0.99) }],
    ];

    const ht = new Array<number>(curveMaps.length).fill(0);

    const factor = Math.sqrt(hm.sizeX / hm.sizeY);
    const sx = Math.min(Math.max(Math.trunc((1 << level) * factor + 0.5), 1), 128);
    const sy = Math.min(Math.max(Math.trunc((1 << level) / factor + 0.5), 1), 128);
    const c = new Uint8Array(sx * sy);
    for (let i = 0; i < sx * sy; i++) {
      c[i] = this.randomRange(curveMaps.length);
    }

    for (let x = 0; x < hm.sizeX; x++) {
      const fxRaw = (sx * x) / hm.sizeX + 1.0;
      let x1 = Math.trunc(fxRaw);
      let x2 = x1;
      let xr = 2.0 * (fxRaw - x1) - 1.0;
      xr = Math.sin(xr * HALF_PI);
      xr = Math.sin(xr * HALF_PI);
      xr = 0.5 * (xr + 1.0);
      const xri = 1.0 - xr;

      if (x1 > 0) {
        x1--;
        if (x2 >= sx) x2--;
      }

      for (let y = 0; y < hm.sizeY; y++) {
        const fyRaw = (sy * y) / hm.sizeY + 1.0;
        let y1 = Math.trunc(fyRaw);
        let y2 = y1;
        let yr = 2.0 * (fyRaw - y1) - 1.0;
        yr = Math.sin(yr * HALF_PI);
        yr = Math.sin(yr * HALF_PI);
        yr = 0.5 * (yr + 1.0);
        const yri = 1.0 - yr;

        if (y1 > 0) {
          y1--;
          if (y2 >= sy) y2--;
        }

        const cornerA = c[x1 + sx * y1]!;
        const cornerB = c[x1 + sx * y2]!;
        const cornerC = c[x2 + sx * y1]!;
        const cornerD = c[x2 + sx * y2]!;

        let cornerBits = 0;
        cornerBits |= 1 << cornerA;
        cornerBits |= 1 << cornerB;
        cornerBits |= 1 << cornerC;
        cornerBits |= 1 << cornerD;

        let h = hm.height(x, y);
        if (h < I2H(1)) continue;
        h -= I2H(1);

        for (let t = 0; t < curveMaps.length; t++) {
          if (!(cornerBits & (1 << t))) continue;
          const cm = curveMaps[t]!;
          for (let i = 0; i < cm.length - 1; i++) {
            const p1 = cm[i]!;
            const p2 = cm[i + 1]!;
            if (h >= p1.x && h < p2.x) {
              ht[t] = p1.y + Math.trunc(((h - p1.x) * (p2.y - p1.y)) / (p2.x - p1.x));
              break;
            }
          }
        }

        h = Math.trunc(
          (ht[cornerA]! * yri + ht[cornerB]! * yr) * xri + (ht[cornerC]! * yri + ht[cornerD]! * yr) * xr,
        );
        h += I2H(1);
        hm.setHeight(x, y, toHeight(h));
      }
    }
  }

  /** tgp.cpp:865-887. */
  private normalize(): void {
    const waterPercent =
      this.s.quantitySeaLakes !== 4
        ? WATER_PERCENT[this.s.quantitySeaLakes]!
        : Math.trunc(((this.s.customSeaLevel ?? 50) * WATER_PERCENT_FACTOR) / 100);
    const hMaxNew = this.maxHeight();
    const roughness = 7 + 3 * this.s.smoothness;

    this.adjustWaterLevel(waterPercent, hMaxNew);

    let waterBorders = this.s.freeformEdges ? this.s.waterBorders : BORDERS_ALL;
    if (waterBorders & (1 << 4)) {
      // BorderFlag::Random (landscape_type.h:34) — consumes one Random()
      waterBorders = this.rng.next() & 0xf;
    }

    this.coastLines(waterBorders);
    this.smoothSlopes(roughness);

    this.smoothCoasts(waterBorders);
    this.smoothSlopes(roughness);

    this.sineTransform(I2H(1), hMaxNew);

    if (this.s.variety > 0) {
      this.heightMapCurves(this.s.variety);
    }
  }

  /**
   * Full generation — tgp.cpp:979-1009 GenerateTerrainPerlin,
   * plus water tile classification (water_cmd.cpp:1324-1352).
   */
  generate(): void {
    this.hm = new HeightMap(this.map.sizeX, this.map.sizeY);

    this.heightMapGenerate();
    this.normalize();

    const map = this.map;

    // Freeform edges: void the north borders (row y=0, col x=0)
    if (this.s.freeformEdges) {
      for (let x = 0; x < map.sizeX; x++) map.setTileType(map.tileXY(x, 0), TileType.Void);
      for (let y = 0; y < map.sizeY; y++) map.setTileType(map.tileXY(0, y), TileType.Void);
    }

    const maxHeightInt = H2I(this.maxHeight());

    // Transfer height map into the tile array
    for (let y = 0; y < map.sizeY; y++) {
      for (let x = 0; x < map.sizeX; x++) {
        const t = map.tileXY(x, y);
        const h = Math.min(Math.max(H2I(this.hm.height(x, y)), 0), maxHeightInt);
        map.setTileHeight(t, h);
        // Inner tiles become clear land; borders stay void (map edge)
        const inner =
          x < map.sizeX - 1 &&
          y < map.sizeY - 1 &&
          (!this.s.freeformEdges || (x > 0 && y > 0));
        if (inner) {
          map.setTileType(t, TileType.Clear);
          map.m5[t] = 3; // MakeClear grass density 3 (tgp.cpp:968)
        } else {
          map.setTileType(t, TileType.Void);
        }
      }
    }

    // ConvertGroundTilesIntoWaterTiles (water_cmd.cpp:1324-1352):
    // clear tiles at z=0 become sea (flat) or shore (simple slope)
    for (let t = 0; t < map.size; t++) {
      if (map.getTileType(t) !== TileType.Clear) continue;
      const { slope, minH } = map.tileSlope(t);
      if (minH !== 0) continue;
      if (slope === Slope.Flat) {
        map.setTileType(t, TileType.Water);
        map.m5[t] = 0; // sea
      } else if (slope === Slope.N || slope === Slope.E || slope === Slope.S || slope === Slope.W) {
        map.setTileType(t, TileType.Water);
        map.m5[t] = 1; // shore/coast marker (full water encoding in P2)
      }
    }
  }
}
