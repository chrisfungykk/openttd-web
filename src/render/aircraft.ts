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
import { box, merge } from './models';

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
    // Fuselage + swept wings + tail fin — merged, vertex-coloured (G-P3).
    const body = merge([
      box(0.5, 0.11, 0.12, 0xe6ebf0, 0, 0, 0),
      box(0.14, 0.03, 0.5, 0xc6d0da, -0.02, 0.03, 0), // wings
      box(0.1, 0.03, 0.16, 0xc6d0da, -0.2, 0.03, 0), // tailplane
      box(0.08, 0.12, 0.03, 0xb43a3a, -0.21, 0.05, 0), // fin
    ]);
    this.bodies = new InstancePool(
      body,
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

  update(): void {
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
      this.bodies.setMatrixAt(i++, this.dummy.matrix);
    }
    this.bodies.count = i;
    this.bodies.flush();
  }
}
