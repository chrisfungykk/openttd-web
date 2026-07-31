/**
 * Rail rendering — generated geometry per track piece.
 *
 * G0 pass: each track bit renders as a pair of rails (thin boxes) following
 * the piece's path across the tile; depots as simple sheds; tunnel portals
 * and bridge decks as boxes. Real models arrive in G1.
 */

import * as THREE from 'three/webgpu';
import { GameMap, TileType } from '../sim/map';
import {
  TrackBits, RailType, getTrackBits, getRailTileType, RailTileType,
  getDepotDirection, getRailType, isPlainRail,
} from '../sim/rail';
import { hasSignals, hasSignalOnTrack, getSignalStateByTrackdir } from '../sim/signals';
import { isBridgeHead, isTunnelHead, getTunnelBridgeDirection, hasBridgeAbove } from '../sim/tunnelbridge';
import { stationTypeAt } from '../sim/watervehicles';
import { HEIGHT_STEP } from './terrain';
import { box, merge } from './models';

/** StationType RAIL = 0 (station_map.h). Dock/airport/buoy/bay draw elsewhere. */
const STATION_TYPE_RAIL = 0;

const RAIL_COLORS: Record<RailType, number> = {
  [RailType.Rail]: 0x777777,
  [RailType.Electric]: 0x8a8a66,
  [RailType.Monorail]: 0xaaaacc,
  [RailType.Maglev]: 0xccccee,
};

// Piece geometry per upstream orientation. World mapping: N corner at (x,y),
// W at (x+1,y), E at (x,y+1), S at (x+1,y+1). Edge midpoints: NW edge (N-W) =
// (x+0.5, y); NE edge (N-E) = (x, y+0.5); SW edge (W-S) = (x+1, y+0.5);
// SE edge (E-S) = (x+0.5, y+1). X runs NE→SW, Y runs NW→SE; corner tracks
// connect the two edges adjacent to their corner.
const PIECES: ReadonlyArray<{ bit: TrackBits; from: [number, number]; to: [number, number] }> = [
  { bit: TrackBits.X, from: [0, 0.5], to: [1, 0.5] },
  { bit: TrackBits.Y, from: [0.5, 0], to: [0.5, 1] },
  { bit: TrackBits.Upper, from: [0.5, 0], to: [0, 0.5] }, // N corner side
  { bit: TrackBits.Lower, from: [0.5, 1], to: [1, 0.5] }, // S corner side
  { bit: TrackBits.Left, from: [0.5, 0], to: [1, 0.5] }, // W corner side
  { bit: TrackBits.Right, from: [0.5, 1], to: [0, 0.5] }, // E corner side
];

export class RailRenderer {
  readonly group = new THREE.Group();
  /**
   * V5 (spec 46 §5): sub-groups whose visibility/opacity a transparency option
   * owns. Track, signals and tunnel portals are ungated upstream so they stay on
   * `group` directly; depots + station platforms are `TO_BUILDINGS`, bridge
   * decks/ramps are `TO_BRIDGES`, catenary is `TO_CATENARY`.
   */
  readonly buildingsGroup = new THREE.Group();
  readonly bridgesGroup = new THREE.Group();
  readonly catenaryGroup = new THREE.Group();
  private meshes: THREE.InstancedMesh[] = [];

