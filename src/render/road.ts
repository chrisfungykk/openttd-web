/**
 * Road rendering — instanced half-tile road pieces per RoadBits, depots,
 * bay stops, and road vehicles (G0 boxes).
 */

import * as THREE from 'three/webgpu';
import { GameMap } from '../sim/map';
import { RoadBits, RoadTileType, getRoadBits, getRoadTileType, isRoadTile, isBayStop, RvState, RoadVehicleManager } from '../sim/road';
import { HEIGHT_STEP } from './terrain';
import { InstancePool } from './instances';

/** Half-piece: center to edge midpoint. RoadBits NW=1 SW=2 SE=4 NE=8. */
const PIECE_DIRS: ReadonlyArray<{ bit: RoadBits; dx: number; dz: number }> = [
  { bit: RoadBits.NW, dx: 0, dz: -0.25 },
  { bit: RoadBits.SW, dx: 0.25, dz: 0 },
  { bit: RoadBits.SE, dx: 0, dz: 0.25 },
  { bit: RoadBits.NE, dx: -0.25, dz: 0 },
];

export class RoadRenderer {
  readonly group = new THREE.Group();
  private meshes: THREE.InstancedMesh[] = [];
  private rvPool: InstancePool;
  private dummy = new THREE.Object3D();
  // R1.2: geometry + material are created once and reused across rebuilds; the
  // old rebuild() allocated fresh geo/mat every call and never disposed them.
  private roadGeo = new THREE.BoxGeometry(0.5, 0.03, 0.34);
  private roadMat = new THREE.MeshStandardNodeMaterial({ color: 0x3d3d42, roughness: 0.85 });
  private depotGeo = new THREE.BoxGeometry(0.8, 0.28, 0.8);
  private depotMat = new THREE.MeshStandardNodeMaterial({ color: 0x775555, roughness: 0.85 });
  private stopGeo = new THREE.BoxGeometry(0.9, 0.1, 0.9);
  private stopMat = new THREE.MeshStandardNodeMaterial({ color: 0x557755, roughness: 0.85 });

  constructor(
    private map: GameMap,
    private rvs: RoadVehicleManager,
  ) {
    const rvGeo = new THREE.BoxGeometry(0.35, 0.18, 0.2);
    rvGeo.translate(0, 0.12, 0);
    this.rvPool = new InstancePool(rvGeo, new THREE.MeshStandardNodeMaterial({ color: 0xcc4422, roughness: 0.5 }), this.group, 256);
    this.rebuild();
  }

  rebuild(): void {
    for (const m of this.meshes) {
      this.group.remove(m);
      m.dispose(); // frees the instance buffer; the cached geo/mat live on
    }
    this.meshes = [];

    const map = this.map;
    const roadMats: THREE.Matrix4[] = [];
    const depotMats: THREE.Matrix4[] = [];
    const stopMats: THREE.Matrix4[] = [];

    for (let t = 0; t < map.size; t++) {
      const x = map.tileX(t);
      const y = map.tileY(t);
      const h = map.tileSlope(t).minH * HEIGHT_STEP;

      if (isRoadTile(map, t)) {
        const rtt = getRoadTileType(map, t);
        if (rtt === RoadTileType.Normal) {
          const bits = getRoadBits(map, t);
          for (const p of PIECE_DIRS) {
            if (!(bits & p.bit)) continue;
            const horizontal = p.dx !== 0;
            this.dummy.position.set(x + 0.5 + p.dx, h + 0.015, y + 0.5 + p.dz);
            this.dummy.rotation.set(0, horizontal ? 0 : Math.PI / 2, 0);
            this.dummy.scale.setScalar(1);
            this.dummy.updateMatrix();
            roadMats.push(this.dummy.matrix.clone());
          }
        } else if (rtt === RoadTileType.Depot) {
          this.dummy.position.set(x + 0.5, h + 0.14, y + 0.5);
          this.dummy.rotation.set(0, 0, 0);
          this.dummy.scale.setScalar(1);
          this.dummy.updateMatrix();
          depotMats.push(this.dummy.matrix.clone());
        }
      } else if (isBayStop(map, t)) {
        this.dummy.position.set(x + 0.5, h + 0.05, y + 0.5);
        this.dummy.rotation.set(0, 0, 0);
        this.dummy.scale.setScalar(1);
        this.dummy.updateMatrix();
        stopMats.push(this.dummy.matrix.clone());
      }
    }

    const make = (mats: THREE.Matrix4[], geo: THREE.BufferGeometry, mat: THREE.Material): void => {
      if (mats.length === 0) return;
      const mesh = new THREE.InstancedMesh(geo, mat, mats.length);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mats.forEach((m, i) => mesh.setMatrixAt(i, m));
      mesh.instanceMatrix.needsUpdate = true;
      this.group.add(mesh);
      this.meshes.push(mesh);
    };

    make(roadMats, this.roadGeo, this.roadMat);
    make(depotMats, this.depotGeo, this.depotMat);
    make(stopMats, this.stopGeo, this.stopMat);
  }

  /** Per-frame RV positions along their tile paths. */
  update(): void {
    this.rvPool.ensure(this.rvs.vehicles.size);
    let i = 0;
    const TILE_COST = 192 * 16;
    for (const rv of this.rvs.vehicles.values()) {
      if (rv.state === RvState.InDepot || rv.path.length === 0) continue;
      const idx = Math.min(rv.pathIdx, rv.path.length - 1);
      const cur = rv.path[idx]!;
      const next = rv.path[Math.min(idx + 1, rv.path.length - 1)]!;
      const f = rv.state === RvState.Moving ? Math.min(rv.progress / TILE_COST, 1) : 0;
      const x = this.map.tileX(cur) + (this.map.tileX(next) - this.map.tileX(cur)) * f + 0.5;
      const z = this.map.tileY(cur) + (this.map.tileY(next) - this.map.tileY(cur)) * f + 0.5;
      const h = this.map.tileSlope(cur).minH * HEIGHT_STEP;
      this.dummy.position.set(x, h + 0.03, z);
      this.dummy.rotation.set(0, 0, 0);
      this.dummy.scale.setScalar(1);
      this.dummy.updateMatrix();
      this.rvPool.setMatrixAt(i++, this.dummy.matrix);
    }
    this.rvPool.count = i;
    this.rvPool.flush();
  }
}
