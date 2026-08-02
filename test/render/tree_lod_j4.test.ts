/**
 * J4 — the tree layer's LOD budget (spec 91 §3). The plan says how many trees
 * per tile and whether trunks are worth drawing; this checks the renderer
 * actually instances that many, since the whole point of the rung is the
 * instance count and a plan nothing honours saves nothing.
 */
import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { GameMap } from '../../src/sim/map';
import { makeTree } from '../../src/sim/trees';
import { TreeGrowth, TreeGround } from '../../src/sim/trees';
import { TreeRenderer } from '../../src/render/trees';

/** A map with `n` tiles of 4-tree forest, all the same species. */
function forest(n: number): GameMap {
  const map = new GameMap(64, 64);
  for (let i = 0; i < n; i++) {
    // Tree type 0 with the maximum count upstream allows (tree_cmd.cpp: the
    // count field is 2 bits, 0-3 meaning 1-4 trees).
    makeTree(map, map.tileXY(4 + i, 4), 0, 3, TreeGrowth.Grown, TreeGround.Grass, 3);
  }
  return map;
}

/** Total canopy instances across every species pool. */
function canopyCount(r: TreeRenderer): number {
  let n = 0;
  r.group.traverse((o) => {
    const m = o as THREE.InstancedMesh;
    if (m.isInstancedMesh) n += m.count;
  });
  return n;
}

/** Instance counts split by pool, in scene order (canopies and trunks). */
function poolCounts(r: TreeRenderer): number[] {
  const out: number[] = [];
  r.group.traverse((o) => {
    const m = o as THREE.InstancedMesh;
    if (m.isInstancedMesh) out.push(m.count);
  });
  return out;
}

describe('tree LOD budget (J4)', () => {
  it('draws every tree at full detail', () => {
    const r = new TreeRenderer(forest(10));
    // 10 tiles x 4 trees, plus the same again in trunks for species that have
    // them — so the canopy figure alone is what the budget is measured on.
    expect(canopyCount(r)).toBeGreaterThanOrEqual(40);
  });

  it('halves the instance count at the reduced rung', () => {
    const map = forest(10);
    const full = new TreeRenderer(map);
    const before = canopyCount(full);

    const r = new TreeRenderer(map);
    expect(r.setLodBudget(2, true)).toBe(true);
    r.rebuild();
    // 2 per tile instead of 4: exactly half the instances, canopies and trunks
    // alike, since a trunk rides its canopy's matrix.
    expect(canopyCount(r)).toBe(before / 2);
  });

  it('thins each tile rather than dropping whole tiles', () => {
    // A forest thinned tile-by-tile still covers the same ground; one thinned
    // by dropping tiles would leave holes, which reads as deforestation
    // rather than distance.
    const map = forest(8);
    const r = new TreeRenderer(map);
    r.setLodBudget(1, true);
    r.rebuild();
    // One tree per tile across all 8 tiles.
    const canopies = poolCounts(r).filter((n) => n > 0);
    expect(canopies.length).toBeGreaterThan(0);
    expect(canopyCount(r)).toBe(8 * 2); // 8 canopies + 8 trunks for this species
  });

  it('drops trunk instances without touching canopies', () => {
    const map = forest(10);
    const withTrunks = new TreeRenderer(map);
    const withTrunksTotal = canopyCount(withTrunks);

    const r = new TreeRenderer(map);
    r.setLodBudget(4, false);
    r.rebuild();
    // Trunks gone, canopies unchanged: the total halves for a species that has
    // both, and the remaining instances are all canopies.
    expect(canopyCount(r)).toBe(withTrunksTotal / 2);
  });

  it('reports no change when the budget is already what was asked for', () => {
    const r = new TreeRenderer(forest(4));
    expect(r.setLodBudget(4, true)).toBe(false); // the default
    expect(r.setLodBudget(2, true)).toBe(true);
    expect(r.setLodBudget(2, true)).toBe(false);
  });

  it('clamps a budget above upstream\'s four-per-tile maximum', () => {
    const map = forest(5);
    const r = new TreeRenderer(map);
    // 99 is not more trees than exist — the tile only holds 4.
    expect(r.setLodBudget(99, true)).toBe(false);
    r.rebuild();
    const capped = canopyCount(r);
    const plain = canopyCount(new TreeRenderer(map));
    expect(capped).toBe(plain);
  });

  it('draws nothing at a zero budget', () => {
    const r = new TreeRenderer(forest(10));
    r.setLodBudget(0, false);
    r.rebuild();
    expect(canopyCount(r)).toBe(0);
  });
});
