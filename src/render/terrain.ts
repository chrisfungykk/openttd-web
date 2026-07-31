/**
 * Chunked terrain mesh built from tile-corner heights.
 *
 * World mapping: tile (x, y) → world (x, height * HEIGHT_STEP, y).
 * 1 tile = 1 world unit; HEIGHT_STEP relates upstream TILE_HEIGHT (8 units
 * per level vs 16 per tile) → 0.5 world units per height level.
 *
 * Each chunk is CHUNK_SIZE² tiles as an indexed non-shared-vertex grid
 * (4 verts per tile) so slopes render with crisp OpenTTD-style facets and
 * per-tile coloring stays possible. Chunks rebuild independently on change.
 */

import * as THREE from 'three/webgpu';
import { GameMap, TileType, TropicZone } from '../sim/map';
import { isLock, getWaterClass, WaterClass } from '../sim/water';
import { ClearGround, getClearDensity, getClearGround, isSnowTile } from '../sim/clear';

export const HEIGHT_STEP = 0.5;
export const CHUNK_SIZE = 64;

type RGB = [number, number, number];

/**
 * G3: per-climate band config — snow line (height ≥ ⇒ snow) + desert (tropic).
 *
 * V4: this is now only the *fallback* for tiles the sim has no climate state
 * for (non-Clear tile types, and temperate/toyland maps). Real snow comes from
 * the tile's snow bit + density and real desert from its tropic zone; a
 * generated arctic map overrides `snowLine` with the sim's derived value
 * (`GameState.snowLineHeight`) rather than the constant here.
 */
export interface ClimateBands { snowLine: number; desert: boolean; }
export function climateBands(landscape: string, snowLine?: number): ClimateBands {
  if (landscape === 'arctic') return { snowLine: snowLine ?? 6, desert: false };
  if (landscape === 'tropic') return { snowLine: 99, desert: true }; // sand/desert, no snow
  return { snowLine: 12, desert: false }; // temperate / toyland
}

const SNOW: RGB = [0.88, 0.9, 0.92];
/** G6c: linear channel-wise lerp between two colours (t ∈ [0,1]). */
function lerpRGB(a: RGB, b: RGB, t: number): RGB {
  const k = t < 0 ? 0 : t > 1 ? 1 : t;
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}

/**
 * G6c snow blend width: the snow cap fades in over the `SNOW_BLEND` height levels
 * below the snow line (a soft transition, replacing G3b's hard band).
 */
export const SNOW_BLEND = 3;

/** Pure height→land colour with the climate bands (snow-line + desert). */
export function landBand(minH: number, cfg: ClimateBands): RGB {
  if (minH >= cfg.snowLine) return SNOW; // full snow cap
  let base: RGB;
  if (cfg.desert) {
    // Tropic: sand lowlands → scrub → rock as height rises.
    base = minH < 4 ? [0.78, 0.68, 0.42] : minH < 9 ? [0.62, 0.58, 0.34] : [0.46, 0.42, 0.34];
  } else if (minH === 0) {
    base = [0.76, 0.7, 0.5]; // beach sand
  } else if (minH === 1) {
    // G6c cont: soften the hard beach→grass edge with a sandy-grass band.
    base = lerpRGB([0.76, 0.7, 0.5], [0.24, 0.42, 0.2], 0.5);
  } else if (minH < 4) {
    base = [0.24, 0.42, 0.2]; // lowland grass
  } else if (minH < 8) {
    base = [0.3, 0.44, 0.22]; // upland
  } else {
    base = [0.42, 0.4, 0.32]; // rocky
  }
  // G6c: soft snow blend over the SNOW_BLEND levels below the line (arctic/temperate).
  if (!cfg.desert && minH >= cfg.snowLine - SNOW_BLEND) {
    return lerpRGB(base, SNOW, (minH - (cfg.snowLine - SNOW_BLEND)) / SNOW_BLEND);
  }
  return base;
}

/** G6c: distinct water colour per WaterClass — river reads greener than sea/canal. */
export function waterColor(cls: WaterClass): RGB {
  if (cls === WaterClass.River) return [0.2, 0.44, 0.4]; // river — green-teal
  if (cls === WaterClass.Canal) return [0.16, 0.36, 0.36]; // canal — dull teal
  return [0.13, 0.3, 0.42]; // sea
}

