/**
 * Tile picking — raycast from screen position onto the terrain and
 * resolve to a tile coordinate, plus a highlight marker.
 */

import * as THREE from 'three/webgpu';
import { GameMap } from '../sim/map';
import { HEIGHT_STEP } from './terrain';

export class TilePicker {
  private raycaster = new THREE.Raycaster();
  private ndc = new THREE.Vector2();
  readonly highlight: THREE.LineLoop;

  constructor(private map: GameMap) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(4 * 3), 3));
    this.highlight = new THREE.LineLoop(
      geo,
      new THREE.LineBasicMaterial({ color: 0xffffff, linewidth: 2 }),
    );
    this.highlight.visible = false;
    this.highlight.renderOrder = 10;
  }

  /**
   * Pick the tile under screen coords. Returns tile x/y or null.
   * Raycasts against terrain group children.
   */
  pick(
    clientX: number,
    clientY: number,
    dom: HTMLElement,
    camera: THREE.Camera,
    terrain: THREE.Object3D,
  ): { x: number; y: number } | null {
    const rect = dom.getBoundingClientRect();
    this.ndc.set(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(this.ndc, camera);
    const hits = this.raycaster.intersectObject(terrain, true);
    const hit = hits[0];
    if (!hit) {
      this.highlight.visible = false;
      return null;
    }

    const tx = Math.floor(hit.point.x);
    const ty = Math.floor(hit.point.z);
    if (!this.map.isValidXY(tx, ty)) {
      this.highlight.visible = false;
      return null;
    }

    this.showHighlight(tx, ty);
    return { x: tx, y: ty };
  }

  private showHighlight(tx: number, ty: number): void {
    const h = (x: number, y: number): number =>
      this.map.height[this.map.tileXY(Math.min(x, this.map.sizeX - 1), Math.min(y, this.map.sizeY - 1))]! *
      HEIGHT_STEP;

    const pos = this.highlight.geometry.getAttribute('position') as THREE.BufferAttribute;
    const lift = 0.03;
    pos.setXYZ(0, tx, h(tx, ty) + lift, ty);
    pos.setXYZ(1, tx + 1, h(tx + 1, ty) + lift, ty);
    pos.setXYZ(2, tx + 1, h(tx + 1, ty + 1) + lift, ty + 1);
    pos.setXYZ(3, tx, h(tx, ty + 1) + lift, ty + 1);
    pos.needsUpdate = true;
    this.highlight.visible = true;
  }
}
