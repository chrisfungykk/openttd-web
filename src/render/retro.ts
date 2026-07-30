/**
 * Retro sprite-billboard mode (V1a rework of G-P4) — the DEFAULT presentation
 * tier (Roadmap v4 decision #1): classic OpenGFX pixel-art sprites rendered as
 * an instanced-quad atlas, DOS palette, no per-mode entity-count cap. Replaces
 * the old one-`THREE.Sprite`-per-entity pipeline (capped at 6000, one draw call
 * per unique sprite id) with one `THREE.InstancedMesh` per atlas page (`atlas.ts`
 * shelf-packs the decoded sprite bitmaps; each instance carries a UV-rect
 * attribute selecting its sprite within the page). See docs/spec/39-retro-renderer.md.
 *
 * Billboarding: `THREE.Sprite` was always screen-facing for free; `InstancedMesh`
 * isn't. Upstream OpenTTD has no continuous camera rotation at all (fixed iso,
 * 4 discrete rotations), and this camera's pitch range always looks down-and-in,
 * so a Y-axis-only billboard (quad rotated to face the camera's azimuth, upright)
 * reads identically to a full billboard here. `setCameraAzimuth` re-orients all
 * instances, dirty-checked so the steady state (iso-locked, panning, zooming) is
 * free — only an active rotate (drag or Q/E snap ease) pays the O(instance) cost.
 */

import * as THREE from 'three/webgpu';
import { attribute, nodeObject, texture, uv, vec2 } from 'three/tsl';
import { GameMap, TileType } from '../sim/map';
import { isHouseTile, getHouseType } from '../sim/town';
import { getTreeCount, getTreeType } from '../sim/trees';
import { isPlainRail, getRailTileType, getTrackBits, getDepotDirection, RailTileType } from '../sim/rail';
import { getRoadTileType, getRoadBits, RoadTileType } from '../sim/road';
import { isBridgeHead, getTunnelBridgeDirection, getBridgeType, TransportType } from '../sim/tunnelbridge';
import { HEIGHT_STEP } from './terrain';
import { spriteToRgba } from './sprite';
import { packAtlas, blitRgba } from './atlas';
import {
  railTrackSprite, railDepotPieces, roadSprite, roadDepotPieces,
  railStationPieces, tunnelPieces, bridgeRampPieces, type InfraPiece,
} from './retro_infra';
import type { GrfAssets } from './grf_assets';

// Grown temperate tree sprites (rightmost of each 7-stage growth group) +
// town-building sprites, identified from the OpenGFX base set (tools/contact.ts).
const TREE_SPRITES = [1582, 1589, 1596, 1603, 1610, 1617, 1631, 1638];
const HOUSE_SPRITES = [1421, 1428, 1435, 1442, 1450, 1461, 1468, 1475];
const PAGE_SIZE = 2048; // atlas page side, px
const PX_PER_TILE = 26; // OpenGFX normal-zoom ≈ this many px per world tile
const GROUND_LIFT = 0.02; // V1b: ground quads sit this far above terrain (no z-fight)

interface RawInstance {
  spriteId: number;
  x: number;
  y: number;
  z: number;
  /** V1b: `ground` pieces lie flat on the tile plane and never re-orient. */
  kind: 'ground' | 'billboard';
}

interface BillboardInstance {
  mesh: THREE.InstancedMesh;
  index: number;
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
}

export class RetroRenderer {
  readonly group = new THREE.Group();
  private built = false;
  private instances: BillboardInstance[] = [];
  private lastAzimuth = Number.NaN;

  constructor(private map: GameMap, private assets: GrfAssets) {
    this.group.visible = false;
  }

  /** Every tile that gets a billboard, with no per-mode count cap (V1a). */
  private collectInstances(): RawInstance[] {
    const map = this.map;
    const raw: RawInstance[] = [];
    for (let t = 0; t < map.size; t++) {
      const type = map.getTileType(t);
      const x = map.tileX(t) + 0.5;
      const z = map.tileY(t) + 0.5;
      const y = map.tileSlope(t).minH * HEIGHT_STEP;
      if (type === TileType.Trees) {
        if (getTreeCount(map, t) === 0) continue;
        // G5: sprite keyed to the tile's actual tree species (not tile position).
        raw.push({ spriteId: TREE_SPRITES[getTreeType(map, t) % TREE_SPRITES.length]!, x, y, z, kind: 'billboard' });
      } else if (isHouseTile(map, t)) {
        // G5: sprite keyed to the house spec id.
        raw.push({ spriteId: HOUSE_SPRITES[getHouseType(map, t) % HOUSE_SPRITES.length]!, x, y, z, kind: 'billboard' });
      } else {
        // V1b: ground infrastructure (spec 40).
        for (const p of this.infraPieces(t, type)) raw.push({ spriteId: p.spriteId, x, y, z, kind: p.kind });
      }
    }
    return raw;
  }

