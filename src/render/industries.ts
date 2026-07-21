/**
 * Industry rendering (G-P3) — one procedural low-poly model per industry type,
 * replacing the single shared box that made every industry (farm = factory =
 * mine) look identical. Each spec.id maps to a distinct merged, vertex-coloured
 * geometry; industries of the same type batch into one InstancedMesh.
 */

import * as THREE from 'three/webgpu';
import { GameMap } from '../sim/map';
import { IndustryManager } from '../sim/industry';
import { HEIGHT_STEP } from './terrain';
import { box, cyl, cone, roof, merge } from './models';

/** Build the 11 temperate-set industry templates once (keyed by spec.id). */
function buildTemplates(): Record<string, THREE.BufferGeometry> {
  const STEEL = 0x556070, BRICK = 0x8a5a44, CONC = 0xb8bcc0, RUST = 0x9c6b4a;
  const headframe = (shed: number): THREE.BufferGeometry => merge([
    box(0.9, 0.35, 0.7, shed, -0.3, 0, 0.3),
    box(0.34, 1.15, 0.34, STEEL, 0.35, 0, -0.2),
    cyl(0.2, 0.2, 0.09, 0x30363f, 0.35, 1.1, -0.2, 10), // winding wheel
  ]);
  const coolingTower = (cx: number): THREE.BufferGeometry => cyl(0.3, 0.4, 0.95, CONC, cx, 0, -0.15, 12);

  return {
    coal_mine: headframe(0x4a4a4a),
    iron_mine: headframe(0x6a5a4a),
    power_station: merge([
      box(1.25, 0.45, 0.75, 0x8a8f96, 0, 0, 0.35),
      coolingTower(-0.38), coolingTower(0.38),
      cyl(0.08, 0.1, 1.15, 0xcc4030, 0.0, 0, 0.5, 8),
    ]),
    sawmill: merge([
      box(1.1, 0.4, 0.8, 0x9a6a44, 0, 0, 0),
      roof(1.1, 0.3, 0.8, 0x6b4a2c, 0, 0.4, 0),
      cyl(0.09, 0.09, 0.5, 0x8a5030, -0.15, 0, -0.45, 6),
      cyl(0.09, 0.09, 0.5, 0x8a5030, 0.1, 0, -0.45, 6),
    ]),
    forest: merge([
      cone(0.26, 0.8, 0x1f4d1f, -0.3, 0, -0.2), cone(0.24, 0.72, 0x265826, 0.32, 0, 0.1),
      cone(0.22, 0.66, 0x1c481c, 0.05, 0, 0.42), cone(0.2, 0.6, 0x2a5c2a, -0.35, 0, 0.35),
      cone(0.22, 0.68, 0x224e22, 0.35, 0, -0.35),
    ]),
    oil_refinery: merge([
      cyl(0.24, 0.24, 0.4, 0xe8e8ec, -0.35, 0, 0.25, 12), cyl(0.24, 0.24, 0.4, 0xe0e0e6, 0.15, 0, 0.35, 12),
      cyl(0.11, 0.13, 1.2, 0x9aa0a8, 0.4, 0, -0.2, 10),
      cyl(0.05, 0.06, 0.9, 0x707680, -0.35, 0, -0.35, 6),
      cone(0.07, 0.14, 0xff7020, -0.35, 0.9, -0.35, 6), // flare tip
    ]),
    factory: merge([
      box(1.3, 0.5, 0.9, BRICK, 0, 0, 0),
      roof(1.3, 0.18, 0.9, 0x6f4632, 0, 0.5, 0),
      cyl(0.08, 0.1, 0.95, 0x77503a, 0.5, 0, -0.35, 8), cyl(0.08, 0.1, 0.8, 0x77503a, 0.5, 0, 0.05, 8),
    ]),
    steel_mill: merge([
      box(1.1, 0.45, 0.85, 0x707680, 0, 0, 0.2),
      cyl(0.22, 0.26, 1.1, RUST, -0.3, 0, -0.3, 10),
      cyl(0.09, 0.11, 1.0, 0x5a5f68, 0.35, 0, -0.3, 8),
    ]),
    farm: merge([
      box(0.8, 0.4, 0.6, 0xb44a3a, -0.2, 0, 0.2), roof(0.8, 0.3, 0.6, 0x7a3226, -0.2, 0.4, 0.2),
      cyl(0.18, 0.18, 0.7, 0xd8d0c0, 0.4, 0, -0.2, 10), cone(0.2, 0.16, 0x9a9080, 0.4, 0.7, -0.2, 10),
    ]),
    oil_wells: merge([
      cone(0.2, 1.0, STEEL, -0.25, 0, 0.1, 4), cone(0.18, 0.85, STEEL, 0.3, 0, -0.2, 4),
      box(0.5, 0.2, 0.4, 0x555a62, 0.0, 0, 0.4),
    ]),
    bank: merge([
      box(0.85, 0.18, 0.85, 0xcabf9a, 0, 0, 0), // stylobate
      box(0.66, 0.62, 0.66, 0xe0d6b4, 0, 0.18, 0),
      roof(0.78, 0.22, 0.78, 0xb8ac86, 0, 0.8, 0),
      cyl(0.05, 0.05, 0.5, 0xf0e8cc, -0.24, 0.18, 0.3, 6), cyl(0.05, 0.05, 0.5, 0xf0e8cc, 0.24, 0.18, 0.3, 6),
    ]),
  };
}

export class IndustryRenderer {
  readonly group = new THREE.Group();
  private meshes: THREE.InstancedMesh[] = [];
  private templates = buildTemplates();
  private mat = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.8, metalness: 0.1, flatShading: true });
  private fallback = merge([box(0.8, 0.5, 0.8, 0x776644)]);

  constructor(private map: GameMap, private industries: IndustryManager) {
    this.rebuild();
  }

  rebuild(): void {
    for (const m of this.meshes) { this.group.remove(m); m.dispose(); }
    this.meshes = [];

    // Group industries by type so each type batches into one InstancedMesh.
    const byType = new Map<string, THREE.Matrix4[]>();
    const d = new THREE.Object3D();
    for (const ind of this.industries.industries.values()) {
      const [w, h] = ind.spec.size;
      const tx = this.map.tileX(ind.tile);
      const ty = this.map.tileY(ind.tile);
      const baseH = this.map.tileSlope(ind.tile).minH * HEIGHT_STEP;
      d.position.set(tx + w / 2, baseH, ty + h / 2);
      d.rotation.set(0, ((ind.id * 90) % 360) * (Math.PI / 180), 0);
      d.scale.setScalar(Math.min(w, h) * 0.5);
      d.updateMatrix();
      let arr = byType.get(ind.spec.id);
      if (!arr) byType.set(ind.spec.id, (arr = []));
      arr.push(d.matrix.clone());
    }

    for (const [id, mats] of byType) {
      const geo = this.templates[id] ?? this.fallback;
      const mesh = new THREE.InstancedMesh(geo, this.mat, mats.length);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mats.forEach((m, i) => mesh.setMatrixAt(i, m));
      mesh.instanceMatrix.needsUpdate = true;
      this.group.add(mesh);
      this.meshes.push(mesh);
    }
  }
}
