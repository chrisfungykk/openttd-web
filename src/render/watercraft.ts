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
import { isLock, getLockPart, LockPart } from '../sim/water';
import { InstancePool } from './instances';
import { shipHull } from './vehicle_models';
import { HEIGHT_STEP } from './terrain';
import { directionOf } from './retro_vehicles';
import { companyColor, PLAYER_COMPANY_COLOUR } from './livery';
import type { RetroVehicle } from './retro';

/** Ships advance PROGRESS toward TILE_COST between path tiles (watervehicles.ts). */
const TILE_COST = 192 * 16;
/** Water renders as a flat plane at y=0; float the hull just above it. */
const WATER_Y = 0.05;

/**
 * V6c ship lock z-transit (pure): a lock lifts a ship one height step between its
 * two water levels. The lower end sits at 0, the upper end at `stepH`, and the
 * middle tile ramps between them by the ship's fractional progress across it.
 * Testable independent of three.js.
 */
export function lockTransitY(part: LockPart, frac: number, stepH: number): number {
  const f = frac < 0 ? 0 : frac > 1 ? 1 : frac;
  switch (part) {
    case LockPart.Lower: return 0;
    case LockPart.Upper: return stepH;
    case LockPart.Middle: return stepH * f; // ramp up across the middle tile
    default: return 0;
  }
}

export class ShipRenderer {
  readonly group = new THREE.Group();
  private hulls: InstancePool;
  private dummy = new THREE.Object3D();

  constructor(
    private map: GameMap,
    private wa: WaterAirManager,
  ) {
    // G6d silhouette: hull + tapered bow + bridge + funnel + mast.
    this.hulls = new InstancePool(
      shipHull(),
      new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.2, flatShading: true }),
      this.group,
      64,
    );
  }

  /** V1c: `sink`, when given, also reports each hull as a retro billboard. */
  update(sink?: (v: RetroVehicle) => void): void {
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
      // V6c: lift the hull as it transits a lock between two water levels.
      const y = isLock(this.map, cur)
        ? WATER_Y + lockTransitY(getLockPart(this.map, cur), f, HEIGHT_STEP)
        : WATER_Y;
      // V3: gentle wall-clock bob + roll (presentation only, per-ship phase).
      const t = performance.now() / 1000;
      const phase = ship.id * 1.7;
      this.dummy.position.set(x, y + Math.sin(t * 1.4 + phase) * 0.02, z);
      this.dummy.rotation.set(Math.sin(t * 1.1 + phase) * 0.02, -angle, 0);
      this.dummy.scale.setScalar(1);
      this.dummy.updateMatrix();
      this.hulls.setColorAt(i, companyColor(PLAYER_COMPANY_COLOUR)); // V3 livery
      this.hulls.setMatrixAt(i++, this.dummy.matrix);
      if (sink) {
        sink({ kind: 'ship', engineId: ship.spec.id, direction: directionOf(nx - cx, ny - cy) ?? 0, x, y, z });
      }
    }
    this.hulls.count = i;
    this.hulls.flush();
  }
}
