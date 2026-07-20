/**
 * House rendering — instanced boxes sized/colored by house type (G0).
 */

import * as THREE from 'three';
import { GameMap } from '../sim/map';
import { isHouseTile, getHouseType } from '../sim/town';
import { HOUSE_SPECS } from '../sim/data/houses';
import { HEIGHT_STEP } from './terrain';

const MAX = 100_000;

export class HouseRenderer {
  readonly group = new THREE.Group();
  private small: THREE.InstancedMesh;
  private tall: THREE.InstancedMesh;
  private dummy = new THREE.Object3D();

  constructor(private map: GameMap) {
    const smallGeo = new THREE.BoxGeometry(0.7, 0.35, 0.7);
    smallGeo.translate(0, 0.175, 0);
    const tallGeo = new THREE.BoxGeometry(0.6, 0.9, 0.6);
    tallGeo.translate(0, 0.45, 0);

    this.small = new THREE.InstancedMesh(
      smallGeo,
      new THREE.MeshStandardMaterial({ color: 0xb08968, roughness: 0.8 }),
      MAX,
    );
    this.tall = new THREE.InstancedMesh(
      tallGeo,
      new THREE.MeshStandardMaterial({ color: 0x8899aa, roughness: 0.6 }),
      MAX,
    );
    this.small.frustumCulled = false;
    this.tall.frustumCulled = false;
    this.group.add(this.small, this.tall);
    this.rebuild();
  }

  rebuild(): void {
    let si = 0;
    let ti = 0;
    const map = this.map;
    for (let t = 0; t < map.size; t++) {
      if (!isHouseTile(map, t)) continue;
      const spec = HOUSE_SPECS.find((h) => h.id === getHouseType(map, t));
      const x = map.tileX(t);
      const y = map.tileY(t);
      const h = map.tileSlope(t).minH * HEIGHT_STEP;
      this.dummy.position.set(x + 0.5, h, y + 0.5);
      this.dummy.rotation.set(0, ((t * 13) % 4) * (Math.PI / 2), 0);
      this.dummy.scale.setScalar(1);
      this.dummy.updateMatrix();
      const isTall = (spec?.population ?? 0) > 100;
      if (isTall && ti < MAX) this.tall.setMatrixAt(ti++, this.dummy.matrix);
      else if (si < MAX) this.small.setMatrixAt(si++, this.dummy.matrix);
    }
    this.small.count = si;
    this.tall.count = ti;
    this.small.instanceMatrix.needsUpdate = true;
    this.tall.instanceMatrix.needsUpdate = true;
  }
}
