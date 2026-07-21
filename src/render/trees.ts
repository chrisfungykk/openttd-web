/**
 * Instanced tree rendering — one InstancedMesh per part (trunk + canopy),
 * low-poly stylized cones/cylinders (G0 pass; asset models arrive G1).
 * Growth stage scales the tree; count places up to 4 per tile with
 * deterministic in-tile offsets.
 */

import * as THREE from 'three/webgpu';
import { GameMap, TileType } from '../sim/map';
import { getTreeCount, getTreeGrowth, TreeGrowth } from '../sim/trees';
import { HEIGHT_STEP } from './terrain';
import { InstancePool } from './instances';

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
  private trunks: InstancePool;
  private canopies: InstancePool;
  private canopyMat: THREE.MeshStandardNodeMaterial;
  private dummy = new THREE.Object3D();

  constructor(private map: GameMap) {
    const trunkGeo = new THREE.CylinderGeometry(0.03, 0.05, 0.25, 5);
    trunkGeo.translate(0, 0.125, 0);
    const canopyGeo = new THREE.ConeGeometry(0.16, 0.45, 6);
    canopyGeo.translate(0, 0.45, 0);

    // R1.3: pools start small (4096) and grow to actual tree instance count.
    this.canopyMat = new THREE.MeshStandardNodeMaterial({ color: 0x1f4d1f, roughness: 0.85 });
    this.trunks = new InstancePool(trunkGeo, new THREE.MeshStandardNodeMaterial({ color: 0x5d4034, roughness: 0.9 }), this.group, 4096);
    this.canopies = new InstancePool(canopyGeo, this.canopyMat, this.group, 4096);
    this.rebuild();
  }

  /** G-P5 seasonal foliage tint (autumn/winter), multiplies the canopy colour. */
  setSeasonTint(c: THREE.Color): void {
    this.canopyMat.color.copy(c);
  }

  /** Full instance rebuild from map state (linear scan; throttled by caller). */
  rebuild(): void {
    const map = this.map;
    const mats: THREE.Matrix4[] = [];

    for (let t = 0; t < map.size; t++) {
      if (map.getTileType(t) !== TileType.Trees) continue;
      const x = map.tileX(t);
      const y = map.tileY(t);
      const count = getTreeCount(map, t);
      const scale = growthScale(getTreeGrowth(map, t));
      const h = map.tileHeight(t) * HEIGHT_STEP;

      for (let i = 0; i < count; i++) {
        const [ox, oy] = TREE_OFFSETS[i]!;
        this.dummy.position.set(x + ox, h, y + oy);
        this.dummy.scale.setScalar(scale);
        this.dummy.rotation.y = ((t * 7 + i * 13) % 16) * (Math.PI / 8);
        this.dummy.updateMatrix();
        mats.push(this.dummy.matrix.clone());
      }
    }

    this.trunks.ensure(mats.length);
    this.canopies.ensure(mats.length);
    for (let i = 0; i < mats.length; i++) {
      this.trunks.setMatrixAt(i, mats[i]!);
      this.canopies.setMatrixAt(i, mats[i]!);
    }
    this.trunks.count = mats.length;
    this.canopies.count = mats.length;
    this.trunks.flush();
    this.canopies.flush();
  }
}
