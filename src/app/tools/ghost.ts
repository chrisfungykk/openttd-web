/**
 * Build ghost — a translucent green/red overlay of the tiles a drag covers.
 * App-layer render helper (may use three). Green = whole set is buildable,
 * red = at least one tile is invalid. Spec docs/spec/31-build-tools.md §2,4.
 */

import * as THREE from 'three/webgpu';
import type { GameMap } from '../../sim/map';
import { HEIGHT_STEP } from '../../render/terrain';
import type { Tile } from './place';

const GREEN = 0x3fd17a; // --go
const RED = 0xff5c5c; // --red

export class BuildGhost {
  readonly mesh: THREE.Mesh;
  private geo = new THREE.BufferGeometry();
  private mat = new THREE.MeshBasicMaterial({
    color: GREEN,
    transparent: true,
    opacity: 0.35,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  constructor(private map: GameMap) {
    this.mesh = new THREE.Mesh(this.geo, this.mat);
    this.mesh.renderOrder = 11;
    this.mesh.visible = false;
  }

  private cornerHeight(x: number, y: number): number {
    const cx = Math.min(Math.max(x, 0), this.map.sizeX - 1);
    const cy = Math.min(Math.max(y, 0), this.map.sizeY - 1);
    return this.map.height[this.map.tileXY(cx, cy)]! * HEIGHT_STEP + 0.05;
  }

  show(tiles: Tile[], valid: boolean): void {
    if (tiles.length === 0) {
      this.hide();
      return;
    }
    this.mat.color.setHex(valid ? GREEN : RED);
    const pos = new Float32Array(tiles.length * 6 * 3); // 2 tris × 3 verts × xyz
    let o = 0;
    const push = (x: number, yv: number, z: number): void => {
      pos[o++] = x;
      pos[o++] = yv;
      pos[o++] = z;
    };
    for (const t of tiles) {
      const x0 = t.x;
      const x1 = t.x + 1;
      const z0 = t.y;
      const z1 = t.y + 1;
      const hA = this.cornerHeight(x0, z0);
      const hB = this.cornerHeight(x1, z0);
      const hC = this.cornerHeight(x1, z1);
      const hD = this.cornerHeight(x0, z1);
      // tri 1: A,B,C  tri 2: A,C,D
      push(x0, hA, z0);
      push(x1, hB, z0);
      push(x1, hC, z1);
      push(x0, hA, z0);
      push(x1, hC, z1);
      push(x0, hD, z1);
    }
    this.geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.geo.computeBoundingSphere();
    this.mesh.visible = true;
  }

  hide(): void {
    this.mesh.visible = false;
  }
}
