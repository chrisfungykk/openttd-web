/**
 * Station structure rendering (G-P2) — dock, airport, and buoy geometry.
 *
 * Before G-P2 every `TileType.Station` tile was drawn as a rail platform by
 * render/rail.ts (docks and airports misrendered as rail decks). rail.ts now
 * only draws rail-type stations; this renderer draws the water/air station
 * subtypes by their `stationTypeAt` (station_map.h StationType), rebuilt on
 * change like the rail/road layers.
 */

import * as THREE from 'three/webgpu';
import { GameMap } from '../sim/map';
import {
  stationTypeAt, STATION_TYPE_DOCK, STATION_TYPE_AIRPORT, STATION_TYPE_BUOY,
} from '../sim/watervehicles';
import { isLock, getLockDirection } from '../sim/water';
import { HEIGHT_STEP } from './terrain';

export class StationStructureRenderer {
  readonly group = new THREE.Group();
  private meshes: THREE.InstancedMesh[] = [];

  // Cached geometry + materials (never re-created per rebuild — see rail.ts R1.2).
  private quayGeo = (() => { const g = new THREE.BoxGeometry(0.9, 0.16, 0.9); g.translate(0, 0.08, 0); return g; })();
  private quayMat = new THREE.MeshStandardNodeMaterial({ color: 0x8a8f98, roughness: 0.8 });
  private craneGeo = (() => { const g = new THREE.BoxGeometry(0.14, 0.6, 0.14); g.translate(0, 0.3, 0); return g; })();
  private craneMat = new THREE.MeshStandardNodeMaterial({ color: 0xe0a030, roughness: 0.5, metalness: 0.3 });
  private tarmacGeo = (() => { const g = new THREE.BoxGeometry(1, 0.06, 1); g.translate(0, 0.03, 0); return g; })();
  private tarmacMat = new THREE.MeshStandardNodeMaterial({ color: 0x3b3f47, roughness: 0.9 });
  private towerGeo = (() => { const g = new THREE.BoxGeometry(0.3, 0.7, 0.3); g.translate(0, 0.35, 0); return g; })();
  private towerMat = new THREE.MeshStandardNodeMaterial({ color: 0xcdd4dc, roughness: 0.6 });
  private buoyGeo = (() => { const g = new THREE.ConeGeometry(0.12, 0.3, 6); g.translate(0, 0.15, 0); return g; })();
  private buoyMat = new THREE.MeshStandardNodeMaterial({ color: 0xd83a3a, roughness: 0.5, emissive: 0x5a0000, emissiveIntensity: 0.4 });
  // Lock gates: a pair of stone walls flanking the channel (water_map lock tiles).
  private lockGeo = (() => { const g = new THREE.BoxGeometry(1, 0.34, 0.14); g.translate(0, 0.17, 0); return g; })();
  private lockMat = new THREE.MeshStandardNodeMaterial({ color: 0x6f7278, roughness: 0.85 });

  constructor(private map: GameMap) {
    this.rebuild();
  }

  private baseH(t: number): number {
    return this.map.tileSlope(t).minH * HEIGHT_STEP;
  }

  rebuild(): void {
    for (const m of this.meshes) { this.group.remove(m); m.dispose(); }
    this.meshes = [];

    const map = this.map;
    const quay: THREE.Matrix4[] = [];
    const crane: THREE.Matrix4[] = [];
    const tarmac: THREE.Matrix4[] = [];
    const tower: THREE.Matrix4[] = [];
    const buoy: THREE.Matrix4[] = [];
    const lock: THREE.Matrix4[] = [];
    const d = new THREE.Object3D();

    for (let t = 0; t < map.size; t++) {
      const st = stationTypeAt(map, t);
      if (st < 0) {
        // Water structures (locks) aren't stations but scan here too.
        if (isLock(map, t)) {
          const dir = getLockDirection(map, t); // DiagDirection of the descent
          d.position.set(map.tileX(t) + 0.5, this.baseH(t), map.tileY(t) + 0.5);
          d.rotation.set(0, (dir % 2 === 0 ? 0 : Math.PI / 2), 0);
          d.scale.setScalar(1); d.updateMatrix();
          lock.push(d.matrix.clone());
        }
        continue;
      }
      const x = map.tileX(t);
      const y = map.tileY(t);
      const h = this.baseH(t);

      if (st === STATION_TYPE_DOCK) {
        d.position.set(x + 0.5, h, y + 0.5); d.rotation.set(0, 0, 0); d.scale.setScalar(1); d.updateMatrix();
        quay.push(d.matrix.clone());
        d.position.set(x + 0.72, h + 0.16, y + 0.72); d.updateMatrix();
        crane.push(d.matrix.clone());
      } else if (st === STATION_TYPE_AIRPORT) {
        d.position.set(x + 0.5, h, y + 0.5); d.rotation.set(0, 0, 0); d.scale.setScalar(1); d.updateMatrix();
        tarmac.push(d.matrix.clone());
        // Control tower on the airport's origin tile (gfx 0 → makeAirportTile).
        if ((map.m5[t]! & 0xff) === 0) {
          d.position.set(x + 0.5, h + 0.06, y + 0.5); d.updateMatrix();
          tower.push(d.matrix.clone());
        }
      } else if (st === STATION_TYPE_BUOY) {
        d.position.set(x + 0.5, 0.05, y + 0.5); d.rotation.set(0, 0, 0); d.scale.setScalar(1); d.updateMatrix();
        buoy.push(d.matrix.clone());
      }
    }

    const add = (mats: THREE.Matrix4[], geo: THREE.BufferGeometry, mat: THREE.Material): void => {
      if (mats.length === 0) return;
      const mesh = new THREE.InstancedMesh(geo, mat, mats.length);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mats.forEach((m, i) => mesh.setMatrixAt(i, m));
      mesh.instanceMatrix.needsUpdate = true;
      this.group.add(mesh);
      this.meshes.push(mesh);
    };

    add(quay, this.quayGeo, this.quayMat);
    add(crane, this.craneGeo, this.craneMat);
    add(tarmac, this.tarmacGeo, this.tarmacMat);
    add(tower, this.towerGeo, this.towerMat);
    add(buoy, this.buoyGeo, this.buoyMat);
    add(lock, this.lockGeo, this.lockMat);
  }
}
