/**
 * Terraform + price oracle fixtures.
 *
 * Price fixtures derived from economy.cpp:742-800 with defaults
 * (construction_cost=0 → ×6, inflation 1<<16, shift -19):
 *   price = trunc(base * 6 * 65536 / 524288) = trunc(base * 0.75)
 */

import { describe, expect, it } from 'vitest';
import { GameMap, Slope } from '../../src/sim/map';
import { Prices } from '../../src/sim/prices';
import { Terraformer } from '../../src/sim/terraform';
import { ClearGround, makeClear, makeSnow, clearTileClearCost } from '../../src/sim/clear';

describe('Prices (economy.cpp:742-800 fixtures)', () => {
  const p = new Prices();
  it('default computed prices = trunc(base * 0.75)', () => {
    expect(p.get('terraform')).toBe(187); // 250*6*65536>>19 = 187 (trunc 187.5)
    expect(p.get('clearGrass')).toBe(15); // 20 → 15
    expect(p.get('clearRough')).toBe(30); // 40 → 30
    expect(p.get('clearRocks')).toBe(150); // 200 → 150
    expect(p.get('clearFields')).toBe(375); // 500 → 375
    expect(p.get('clearTrees')).toBe(15);
    expect(p.get('clearWater')).toBe(7500); // 10000 → 7500
    expect(p.get('buildTrees')).toBe(15);
  });

  it('construction_cost=1 (medium) multiplies by 8 → base exactly', () => {
    const pm = new Prices();
    pm.constructionCost = 1;
    pm.recompute();
    expect(pm.get('terraform')).toBe(250); // 250*8*65536>>19 = 250
    expect(pm.get('clearRocks')).toBe(200);
  });
});

function flatMap(h = 2): GameMap {
  const m = new GameMap(64, 64);
  m.height.fill(h);
  for (let t = 0; t < m.size; t++) {
    makeClear(m, t, ClearGround.Grass, 0);
  }
  return m;
}

describe('Terraformer', () => {
  it('raising one corner of flat land costs 1× terraform + neighbors stay legal', () => {
    const m = flatMap();
    const tf = new Terraformer(m, new Prices());
    const t = m.tileXY(10, 10);
    const res = tf.terraform(t, Slope.N, true, true);
    expect(res.ok).toBe(true);
    expect(res.cost).toBe(187); // one corner moved, grass density-0 free clear
    expect(m.tileHeight(t)).toBe(3);
    // Slope legality preserved on all neighbors
    for (let y = 8; y < 13; y++) {
      for (let x = 8; x < 13; x++) {
        const s = m.tileSlope(m.tileXY(x, y));
        expect(s.slope & ~Slope.Steep & 0xf).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it('raise then lower restores original heights (replay symmetry)', () => {
    const m = flatMap();
    const tf = new Terraformer(m, new Prices());
    const t = m.tileXY(20, 20);
    const before = Array.from(m.height);
    tf.terraform(t, Slope.N, true, true);
    tf.terraform(t, Slope.N, false, true);
    expect(Array.from(m.height)).toEqual(before);
  });

  it('cascades when neighbor diff would exceed 1', () => {
    const m = flatMap(0);
    const tf = new Terraformer(m, new Prices());
    const t = m.tileXY(30, 30);
    // Raise same corner twice: second raise must cascade to 4 neighbors
    const r1 = tf.terraform(t, Slope.N, true, true);
    expect(r1.cost).toBe(187);
    const r2 = tf.terraform(t, Slope.N, true, true);
    expect(r2.ok).toBe(true);
    // 1 corner + 4 cascaded neighbor corners = 5 × 187
    expect(r2.cost).toBe(5 * 187);
    expect(m.tileHeight(t)).toBe(2);
    // All 4 diagonal neighbors now at height 1
    expect(m.tileHeight(m.tileXY(29, 30))).toBe(1);
    expect(m.tileHeight(m.tileXY(31, 30))).toBe(1);
    expect(m.tileHeight(m.tileXY(30, 29))).toBe(1);
    expect(m.tileHeight(m.tileXY(30, 31))).toBe(1);
  });

  it('refuses lowering below sea level', () => {
    const m = flatMap(0);
    const tf = new Terraformer(m, new Prices());
    const res = tf.terraform(m.tileXY(5, 5), Slope.N, false, false);
    expect(res.ok).toBe(false);
    expect(res.error).toBe('already at sea level');
  });

  it('refuses raising above height limit', () => {
    const m = flatMap(15);
    const tf = new Terraformer(m, new Prices(), 15);
    const res = tf.terraform(m.tileXY(5, 5), Slope.N, true, false);
    expect(res.ok).toBe(false);
    expect(res.error).toBe('too high');
  });

  it('levelLand levels a 3x3 area to start height', () => {
    const m = flatMap(2);
    // Bump some heights
    m.setTileHeight(m.tileXY(11, 10), 3);
    m.setTileHeight(m.tileXY(12, 11), 3);
    const tf = new Terraformer(m, new Prices());
    const res = tf.levelLand(10, 10, 12, 12, 0, true);
    expect(res.ok).toBe(true);
    for (let y = 10; y <= 12; y++) {
      for (let x = 10; x <= 12; x++) {
        expect(m.tileHeight(m.tileXY(x, y))).toBe(2);
      }
    }
  });

  it('estimate (execute=false) does not mutate', () => {
    const m = flatMap();
    const tf = new Terraformer(m, new Prices());
    const before = Array.from(m.height);
    const res = tf.terraform(m.tileXY(15, 15), Slope.N | Slope.W, true, false);
    expect(res.ok).toBe(true);
    expect(res.cost).toBe(2 * 187);
    expect(Array.from(m.height)).toEqual(before);
  });
});

describe('clearTileClearCost (clear_cmd.cpp:26-51 fixtures)', () => {
  const p = new Prices();
  it('bare grass (density 0) is free... wait, upstream: density!=0 charges', () => {
    const m = new GameMap(64, 64);
    makeClear(m, 0, ClearGround.Grass, 0);
    expect(clearTileClearCost(m, 0, p)).toBe(0);
    makeClear(m, 0, ClearGround.Grass, 3);
    expect(clearTileClearCost(m, 0, p)).toBe(15);
  });
  it('ground type costs', () => {
    const m = new GameMap(64, 64);
    makeClear(m, 0, ClearGround.Rough, 3);
    expect(clearTileClearCost(m, 0, p)).toBe(30);
    makeClear(m, 0, ClearGround.Rocks, 3);
    expect(clearTileClearCost(m, 0, p)).toBe(150);
    makeClear(m, 0, ClearGround.Fields, 3);
    expect(clearTileClearCost(m, 0, p)).toBe(375);
  });
  it('snow adds |rough-grass| surcharge on top of the ground underneath', () => {
    // V4: snow is the m3 bit-4 overlay (clear_map.h:28-32), not a ground value —
    // the tile keeps its real ground, so the base price is the ground's own.
    const m = new GameMap(64, 64);
    makeClear(m, 0, ClearGround.Rough, 3);
    makeSnow(m, 0);
    // rough(30) + |30-15| = 45
    expect(clearTileClearCost(m, 0, p)).toBe(45);

    makeClear(m, 0, ClearGround.Rocks, 3);
    makeSnow(m, 0);
    // rocks(150) + |30-15| = 165 — snowy rock now costs rock, not rough.
    expect(clearTileClearCost(m, 0, p)).toBe(165);
  });
});
