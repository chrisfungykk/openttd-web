/**
 * Procedural compound-geometry library (G-P3 art pass).
 *
 * Low-poly building/vehicle silhouettes built from primitives, vertex-coloured
 * per part and merged into a single `BufferGeometry` so a whole model draws in
 * one instanced draw call under one shared vertex-colour material. No external
 * asset packs — everything is generated, so it works offline and on any backend.
 */

import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const _c = new THREE.Color();

/** Paint every vertex of a geometry one colour (adds a `color` attribute). */
function paint(geo: THREE.BufferGeometry, hex: number): THREE.BufferGeometry {
  _c.set(hex);
  const n = geo.getAttribute('position').count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { col[i * 3] = _c.r; col[i * 3 + 1] = _c.g; col[i * 3 + 2] = _c.b; }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  // `uv` is deliberately KEPT: every three.js primitive we build from
  // (Box/Cylinder/Cone) supplies one, so the attribute sets stay identical for
  // `mergeGeometries(parts, false)` anyway — and dropping it made every merged
  // model uv-less, which broke `houses.ts`'s `emissiveMap` (the material samples
  // `uv`, so the WebGPU node builder logged `THREE.AttributeNode: Vertex
  // attribute "uv" not found on geometry.` once per house pool at scene build).
  return geo;
}

/** Axis-aligned box with its base at y (centred in x/z on cx/cz). */
export function box(w: number, h: number, d: number, hex: number, cx = 0, y = 0, cz = 0): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  g.translate(cx, y + h / 2, cz);
  return paint(g, hex);
}

/** Cylinder (base at y). */
export function cyl(rTop: number, rBot: number, h: number, hex: number, cx = 0, y = 0, cz = 0, seg = 8): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(rTop, rBot, h, seg);
  g.translate(cx, y + h / 2, cz);
  return paint(g, hex);
}

/** Cone / pyramid (base at y). `seg` 4 = pyramid, 6+ = cone. */
export function cone(r: number, h: number, hex: number, cx = 0, y = 0, cz = 0, seg = 6): THREE.BufferGeometry {
  const g = new THREE.ConeGeometry(r, h, seg);
  g.translate(cx, y + h / 2, cz);
  return paint(g, hex);
}

/** A pitched-roof prism (triangular) spanning w (ridge along z), base at y. */
export function roof(w: number, h: number, d: number, hex: number, cx = 0, y = 0, cz = 0): THREE.BufferGeometry {
  // A 3-sided prism = ConeGeometry(seg 4) rotated 45° reads as a hip roof; for a
  // ridged roof use a scaled 4-seg cone. Simpler + reliable: a squashed pyramid.
  const g = new THREE.ConeGeometry(Math.SQRT1_2 * w, h, 4);
  g.rotateY(Math.PI / 4);
  g.scale(1, 1, d / w);
  g.translate(cx, y + h / 2, cz);
  return paint(g, hex);
}

/** Merge parts into one vertex-coloured geometry (one draw call per instance). */
export function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const g = mergeGeometries(parts, false);
  if (!g) throw new Error('mergeGeometries failed');
  g.computeVertexNormals();
  return g;
}
