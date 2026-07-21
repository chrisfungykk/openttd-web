/**
 * Animated water (G-P5) — a TSL node material giving open water + canals a live
 * shimmer instead of the flat blue terrain tiles. One instanced horizontal quad
 * per water tile (one draw call), sitting just above the baked terrain water so
 * land tiles still occlude it. The wave pattern + glints are computed in TSL from
 * world position and the built-in `time` node, so it animates on the GPU with no
 * per-frame CPU work (and transpiles to GLSL on the WebGL2 fallback).
 */

import * as THREE from 'three/webgpu';
import { time, positionWorld, sin, mix, color, float, vec3 } from 'three/tsl';
import { GameMap, TileType } from '../sim/map';

export class WaterRenderer {
  readonly group = new THREE.Group();
  private mesh: THREE.InstancedMesh | null = null;
  private geo: THREE.PlaneGeometry;
  private mat: THREE.MeshStandardNodeMaterial;

  constructor(private map: GameMap) {
    this.geo = new THREE.PlaneGeometry(1, 1);
    this.geo.rotateX(-Math.PI / 2); // lie flat in the XZ plane

    // Two crossing sine waves in world space → a moving ripple field.
    const w1 = sin(positionWorld.x.mul(1.7).add(time.mul(1.3)));
    const w2 = sin(positionWorld.z.mul(2.1).sub(time.mul(0.9)));
    const ripple = w1.mul(w2).mul(0.5).add(0.5); // 0..1
    const deep = color(0x18405a);
    const shallow = color(0x2f7d9a);
    this.mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.22, metalness: 0.15, transparent: true, opacity: 0.92 });
    this.mat.colorNode = mix(deep, shallow, ripple);
    // Subtle specular glints on the wave crests (kept low so water stays blue).
    const glint = sin(positionWorld.x.add(positionWorld.z).mul(3).add(time.mul(2))).max(float(0)).pow(float(10));
    this.mat.emissiveNode = vec3(0.35, 0.5, 0.62).mul(glint).mul(0.22);
    this.rebuild();
  }

  rebuild(): void {
    if (this.mesh) { this.group.remove(this.mesh); this.mesh.dispose(); this.mesh = null; }
    const map = this.map;
    const tiles: number[] = [];
    for (let t = 0; t < map.size; t++) if (map.getTileType(t) === TileType.Water) tiles.push(t);
    if (tiles.length === 0) return;

    const mesh = new THREE.InstancedMesh(this.geo, this.mat, tiles.length);
    mesh.frustumCulled = false;
    mesh.receiveShadow = true;
    const d = new THREE.Object3D();
    tiles.forEach((t, i) => {
      d.position.set(map.tileX(t) + 0.5, 0.04, map.tileY(t) + 0.5);
      d.rotation.set(0, 0, 0);
      d.scale.setScalar(1);
      d.updateMatrix();
      mesh.setMatrixAt(i, d.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
    this.group.add(mesh);
    this.mesh = mesh;
  }
}
