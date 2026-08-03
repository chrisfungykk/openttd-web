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
import { attribute, clamp, max, mix, nodeObject, positionLocal, texture, uv, vec2, vec3 } from 'three/tsl';
import { GameMap, TileType, TropicZone } from '../sim/map';
import { isHouseTile, getHouseType, houseBuildingStage } from '../sim/town';
import { getTreeCount, getTreeType, getTreeGround, getTreeDensity } from '../sim/trees';
import { getClearGround, getClearDensity, isSnowTile } from '../sim/clear';
import { isPlainRail, getRailTileType, getTrackBits, getDepotDirection, RailTileType } from '../sim/rail';
import { getRoadTileType, getRoadBits, RoadTileType } from '../sim/road';
import { isBridgeHead, getTunnelBridgeDirection, getBridgeType, TransportType } from '../sim/tunnelbridge';
import { HEIGHT_STEP } from './terrain';
import { spriteToRgba } from './sprite';
import { packAtlas, blitRgba, type AtlasRect } from './atlas';
import {
  railTrackSprite, railDepotPieces, roadSprite, roadDepotPieces,
  railStationPieces, tunnelPieces, bridgeRampPieces, type InfraPiece,
} from './retro_infra';
import { industryPieces } from './retro_industry';
import { waterSprite } from './retro_water';
import { clearGroundSprite, treeGroundSprite, houseDraw, groundSpriteIds } from './retro_ground';
import { vehicleSpriteIds, trainSprite, roadVehSprite, shipSprite, aircraftSprite } from './retro_vehicles';
import { FEATURE_FOR_KIND, grfSpriteKey, type GrfVehicleSprites } from './grf_vehicles';
import type { GrfStationSprites, KeyedPiece, StationTilePos } from './grf_stations';
import { effectSpriteIds } from './effects';
import { TransparencyOption, type TransparencyState } from './transparency';
import { applyLayerMode } from './layer_mode';
import type { IndustryManager } from '../sim/industry';
import type { GrfAssets } from './grf_assets';

// Grown temperate tree sprites (rightmost of each 7-stage growth group) +
// town-building sprites. These were found empirically by scanning the OpenGFX
// data section (tools/contact.ts), i.e. as raw *data-section ids* — while every
// V1b/V1c table is in upstream `SpriteID` space. V1c established that the two
// differ by exactly one (`SPRITE_ID_OFFSET`, grf_assets.ts), so these are
// shifted down to match the rest, keeping one id space across the renderer.
const TREE_SPRITES = [1581, 1588, 1595, 1602, 1609, 1616, 1630, 1637];
const HOUSE_SPRITES = [1420, 1427, 1434, 1441, 1449, 1460, 1467, 1474];
const PAGE_SIZE = 2048; // atlas page side, px
const PX_PER_TILE = 26; // OpenGFX normal-zoom ≈ this many px per world tile
const GROUND_LIFT = 0.02; // V1b: ground quads sit this far above terrain (no z-fight)
const VEHICLE_CAPACITY = 4096; // V1c: per-atlas-page dynamic vehicle instance cap

interface RawInstance {
  spriteId: number;
  /**
   * D8 (spec 72 §4): the atlas key, when it is not just the sprite id — a
   * NewGRF station sprite has no global id, so it is keyed `grf:<grf>:<index>`
   * exactly as vehicle sprites are.
   */
  key?: string;
  x: number;
  y: number;
  z: number;
  /** V1b: `ground` pieces lie flat on the tile plane and never re-orient. */
  kind: 'ground' | 'billboard';
  /**
   * V1d: corner-height deltas above the tile's min height, in world units,
   * order (N, W, E, S) matching `tileSlope`'s corner naming. Ground quads are
   * displaced per-vertex by these so they hug the terrain on slopes instead of
   * lying flat at minH (which left the 3D terrain poking through as black
   * wedges). Omitted = flat.
   */
  dh?: readonly [number, number, number, number];
  /**
   * V5 (spec 46 §5): which transparency option hides/dims this piece. Ground
   * pieces never carry one — upstream always draws the ground sprite and only
   * gates what stands on it (town_cmd.cpp:285-295).
   */
  opt?: TransparencyOption;
}

