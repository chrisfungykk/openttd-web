/**
 * Station-catchment viewport overlay (pU) — the tinted tile area OTTD paints
 * when `WID_SV_CATCHMENT` is lowered (station_gui.cpp:1435-1437, backed by
 * `_viewport_highlight_station`). GAP_SCREENS v2 backlog row 1.
 *
 * Render-only: a translucent quad per catchment tile, laid on the terrain. The
 * tile set comes from the pure `ui/catchment.ts` geometry, so nothing here
 * reads or writes sim state.
 */

import * as THREE from 'three/webgpu';
import { GameMap } from '../sim/map';
import { HEIGHT_STEP } from './terrain';

/** Lift above the terrain so the overlay never z-fights the ground. */
const LIFT = 0.05;

export class CatchmentOverlay {
  readonly group = new THREE.Group();
  private mesh: THREE.Mesh | null = null;
  private material = new THREE.MeshBasicMaterial({
    color: 0x66ccff,
    transparent: true,
    opacity: 0.28,
    depthWrite: false,
  });

  constructor(private map: GameMap) {
    this.group.renderOrder = 9;
  }

  /** Paint the given tiles; an empty list clears the overlay. */
  show(tiles: readonly number[]): void {
    this.clear();
    if (tiles.length === 0) return;

    const m = this.map;
    const positions = new Float32Array(tiles.length * 4 * 3);
    const indices: number[] = [];
    const h = (x: number, y: number): number =>
      m.height[m.tileXY(Math.min(x, m.sizeX - 1), Math.min(y, m.sizeY - 1))]! * HEIGHT_STEP + LIFT;

    tiles.forEach((t, i) => {
      const x = m.tileX(t);
      const y = m.tileY(t);
      const b = i * 12;
      positions.set([x, h(x, y), y], b);
      positions.set([x + 1, h(x + 1, y), y], b + 3);
      positions.set([x + 1, h(x + 1, y + 1), y + 1], b + 6);
      positions.set([x, h(x, y + 1), y + 1], b + 9);
      const v = i * 4;
      indices.push(v, v + 2, v + 1, v, v + 3, v + 2);
    });

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setIndex(indices);
    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.renderOrder = 9;
    this.group.add(this.mesh);
  }

  /** Remove the overlay and free its geometry. */
  clear(): void {
    if (!this.mesh) return;
    this.group.remove(this.mesh);
    this.mesh.geometry.dispose();
    this.mesh = null;
  }
}
