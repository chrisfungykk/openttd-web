/**
 * InstancePool growth math (R1.3). Pure data structures — no WebGL context
 * needed to construct three geometries/materials/InstancedMeshes in node.
 */

import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { nextPow2, InstancePool } from '../../src/render/instances';

describe('nextPow2', () => {
  it('rounds up to the next power of two', () => {
    expect(nextPow2(1)).toBe(1);
    expect(nextPow2(2)).toBe(2);
    expect(nextPow2(3)).toBe(4);
    expect(nextPow2(5)).toBe(8);
    expect(nextPow2(256)).toBe(256);
    expect(nextPow2(257)).toBe(512);
    expect(nextPow2(1000)).toBe(1024);
  });
  it('clamps n ≤ 1 to 1', () => {
    expect(nextPow2(0)).toBe(1);
    expect(nextPow2(-5)).toBe(1);
  });
});

describe('InstancePool', () => {
  const mk = (initial?: number): { group: THREE.Group; pool: InstancePool } => {
    const group = new THREE.Group();
    const pool = new InstancePool(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial(), group, initial);
    return { group, pool };
  };

  it('starts at nextPow2(initial) with count 0 and one mesh in the group', () => {
    const { group, pool } = mk(256);
    expect(pool.capacity).toBe(256);
    expect(pool.count).toBe(0);
    expect(group.children.length).toBe(1);
  });

  it('does not reallocate while n ≤ capacity', () => {
    const { pool } = mk(256);
    expect(pool.ensure(200)).toBe(false);
    expect(pool.ensure(256)).toBe(false);
    expect(pool.capacity).toBe(256);
  });

  it('grows to nextPow2(ceil(n × 1.25)) and keeps exactly one mesh', () => {
    const { group, pool } = mk(256);
    expect(pool.ensure(300)).toBe(true); // ceil(375) → 512
    expect(pool.capacity).toBe(512);
    expect(group.children.length).toBe(1); // old removed, new added
    expect(pool.ensure(1000)).toBe(true); // ceil(1250) → 2048
    expect(pool.capacity).toBe(2048);
    expect(group.children.length).toBe(1);
  });

  it('never shrinks', () => {
    const { pool } = mk(256);
    pool.ensure(1000); // → 2048
    expect(pool.ensure(10)).toBe(false);
    expect(pool.capacity).toBe(2048);
  });
});
