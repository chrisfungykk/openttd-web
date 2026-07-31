/**
 * V5 (spec 46 §5): applying a `LayerMode` to a three.js sub-tree. Pure object
 * graph — no WebGL context needed to build meshes/materials in node.
 */
import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { applyLayerMode } from '../../src/render/layer_mode';
import { TRANSPARENT_OPACITY } from '../../src/render/transparency';

function tree(): { root: THREE.Group; mat: THREE.MeshBasicMaterial } {
  const root = new THREE.Group();
  const mat = new THREE.MeshBasicMaterial({ color: 0x00ff00 });
  root.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), mat));
  return { root, mat };
}

describe('applyLayerMode', () => {
  it('invisible hides the sub-tree and leaves materials untouched', () => {
    const { root, mat } = tree();
    applyLayerMode(root, 'invisible');
    expect(root.visible).toBe(false);
    expect(mat.opacity).toBe(1);
    expect(mat.transparent).toBe(false);
  });

  it('transparent dims materials and drops depth writes', () => {
    const { root, mat } = tree();
    applyLayerMode(root, 'transparent');
    expect(root.visible).toBe(true);
    expect(mat.transparent).toBe(true);
    expect(mat.opacity).toBeCloseTo(TRANSPARENT_OPACITY, 6);
    expect(mat.depthWrite).toBe(false);
  });

  it('solid restores the authored material state exactly', () => {
    const { root, mat } = tree();
    applyLayerMode(root, 'transparent');
    applyLayerMode(root, 'solid');
    expect(root.visible).toBe(true);
    expect(mat.transparent).toBe(false);
    expect(mat.opacity).toBe(1);
    expect(mat.depthWrite).toBe(true);
  });

  it('a layer authored partly see-through gets dimmer, never brighter', () => {
    const root = new THREE.Group();
    const mat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.4, depthWrite: false });
    root.add(new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat));
    applyLayerMode(root, 'transparent');
    expect(mat.opacity).toBeCloseTo(0.4 * TRANSPARENT_OPACITY, 6);
    applyLayerMode(root, 'solid');
    expect(mat.opacity).toBeCloseTo(0.4, 6);
    expect(mat.transparent).toBe(true); // authored value restored, not cleared
    expect(mat.depthWrite).toBe(false);
  });

  it('is idempotent — repeated transparent calls do not compound', () => {
    const { root, mat } = tree();
    applyLayerMode(root, 'transparent');
    applyLayerMode(root, 'transparent');
    applyLayerMode(root, 'transparent');
    expect(mat.opacity).toBeCloseTo(TRANSPARENT_OPACITY, 6);
  });

  it('reaches nested children and multi-material meshes', () => {
    const root = new THREE.Group();
    const inner = new THREE.Group();
    const a = new THREE.MeshBasicMaterial();
    const b = new THREE.MeshBasicMaterial();
    inner.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), [a, b]));
    root.add(inner);
    applyLayerMode(root, 'transparent');
    expect(a.opacity).toBeCloseTo(TRANSPARENT_OPACITY, 6);
    expect(b.opacity).toBeCloseTo(TRANSPARENT_OPACITY, 6);
  });

  it('invisible then solid restores visibility', () => {
    const { root } = tree();
    applyLayerMode(root, 'invisible');
    applyLayerMode(root, 'solid');
    expect(root.visible).toBe(true);
  });
});
