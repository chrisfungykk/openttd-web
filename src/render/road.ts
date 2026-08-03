/**
 * Road rendering — instanced half-tile road pieces per RoadBits, depots,
 * bay stops, and road vehicles (G0 boxes).
 */

import * as THREE from 'three/webgpu';
import { GameMap } from '../sim/map';
import {
  RoadBits, RoadTileType, getRoadBits, getRoadTileType, isRoadTile, isBayStop,
  RvState, RoadVehicleManager, getTramBits, isLevelCrossing, getCrossingRoadAxis, isCrossingBarred,
} from '../sim/road';
import { HEIGHT_STEP } from './terrain';
import { directionOf } from './retro_vehicles';
import type { RetroVehicle } from './retro';
import { InstancePool } from './instances';
import { busBody, truckBody, tramBody } from './vehicle_models';
import { companyColor, PLAYER_COMPANY_COLOUR } from './livery';

/**
 * G6b lamp-post placement (pure): a Normal road tile on the *edge* of the road
 * network — one with an in-bounds-or-void non-road orthogonal neighbour (the
 * verge / map border) — gets a streetlight, placed at the tile corner toward the
 * first such verge (deterministic N,E,S,W scan). A road tile fully surrounded by
 * road gets none. Testable independent of three.js.
 */
export function lampPostPlacements(map: GameMap): { tile: number; x: number; z: number; dx: number; dz: number }[] {
  const out: { tile: number; x: number; z: number; dx: number; dz: number }[] = [];
  const DIRS: [number, number][] = [[0, -1], [1, 0], [0, 1], [-1, 0]];
  for (let t = 0; t < map.size; t++) {
    if (!isRoadTile(map, t) || getRoadTileType(map, t) !== RoadTileType.Normal) continue;
    const x = map.tileX(t);
    const y = map.tileY(t);
    for (const [dx, dy] of DIRS) {
      const nx = x + dx;
      const ny = y + dy;
      if (!map.isValidXY(nx, ny) || !isRoadTile(map, map.tileXY(nx, ny))) {
        // The lamp sits at the verge corner; `dx/dz` point outward (toward the
        // verge) so the render can lean its arm back over the road (−dir).
        out.push({ tile: t, x: x + 0.5 + dx * 0.42, z: y + 0.5 + dy * 0.42, dx, dz: dy });
        break;
      }
    }
  }
  return out;
}

/** Half-piece: center to edge midpoint. RoadBits NW=1 SW=2 SE=4 NE=8. */
const PIECE_DIRS: ReadonlyArray<{ bit: RoadBits; dx: number; dz: number }> = [
  { bit: RoadBits.NW, dx: 0, dz: -0.25 },
  { bit: RoadBits.SW, dx: 0.25, dz: 0 },
  { bit: RoadBits.SE, dx: 0, dz: 0.25 },
  { bit: RoadBits.NE, dx: -0.25, dz: 0 },
];

