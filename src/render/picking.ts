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
  /**
   * V5: was a `THREE.LineLoop`, which the WebGPU renderer rejects outright
   * ("Objects of type THREE.LineLoop are not supported") — the highlight never
   * drew and every frame with the cursor over the map logged an error. Caught by
   * the spec-46 §9 screenshot harness. `LineSegments` needs the closing edge
   * spelled out, so the quad is 4 explicit edges = 8 vertices.
   */
  readonly highlight: THREE.LineSegments;

  constructor(private map: GameMap) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(8 * 3), 3));
    this.highlight = new THREE.LineSegments(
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
    // The four tile corners, then each edge written as a vertex pair (LineSegments
    // draws 0-1, 2-3, 4-5, 6-7 — the loop's closing edge is explicit).
    const corners: Array<[number, number]> = [[tx, ty], [tx + 1, ty], [tx + 1, ty + 1], [tx, ty + 1]];
    for (let e = 0; e < 4; e++) {
      const [ax, ay] = corners[e]!;
      const [bx, by] = corners[(e + 1) & 3]!;
      pos.setXYZ(e * 2, ax, h(ax, ay) + lift, ay);
      pos.setXYZ(e * 2 + 1, bx, h(bx, by) + lift, by);
    }
    pos.needsUpdate = true;
    this.highlight.visible = true;
  }
}