  // R1.2: geometry + material caches. The old rebuild() created fresh geo/mat
  // on every game-day rebuild and never disposed the removed meshes — an
  // unbounded GPU leak. Now geo/mat live for the renderer's lifetime and only
  // the lightweight InstancedMesh wrappers are recreated (+ disposed) per build.
  private railGeo = new THREE.BoxGeometry(1, 0.04, 0.22);
  private railMats = new Map<RailType, THREE.MeshStandardNodeMaterial>();
  private depotGeo = new THREE.BoxGeometry(0.8, 0.3, 0.8);
  private depotMat = new THREE.MeshStandardNodeMaterial({ color: 0x555577, roughness: 0.7 });
  private portalGeo = new THREE.BoxGeometry(0.9, 0.4, 0.5);
  private portalMat = new THREE.MeshStandardNodeMaterial({ color: 0x776655, roughness: 0.8 });
  private deckGeo = new THREE.BoxGeometry(1, 0.08, 0.7);
  // V5: the platform slab and the bridge deck used to share one material, which
  // would make TO_BUILDINGS and TO_BRIDGES dim each other (spec 46 §5). Same
  // colour, two instances.
  private platformMat = new THREE.MeshStandardNodeMaterial({ color: 0x8b6f47, roughness: 0.75 });
  private bridgeMat = new THREE.MeshStandardNodeMaterial({ color: 0x8b6f47, roughness: 0.75 });
  private signalGeo = (() => { const g = new THREE.BoxGeometry(0.06, 0.24, 0.06); g.translate(0, 0.12, 0); return g; })();
  private signalGreenMat = new THREE.MeshStandardNodeMaterial({ color: 0x22cc44, emissive: 0x22cc44, emissiveIntensity: 0.5 });
  private signalRedMat = new THREE.MeshStandardNodeMaterial({ color: 0xdd2222, emissive: 0xdd2222, emissiveIntensity: 0.5 });
  // G3: overhead catenary for electrified track — two masts + contact wires,
  // one merged structure instanced once per Electric plain-rail tile.
  private catenaryGeo = merge([
    box(0.05, 0.42, 0.05, 0x6b7684, 0, 0, 0.34), box(0.05, 0.42, 0.05, 0x6b7684, 0, 0, -0.34),
    box(0.92, 0.02, 0.02, 0x2a2a2a, 0, 0.4, 0.28), box(0.92, 0.02, 0.02, 0x2a2a2a, 0, 0.4, -0.28),
  ]);
  private catenaryMat = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.35 });

  constructor(private map: GameMap) {
    this.group.add(this.buildingsGroup, this.bridgesGroup, this.catenaryGroup);
    this.rebuild();
  }

  private railMatOf(rt: RailType): THREE.MeshStandardNodeMaterial {
    let m = this.railMats.get(rt);
    if (!m) this.railMats.set(rt, (m = new THREE.MeshStandardNodeMaterial({ color: RAIL_COLORS[rt], roughness: 0.4, metalness: 0.6 })));
    return m;
  }

  private tileBaseHeight(t: number): number {
    return this.map.tileSlope(t).minH * HEIGHT_STEP;
  }

  rebuild(): void {
    for (const m of this.meshes) {
      m.removeFromParent();
      m.dispose(); // free the instance buffer; cached geo/mat live on
    }
    this.meshes = [];

    const map = this.map;
    const matrices = new Map<RailType, THREE.Matrix4[]>();
    const depotMatrices: THREE.Matrix4[] = [];
    const portalMatrices: THREE.Matrix4[] = [];
    /** V5: station platform slabs (TO_BUILDINGS). */
    const platformMatrices: THREE.Matrix4[] = [];
    /** V5: bridge ramps + middle decks (TO_BRIDGES). */
    const bridgeMatrices: THREE.Matrix4[] = [];
    const signalGreen: THREE.Matrix4[] = [];
    const signalRed: THREE.Matrix4[] = [];
    const catenaryMatrices: THREE.Matrix4[] = [];

    const dummy = new THREE.Object3D();

    for (let t = 0; t < map.size; t++) {
      const type = map.getTileType(t);
      const x = map.tileX(t);
      const y = map.tileY(t);

      if (type === TileType.Railway) {
        if (isPlainRail(map, t)) {
          const bits = getTrackBits(map, t);
          const rt = getRailType(map, t);
          const h = this.tileBaseHeight(t) + 0.03;
          // G3: catenary over electrified plain rail (one mast structure per tile).
          if (rt === RailType.Electric) {
            dummy.position.set(x + 0.5, h, y + 0.5);
            dummy.rotation.set(0, 0, 0);
            dummy.scale.setScalar(1);
            dummy.updateMatrix();
            catenaryMatrices.push(dummy.matrix.clone());
          }
          for (const piece of PIECES) {
            if (!(bits & piece.bit)) continue;
            const [fx, fz] = piece.from;
            const [tx, tz] = piece.to;
            const cx = x + (fx + tx) / 2;
            const cz = y + (fz + tz) / 2;
            const len = Math.hypot(tx - fx, tz - fz);
            const angle = Math.atan2(tz - fz, tx - fx);
            dummy.position.set(cx, h, cz);
            dummy.rotation.set(0, -angle, 0);
            dummy.scale.set(len, 1, 1);
            dummy.updateMatrix();
            let arr = matrices.get(rt);
            if (!arr) matrices.set(rt, (arr = []));
            arr.push(dummy.matrix.clone());
          }
          // Signal posts beside the track
          if (hasSignals(map, t)) {
            for (const piece of PIECES) {
              if (!(bits & piece.bit)) continue;
              const track = 31 - Math.clz32(piece.bit);
              if (!hasSignalOnTrack(map, t, track)) continue;
              const green = getSignalStateByTrackdir(map, t, track + 8);
              const [fx2, fz2] = piece.from;
              dummy.position.set(x + fx2 * 0.8 + 0.1, h + 0.12, y + fz2 * 0.8 + 0.1);
              dummy.rotation.set(0, 0, 0);
              dummy.scale.setScalar(1);
              dummy.updateMatrix();
              (green ? signalGreen : signalRed).push(dummy.matrix.clone());
            }
          }
        } else if (getRailTileType(map, t) === RailTileType.Depot) {
          const h = this.tileBaseHeight(t);
          dummy.position.set(x + 0.5, h + 0.15, y + 0.5);
          dummy.rotation.set(0, (getDepotDirection(map, t) * Math.PI) / 2, 0);
          dummy.scale.setScalar(1);
          dummy.updateMatrix();
          depotMatrices.push(dummy.matrix.clone());
        }
      } else if (type === TileType.Station && stationTypeAt(map, t) === STATION_TYPE_RAIL) {
        // Rail station platform: track + platform slab. Dock/airport/buoy/bay
        // station subtypes are drawn by render/stations.ts + render/road.ts.
        const h = this.tileBaseHeight(t);
        const axis = map.m5[t]! & 1;
        dummy.position.set(x + 0.5, h + 0.02, y + 0.5);
        dummy.rotation.set(0, axis === 0 ? 0 : Math.PI / 2, 0);
        dummy.scale.setScalar(1);
        dummy.updateMatrix();
        platformMatrices.push(dummy.matrix.clone());
        // rails on the platform
        const rt = (map.m8[t]! & 0x3f) as RailType;
        const piece = axis === 0 ? PIECES[0]! : PIECES[1]!;
        const [fx3, fz3] = piece.from;
        const [tx3, tz3] = piece.to;
        dummy.position.set(x + (fx3 + tx3) / 2, h + 0.06, y + (fz3 + tz3) / 2);
        dummy.rotation.set(0, -Math.atan2(tz3 - fz3, tx3 - fx3), 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        let arr2 = matrices.get(rt);
        if (!arr2) matrices.set(rt, (arr2 = []));
        arr2.push(dummy.matrix.clone());
      } else if (type === TileType.TunnelBridge) {
        const h = this.tileBaseHeight(t);
        if (isTunnelHead(map, t)) {
          dummy.position.set(x + 0.5, h + 0.2, y + 0.5);
          dummy.rotation.set(0, (getTunnelBridgeDirection(map, t) * Math.PI) / 2, 0);
          dummy.scale.setScalar(1);
          dummy.updateMatrix();
          portalMatrices.push(dummy.matrix.clone());
        } else if (isBridgeHead(map, t)) {
          dummy.position.set(x + 0.5, h + 0.1, y + 0.5);
          dummy.rotation.set(0, (getTunnelBridgeDirection(map, t) * Math.PI) / 2, 0);
          dummy.scale.setScalar(1);
          dummy.updateMatrix();
          bridgeMatrices.push(dummy.matrix.clone());
        }
      }

      // Bridge middle deck above this tile
      if (hasBridgeAbove(map, t)) {
        // Deck height: approximate from nearest head — render at tile max + 1 level
        const deckH = (this.map.tileSlope(t).minH + 1) * HEIGHT_STEP + HEIGHT_STEP;
        const axis = (map.type[t]! >> 2) & 0x3;
        dummy.position.set(x + 0.5, deckH, y + 0.5);
        dummy.rotation.set(0, axis === 1 ? 0 : Math.PI / 2, 0);
        dummy.scale.setScalar(1);
        dummy.updateMatrix();
        bridgeMatrices.push(dummy.matrix.clone());
      }
    }

    // Build instanced-mesh wrappers reusing the cached geometry + materials.
    // V5: `parent` selects the transparency-option sub-group (spec 46 §5).
    const add = (
      mats: THREE.Matrix4[],
      geo: THREE.BufferGeometry,
      mat: THREE.Material,
      parent: THREE.Group = this.group,
    ): void => {
      if (mats.length === 0) return;
      const mesh = new THREE.InstancedMesh(geo, mat, mats.length);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mats.forEach((m, i) => mesh.setMatrixAt(i, m));
      mesh.instanceMatrix.needsUpdate = true;
      parent.add(mesh);
      this.meshes.push(mesh);
    };

    for (const [rt, arr] of matrices) add(arr, this.railGeo, this.railMatOf(rt));
    add(depotMatrices, this.depotGeo, this.depotMat, this.buildingsGroup);
    add(portalMatrices, this.portalGeo, this.portalMat);
    add(platformMatrices, this.deckGeo, this.platformMat, this.buildingsGroup);
    add(bridgeMatrices, this.deckGeo, this.bridgeMat, this.bridgesGroup);
    add(signalGreen, this.signalGeo, this.signalGreenMat);
    add(signalRed, this.signalGeo, this.signalRedMat);
    add(catenaryMatrices, this.catenaryGeo, this.catenaryMat, this.catenaryGroup);
  }
}
