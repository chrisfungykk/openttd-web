/**
 * Tile picking — raycast from screen position onto the terrain and
 * resolve to a tile coordinate, plus a highlight marker.
 *
 * J3 (spec 90 §4): the marker now carries upstream's three selection colours
 * rather than always drawing white. Upstream swaps the *palette* of the same
 * `SPR_SELECT_TILE` sprite (viewport.cpp:914-935): `PAL_NONE` normally,
 * `PALETTE_SEL_TILE_RED` (772) when the operation is invalid, and
 * `PALETTE_SEL_TILE_BLUE` (773) for a coverage area. We have no palette
 * animation, so the line colour stands in for the palette swap — the
 * *distinction* is what the player reads, and it was missing entirely.
 */

import * as THREE from 'three/webgpu';
import { GameMap } from '../sim/map';
import { HEIGHT_STEP } from './terrain';

/** The three selection states upstream's palettes encode. */
export type HighlightTint = 'normal' | 'red' | 'blue';

const TINT_COLOR: Record<HighlightTint, number> = {
  normal: 0xffffff, // PAL_NONE — the sprite's own white
  red: 0xff5c5c, // PALETTE_SEL_TILE_RED (sprites.h:1584)
  blue: 0x66ccff, // PALETTE_SEL_TILE_BLUE (sprites.h:1585)
};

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
  private material: THREE.LineBasicMaterial;
  private tint: HighlightTint = 'normal';

  constructor(private map: GameMap) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(8 * 3), 3));
    this.material = new THREE.LineBasicMaterial({ color: TINT_COLOR.normal, linewidth: 2 });
    this.highlight = new THREE.LineSegments(geo, this.material);
    this.highlight.visible = false;
    this.highlight.renderOrder = 10;
  }

  /**
   * `SetSelectionRed` and the coverage path (viewport.cpp:2256-2260, :1186-1191)
   * collapsed into one setter, since our marker has a single palette slot where
   * upstream picks one per drawn tile.
   */
  setTint(tint: HighlightTint): void {
    if (this.tint === tint) return;
    this.tint = tint;
    this.material.color.setHex(TINT_COLOR[tint]);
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
