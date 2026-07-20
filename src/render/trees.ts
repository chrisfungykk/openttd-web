/**
 * Instanced tree rendering — one InstancedMesh per part (trunk + canopy),
 * low-poly stylized cones/cylinders (G0 pass; asset models arrive G1).
 * Growth stage scales the tree; count places up to 4 per tile with
 * deterministic in-tile offsets.
 */

import * as THREE from 'three';
import { GameMap, TileType } from '../sim/map';
import { getTreeCount, getTreeGrowth, TreeGrowth } from '../sim/trees';
import { HEIGHT_STEP } from './terrain';

const MAX_INSTANCES = 200_000;

/** Deterministic in-tile offsets for up to 4 trees (quarter positions). */
const TREE_OFFSETS: ReadonlyArray<readonly [number, number]> = [
  [0.3, 0.3],
  [0.7, 0.6],
  [0.4, 0.75],
  [0.72, 0.28],
];

function growthScale(g: TreeGrowth): number {
  switch (g) {
    case TreeGrowth.Growing1: return 0.35;
    case TreeGrowth.Growing2: return 0.55;
    case TreeGrowth.Growing3: return 0.8;
    case TreeGrowth.Grown: return 1.0;
    case TreeGrowth.Dying1: return 0.95;
    case TreeGrowth.Dying2: return 0.9;
    case TreeGrowth.Dead: return 0.7;
  }
}

export class TreeRenderer {
  readonly group = new THREE.Group();
  private trunks: THREE.InstancedMesh;
  private canopies: THREE.InstancedMesh;
  private dummy = new THREE.Object3D();

  constructor(private map: GameMap) {
    const trunkGeo = new THREE.CylinderGeometry(0.03, 0.05, 0.25, 5);
    trunkGeo.translate(0, 0.125, 0);
    const canopyGeo = new THREE.ConeGeometry(0.16, 0.45, 6);
    canopyGeo.translate(0, 0.45, 0);

    this.trunks = new THREE.InstancedMesh(
      trunkGeo,
      new THREE.MeshStandardMaterial({ color: 0x5d4034, roughness: 0.9 }),
      MAX_INSTANCES,
    );
    this.canopies = new THREE.InstancedMesh(
      canopyGeo,
      new THREE.MeshStandardMaterial({ color: 0x1f4d1f, roughness: 0.85 }),
      MAX_INSTANCES,
    );
    this.trunks.frustumCulled = false;
    this.canopies.frustumCulled = false;
    this.group.add(this.trunks, this.canopies);
    this.rebuild();
  }

  /** Full instance rebuild from map state (cheap: linear scan). */
  rebuild(): void {
    const map = this.map;
    let idx = 0;

    for (let t = 0; t < map.size && idx < MAX_INSTANCES; t++) {
      if (map.getTileType(t) !== TileType.Trees) continue;
      const x = map.tileX(t);
      const y = map.tileY(t);
      const count = getTreeCount(map, t);
      const scale = growthScale(getTreeGrowth(map, t));

      for (let i = 0; i < count && idx < MAX_INSTANCES; i++) {
        const [ox, oy] = TREE_OFFSETS[i]!;
        const h = map.tileHeight(t) * HEIGHT_STEP;
        this.dummy.position.set(x + ox, h, y + oy);
        this.dummy.scale.setScalar(scale);
        this.dummy.rotation.y = ((t * 7 + i * 13) % 16) * (Math.PI / 8);
        this.dummy.updateMatrix();
        this.trunks.setMatrixAt(idx, this.dummy.matrix);
        this.canopies.setMatrixAt(idx, this.dummy.matrix);
        idx++;
      }
    }

    this.trunks.count = idx;
    this.canopies.count = idx;
    this.trunks.instanceMatrix.needsUpdate = true;
    this.canopies.instanceMatrix.needsUpdate = true;
  }
}
