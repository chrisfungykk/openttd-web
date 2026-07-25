/**
 * G6c cont — terrain detail geometry. Colour already distinguishes rocks / fields
 * / rivers (terrain.ts); this adds instanced *geometry*: raised rock chunks on
 * ClearGround.Rocks tiles, furrow strips on Fields tiles, and a faint flow ripple
 * on river-class water tiles. Placement is deterministic from tile coords (one
 * instanced mesh each → one draw call), rebuilt with the static layers.
 */

import * as THREE from 'three/webgpu';
import { GameMap, TileType } from '../sim/map';
import { ClearGround, getClearGround } from '../sim/clear';
import { getWaterClass, WaterClass } from '../sim/water';
import { HEIGHT_STEP } from './terrain';
import { box, merge } from './models';

/** Enumerate the detail tiles (pure) — rocks / fields / rivers by tile coords. */
export function groundDetailTiles(map: GameMap): { rocks: number[]; fields: number[]; rivers: number[] } {
  const rocks: number[] = [];
  const fields: number[] = [];
  const rivers: number[] = [];
  for (let t = 0; t < map.size; t++) {
    const type = map.getTileType(t);
    if (type === TileType.Clear) {
      const g = getClearGround(map, t);
      if (g === ClearGround.Rocks) rocks.push(t);
      else if (g === ClearGround.Fields) fields.push(t);
    } else if (type === TileType.Water && getWaterClass(map, t) === WaterClass.River) {
      rivers.push(t);
    }
  }
  return { rocks, fields, rivers };
}

export class TerrainDetailRenderer {
  readonly group = new THREE.Group();
  private meshes: THREE.InstancedMesh[] = [];
  private dummy = new THREE.Object3D();
  // A cluster of three raised grey rock chunks.
  private rockGeo = merge([
    box(0.22, 0.16, 0.22, 0x6a6a68, -0.18, 0, -0.12),
    box(0.3, 0.24, 0.28, 0x58585a, 0.06, 0, 0.08),
    box(0.16, 0.12, 0.18, 0x767674, 0.16, 0, -0.2),
  ]);
  private rockMat = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.95, flatShading: true });
  // Four low furrow ridges (a ploughed field read).
  private furrowGeo = (() => {
    const rows = [-0.3, -0.1, 0.1, 0.3].map((z) => box(0.9, 0.04, 0.08, 0x9c8a3e, 0, 0, z));
    return merge(rows);
  })();
  private furrowMat = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.9, flatShading: true });
  // A faint flow ripple strip for river tiles.
  private riverGeo = box(0.9, 0.02, 0.14, 0x2f6f66);
  private riverMat = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.4, metalness: 0.1, transparent: true, opacity: 0.5 });

  constructor(private map: GameMap) {
    this.rebuild();
  }

  rebuild(): void {
    for (const m of this.meshes) { this.group.remove(m); m.dispose(); }
    this.meshes = [];
    const { rocks, fields, rivers } = groundDetailTiles(this.map);
    this.addLayer(rocks, this.rockGeo, this.rockMat, 0);
    this.addLayer(fields, this.furrowGeo, this.furrowMat, 0.02);
    this.addLayer(rivers, this.riverGeo, this.riverMat, 0.03);
  }

  private addLayer(tiles: number[], geo: THREE.BufferGeometry, mat: THREE.Material, yOff: number): void {
    if (tiles.length === 0) return;
    const mesh = new THREE.InstancedMesh(geo, mat, tiles.length);
    mesh.frustumCulled = false;
    mesh.castShadow = true;
    tiles.forEach((t, i) => {
      const h = this.map.tileSlope(t).minH * HEIGHT_STEP;
      this.dummy.position.set(this.map.tileX(t) + 0.5, h + yOff, this.map.tileY(t) + 0.5);
      // Deterministic yaw from tile coords so clusters don't look tiled.
      this.dummy.rotation.set(0, ((t * 7) % 4) * (Math.PI / 2), 0);
      this.dummy.scale.setScalar(1);
      this.dummy.updateMatrix();
      mesh.setMatrixAt(i, this.dummy.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
    this.group.add(mesh);
    this.meshes.push(mesh);
  }
}
