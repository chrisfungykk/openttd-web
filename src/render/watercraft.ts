/**
 * Ship rendering (G-P2) — the first draw of a fully-simulated but previously
 * invisible entity class. Ships BFS-route over water tiles (src/sim/watervehicles),
 * so a moving ship interpolates along its tile path exactly like a road vehicle;
 * a stopped ship sits at its current path tile. Hulls are low-poly boxes
 * (per-type silhouettes arrive in G-P3).
 */

import * as THREE from 'three/webgpu';
import { GameMap } from '../sim/map';
import { WaterAirManager, VState } from '../sim/watervehicles';
import { InstancePool } from './instances';
import { box, cyl, merge } from './models';

/** Ships advance PROGRESS toward TILE_COST between path tiles (watervehicles.ts). */
const TILE_COST = 192 * 16;
/** Water renders as a flat plane at y=0; float the hull just above it. */
const WATER_Y = 0.05;

export class ShipRenderer {
  readonly group = new THREE.Group();
  private hulls: InstancePool;
  private dummy = new THREE.Object3D();

  constructor(
    private map: GameMap,
    private wa: WaterAirManager,
  ) {
    // Hull + white superstructure + funnel — merged, vertex-coloured (G-P3).
    const hullGeo = merge([
      box(0.62, 0.12, 0.24, 0x8a3428, 0, 0.02, 0),
      box(0.24, 0.13, 0.2, 0xe8e8ea, 0.08, 0.14, 0), // bridge
      cyl(0.045, 0.05, 0.12, 0xc03028, 0.02, 0.27, 0, 6), // funnel
    ]);
    this.hulls = new InstancePool(
      hullGeo,
      new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.2, flatShading: true }),
      this.group,
      64,
    );
  }

  update(): void {
    this.hulls.ensure(this.wa.ships.size);
    let i = 0;
    for (const ship of this.wa.ships.values()) {
      if (ship.path.length === 0) continue;
      let cur: number;
      let next: number;
      let f = 0;
      if (ship.state === VState.Moving && ship.path.length > 1) {
        const idx = Math.min(ship.pathIdx, ship.path.length - 2);
        cur = ship.path[idx]!;
        next = ship.path[idx + 1]!;
        f = Math.min(ship.progress / TILE_COST, 1);
      } else {
        cur = ship.path[Math.min(ship.pathIdx, ship.path.length - 1)]!;
        next = cur;
      }
      const cx = this.map.tileX(cur);
      const cy = this.map.tileY(cur);
      const nx = this.map.tileX(next);
      const ny = this.map.tileY(next);
      const x = cx + (nx - cx) * f + 0.5;
      const z = cy + (ny - cy) * f + 0.5;
      const angle = Math.atan2(ny - cy, nx - cx);
      this.dummy.position.set(x, WATER_Y, z);
      this.dummy.rotation.set(0, -angle, 0);
      this.dummy.scale.setScalar(1);
      this.dummy.updateMatrix();
      this.hulls.setMatrixAt(i++, this.dummy.matrix);
    }
    this.hulls.count = i;
    this.hulls.flush();
  }
}