  /**
   * V1b (spec 40): the sprite pieces for one infrastructure tile — rail track,
   * rail/road depots, road, rail stations, tunnel portals and bridge ramps.
   * Selection tables live in `retro_infra.ts` (pure, upstream-cited); this only
   * reads sim tile state and dispatches.
   */
  private infraPieces(t: number, type: TileType): InfraPiece[] {
    const map = this.map;
    const snow = false; // climate/snowline coupling is V4's terrain pass
    switch (type) {
      case TileType.Railway: {
        if (getRailTileType(map, t) === RailTileType.Depot) return railDepotPieces(getDepotDirection(map, t));
        if (!isPlainRail(map, t)) return [];
        const { slope } = map.tileSlope(t);
        return [{ spriteId: railTrackSprite(getTrackBits(map, t), slope, snow), kind: 'ground' }];
      }
      case TileType.Road: {
        if (getRoadTileType(map, t) === RoadTileType.Depot) return roadDepotPieces(getDepotDirection(map, t));
        if (getRoadTileType(map, t) !== RoadTileType.Normal) return []; // crossings keep their 3D-tier art
        return [{ spriteId: roadSprite(getRoadBits(map, t), null, snow), kind: 'ground' }];
      }
      case TileType.Station:
        // m5 bit 0 = axis for both plain platforms and waypoints (station.ts).
        return railStationPieces(map.m5[t]! & 1, false);
      case TileType.TunnelBridge: {
        const dir = getTunnelBridgeDirection(map, t);
        const road = ((map.m5[t]! >> 2) & 0x3) === TransportType.Road;
        if (isBridgeHead(map, t)) {
          const sloped = map.tileSlope(t).slope !== 0;
          return bridgeRampPieces(getBridgeType(map, t), dir, road, sloped);
        }
        return tunnelPieces(dir, road, snow);
      }
      default:
        return [];
    }
  }

  /**
   * Discard the built scene so the next `build()` re-walks the map (V1b). The
   * old pipeline never needed this — trees and houses only change on a sim tick
   * the 3D tier also rebuilds for — but player-built rail/road/stations appear
   * mid-session, so the retro tier has to be able to pick them up.
   */
  rebuild(): void {
    if (!this.built) return;
    for (const child of [...this.group.children]) {
      this.group.remove(child);
      const mesh = child as THREE.InstancedMesh;
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
    }
    this.instances = [];
    this.built = false;
    // Page textures are owned by the material nodes we just disposed; the atlas
    // is repacked from scratch on the next build.
    if (this.group.visible) this.build();
  }

