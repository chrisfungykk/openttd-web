/**
 * House rendering — instanced boxes sized/colored by house type (G0).
 */

import * as THREE from 'three/webgpu';
import { GameMap } from '../sim/map';
import { isHouseTile, getHouseType } from '../sim/town';
import { isIndustryTile } from '../sim/industry';
import { HOUSE_BY_ID } from '../sim/data/houses';
import { HEIGHT_STEP } from './terrain';
import { InstancePool } from './instances';

export class HouseRenderer {
  readonly group = new THREE.Group();
  private small: InstancePool;
  private tall: InstancePool;
  private industry: InstancePool;
  private dummy = new THREE.Object3D();

  constructor(private map: GameMap) {
    const smallGeo = new THREE.BoxGeometry(0.7, 0.35, 0.7);
    smallGeo.translate(0, 0.175, 0);
    const tallGeo = new THREE.BoxGeometry(0.6, 0.9, 0.6);
    tallGeo.translate(0, 0.45, 0);
    const indGeo = new THREE.BoxGeometry(0.85, 0.5, 0.85);
    indGeo.translate(0, 0.25, 0);

    // R1.3: pools start at 1024 and grow with the town/industry footprint.
    this.small = new InstancePool(smallGeo, new THREE.MeshStandardNodeMaterial({ color: 0xb08968, roughness: 0.8 }), this.group, 1024);
    this.tall = new InstancePool(tallGeo, new THREE.MeshStandardNodeMaterial({ color: 0x8899aa, roughness: 0.6 }), this.group, 1024);
    this.industry = new InstancePool(indGeo, new THREE.MeshStandardNodeMaterial({ color: 0x776644, roughness: 0.7, metalness: 0.2 }), this.group, 512);
    this.rebuild();
  }

  rebuild(): void {
    const map = this.map;
    const smallM: THREE.Matrix4[] = [];
    const tallM: THREE.Matrix4[] = [];
    const indM: THREE.Matrix4[] = [];
    for (let t = 0; t < map.size; t++) {
      if (isIndustryTile(map, t)) {
        const h = map.tileSlope(t).minH * HEIGHT_STEP;
        this.dummy.position.set(map.tileX(t) + 0.5, h, map.tileY(t) + 0.5);
        this.dummy.rotation.set(0, 0, 0);
        this.dummy.scale.setScalar(1);
        this.dummy.updateMatrix();
        indM.push(this.dummy.matrix.clone());
        continue;
      }
      if (!isHouseTile(map, t)) continue;
      const spec = HOUSE_BY_ID.get(getHouseType(map, t));
      const h = map.tileSlope(t).minH * HEIGHT_STEP;
      this.dummy.position.set(map.tileX(t) + 0.5, h, map.tileY(t) + 0.5);
      this.dummy.rotation.set(0, ((t * 13) % 4) * (Math.PI / 2), 0);
      this.dummy.scale.setScalar(1);
      this.dummy.updateMatrix();
      ((spec?.population ?? 0) > 100 ? tallM : smallM).push(this.dummy.matrix.clone());
    }
    this.fill(this.small, smallM);
    this.fill(this.tall, tallM);
    this.fill(this.industry, indM);
  }

  private fill(pool: InstancePool, mats: THREE.Matrix4[]): void {
    pool.ensure(mats.length);
    for (let i = 0; i < mats.length; i++) pool.setMatrixAt(i, mats[i]!);
    pool.count = mats.length;
    pool.flush();
  }
}
