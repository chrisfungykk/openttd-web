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

/**
 * G6a shore detection (pure): a water tile is a *shore* tile when at least one of
 * its four orthogonal neighbours is in-bounds land (non-water). Foam renders on
 * shore tiles. Out-of-bounds (map-edge void) does not count — no foam on the
 * world border. Testable independent of three.js.
 */
export function isShoreTile(map: GameMap, tile: number): boolean {
  if (map.getTileType(tile) !== TileType.Water) return false;
  const x = map.tileX(tile);
  const y = map.tileY(tile);
  const N: [number, number][] = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  for (const [dx, dy] of N) {
    const nx = x + dx;
    const ny = y + dy;
    if (!map.isValidXY(nx, ny)) continue;
    if (map.getTileType(map.tileXY(nx, ny)) !== TileType.Water) return true;
  }
  return false;
}

/** All shore tiles on the map (deterministic scan order). */
export function shoreTiles(map: GameMap): number[] {
  const out: number[] = [];
  for (let t = 0; t < map.size; t++) if (isShoreTile(map, t)) out.push(t);
  return out;
}

export class WaterRenderer {
  readonly group = new THREE.Group();
  private mesh: THREE.InstancedMesh | null = null;
  private foam: THREE.InstancedMesh | null = null;
  private geo: THREE.PlaneGeometry;
  private mat: THREE.MeshStandardNodeMaterial;
  private foamMat: THREE.MeshStandardNodeMaterial;
  /**
   * G6a: whether the higher-fidelity reflective water is active. Guarded like the
   * GTAO postfx — real render-target planar reflection is owner-GPU-gated; here
   * the flag drives a reflectivity boost (metalness↑/roughness↓) that degrades to
   * the plain animated water if reflections are disabled.
   */
  readonly reflectionsEnabled: boolean;

  constructor(private map: GameMap, opts: { reflections?: boolean } = {}) {
    this.reflectionsEnabled = opts.reflections ?? true;
    this.geo = new THREE.PlaneGeometry(1, 1);
    this.geo.rotateX(-Math.PI / 2); // lie flat in the XZ plane

    // Two crossing sine waves in world space → a moving ripple field.
    const w1 = sin(positionWorld.x.mul(1.7).add(time.mul(1.3)));
    const w2 = sin(positionWorld.z.mul(2.1).sub(time.mul(0.9)));
    const ripple = w1.mul(w2).mul(0.5).add(0.5); // 0..1
    const deep = color(0x18405a);
    const shallow = color(0x2f7d9a);
    // Reflective water reads glassier (low roughness, higher metalness) so the sky
    // + sun reflect more strongly; the fallback keeps the original matte ripple.
    this.mat = new THREE.MeshStandardNodeMaterial({
      roughness: this.reflectionsEnabled ? 0.08 : 0.22,
      metalness: this.reflectionsEnabled ? 0.55 : 0.15,
      transparent: true,
      opacity: 0.92,
    });
    this.mat.colorNode = mix(deep, shallow, ripple);
    // Subtle specular glints on the wave crests (kept low so water stays blue).
    const glint = sin(positionWorld.x.add(positionWorld.z).mul(3).add(time.mul(2))).max(float(0)).pow(float(10));
    this.mat.emissiveNode = vec3(0.35, 0.5, 0.62).mul(glint).mul(this.reflectionsEnabled ? 0.34 : 0.22);

    // G6a shore foam: a bright, animated white band on shore tiles.
    this.foamMat = new THREE.MeshStandardNodeMaterial({ roughness: 0.9, metalness: 0, transparent: true, opacity: 0.6 });
    const surge = sin(positionWorld.x.add(positionWorld.z).mul(2.4).add(time.mul(1.6))).mul(0.5).add(0.5);
    this.foamMat.colorNode = color(0xdfeef5);
    this.foamMat.emissiveNode = vec3(0.7, 0.78, 0.82).mul(surge).mul(0.4);
    this.rebuild();
  }

  rebuild(): void {
    if (this.mesh) { this.group.remove(this.mesh); this.mesh.dispose(); this.mesh = null; }
    if (this.foam) { this.group.remove(this.foam); this.foam.dispose(); this.foam = null; }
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

    // G6a: foam quads on shore tiles, just above the water surface.
    const shore = shoreTiles(map);
    if (shore.length > 0) {
      const foam = new THREE.InstancedMesh(this.geo, this.foamMat, shore.length);
      foam.frustumCulled = false;
      shore.forEach((t, i) => {
        d.position.set(map.tileX(t) + 0.5, 0.06, map.tileY(t) + 0.5);
        d.rotation.set(0, 0, 0);
        d.scale.setScalar(0.98);
        d.updateMatrix();
        foam.setMatrixAt(i, d.matrix);
      });
      foam.instanceMatrix.needsUpdate = true;
      this.group.add(foam);
      this.foam = foam;
    }
  }
}
