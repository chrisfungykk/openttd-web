/**
 * Industry smoke/steam particles (G-P3) — a lightweight instanced puff system.
 *
 * Each producing industry with a chimney/cooling tower emits a small column of
 * rising, growing, fading puffs. Purely presentational: animated from wall-clock
 * dt (render layer), no sim state, deterministic-independent. Puffs are a single
 * InstancedMesh of low-poly spheres under one translucent material — one draw
 * call for every plume on the map.
 */

import * as THREE from 'three/webgpu';
import { GameMap } from '../sim/map';
import { IndustryManager } from '../sim/industry';
import { HEIGHT_STEP } from './terrain';

/** Industry types that emit smoke/steam, with a tint per plume. */
const PLUMES: Record<string, number> = {
  power_station: 0xf0f0f0, // steam
  factory: 0x9a9a9a,
  steel_mill: 0x8a8480,
  oil_refinery: 0xb0b0b0,
  sawmill: 0xc8c0b0,
  coal_mine: 0x707070,
  iron_mine: 0x807870,
};

const PUFFS_PER_EMITTER = 7;
const RISE = 1.6; // world units a puff climbs over its life
const LIFE = 2.6; // seconds

interface Emitter { x: number; y: number; z: number; tint: THREE.Color; }

export class ParticleRenderer {
  readonly group = new THREE.Group();
  private mesh: THREE.InstancedMesh;
  private emitters: Emitter[] = [];
  private dummy = new THREE.Object3D();
  private geo = new THREE.IcosahedronGeometry(0.12, 0);
  private mat = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 1, transparent: true, opacity: 0.55, depthWrite: false });
  private clock = 0;

  constructor(private map: GameMap, private industries: IndustryManager) {
    this.mesh = new THREE.InstancedMesh(this.geo, this.mat, 1);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.count = 0;
    this.group.add(this.mesh);
    this.rebuild();
  }

  /** Recompute emitter world positions from the industry list. */
  rebuild(): void {
    this.emitters = [];
    for (const ind of this.industries.industries.values()) {
      const tint = PLUMES[ind.spec.id];
      if (tint === undefined) continue;
      const [w, h] = ind.spec.size;
      const scale = Math.min(w, h) * 0.5;
      const baseH = this.map.tileSlope(ind.tile).minH * HEIGHT_STEP;
      this.emitters.push({
        x: this.map.tileX(ind.tile) + w / 2,
        y: baseH + scale * 1.05,
        z: this.map.tileY(ind.tile) + h / 2,
        tint: new THREE.Color(tint),
      });
    }
    const total = this.emitters.length * PUFFS_PER_EMITTER;
    if (total > this.capacity()) {
      this.group.remove(this.mesh);
      this.mesh.dispose();
      this.mesh = new THREE.InstancedMesh(this.geo, this.mat, Math.max(1, total));
      this.mesh.frustumCulled = false;
      this.mesh.castShadow = false;
      this.group.add(this.mesh);
    }
    // Bake per-puff tint once (stable per slot).
    let i = 0;
    for (const e of this.emitters) {
      for (let p = 0; p < PUFFS_PER_EMITTER; p++) this.mesh.setColorAt(i++, e.tint);
    }
    this.mesh.count = total;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  private capacity(): number {
    return this.mesh.instanceMatrix.count;
  }

  /** Advance + reposition every puff. dt in seconds. */
  update(dt: number): void {
    if (this.emitters.length === 0) return;
    this.clock += dt;
    let i = 0;
    for (const e of this.emitters) {
      for (let p = 0; p < PUFFS_PER_EMITTER; p++) {
        // Stagger puffs evenly along the plume via a per-slot phase offset.
        const phase = (this.clock / LIFE + p / PUFFS_PER_EMITTER) % 1;
        const y = e.y + phase * RISE;
        const grow = 0.5 + phase * 1.2;
        const fade = 1 - phase; // shrink toward the top so it reads as dissipating
        const drift = Math.sin((p * 1.7 + this.clock) * 1.3) * 0.12 * phase;
        this.dummy.position.set(e.x + drift, y, e.z + drift * 0.5);
        this.dummy.scale.setScalar(Math.max(0.03, grow * fade));
        this.dummy.rotation.set(0, 0, 0);
        this.dummy.updateMatrix();
        this.mesh.setMatrixAt(i++, this.dummy.matrix);
      }
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
