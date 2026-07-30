/**
 * V1b regression: merged procedural geometries must keep their `uv` attribute.
 *
 * `models.ts::paint` used to `deleteAttribute('uv')` "to keep merge attribute
 * sets identical" — but every three.js primitive it builds from already supplies
 * one, so the delete was unnecessary *and* it made every merged model uv-less.
 * `houses.ts` samples `uv` through its `emissiveMap` (G6b lit windows), so the
 * WebGPU node builder logged `THREE.AttributeNode: Vertex attribute "uv" not
 * found on geometry.` once per house pool whenever the 3D tier built its scene.
 */

import { describe, expect, it } from 'vitest';
import { box, cyl, cone, roof, merge } from '../../src/render/models';
import { locoBody, shipHull, planeBody, busBody, truckBody, tramBody, wagonBody } from '../../src/render/vehicle_models';

describe('procedural geometry uv attribute', () => {
  it('each primitive keeps uv alongside the painted color attribute', () => {
    for (const g of [box(1, 1, 1, 0xffffff), cyl(0.5, 0.5, 1, 0xffffff), cone(0.5, 1, 0xffffff), roof(1, 0.5, 1, 0xffffff)]) {
      expect(g.getAttribute('uv')).toBeDefined();
      expect(g.getAttribute('color')).toBeDefined();
      expect(g.getAttribute('uv').count).toBe(g.getAttribute('position').count);
    }
  });

  it('merge preserves uv (mergeGeometries needs identical attribute sets)', () => {
    const m = merge([box(1, 1, 1, 0xaabbcc), roof(1, 0.4, 1, 0x445566, 0, 1, 0)]);
    expect(m.getAttribute('uv')).toBeDefined();
    expect(m.getAttribute('uv').count).toBe(m.getAttribute('position').count);
  });

  it('every merged vehicle body carries uv', () => {
    for (const make of [locoBody, wagonBody, shipHull, planeBody, busBody, truckBody, tramBody]) {
      const g = make();
      expect(g.getAttribute('uv'), `${make.name} uv`).toBeDefined();
    }
  });
});