/** V5: an `InfraPiece` carrying its transparency option (spec 46 §4). */
type TaggedPiece = InfraPiece & { opt?: TransparencyOption };

interface BillboardInstance {
  mesh: THREE.InstancedMesh;
  index: number;
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
}

/** One vehicle to draw this frame (V1c) — world position + what it is. */
export interface RetroVehicle {
  kind: 'train' | 'road' | 'ship' | 'aircraft';
  /** Index into the type's default roster (its `image_index` lookup key). */
  engineId: number;
  /** `Direction` 0-7 (direction_type.h:24-34). */
  direction: number;
  x: number;
  y: number;
  z: number;
  /** Trains/RVs only: at least half loaded (applies the full-load sprite adder). */
  full?: boolean;
  /**
   * D1 (spec 65 §7): the consist's lead engine id, so a NewGRF wagon-override
   * map (Action 3 idcount bit 7) can apply to a wagon by what hauls it.
   */
  leadEngineId?: number;
  /**
   * D9 (spec 73 §4): the engine's misc flags. Bit 7 (`SpriteStack`) is what
   * lets a GRF draw this vehicle as several stacked sprites.
   */
  engineFlags?: number;
}

export class RetroRenderer {
  readonly group = new THREE.Group();
  private built = false;
  private instances: BillboardInstance[] = [];
  private lastAzimuth = Number.NaN;
  /** V1c dynamic vehicle layer: one mesh per atlas page, rewritten each frame. */
  private vehicleMeshes: THREE.InstancedMesh[] = [];
  private atlasRects: Map<string, AtlasRect> | null = null;
  /**
   * D1: keyed by *atlas key*, not sprite id — a NewGRF vehicle sprite has no
   * global id (an Action 1 set overrides nothing), so it is keyed by
   * `grf:<grf>:<index>` instead (spec 65 §8).
   */
  private decodedSizes: Map<string, { w: number; h: number }> | null = null;
  private vehObj = new THREE.Object3D();
  /** V5: static meshes owned by a transparency option (spec 46 §5). */
  private optionGroups: Array<{ mesh: THREE.InstancedMesh; opt: TransparencyOption }> = [];
  /** V5: applied after each build so a rebuild keeps the current options. */
  private transparency: TransparencyState | null = null;

  /**
   * `industries` is optional (V1c): without it, industry tiles keep their 3D-tier
   * art, since the sprite for an industry tile depends on its offset from the
   * industry's origin — information only the manager holds (the map stores just
   * the industry id per tile).
   */
  /** V4 climate context — set by the app from sim state before the first build. */
  landscape: string = 'temperate';
  snowLine = 0;

  /**
   * D1 (spec 65): NewGRF vehicle sprites. When a loaded GRF supplies art for a
   * vehicle it is drawn instead of the base-set sprite; when it does not, the
   * base-set sprite is drawn unchanged — the same fallback `Train::GetImage`
   * performs (train_cmd.cpp:494-512).
   */
  grfVehicles: GrfVehicleSprites | null = null;

  /**
   * D8 (spec 72): NewGRF station layouts. A loaded station GRF replaces a
   * station tile's art; without one, the built-in platform draws unchanged.
   */
  grfStations: GrfStationSprites | null = null;

  /**
   * D8: which station a tile belongs to, and where in it. The map stores the
   * station id per tile but not the tile's position within the station, and a
   * layout is selected by that position — so the app supplies it.
   */
  stationTileAt: ((tile: number) => (StationTilePos & { stationId: number }) | null) | null = null;

  constructor(private map: GameMap, private assets: GrfAssets, private industries?: IndustryManager) {
    this.group.visible = false;
  }

