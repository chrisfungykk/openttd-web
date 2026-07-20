/**
 * TGP generator determinism + structural checks.
 *
 * Upstream value-fixtures aren't feasible without running native OpenTTD;
 * fidelity leans on: (a) the ported formulas being cited line-by-line in
 * docs/spec/02-tgp.md, (b) the RNG port being oracle-verified, and
 * (c) structural invariants below (slopes legal, water fraction sane,
 * generation deterministic and size-scaling).
 */

import { describe, expect, it } from 'vitest';
import { GameMap, Slope, TileType } from '../../src/sim/map';
import { Randomizer } from '../../src/sim/random';
import { DEFAULT_TGP, TgpGenerator } from '../../src/sim/tgp';

function generate(seed: number, size = 64, overrides: Partial<typeof DEFAULT_TGP> = {}): GameMap {
  const map = new GameMap(size, size);
  const rng = new Randomizer();
  rng.setSeed(seed);
  const gen = new TgpGenerator(map, { ...DEFAULT_TGP, ...overrides, seed }, rng);
  gen.generate();
  return map;
}

function heightsHash(map: GameMap): string {
  // Cheap FNV over heights+types for comparisons
  let h = 0x811c9dc5;
  for (let i = 0; i < map.size; i++) {
    h = Math.imul(h ^ map.height[i]!, 0x01000193) >>> 0;
    h = Math.imul(h ^ map.type[i]!, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

describe('TgpGenerator', () => {
  it('same seed ⇒ identical map (determinism)', () => {
    const a = generate(0x12345678);
    const b = generate(0x12345678);
    expect(heightsHash(a)).toBe(heightsHash(b));
  });

  it('different seeds ⇒ different maps', () => {
    expect(heightsHash(generate(1))).not.toBe(heightsHash(generate(2)));
  });

  it('pinned hash snapshot (cross-run drift detector)', () => {
    expect(heightsHash(generate(0xdeadbeef))).toMatchSnapshot();
    expect(heightsHash(generate(0xdeadbeef, 128))).toMatchSnapshot();
    expect(heightsHash(generate(0xcafe, 64, { terrainType: 3, quantitySeaLakes: 2 }))).toMatchSnapshot();
  });

  it('all slopes legal (neighbor corner delta ≤ 1, steep max 2)', () => {
    const map = generate(0x777, 128, { terrainType: 4 });
    for (let y = 1; y < map.sizeY - 1; y++) {
      for (let x = 1; x < map.sizeX - 1; x++) {
        const h = map.height[map.tileXY(x, y)]!;
        const hE = map.height[map.tileXY(x + 1, y)]!;
        const hS = map.height[map.tileXY(x, y + 1)]!;
        expect(Math.abs(h - hE), `corner delta at ${x},${y}`).toBeLessThanOrEqual(1);
        expect(Math.abs(h - hS), `corner delta at ${x},${y}`).toBeLessThanOrEqual(1);
      }
    }
  });

  it('heights within terrain max for map size (tgp.cpp:236-243)', () => {
    // 64² flat terrain ⇒ max height 5
    const map = generate(0xaaaa, 64, { terrainType: 1 });
    let max = 0;
    for (let i = 0; i < map.size; i++) max = Math.max(max, map.height[i]!);
    expect(max).toBeLessThanOrEqual(5);
  });

  it('has both water and land at default sea level', () => {
    const map = generate(0x5555, 128);
    let water = 0;
    let land = 0;
    for (let t = 0; t < map.size; t++) {
      const tt = map.getTileType(t);
      if (tt === TileType.Water) water++;
      else if (tt === TileType.Clear) land++;
    }
    expect(water).toBeGreaterThan(0);
    expect(land).toBeGreaterThan(0);
    // Default very-low water: land should dominate
    expect(land).toBeGreaterThan(water);
  });

  it('freeform edges: border tiles are void', () => {
    const map = generate(0x1234);
    for (let x = 0; x < map.sizeX; x++) {
      expect(map.getTileType(map.tileXY(x, 0))).toBe(TileType.Void);
      expect(map.getTileType(map.tileXY(x, map.sizeY - 1))).toBe(TileType.Void);
    }
    for (let y = 0; y < map.sizeY; y++) {
      expect(map.getTileType(map.tileXY(0, y))).toBe(TileType.Void);
      expect(map.getTileType(map.tileXY(map.sizeX - 1, y))).toBe(TileType.Void);
    }
  });

  it('water tiles are flat sea or simple-slope shore', () => {
    const map = generate(0x9999, 128);
    for (let t = 0; t < map.size; t++) {
      if (map.getTileType(t) !== TileType.Water) continue;
      const { slope, minH } = map.tileSlope(t);
      expect(minH).toBe(0);
      const simple =
        slope === Slope.Flat || slope === Slope.N || slope === Slope.E || slope === Slope.S || slope === Slope.W;
      expect(simple, `water tile ${t} slope ${slope}`).toBe(true);
    }
  });
});