export class RoadRenderer {
  readonly group = new THREE.Group();
  /**
   * V5 (spec 46 §5): road depots + bay stops are company buildings
   * (`TO_BUILDINGS`); street lights follow `TO_HOUSES` (road_cmd.cpp:1688,1695).
   * Road surface, tram rails, crossings and barriers are ungated upstream.
   */
  readonly buildingsGroup = new THREE.Group();
  readonly lightsGroup = new THREE.Group();
  private meshes: THREE.InstancedMesh[] = [];
  private busPool: InstancePool;
  private truckPool: InstancePool;
  private tramPool: InstancePool;
  private rvMat = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.15, flatShading: true });
  private dummy = new THREE.Object3D();
  // R1.2: geometry + material are created once and reused across rebuilds; the
  // old rebuild() allocated fresh geo/mat every call and never disposed them.
  private roadGeo = new THREE.BoxGeometry(0.5, 0.03, 0.34);
  private roadMat = new THREE.MeshStandardNodeMaterial({ color: 0x3d3d42, roughness: 0.85, emissive: new THREE.Color(0xffdd99), emissiveIntensity: 0 });

  // G6b: real instanced streetlight posts along the town road edges.
  private lampMeshes: THREE.InstancedMesh[] = [];
  private lampPoleGeo = (() => { const g = new THREE.BoxGeometry(0.04, 0.4, 0.04); g.translate(0, 0.2, 0); return g; })();
  private lampPoleMat = new THREE.MeshStandardNodeMaterial({ color: 0x2b2b30, roughness: 0.6, metalness: 0.5 });
  private lampBulbGeo = (() => { const g = new THREE.BoxGeometry(0.11, 0.08, 0.11); g.translate(0, 0.43, 0); return g; })();
  private lampBulbMat = new THREE.MeshStandardNodeMaterial({ color: 0xfff0c0, roughness: 0.4, emissive: new THREE.Color(0xffdd99), emissiveIntensity: 0.1 });
  // G6b: a warm additive halo disc under each bulb (reads as light spill at night).
  private lampHaloGeo = (() => { const g = new THREE.CircleGeometry(0.28, 12); g.rotateX(-Math.PI / 2); g.translate(0, 0.02, 0); return g; })();
  private lampHaloMat = new THREE.MeshBasicNodeMaterial({ color: 0xffdd99, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });

  /** G2/G6b: faint warm road glow + streetlight bulbs + halos brighten at night. */
  setNight(factor: number): void {
    this.roadMat.emissiveIntensity = factor * 0.12;
    this.lampBulbMat.emissiveIntensity = 0.1 + factor * 1.1;
    this.lampHaloMat.opacity = factor * 0.4;
  }
  /**
   * R4: lane markings and kerbs.
   *
   * A road piece was one dark slab, so a town's street grid read as a smear
   * rather than as streets. The centre line is a thin light strip laid on top of
   * each piece; the kerbs are two paler strips along its verges. Both are
   * instanced against the same piece matrices the surface already computes, so
   * they cost two more instanced meshes and no extra tile walk.
   *
   * The marking is drawn for `Normal` road only — a level crossing has its own
   * strips, and a depot or stop tile is a building, not a carriageway.
   */
  private markGeo = new THREE.BoxGeometry(0.34, 0.012, 0.035);
  private markMat = new THREE.MeshStandardNodeMaterial({ color: 0xd8d2b8, roughness: 0.75 });
  private kerbGeo = new THREE.BoxGeometry(0.5, 0.035, 0.055);
  private kerbMat = new THREE.MeshStandardNodeMaterial({ color: 0x8d8d94, roughness: 0.9 });
  private depotGeo = new THREE.BoxGeometry(0.8, 0.28, 0.8);
  private depotMat = new THREE.MeshStandardNodeMaterial({ color: 0x775555, roughness: 0.85 });
  private stopGeo = new THREE.BoxGeometry(0.9, 0.1, 0.9);
  private stopMat = new THREE.MeshStandardNodeMaterial({ color: 0x557755, roughness: 0.85 });
  // G-P2: tram rails (m3 bits), level-crossing road+rail strips + barrier posts.
  private tramGeo = new THREE.BoxGeometry(0.5, 0.05, 0.07);
  private tramMat = new THREE.MeshStandardNodeMaterial({ color: 0xb9c2cc, roughness: 0.35, metalness: 0.7 });
  private xRoadGeo = new THREE.BoxGeometry(1, 0.03, 0.34);
  private xRailGeo = new THREE.BoxGeometry(1, 0.06, 0.09);
  private xRailMat = new THREE.MeshStandardNodeMaterial({ color: 0x888888, roughness: 0.4, metalness: 0.6 });
  private barrierGeo = (() => { const g = new THREE.BoxGeometry(0.09, 0.3, 0.09); g.translate(0, 0.15, 0); return g; })();
  private barrierOpenMat = new THREE.MeshStandardNodeMaterial({ color: 0xe8e8ec, roughness: 0.6 });
  private barrierBarredMat = new THREE.MeshStandardNodeMaterial({ color: 0xdd2222, emissive: 0x400000, emissiveIntensity: 0.4, roughness: 0.5 });

  constructor(
    private map: GameMap,
    private rvs: RoadVehicleManager,
  ) {
    // G6d silhouettes: bus (body+windows+roof+wheels), truck (cab+box+wheels),
    // tram (body+roof+pantograph+wheels) — shared, testable builders.
    this.group.add(this.buildingsGroup, this.lightsGroup);
    this.busPool = new InstancePool(busBody(), this.rvMat, this.group, 128);
    this.truckPool = new InstancePool(truckBody(), this.rvMat, this.group, 128);
    this.tramPool = new InstancePool(tramBody(), this.rvMat, this.group, 64);
    this.rebuild();
  }

  rebuild(): void {
    for (const m of this.meshes) {
      m.removeFromParent();
      m.dispose(); // frees the instance buffer; the cached geo/mat live on
    }
    this.meshes = [];

    const map = this.map;
    const roadMats: THREE.Matrix4[] = [];
    const markMats: THREE.Matrix4[] = []; // R4: lane markings
    const kerbMats: THREE.Matrix4[] = []; // R4: kerbs / sidewalk edge
    const depotMats: THREE.Matrix4[] = [];
    const stopMats: THREE.Matrix4[] = [];
    const tramMats: THREE.Matrix4[] = [];
    const xRoadMats: THREE.Matrix4[] = [];
    const xRailMats: THREE.Matrix4[] = [];
    const barrierOpen: THREE.Matrix4[] = [];
    const barrierBarred: THREE.Matrix4[] = [];

    for (let t = 0; t < map.size; t++) {
      const x = map.tileX(t);
      const y = map.tileY(t);
      const h = map.tileSlope(t).minH * HEIGHT_STEP;

      if (isRoadTile(map, t)) {
        const rtt = getRoadTileType(map, t);
        if (rtt === RoadTileType.Normal) {
          const bits = getRoadBits(map, t);
          for (const p of PIECE_DIRS) {
            if (!(bits & p.bit)) continue;
            const horizontal = p.dx !== 0;
            this.dummy.position.set(x + 0.5 + p.dx, h + 0.015, y + 0.5 + p.dz);
            this.dummy.rotation.set(0, horizontal ? 0 : Math.PI / 2, 0);
            this.dummy.scale.setScalar(1);
            this.dummy.updateMatrix();
            roadMats.push(this.dummy.matrix.clone());

            // R4: centre line + the two kerbs, on the same piece.
            this.dummy.position.set(x + 0.5 + p.dx, h + 0.032, y + 0.5 + p.dz);
            this.dummy.updateMatrix();
            markMats.push(this.dummy.matrix.clone());
            for (const side of [-1, 1] as const) {
              // The verge offset is half the road slab's 0.34 width, so the kerb
              // sits on its edge rather than in the carriageway.
              this.dummy.position.set(
                x + 0.5 + p.dx + (horizontal ? 0 : side * 0.17),
                h + 0.03,
                y + 0.5 + p.dz + (horizontal ? side * 0.17 : 0),
              );
              this.dummy.updateMatrix();
              kerbMats.push(this.dummy.matrix.clone());
            }
          }
          // Tram rails (m3 bits) ride the same half-piece slots, raised slightly.
          const tbits = getTramBits(map, t);
          for (const p of PIECE_DIRS) {
            if (!(tbits & p.bit)) continue;
            const horizontal = p.dx !== 0;
            this.dummy.position.set(x + 0.5 + p.dx, h + 0.05, y + 0.5 + p.dz);
            this.dummy.rotation.set(0, horizontal ? 0 : Math.PI / 2, 0);
            this.dummy.scale.setScalar(1);
            this.dummy.updateMatrix();
            tramMats.push(this.dummy.matrix.clone());
          }
        } else if (rtt === RoadTileType.Depot) {
          this.dummy.position.set(x + 0.5, h + 0.14, y + 0.5);
          this.dummy.rotation.set(0, 0, 0);
          this.dummy.scale.setScalar(1);
          this.dummy.updateMatrix();
          depotMats.push(this.dummy.matrix.clone());
        } else if (isLevelCrossing(map, t)) {
          // Road strip along the road axis + rail strip across it + 2 barriers.
          const axis = getCrossingRoadAxis(map, t); // 0 = road along world X
          const roadRot = axis === 0 ? 0 : Math.PI / 2;
          this.dummy.position.set(x + 0.5, h + 0.015, y + 0.5);
          this.dummy.rotation.set(0, roadRot, 0); this.dummy.scale.setScalar(1); this.dummy.updateMatrix();
          xRoadMats.push(this.dummy.matrix.clone());
          this.dummy.rotation.set(0, roadRot + Math.PI / 2, 0); this.dummy.updateMatrix();
          xRailMats.push(this.dummy.matrix.clone());
          const barred = isCrossingBarred(map, t);
          const arr = barred ? barrierBarred : barrierOpen;
          // Posts at the two road-entry edges (perpendicular to the rail).
          for (const s of [-0.42, 0.42]) {
            const bx = axis === 0 ? x + 0.5 + s : x + 0.5;
            const bz = axis === 0 ? y + 0.5 : y + 0.5 + s;
            this.dummy.position.set(bx, h, bz);
            this.dummy.rotation.set(0, 0, 0); this.dummy.updateMatrix();
            arr.push(this.dummy.matrix.clone());
          }
        }
      } else if (isBayStop(map, t)) {
        this.dummy.position.set(x + 0.5, h + 0.05, y + 0.5);
        this.dummy.rotation.set(0, 0, 0);
        this.dummy.scale.setScalar(1);
        this.dummy.updateMatrix();
        stopMats.push(this.dummy.matrix.clone());
      }
    }

    const make = (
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

    make(roadMats, this.roadGeo, this.roadMat);
    make(markMats, this.markGeo, this.markMat);
    make(kerbMats, this.kerbGeo, this.kerbMat);
    make(depotMats, this.depotGeo, this.depotMat, this.buildingsGroup);
    make(stopMats, this.stopGeo, this.stopMat, this.buildingsGroup);
    make(tramMats, this.tramGeo, this.tramMat);
    make(xRoadMats, this.xRoadGeo, this.roadMat);
    make(xRailMats, this.xRailGeo, this.xRailMat);
    make(barrierOpen, this.barrierGeo, this.barrierOpenMat);
    make(barrierBarred, this.barrierGeo, this.barrierBarredMat);

    // G6b: streetlight posts (pole + emissive bulb) at the road-network edges.
    for (const m of this.lampMeshes) { m.removeFromParent(); m.dispose(); }
    this.lampMeshes = [];
    const lamps = lampPostPlacements(map);
    if (lamps.length > 0) {
      const poleMesh = new THREE.InstancedMesh(this.lampPoleGeo, this.lampPoleMat, lamps.length);
      const bulbMesh = new THREE.InstancedMesh(this.lampBulbGeo, this.lampBulbMat, lamps.length);
      const haloMesh = new THREE.InstancedMesh(this.lampHaloGeo, this.lampHaloMat, lamps.length);
      poleMesh.castShadow = true;
      lamps.forEach((l, i) => {
        const h = map.tileSlope(l.tile).minH * HEIGHT_STEP;
        this.dummy.position.set(l.x, h, l.z);
        this.dummy.rotation.set(0, 0, 0);
        this.dummy.scale.setScalar(1);
        this.dummy.updateMatrix();
        poleMesh.setMatrixAt(i, this.dummy.matrix);
        // G6b: lean the bulb + halo back over the road (opposite the verge dir).
        this.dummy.position.set(l.x - l.dx * 0.12, h, l.z - l.dz * 0.12);
        this.dummy.updateMatrix();
        bulbMesh.setMatrixAt(i, this.dummy.matrix);
        haloMesh.setMatrixAt(i, this.dummy.matrix);
      });
      poleMesh.instanceMatrix.needsUpdate = true;
      bulbMesh.instanceMatrix.needsUpdate = true;
      haloMesh.instanceMatrix.needsUpdate = true;
      // V5: street lights are `TO_HOUSES` (road_cmd.cpp:1688,1695).
      this.lightsGroup.add(poleMesh);
      this.lightsGroup.add(bulbMesh);
      this.lightsGroup.add(haloMesh);
      this.lampMeshes.push(poleMesh, bulbMesh, haloMesh);
    }
  }

  /** Per-frame RV positions along their tile paths, routed by vehicle type. */
  /**
   * V1c: `sink`, when given, also reports each drawn vehicle as a retro billboard
   * (see `TrainRenderer.update` — same rationale: share the position math).
   */
  update(sink?: (v: RetroVehicle) => void): void {
    // Upper-bound each pool by the whole fleet (cheap; grows rarely).
    this.busPool.ensure(this.rvs.vehicles.size);
    this.truckPool.ensure(this.rvs.vehicles.size);
    this.tramPool.ensure(this.rvs.vehicles.size);
    let bi = 0;
    let ti = 0;
    let mi = 0;
    const TILE_COST = 192 * 16;
    for (const rv of this.rvs.vehicles.values()) {
      if (rv.state === RvState.InDepot || rv.path.length === 0) continue;
      const idx = Math.min(rv.pathIdx, rv.path.length - 1);
      const cur = rv.path[idx]!;
      const next = rv.path[Math.min(idx + 1, rv.path.length - 1)]!;
      const f = rv.state === RvState.Moving ? Math.min(rv.progress / TILE_COST, 1) : 0;
      const cx = this.map.tileX(cur);
      const cz = this.map.tileY(cur);
      const nx = this.map.tileX(next);
      const nz = this.map.tileY(next);
      const x = cx + (nx - cx) * f + 0.5;
      const z = cz + (nz - cz) * f + 0.5;
      const h = this.map.tileSlope(cur).minH * HEIGHT_STEP;
      const angle = (nx !== cx || nz !== cz) ? Math.atan2(nz - cz, nx - cx) : 0;
      this.dummy.position.set(x, h + 0.03, z);
      this.dummy.rotation.set(0, -angle, 0);
      this.dummy.scale.setScalar(1);
      this.dummy.updateMatrix();
      const pool = rv.spec.tram ? this.tramPool : rv.spec.cargo === 'passengers' ? this.busPool : this.truckPool;
      const slot = rv.spec.tram ? mi++ : rv.spec.cargo === 'passengers' ? bi++ : ti++;
      pool.setColorAt(slot, companyColor(PLAYER_COMPANY_COLOUR)); // V3 livery
      pool.setMatrixAt(slot, this.dummy.matrix);
      if (sink) {
        sink({
          kind: 'road',
          engineId: rv.spec.id,
          direction: directionOf(nx - cx, nz - cz) ?? 0,
          x, y: h + 0.03, z,
        });
      }
    }
    this.busPool.count = bi;
    this.truckPool.count = ti;
    this.tramPool.count = mi;
    this.busPool.flush();
    this.truckPool.flush();
    this.tramPool.flush();
  }
}