/** G6c: distinct Clear-ground colour (rocks / fields / rough), or null for grass. */
export function clearGroundColor(ground: ClearGround): RGB | null {
  if (ground === ClearGround.Rocks) return [0.5, 0.48, 0.45]; // bare grey rock
  if (ground === ClearGround.Fields) return [0.72, 0.6, 0.3]; // farmland
  if (ground === ClearGround.Rough) return [0.4, 0.44, 0.26]; // scrub
  return null; // grass / snow / desert → height/climate band
}

/**
 * V4: snow drawn from the tile's real snow *density* (0-3, clear_map.h), not
 * from its height — the sim's tile loop ramps that density as the snow line
 * moves, so the visual fade tracks what the simulation is actually doing.
 */
function snowBlend(base: RGB, density: number): RGB {
  return lerpRGB(base, SNOW, (density + 1) / 4);
}

/** Desert sand — the tropic zone's painted ground, by density (1 fringe, 3 inland). */
const DESERT_SAND: RGB = [0.82, 0.72, 0.45];

/** Per-climate palette — water/void here, clear-ground override, else `landBand`. */
function tileColor(map: GameMap, t: number, minH: number, cfg: ClimateBands): RGB {
  const type = map.getTileType(t);
  if (type === TileType.Water) {
    if (isLock(map, t)) return [0.16, 0.36, 0.36];
    return waterColor(getWaterClass(map, t));
  }
  if (type === TileType.Void) return [0.05, 0.06, 0.07];

  if (type === TileType.Clear) {
    const ground = getClearGround(map, t);
    const density = getClearDensity(map, t);
    // V4: the snow overlay bit wins over the ground underneath (DrawTile_Clear,
    // clear_cmd.cpp:119 substitutes CLEAR_SNOW for the real ground).
    if (isSnowTile(map, t)) {
      return snowBlend(clearGroundColor(ground) ?? landBand(minH, cfg), density);
    }
    if (ground === ClearGround.Desert) {
      return lerpRGB([0.62, 0.58, 0.34], DESERT_SAND, density / 3);
    }
    const g = clearGroundColor(ground);
    if (g) return g;
  }

  // V4: rainforest reads greener than the surrounding sub-tropical scrub.
  if (map.getTropicZone(t) === TropicZone.Rainforest) return [0.15, 0.34, 0.14];

  return landBand(minH, cfg);
}

export class TerrainRenderer {
  readonly group = new THREE.Group();
  private readonly map: GameMap;
  private readonly chunks = new Map<number, THREE.Mesh>();
  private readonly material: THREE.MeshStandardNodeMaterial;
  private readonly bands: ClimateBands;

  constructor(map: GameMap, landscape = 'temperate', snowLine?: number) {
    this.map = map;
    this.bands = climateBands(landscape, snowLine);
    this.material = new THREE.MeshStandardNodeMaterial({
      vertexColors: true,
      roughness: 0.95,
      metalness: 0.0,
      flatShading: true,
    });
    this.buildAll();
  }

  private cornerHeight(x: number, y: number): number {
    const cx = Math.min(x, this.map.sizeX - 1);
    const cy = Math.min(y, this.map.sizeY - 1);
    return this.map.height[this.map.tileXY(cx, cy)]!;
  }

  buildAll(): void {
    const chunksX = Math.ceil(this.map.sizeX / CHUNK_SIZE);
    const chunksY = Math.ceil(this.map.sizeY / CHUNK_SIZE);
    for (let cy = 0; cy < chunksY; cy++) {
      for (let cx = 0; cx < chunksX; cx++) {
        this.buildChunk(cx, cy);
      }
    }
  }

  rebuildChunkAt(tileX: number, tileY: number): void {
    this.buildChunk(Math.floor(tileX / CHUNK_SIZE), Math.floor(tileY / CHUNK_SIZE));
  }

  /** G-P5 seasonal tint — multiplies the baked vertex colours (month-driven). */
  setSeasonTint(c: THREE.Color): void {
    this.material.color.copy(c);
  }

