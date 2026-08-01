/**
 * Train rendering — instanced boxes per consist part positioned along the
 * train's piece path (G0; models arrive G1).
 */

import * as THREE from 'three/webgpu';
import { GameMap } from '../sim/map';
import { TrainManager, TrainState } from '../sim/train';
import { pieceAdvanceCost, trackdirToTrack, TRACKDIR_TO_DIRECTION } from '../sim/trackdir';
import { RailVehType } from '../sim/data/rail_engines';
import { HEIGHT_STEP } from './terrain';
import { InstancePool } from './instances';
import { locoBody, wagonBody } from './vehicle_models';
import { companyColor, PLAYER_COMPANY_COLOUR } from './livery';
import type { RetroVehicle } from './retro';

/** Tile-local piece endpoints matching render/rail.ts PIECES. */
const PIECE_ENDPOINTS: ReadonlyArray<{ from: [number, number]; to: [number, number] }> = [
  { from: [0, 0.5], to: [1, 0.5] }, // X (td toward NE enters at SW side... direction handled below)
  { from: [0.5, 0], to: [0.5, 1] }, // Y
  { from: [0.5, 0], to: [0, 0.5] }, // Upper
  { from: [0.5, 1], to: [1, 0.5] }, // Lower
  { from: [0.5, 0], to: [1, 0.5] }, // Left
  { from: [0.5, 1], to: [0, 0.5] }, // Right
];

export class TrainRenderer {
  readonly group = new THREE.Group();
  private engines: InstancePool;
  private wagons: InstancePool;
  private dummy = new THREE.Object3D();

  constructor(
    private map: GameMap,
    private trains: TrainManager,
  ) {
    // G6d silhouettes: loco (hood+cab+roof+chimney+bogies) + wagon (body+roof+
    // bogies) — shared, testable builders.
    const mat = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.25, flatShading: true });
    // R1.3: start at 256 parts, grow with the fleet.
    this.engines = new InstancePool(locoBody(), mat, this.group, 256);
    this.wagons = new InstancePool(wagonBody(), mat, this.group, 256);
  }

  /** Position along a piece at fraction f (0..1), respecting trackdir orientation. */
  private piecePos(tile: number, td: number, f: number): { x: number; z: number; angle: number } {
    const track = trackdirToTrack(td);
    const ep = PIECE_ENDPOINTS[track]!;
    // Reverse trackdirs (≥8) traverse the piece backwards
    const rev = td >= 8;
    // For X: td 0 (X_NE) moves toward NE = -x; endpoints from (0,0.5)→(1,0.5)
    // are drawn +x; X_NE traverses to→from. Same logic per piece: define
    // canonical traversal from→to matching the *_SW/_SE (positive) direction.
    const forward = track === 0 ? td === 8 : track === 1 ? td === 1 : !rev;
    const t0 = forward ? ep.from : ep.to;
    const t1 = forward ? ep.to : ep.from;
    const lx = t0[0] + (t1[0] - t0[0]) * f;
    const lz = t0[1] + (t1[1] - t0[1]) * f;
    const angle = Math.atan2(t1[1] - t0[1], t1[0] - t0[0]);
    const x = this.map.tileX(tile) + lx;
    const z = this.map.tileY(tile) + lz;
    return { x, z, angle };
  }

  /**
   * V1c: when `sink` is given, each drawn part is also reported to it as a retro
   * billboard (same position, plus the engine id and `Direction` the sprite tables
   * need). Sharing this loop keeps the two tiers from drifting apart — the retro
   * tier can't compute piece interpolation independently without duplicating it.
   */
  update(sink?: (v: RetroVehicle) => void): void {
    let ei = 0;
    let wi = 0;

    // Grow the pools to an upper bound before writing (cheap: O(trains)).
    let ub = 0;
    for (const train of this.trains.trains.values()) {
      if (train.state === TrainState.Moving && train.path.length > 0) ub += train.parts.length;
    }
    this.engines.ensure(ub);
    this.wagons.ensure(ub);

    for (const train of this.trains.trains.values()) {
      if (train.state !== TrainState.Moving || train.path.length === 0) continue;

      // Each part trails the head by one piece (simplified spacing)
      for (let p = 0; p < train.parts.length; p++) {
        const pieceIdx = train.headPiece - p;
        if (pieceIdx < 0) break;
        const piece = train.path[pieceIdx];
        if (!piece) continue;
        const cost = pieceAdvanceCost(piece.td);
        const f = pieceIdx === train.headPiece ? Math.min(train.pieceProgress / cost, 1) : 0.5;
        const { x, z, angle } = this.piecePos(piece.tile, piece.td, f);
        const h = this.map.tileSlope(piece.tile).minH * HEIGHT_STEP + 0.05;

        this.dummy.position.set(x, h, z);
        this.dummy.rotation.set(0, -angle, 0);
        this.dummy.scale.setScalar(1);
        this.dummy.updateMatrix();

        const part = train.parts[p]!;
        const isEngine = part.spec.vehType !== RailVehType.Wagon;
        if (isEngine) {
          // V3: company livery via the previously-dead setColorAt hook.
          this.engines.setColorAt(ei, companyColor(PLAYER_COMPANY_COLOUR));
          this.engines.setMatrixAt(ei++, this.dummy.matrix);
        } else {
          this.wagons.setMatrixAt(wi++, this.dummy.matrix);
        }
        if (sink) {
          sink({
            kind: 'train',
            engineId: part.spec.id,
            direction: TRACKDIR_TO_DIRECTION[piece.td] ?? 0,
            x, y: h, z,
            // D1 (spec 65 §7): a NewGRF wagon-override map keys on what hauls
            // the wagon, so every part carries the consist's lead engine id.
            leadEngineId: train.parts[0]?.spec.id ?? part.spec.id,
          });
        }
      }
    }

    this.engines.count = ei;
    this.wagons.count = wi;
    this.engines.flush();
    this.wagons.flush();
  }
}