  /** Build the atlas + instanced meshes (lazy — first time the mode is enabled). */
  private build(): void {
    if (this.built) return;
    this.built = true;
    const raw = this.collectInstances();
    if (raw.length === 0) return;

    // Decode every unique sprite id once (company-colour-aware once a V1b/V1c
    // consumer passes one; trees/houses aren't team-colourable, so null here).
    const uniqueIds = [...new Set(raw.map((r) => r.spriteId))];
    const decoded = new Map<number, { rgba: Uint8Array; w: number; h: number }>();
    for (const id of uniqueIds) {
      const spr = this.assets.getSprite(id);
      if (!spr) continue;
      decoded.set(id, { rgba: spriteToRgba(spr, this.assets.isIndexed(id)), w: spr.width, h: spr.height });
    }
    if (decoded.size === 0) return;

    const packInput = [...decoded.entries()].map(([id, d]) => ({ key: String(id), w: d.w, h: d.h }));
    const { rects, pages } = packAtlas(packInput, PAGE_SIZE);

    const pageTextures: THREE.DataTexture[] = [];
    for (let p = 0; p < pages; p++) {
      const buf = new Uint8Array(PAGE_SIZE * PAGE_SIZE * 4);
      for (const [id, d] of decoded) {
        const r = rects.get(String(id))!;
        if (r.page !== p) continue;
        blitRgba(buf, PAGE_SIZE, r, d.rgba);
      }
      const tex = new THREE.DataTexture(buf, PAGE_SIZE, PAGE_SIZE, THREE.RGBAFormat);
      tex.magFilter = THREE.NearestFilter;
      tex.minFilter = THREE.NearestFilter;
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.flipY = false; // the per-sprite flip is already baked in by blitRgba
      tex.needsUpdate = true;
      pageTextures.push(tex);
    }

    // One mesh per (atlas page × orientation class): ground quads and upright
    // billboards can't share a mesh because only the latter re-orients with the
    // camera, and their base geometries differ (V1b, spec 40 §7).
    const byPage = new Map<string, RawInstance[]>();
    for (const inst of raw) {
      if (!decoded.has(inst.spriteId)) continue;
      const page = rects.get(String(inst.spriteId))!.page;
      const key = `${page}:${inst.kind}`;
      const arr = byPage.get(key);
      if (arr) arr.push(inst); else byPage.set(key, [inst]);
    }

    const obj = new THREE.Object3D();
    for (const [key, list] of byPage) {
      const page = Number(key.split(':')[0]);
      const ground = key.endsWith(':ground');
      // A ground piece is the tile's own footprint, laid flat rather than
      // standing up — but an OpenGFX ground sprite is the *isometric projection*
      // of a tile: the painted content is a diamond inscribed in the bitmap
      // (64×31 px, 2:1 squashed), with the four bitmap corners transparent. So
      // an axis-aligned 1×1 quad would paint only that diamond and leave the
      // tile's corners bare (straight roads read as disconnected diagonal bars).
      // Un-project instead: a √2-sided quad rotated 45° about Y puts the sprite's
      // edge midpoints — the diamond's corners — exactly on the tile's corners,
      // and stretching the 64×31 bitmap over a square undoes the 2:1 squash.
      const geo = ground ? new THREE.PlaneGeometry(Math.SQRT2, Math.SQRT2) : new THREE.PlaneGeometry(1, 1);
      if (ground) {
        geo.rotateX(-Math.PI / 2); // lay flat (+v runs along world +z)
        geo.rotateY(Math.PI / 4); // diamond corners -> tile corners
      }
      const rectAttr = new Float32Array(list.length * 4);
      list.forEach((inst, i) => {
        const r = rects.get(String(inst.spriteId))!;
        rectAttr[i * 4 + 0] = r.x / PAGE_SIZE;
        rectAttr[i * 4 + 1] = r.y / PAGE_SIZE;
        rectAttr[i * 4 + 2] = r.w / PAGE_SIZE;
        rectAttr[i * 4 + 3] = r.h / PAGE_SIZE;
      });
      geo.setAttribute('instanceUvRect', new THREE.InstancedBufferAttribute(rectAttr, 4));

      const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, alphaTest: 0.3 });
      const rect = nodeObject(attribute<'vec4'>('instanceUvRect', 'vec4'));
      mat.colorNode = texture(pageTextures[page]!, uv().mul(vec2(rect.z, rect.w)).add(rect.xy));

      const mesh = new THREE.InstancedMesh(geo, mat, list.length);
      mesh.frustumCulled = false;
      list.forEach((inst, i) => {
        if (ground) {
          // Exactly one tile, sitting a hair above the terrain so it wins the
          // depth test against the ground mesh without z-fighting.
          obj.position.set(inst.x, inst.y + GROUND_LIFT, inst.z);
          obj.rotation.set(0, 0, 0);
          obj.scale.set(1, 1, 1);
          obj.updateMatrix();
          mesh.setMatrixAt(i, obj.matrix);
          return; // ground pieces are static — not tracked for re-orientation
        }
        const d = decoded.get(inst.spriteId)!;
        const sw = d.w / PX_PER_TILE;
        const sh = d.h / PX_PER_TILE;
        const cy = inst.y + sh / 2;
        obj.position.set(inst.x, cy, inst.z);
        obj.rotation.set(0, this.lastAzimuth || 0, 0);
        obj.scale.set(sw, sh, 1);
        obj.updateMatrix();
        mesh.setMatrixAt(i, obj.matrix);
        this.instances.push({ mesh, index: i, x: inst.x, y: cy, z: inst.z, w: sw, h: sh });
      });
      mesh.instanceMatrix.needsUpdate = true;
      this.group.add(mesh);
    }
  }

  /** Total billboarded entities across all atlas pages (diagnostic). */
  get spriteCount(): number { return this.instances.length; }

  /**
   * Re-orient every billboard to face `azimuth` (world-Y rotation, matching
   * `OrbitIsoCamera.azimuth`). Dirty-checked: a no-op while the camera isn't
   * actually rotating (the common case — iso-locked default, pan, zoom).
   */
  setCameraAzimuth(azimuth: number): void {
    if (!this.built || this.instances.length === 0) return;
    if (Math.abs(azimuth - this.lastAzimuth) < 1e-3) return;
    this.lastAzimuth = azimuth;
    const obj = new THREE.Object3D();
    const touched = new Set<THREE.InstancedMesh>();
    for (const inst of this.instances) {
      obj.position.set(inst.x, inst.y, inst.z);
      obj.rotation.set(0, azimuth, 0);
      obj.scale.set(inst.w, inst.h, 1);
      obj.updateMatrix();
      inst.mesh.setMatrixAt(inst.index, obj.matrix);
      touched.add(inst.mesh);
    }
    for (const mesh of touched) mesh.instanceMatrix.needsUpdate = true;
  }

  setEnabled(on: boolean): void {
    if (on) this.build();
    this.group.visible = on;
  }
}