  private buildChunk(cx: number, cy: number): void {
    const key = cy * 4096 + cx;
    const old = this.chunks.get(key);
    if (old) {
      this.group.remove(old);
      old.geometry.dispose();
    }

    const x0 = cx * CHUNK_SIZE;
    const y0 = cy * CHUNK_SIZE;
    const w = Math.min(CHUNK_SIZE, this.map.sizeX - x0);
    const h = Math.min(CHUNK_SIZE, this.map.sizeY - y0);

    const positions = new Float32Array(w * h * 4 * 3);
    const colors = new Float32Array(w * h * 4 * 3);
    // R1.4: a chunk has at most CHUNK_SIZE²·4 = 16384 verts < 65536, so 16-bit
    // indices suffice — halves the index buffer vs Uint32. (Dropping the vertex
    // normals is deferred: it needs an on-device visual check on a real GPU.)
    const indices = new Uint16Array(w * h * 6);

    let vi = 0;
    let ii = 0;
    for (let ty = 0; ty < h; ty++) {
      for (let tx = 0; tx < w; tx++) {
        const gx = x0 + tx;
        const gy = y0 + ty;
        const t = this.map.tileXY(gx, gy);

        // Corners: N=(x,y) W=(x+1,y) E=(x,y+1) S=(x+1,y+1)
        const hN = this.cornerHeight(gx, gy);
        const hW = this.cornerHeight(gx + 1, gy);
        const hE = this.cornerHeight(gx, gy + 1);
        const hS = this.cornerHeight(gx + 1, gy + 1);
        const minH = Math.min(hN, hW, hE, hS);

        // Water renders as a flat plane at sea level
        const isWater = this.map.getTileType(t) === TileType.Water;
        const yN = isWater ? 0 : hN * HEIGHT_STEP;
        const yW = isWater ? 0 : hW * HEIGHT_STEP;
        const yE = isWater ? 0 : hE * HEIGHT_STEP;
        const yS = isWater ? 0 : hS * HEIGHT_STEP;

        const base = vi / 3;
        // vertex order: N, W, E, S → world (gx, y, gy), (gx+1, y, gy), (gx, y, gy+1), (gx+1, y, gy+1)
        positions[vi] = gx; positions[vi + 1] = yN; positions[vi + 2] = gy;
        positions[vi + 3] = gx + 1; positions[vi + 4] = yW; positions[vi + 5] = gy;
        positions[vi + 6] = gx; positions[vi + 7] = yE; positions[vi + 8] = gy + 1;
        positions[vi + 9] = gx + 1; positions[vi + 10] = yS; positions[vi + 11] = gy + 1;

        const [r, g, b] = tileColor(this.map, t, minH, this.bands);
        for (let c = 0; c < 4; c++) {
          colors[vi + c * 3] = r;
          colors[vi + c * 3 + 1] = g;
          colors[vi + c * 3 + 2] = b;
        }
        vi += 12;

        // Split quad along the diagonal that keeps saddle tiles correct:
        // upstream halftile split N-S (N,W,S / N,S,E in our corner naming)
        if (Math.abs(hN - hS) <= Math.abs(hW - hE)) {
          indices[ii++] = base; indices[ii++] = base + 2; indices[ii++] = base + 3;
          indices[ii++] = base; indices[ii++] = base + 3; indices[ii++] = base + 1;
        } else {
          indices[ii++] = base; indices[ii++] = base + 2; indices[ii++] = base + 1;
          indices[ii++] = base + 1; indices[ii++] = base + 2; indices[ii++] = base + 3;
        }
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.setIndex(new THREE.BufferAttribute(indices, 1));
    geo.computeVertexNormals();

    const mesh = new THREE.Mesh(geo, this.material);
    mesh.frustumCulled = true;
    mesh.receiveShadow = true; // hills + buildings cast onto the ground
    mesh.castShadow = true;
    this.chunks.set(key, mesh);
    this.group.add(mesh);
  }

  dispose(): void {
    for (const mesh of this.chunks.values()) {
      this.group.remove(mesh);
      mesh.geometry.dispose();
    }
    this.chunks.clear();
    this.material.dispose();
  }
}
