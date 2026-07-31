/**
 * Aircraft rendering (G-P2) — the second previously-invisible entity class.
 * Aircraft fly point-to-point between airport stations with a parked → taxi →
 * takeoff → cruise → landing FSM (src/sim/watervehicles). Position is resolved
 * from the FSM state: parked at the airport station tile, climbing on takeoff,
 * interpolated between airports while cruising (at cruise altitude), descending
 * on landing. Fuselage is a low-poly box (silhouettes arrive in G-P3).
 */

import * as THREE from 'three/webgpu';
import { GameMap } from '../sim/map';
import { WaterAirManager, VState } from '../sim/watervehicles';
import { StationManager } from '../sim/station';
import { InstancePool } from './instances';
import { planeBody } from './vehicle_models';
import { directionOf } from './retro_vehicles';
import { companyColor, PLAYER_COMPANY_COLOUR } from './livery';
import type { RetroVehicle } from './retro';

const PARK_Y = 0.3;
const CRUISE_Y = 6.0;
const RAMP_TICKS = 60; // takeoff/landing FSM window (watervehicles.ts)

export class AircraftRenderer {
  readonly group = new THREE.Group();
  private bodies: InstancePool;
  private dummy = new THREE.Object3D();

  constructor(
    private map: GameMap,
    private wa: WaterAirManager,
    private stations: StationManager,
  ) {
    // G6d silhouette: fuselage + nose + wings + tailplane + fin + two engines.
    this.bodies = new InstancePool(
      planeBody(),
      new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.35, metalness: 0.5, flatShading: true }),
      this.group,
      32,
    );
  }

  private stationTile(id: number): number | undefined {
    return this.stations.stations.get(id)?.signTile;
  }

  private center(tile: number): { x: number; z: number } {
    return { x: this.map.tileX(tile) + 0.5, z: this.map.tileY(tile) + 0.5 };
  }

  /** V1c: `sink`, when given, also reports each aircraft as a retro billboard. */
  update(sink?: (v: RetroVehicle) => void): void {
    this.bodies.ensure(this.wa.aircraft.size);
    let i = 0;
    for (const plane of this.wa.aircraft.values()) {
      const atTile = this.stationTile(plane.atStation);
      if (atTile === undefined) continue;
      const at = this.center(atTile);

      let x = at.x;
      let z = at.z;
      let y = PARK_Y;
      let angle = 0;

      if (plane.state === VState.TakingOff) {
        y = PARK_Y + (Math.min(plane.cruiseProgress, RAMP_TICKS) / RAMP_TICKS) * (CRUISE_Y - PARK_Y);
      } else if (plane.state === VState.Cruising) {
        const destTile = this.stationTile(plane.destStation);
        if (destTile !== undefined) {
          const dest = this.center(destTile);
          const f = plane.cruiseLength > 0 ? Math.min(plane.cruiseProgress / plane.cruiseLength, 1) : 0;
          x = at.x + (dest.x - at.x) * f;
          z = at.z + (dest.z - at.z) * f;
          angle = Math.atan2(dest.z - at.z, dest.x - at.x);
        }
        y = CRUISE_Y;
      } else if (plane.state === VState.Landing) {
        const destTile = this.stationTile(plane.destStation);
        const dest = destTile !== undefined ? this.center(destTile) : at;
        x = dest.x;
        z = dest.z;
        // cruiseProgress climbs 0→RAMP_TICKS during landing → descend.
        y = PARK_Y + (1 - Math.min(plane.cruiseProgress, RAMP_TICKS) / RAMP_TICKS) * (CRUISE_Y - PARK_Y);
      }

      this.dummy.position.set(x, y, z);
      this.dummy.rotation.set(0, -angle, 0);
      this.dummy.scale.setScalar(1);
      this.dummy.updateMatrix();
      this.bodies.setColorAt(i, companyColor(PLAYER_COMPANY_COLOUR)); // V3 livery
      this.bodies.setMatrixAt(i++, this.dummy.matrix);
      if (sink) {
        // `angle` is the great-circle heading toward the destination (0 when
        // parked); convert it back to the 8-way Direction the sprites use.
        const dir = directionOf(Math.round(Math.cos(angle)), Math.round(Math.sin(angle)));
        sink({ kind: 'aircraft', engineId: plane.spec.id, direction: dir ?? 0, x, y, z });
      }
    }
    this.bodies.count = i;
    this.bodies.flush();
  }
}