  /**
   * D8 (spec 72 §3): the NewGRF pieces for a station tile, or null when no GRF
   * claims it. Needs the tile's position within its station, which only the
   * station manager knows — hence the `stationTileAt` callback.
   */
  private grfStationPieces(tile: number): KeyedPiece[] | null {
    const gs = this.grfStations;
    if (!gs || !this.stationTileAt) return null;
    const pos = this.stationTileAt(tile);
    if (!pos) return null;
    // Spec 0: our build command has no station-class picker, so every station
    // takes the GRF's first spec (spec 72 §5).
    return gs.pieces(0, pos);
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
      const tx = map.tileX(t);
      const ty = map.tileY(t);
      // V1d: corner heights above minH (world units), for ground-quad
      // displacement — same clamped corner reads as tileSlope (tile_map.cpp).
      const x2 = Math.min(tx + 1, map.sizeX - 1);
      const y2 = Math.min(ty + 1, map.sizeY - 1);
      const minH = map.tileSlope(t).minH;
      const dh: [number, number, number, number] = [
        (map.height[map.tileXY(tx, ty)]! - minH) * HEIGHT_STEP,
        (map.height[map.tileXY(x2, ty)]! - minH) * HEIGHT_STEP,
        (map.height[map.tileXY(tx, y2)]! - minH) * HEIGHT_STEP,
        (map.height[map.tileXY(x2, y2)]! - minH) * HEIGHT_STEP,
      ];
      if (type === TileType.Trees) {
        // V1d: real tree-tile ground under the billboard (tree_cmd.cpp
        // DrawTile_Trees dispatch); shore falls back to the water layer's art.
        // V3 fix: ground quads pass slope 0 — the sloped sprite variants
        // (offsets 1-18) are iso projections of a *sloped* tile whose diamond
        // doesn't align with our displaced quad (QA: sky gaps on every slope).
        // The per-vertex corner displacement already conveys the slope, so the
        // flat art + displaced quad is both aligned and correctly shaped.
        const { slope } = map.tileSlope(t);
        const g = treeGroundSprite(getTreeGround(map, t), getTreeDensity(map, t), 0, tx, ty)
          ?? waterSprite(slope);
        raw.push({ spriteId: g, x, y, z, kind: 'ground', dh });
        if (getTreeCount(map, t) === 0) continue;
        // G5: sprite keyed to the tile's actual tree species (not tile position).
        // V5: the tree itself answers to TO_TREES; its ground never does
        // (tree_cmd.cpp:637-644 draws the ground before the invisibility test).
        raw.push({
          spriteId: TREE_SPRITES[getTreeType(map, t) % TREE_SPRITES.length]!,
          x, y, z, kind: 'billboard', opt: TransparencyOption.Trees,
        });
      } else if (type === TileType.Clear) {
        // V1d: clear land — grass density, rough, rocks, fields, snow, desert
        // (DrawTile_Clear, clear_cmd.cpp:117-163). Slope 0: see Trees above.
        raw.push({
          spriteId: clearGroundSprite(
            getClearGround(map, t), getClearDensity(map, t), 0, tx, ty, isSnowTile(map, t),
          ),
          x, y, z, kind: 'ground', dh,
        });
      } else if (isHouseTile(map, t)) {
        // V1d: the real per-house draw row (ground + building) from
        // `_town_draw_tile_data` — house_id << 4 | hash2bit << 2 | stage
        // (town_cmd.cpp:281). Falls back to the G5 empirical set for ids
        // without an original-art row (NewGRF substitutes).
        // R4: the stage comes from the tile now (R3 wrote it into m5), so a
        // house going up draws its scaffolding rather than its finished self.
        const hd = houseDraw(getHouseType(map, t), tx, ty, houseBuildingStage(map, t));
        if (hd) {
          raw.push({ spriteId: hd.ground, x, y, z, kind: 'ground', dh });
          if (hd.building !== 0) {
            raw.push({ spriteId: hd.building, x, y, z, kind: 'billboard', opt: TransparencyOption.Houses });
          }
        } else {
          raw.push({
            spriteId: HOUSE_SPRITES[getHouseType(map, t) % HOUSE_SPRITES.length]!,
            x, y, z, kind: 'billboard', opt: TransparencyOption.Houses,
          });
        }
      } else {
        // V1b: ground infrastructure (spec 40). Ground pieces get the corner
        // displacement too (V1d) so sloped rail/road/coast hug the terrain.
        // V5: only the billboard pieces carry a transparency option (spec 46 §4).
        // D8 (spec 72): a loaded station GRF replaces the built-in pieces for
        // this tile. A null means no GRF claims it, and the built-in art draws.
        const grfStation = type === TileType.Station
          ? this.grfStationPieces(t)
          : null;
        if (grfStation) {
          for (const p of grfStation) {
            if (p.kind === 'ground') raw.push({ spriteId: 0, key: p.key, x, y, z, kind: p.kind, dh });
            else {
              raw.push({
                spriteId: 0, key: p.key, x, y, z, kind: p.kind,
                opt: TransparencyOption.Buildings,
              });
            }
          }
          continue;
        }
        for (const p of this.infraPieces(t, type)) {
          if (p.kind === 'ground') raw.push({ spriteId: p.spriteId, x, y, z, kind: p.kind, dh });
          else if (p.opt !== undefined) raw.push({ spriteId: p.spriteId, x, y, z, kind: p.kind, opt: p.opt });
          else raw.push({ spriteId: p.spriteId, x, y, z, kind: p.kind });
        }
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
  private infraPieces(t: number, type: TileType): TaggedPiece[] {
    const map = this.map;
    /** Tag every billboard piece of a tile with its transparency option. */
    const tag = (pieces: InfraPiece[], opt: TransparencyOption): TaggedPiece[] =>
      pieces.map((p) => (p.kind === 'billboard' ? { ...p, opt } : p));
    // V4: infrastructure shares one "snow or desert" art flag upstream
    // (RailGroundType::SnowOrDesert / IsOnSnowOrDesert). Arctic sets it above
    // the snow line (rail_cmd.cpp:2650, road_cmd.cpp:2011 — strictly `>`),
    // tropic sets it inside the desert zone (road_cmd.cpp:2019). Upstream
    // caches the flag per tile via its tile loop; we derive it on the fly.
    const snow =
      this.landscape === 'tropic'
        ? map.getTropicZone(t) === TropicZone.Desert
        : this.landscape === 'arctic' && map.tileSlope(t).minH > this.snowLine;
    switch (type) {
      case TileType.Railway: {
        // V5: depot buildings are TO_BUILDINGS (rail_cmd.cpp:2452); plain track
        // is not gated at all.
        if (getRailTileType(map, t) === RailTileType.Depot) {
          return tag(railDepotPieces(getDepotDirection(map, t)), TransparencyOption.Buildings);
        }
        if (!isPlainRail(map, t)) return [];
        const { slope } = map.tileSlope(t);
        return [{ spriteId: railTrackSprite(getTrackBits(map, t), slope, snow), kind: 'ground' }];
      }
      case TileType.Road: {
        if (getRoadTileType(map, t) === RoadTileType.Depot) {
          return tag(roadDepotPieces(getDepotDirection(map, t)), TransparencyOption.Buildings);
        }
        if (getRoadTileType(map, t) !== RoadTileType.Normal) return []; // crossings keep their 3D-tier art
        return [{ spriteId: roadSprite(getRoadBits(map, t), null, snow), kind: 'ground' }];
      }
      case TileType.Station:
        // m5 bit 0 = axis for both plain platforms and waypoints (station.ts).
        // V5: the platform structures are company buildings (TO_BUILDINGS).
        // D8 handles the NewGRF case in `collectInstances`, which has the tile
        // position a layout needs; this is the built-in fallback.
        return tag(railStationPieces(map.m5[t]! & 1, false), TransparencyOption.Buildings);
      case TileType.TunnelBridge: {
        const dir = getTunnelBridgeDirection(map, t);
        const road = ((map.m5[t]! >> 2) & 0x3) === TransportType.Road;
        if (isBridgeHead(map, t)) {
          const sloped = map.tileSlope(t).slope !== 0;
          // V5: bridge ramps answer to TO_BRIDGES (tunnelbridge_cmd.cpp:1671).
          return tag(bridgeRampPieces(getBridgeType(map, t), dir, road, sloped), TransparencyOption.Bridges);
        }
        // Tunnel portals carry no IsTransparencySet call upstream (spec 46 §4).
        return tunnelPieces(dir, road, snow);
      }
      // V1c (spec 41 §6): flat water + slope-resolved coast tiles.
      case TileType.Water:
        return [{ spriteId: waterSprite(map.tileSlope(t).slope), kind: 'ground' }];
      // V1c (spec 41 §5): the gfx id follows from the tile's offset within its
      // industry's footprint, so this needs the manager, not just the map.
      case TileType.Industry: {
        const ind = this.industries?.industries.get(map.m2[t]!);
        if (!ind) return [];
        // V5: TO_INDUSTRIES gates the building, never the ground
        // (industry_cmd.cpp:369-380).
        return tag(
          industryPieces(ind.spec.id, map.tileX(t) - map.tileX(ind.tile), map.tileY(t) - map.tileY(ind.tile)),
          TransparencyOption.Industries,
        );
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
    this.optionGroups = [];
    this.vehicleMeshes = [];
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
    // V1c: vehicle sprites are packed here too even though no vehicle exists yet —
    // they move every frame, so the dynamic pass can only look up rects that are
    // already in the atlas (a rebuild is far too coarse for per-frame motion).
    // V1d: ground/house sprites are packed as a closed set too — tiles that
    // change *between* rebuilds (grass regrowth, new house types) must find
    // their sprite already in the atlas.
    const uniqueIds = [...new Set([...raw.map((r) => r.spriteId), ...vehicleSpriteIds(), ...groundSpriteIds(), ...effectSpriteIds()])];
    const decoded = new Map<string, { rgba: Uint8Array; w: number; h: number }>();
    for (const id of uniqueIds) {
      const spr = this.assets.getSprite(id);
      if (!spr) continue;
      decoded.set(String(id), { rgba: spriteToRgba(spr, this.assets.isIndexed(id)), w: spr.width, h: spr.height });
    }
    // D1 (spec 65 §8): a loaded GRF's vehicle sprites are packed as a closed set
    // too, for exactly the reason the base-set vehicle sprites are — they move
    // every frame, so the dynamic pass can only look up rects already in the
    // atlas. The set is bounded by the GRF's sprite-set table, not by the fleet.
    // D8: station layout sprites are packed on the same closed-set argument.
    const grfPacks: { hits: { grf: number; spriteIndex: number }[]; src: {
      assetsFor(g: number): GrfAssets | null;
    } }[] = [];
    if (this.grfVehicles) grfPacks.push({ hits: this.grfVehicles.allSprites(), src: this.grfVehicles });
    if (this.grfStations) grfPacks.push({ hits: this.grfStations.allSprites(), src: this.grfStations });
    for (const pack of grfPacks) {
      for (const hit of pack.hits) {
        const a = pack.src.assetsFor(hit.grf);
        if (!a) continue;
        const spr = a.getSpriteByIndex(hit.spriteIndex);
        if (!spr) continue;
        decoded.set(grfSpriteKey(hit.grf, hit.spriteIndex), {
          rgba: spriteToRgba(spr, a.isIndexedByIndex(hit.spriteIndex)),
          w: spr.width, h: spr.height,
        });
      }
    }
    if (decoded.size === 0) return;

    const packInput = [...decoded.entries()].map(([key, d]) => ({ key, w: d.w, h: d.h }));
    const { rects, pages } = packAtlas(packInput, PAGE_SIZE);

    const pageTextures: THREE.DataTexture[] = [];
    for (let p = 0; p < pages; p++) {
      const buf = new Uint8Array(PAGE_SIZE * PAGE_SIZE * 4);
      for (const [key, d] of decoded) {
        const r = rects.get(key)!;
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
    // V5 (spec 46 §5): the partition also splits on the transparency option, so
    // hiding or dimming a layer is one whole-mesh write with no per-instance
    // work. Ground pieces share the option-less bucket — they always draw solid.
    const byPage = new Map<string, RawInstance[]>();
    for (const inst of raw) {
      const instKey = inst.key ?? String(inst.spriteId);
      if (!decoded.has(instKey)) continue;
      const page = rects.get(instKey)!.page;
      const key = `${page}:${inst.kind}:${inst.opt ?? 'none'}`;
      const arr = byPage.get(key);
      if (arr) arr.push(inst); else byPage.set(key, [inst]);
    }

    const obj = new THREE.Object3D();
    for (const [key, list] of byPage) {
      const [pageStr, kindStr, optStr] = key.split(':');
      const page = Number(pageStr);
      const ground = kindStr === 'ground';
      // A ground piece is the tile's own footprint, laid flat rather than
      // standing up — but an OpenGFX ground sprite is the *isometric projection*
      // of a tile: the painted content is a diamond inscribed in the bitmap
      // (64×31 px, 2:1 squashed), with the four bitmap corners transparent. So
      // an axis-aligned 1×1 quad would paint only that diamond and leave the
      // tile's corners bare (straight roads read as disconnected diagonal bars).
      // Un-project instead: a √2-sided quad rotated 45° about Y puts the sprite's
      // edge midpoints — the diamond's corners — exactly on the tile's corners,
      // and stretching the 64×31 bitmap over a square undoes the 2:1 squash.
      // V1d: ground quads get 2×2 segments so their edge-midpoint vertices —
      // which sit exactly on the tile's corners after the 45° un-projection —
      // can be displaced to the terrain's corner heights (slopes no longer
      // leave the flat quad, so the 3D terrain can't poke through as wedges).
      const geo = ground ? new THREE.PlaneGeometry(Math.SQRT2, Math.SQRT2, 2, 2) : new THREE.PlaneGeometry(1, 1);
      if (ground) {
        geo.rotateX(-Math.PI / 2); // lay flat (+v runs along world +z)
        geo.rotateY(Math.PI / 4); // diamond corners -> tile corners
      }
      const rectAttr = new Float32Array(list.length * 4);
      list.forEach((inst, i) => {
        const r = rects.get(inst.key ?? String(inst.spriteId))!;
        rectAttr[i * 4 + 0] = r.x / PAGE_SIZE;
        rectAttr[i * 4 + 1] = r.y / PAGE_SIZE;
        rectAttr[i * 4 + 2] = r.w / PAGE_SIZE;
        rectAttr[i * 4 + 3] = r.h / PAGE_SIZE;
      });
      geo.setAttribute('instanceUvRect', new THREE.InstancedBufferAttribute(rectAttr, 4));

      const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, alphaTest: 0.3 });
      const rect = nodeObject(attribute<'vec4'>('instanceUvRect', 'vec4'));
      mat.colorNode = texture(pageTextures[page]!, uv().mul(vec2(rect.z, rect.w)).add(rect.xy));

      if (ground) {
        // Per-instance corner deltas (N,W,E,S above minH). Vertex height =
        // bilinear interp in tile space (clamped — the quad's true corners lie
        // outside the tile but under transparent sprite pixels, so their value
        // is irrelevant), with the center vertex lifted to the higher tile
        // diagonal so saddle tiles can't have terrain rise through the middle.
        const dhAttrData = new Float32Array(list.length * 4);
        list.forEach((inst, i) => {
          const d = inst.dh;
          dhAttrData[i * 4 + 0] = d?.[0] ?? 0;
          dhAttrData[i * 4 + 1] = d?.[1] ?? 0;
          dhAttrData[i * 4 + 2] = d?.[2] ?? 0;
          dhAttrData[i * 4 + 3] = d?.[3] ?? 0;
        });
        geo.setAttribute('instanceDh', new THREE.InstancedBufferAttribute(dhAttrData, 4));
        const dh = nodeObject(attribute<'vec4'>('instanceDh', 'vec4'));
        const u = clamp(positionLocal.x.add(0.5), 0, 1);
        const v = clamp(positionLocal.z.add(0.5), 0, 1);
        const bil = mix(mix(dh.x, dh.y, u), mix(dh.z, dh.w, u), v);
        const diagMax = max(dh.x.add(dh.w), dh.y.add(dh.z)).mul(0.5);
        const centerW = u.mul(2).sub(1).abs().oneMinus().mul(v.mul(2).sub(1).abs().oneMinus());
        mat.positionNode = positionLocal.add(vec3(0, max(bil, mix(bil, diagMax, centerW)), 0));
      }

      const mesh = new THREE.InstancedMesh(geo, mat, list.length);
      mesh.frustumCulled = false;
      // V5: remember which option owns this mesh so `applyTransparency` can find
      // it again without re-deriving the partition.
      if (optStr !== undefined && optStr !== 'none') {
        this.optionGroups.push({ mesh, opt: Number(optStr) as TransparencyOption });
      }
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
        const d = decoded.get(inst.key ?? String(inst.spriteId))!;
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

    // V1c: one dynamic billboard mesh per atlas page for vehicles. Their sprites
    // are already packed above (`vehicleSpriteIds`), so a frame only rewrites
    // matrices + UV rects — no repack, no reallocation until the fleet outgrows
    // the current capacity.
    this.atlasRects = rects;
    this.decodedSizes = new Map([...decoded].map(([key, d]) => [key, { w: d.w, h: d.h }]));
    for (let p = 0; p < pages; p++) {
      const geo = new THREE.PlaneGeometry(1, 1);
      const rectAttr = new THREE.InstancedBufferAttribute(new Float32Array(VEHICLE_CAPACITY * 4), 4);
      rectAttr.setUsage(THREE.DynamicDrawUsage);
      geo.setAttribute('instanceUvRect', rectAttr);
      const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, alphaTest: 0.3 });
      const rect = nodeObject(attribute<'vec4'>('instanceUvRect', 'vec4'));
      mat.colorNode = texture(pageTextures[p]!, uv().mul(vec2(rect.z, rect.w)).add(rect.xy));
      const mesh = new THREE.InstancedMesh(geo, mat, VEHICLE_CAPACITY);
      mesh.frustumCulled = false;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.count = 0;
      this.group.add(mesh);
      this.vehicleMeshes.push(mesh);
    }

    // V5: a rebuild throws away the option meshes, so re-apply the current masks.
    if (this.transparency) this.applyTransparency(this.transparency);
  }

  /**
   * D1: is this atlas key packed? The per-frame lookup answers the same
   * question internally; exposing it lets the QA driver assert that a GRF's
   * vehicle sprites really made it into the atlas, not merely that they
   * resolved.
   */
  hasAtlasKey(key: string): boolean {
    return this.atlasRects?.has(key) ?? false;
  }

  /**
   * D1 (spec 65 §5): the atlas key for one vehicle. A loaded GRF is asked
   * first, and only a *hit whose sprite is packed* wins — an unresolvable or
   * undecodable GRF sprite falls back to the base-set art, which is precisely
   * `Train::GetImage`'s `result->IsValid()` check (train_cmd.cpp:500).
   */
  private vehicleKeys(v: RetroVehicle): string[] {
    const gv = this.grfVehicles;
    if (gv) {
      const feature = FEATURE_FOR_KIND[v.kind];
      if (feature !== undefined) {
        const layers = gv.resolveStack({
          feature,
          engineId: v.engineId,
          direction: v.direction,
          ...(v.leadEngineId === undefined ? {} : { leadEngineId: v.leadEngineId }),
          ...(v.engineFlags === undefined ? {} : { engineFlags: v.engineFlags }),
          cargoCount: v.full === true ? 1 : 0,
          cargoCap: 2,
          loading: false,
        });
        const keys = layers
          .map((l) => grfSpriteKey(l.grf, l.spriteIndex))
          .filter((k) => this.atlasRects?.has(k));
        if (keys.length > 0) return keys;
      }
    }
    return [this.vehicleKey(v)];
  }

  /** The single base-set (or single-GRF) key for a vehicle. */
  private vehicleKey(v: RetroVehicle): string {
    const gv = this.grfVehicles;
    if (gv) {
      const feature = FEATURE_FOR_KIND[v.kind];
      if (feature !== undefined) {
        const hit = gv.resolve({
          feature,
          engineId: v.engineId,
          direction: v.direction,
          ...(v.leadEngineId === undefined ? {} : { leadEngineId: v.leadEngineId }),
          // `full` is the base-set half-load flag; the GRF set index wants a
          // fraction, and half-loaded is the closest we can state from it.
          cargoCount: v.full === true ? 1 : 0,
          cargoCap: 2,
          loading: false,
        });
        if (hit) {
          const key = grfSpriteKey(hit.grf, hit.spriteIndex);
          if (this.atlasRects?.has(key)) return key;
        }
      }
    }
    const spriteId = v.kind === 'train'
      ? trainSprite(v.engineId, v.direction, v.full === true)
      : v.kind === 'road'
        ? roadVehSprite(v.engineId, v.direction, v.full === true)
        : v.kind === 'ship'
          ? shipSprite(v.engineId, v.direction)
          : aircraftSprite(v.engineId, v.direction);
    return String(spriteId);
  }

  /**
   * V1c: place one vehicle billboard. Called by `updateVehicles` for each moving
   * vehicle; picks the mesh for the sprite's atlas page and appends an instance.
   */
  private pushVehicle(key: string, x: number, y: number, z: number): void {
    const r = this.atlasRects?.get(key);
    const d = this.decodedSizes?.get(key);
    if (!r || !d) return; // sprite absent from the base set — leave the 3D art
    const mesh = this.vehicleMeshes[r.page];
    if (!mesh || mesh.count >= VEHICLE_CAPACITY) return;
    const i = mesh.count;
    const attr = mesh.geometry.getAttribute('instanceUvRect') as THREE.InstancedBufferAttribute;
    attr.setXYZW(i, r.x / PAGE_SIZE, r.y / PAGE_SIZE, r.w / PAGE_SIZE, r.h / PAGE_SIZE);
    const sw = d.w / PX_PER_TILE;
    const sh = d.h / PX_PER_TILE;
    this.vehObj.position.set(x, y + sh / 2, z);
    this.vehObj.rotation.set(0, Number.isNaN(this.lastAzimuth) ? 0 : this.lastAzimuth, 0);
    this.vehObj.scale.set(sw, sh, 1);
    this.vehObj.updateMatrix();
    mesh.setMatrixAt(i, this.vehObj.matrix);
    mesh.count = i + 1;
  }

  /**
   * V1c: refresh every vehicle billboard from the sim's current positions. Called
   * once per render frame (cheap: O(vehicles), no allocation). `vehicles` are
   * pre-projected world positions + sprite ids, gathered by the caller — that
   * keeps this module free of per-type sim traversal, which the 3D-tier renderers
   * already own.
   */
  updateVehicles(vehicles: readonly RetroVehicle[]): void {
    if (!this.built || this.vehicleMeshes.length === 0) return;
    for (const mesh of this.vehicleMeshes) mesh.count = 0;
    for (const v of vehicles) {
      // D9 (spec 73 §4): a stacking engine draws several layers at one
      // position; every other vehicle yields exactly one, so the loop is the
      // same code path for both.
      for (const key of this.vehicleKeys(v)) this.pushVehicle(key, v.x, v.y, v.z);
    }
    for (const mesh of this.vehicleMeshes) {
      mesh.instanceMatrix.needsUpdate = true;
      (mesh.geometry.getAttribute('instanceUvRect') as THREE.InstancedBufferAttribute).needsUpdate = true;
    }
  }

  /**
   * V3: append one extra billboard to the dynamic layer this frame (effects —
   * smoke/sparks/explosions). Must be called *after* `updateVehicles` (which
   * resets the per-frame counts); shares its meshes, capacity and needsUpdate
   * flush (the final flush happens in the caller's frame via updateVehicles'
   * needsUpdate marks staying set — so mark again here).
   */
  pushEffect(spriteId: number, x: number, y: number, z: number): void {
    if (!this.built) return;
    this.pushVehicle(String(spriteId), x, y, z);
    const r = this.atlasRects?.get(String(spriteId));
    if (!r) return;
    const mesh = this.vehicleMeshes[r.page];
    if (mesh) {
      mesh.instanceMatrix.needsUpdate = true;
      (mesh.geometry.getAttribute('instanceUvRect') as THREE.InstancedBufferAttribute).needsUpdate = true;
    }
  }

  /** Total billboarded entities across all atlas pages (diagnostic). */
  get spriteCount(): number { return this.instances.length; }

  /**
   * V5 (spec 46 §5): apply the transparency masks to the option-owned meshes.
   * Remembered, so a later `rebuild()` re-applies them to the fresh meshes.
   */
  applyTransparency(state: TransparencyState): void {
    this.transparency = state;
    for (const g of this.optionGroups) applyLayerMode(g.mesh, state.modeOf(g.opt));
  }

  /** Options owned by at least one mesh (diagnostic / QA probe). */
  get transparencyGroupCount(): number { return this.optionGroups.length; }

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
