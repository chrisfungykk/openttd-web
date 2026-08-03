/**
 * House rendering (G-P3, reworked R4) — eleven archetype silhouettes bucketed
 * from the house spec, each a merged vertex-coloured geometry drawn by one
 * growable InstancePool. Industries live in render/industries.ts.
 *
 * R4 rewrote this because R3 changed what it has to draw. The five original
 * buckets were chosen when only ~23 of 110 house specs could ever be built and
 * all of them were 1x1 with population > 0; a town now reaches towers,
 * stadiums, malls, hotels, churches, parks and statues, in four climates, at
 * four construction stages. What this file adds: per-class models, per-instance
 * colour and height from the tile's own random-bits byte (`m1`, which R3
 * started writing and which was a hard zero before), and multi-tile footprints
 * drawn once from their north tile rather than four times over.
 */

import * as THREE from 'three/webgpu';
import { GameMap } from '../sim/map';
import { isHouseTile, getHouseType } from '../sim/town';
import { HOUSE_FULL_BY_ID, BUILDING_HAS_1_TILE } from '../sim/data/houses';
import { HEIGHT_STEP } from './terrain';
import { InstancePool } from './instances';
import { box, cone, roof, merge } from './models';

/**
 * R4: eleven silhouettes, up from five, following the `industries.ts` pattern.
 *
 * The five buckets were chosen when only ~23 house specs could ever be built
 * (R3 §0); with the real candidate list a town reaches towers, stadiums, malls,
 * hotels, churches and amenities, and bucketing all of them by population alone
 * put a stadium and an office block in the same box. Each bucket below is a
 * shape a player can name at a glance — which is the whole job of the 3D tier,
 * since it has no sprite to be faithful to.
 */
type Bucket =
  | 'church' | 'park' | 'statue' | 'cottage' | 'houses' | 'flats'
  | 'shops' | 'office' | 'tower' | 'stadium' | 'hotel';

/**
 * Map a house spec to a silhouette.
 *
 * Keyed on the upstream *name* first (`STR_TOWN_BUILDING_NAME_*`, carried in our
 * table since spec 10) and only then on size and population, because the name is
 * what upstream's own art is drawn from — a "STADIUM" should read as a stadium
 * whatever its population happens to be.
 */
function bucketOf(name: string | undefined, pop: number, size: string): Bucket {
  const n = name ?? '';
  if (/CHURCH/.test(n)) return 'church';
  if (/STADIUM/.test(n)) return 'stadium';
  if (/HOTEL/.test(n)) return 'hotel';
  if (/PARK/.test(n)) return 'park';
  if (/STATUE|FOUNTAIN|MONUMENT/.test(n)) return 'statue';
  if (/SHOPPING_MALL|SHOPS/.test(n)) return 'shops';
  if (/TALL_OFFICE|MODERN_OFFICE/.test(n)) return 'tower';
  if (/OFFICE|WAREHOUSE|THEATER|CINEMA/.test(n)) return 'office';
  if (/FLATS|BLOCK_OF_FLATS/.test(n)) return 'flats';
  if (/COTTAGE|IGLOO|TEPEE|HOUSES_1|OLD_HOUSES/.test(n)) return 'cottage';
  // Anything the names miss falls back to the old population buckets, so a
  // NewGRF house or a row we have not named still gets a sensible body.
  if (size === '2x2') return 'stadium';
  if (pop === 0) return 'statue';
  if (pop < 50) return 'cottage';
  if (pop < 130) return 'houses';
  return 'tower';
}

/**
 * Base height per bucket, in world units. `heightOf` scales this by the spec's
 * population so two towers of different size are visibly different buildings —
 * before R4 every house of a bucket was byte-identical, which is most of why a
 * town read as a texture rather than a skyline.
 */
const BASE_HEIGHT: Record<Bucket, number> = {
  church: 0.45, park: 0.05, statue: 0.05, cottage: 0.3, houses: 0.45,
  flats: 0.7, shops: 0.55, office: 0.75, tower: 1.05, stadium: 0.5, hotel: 0.85,
};

function templates(): Record<Bucket, THREE.BufferGeometry> {
  return {
    cottage: merge([box(0.5, 0.3, 0.5, 0xc8a87c), roof(0.6, 0.26, 0.6, 0x8a4b32, 0, 0.3, 0)]),
    houses: merge([box(0.55, 0.45, 0.5, 0xb89068), roof(0.62, 0.28, 0.56, 0x6e4028, 0, 0.45, 0)]),
    flats: merge([
      box(0.55, 0.7, 0.52, 0xa8a094),
      box(0.58, 0.06, 0.55, 0x6e6a62, 0, 0.7, 0),
    ]),
    shops: merge([
      box(0.62, 0.36, 0.58, 0xd8cfc0), // wide glazed base
      box(0.5, 0.19, 0.48, 0xb0a898, 0, 0.36, 0),
      box(0.56, 0.05, 0.54, 0x8a8478, 0, 0.55, 0),
    ]),
    office: merge([box(0.52, 0.75, 0.5, 0x9fb0bf), box(0.56, 0.07, 0.54, 0x74848f, 0, 0.75, 0)]),
    tower: merge([
      box(0.5, 1.05, 0.5, 0x93a3b3),
      box(0.54, 0.08, 0.54, 0x6f8090, 0, 1.05, 0),
      box(0.14, 0.16, 0.14, 0x5c6b78, 0, 1.13, 0), // roof plant
    ]),
    hotel: merge([
      box(0.5, 0.85, 0.46, 0xc0b49c),
      box(0.62, 0.1, 0.58, 0x8a7f6c, 0, 0, 0), // canopy at street level
      box(0.54, 0.06, 0.5, 0x7a705f, 0, 0.85, 0),
    ]),
    church: merge([
      box(0.42, 0.45, 0.6, 0xcdc4b0),
      roof(0.5, 0.22, 0.66, 0x5a5048, 0, 0.45, 0),
      cone(0.1, 0.55, 0x4a4038, 0, 0.45, -0.28, 6),
    ]),
    // A 2x2 footprint, so the body is wider than a tile — see `footprintScale`.
    stadium: merge([
      box(0.86, 0.3, 0.7, 0xbfc4c8), // stands
      box(0.66, 0.06, 0.5, 0x3f7d3a, 0, 0.06, 0), // pitch, just proud of them
      box(0.9, 0.05, 0.74, 0x9aa0a4, 0, 0.3, 0), // roof ring
    ]),
    park: merge([
      box(0.7, 0.04, 0.7, 0x3f6d3a),
      cone(0.16, 0.34, 0x2f5c2b, -0.14, 0.04, 0.1, 6),
      cone(0.12, 0.24, 0x376632, 0.16, 0.04, -0.12, 6),
    ]),
    statue: merge([box(0.7, 0.05, 0.7, 0x6d6d68), cone(0.09, 0.32, 0xb0b4ba, 0, 0.05, 0, 6)]),
  };
}

/**
 * Vertical scale for one house: the bucket's base height, nudged by population
 * so a 220-pop office block stands taller than a 130-pop one, and by the tile's
 * own random-bits byte so two identical specs on adjacent tiles differ.
 *
 * `m1` is upstream's `random_bits` and R3 started writing it; before that it was
 * a hard zero, which is why every house of a type was the same height.
 */
function heightOf(bucket: Bucket, pop: number, randomBits: number): number {
  const base = BASE_HEIGHT[bucket];
  // Population contributes up to +60%: sqrt so the tall end does not run away.
  const byPop = 1 + Math.min(1, Math.sqrt(pop / 250)) * 0.6;
  // ±12% per tile, from the top four bits (the low bits drive colour below).
  const jitter = 1 + (((randomBits >> 4) & 0xf) / 15 - 0.5) * 0.24;
  return base * byPop * jitter;
}

/** Horizontal scale — a 2x2 house covers two tiles on each axis it spans. */
function footprintScale(size: string): { w: number; d: number } {
  return { w: Number(size[0]) || 1, d: Number(size[2]) || 1 };
}

/**
 * Per-instance tint, from the tile's own random-bits byte.
 *
 * Upstream gives each `HouseSpec` four `random_colour` entries and picks one by
 * a tile hash (`newgrf_house.cpp:467`). Every original house leaves them at
 * `COLOUR_BEGIN`, so the palette is ours rather than ported — a narrow warm/cool
 * spread per bucket, which is what stops a street of the same spec reading as
 * one extruded block. Multiplied against the vertex colours baked into each
 * template, so the shape's own materials still dominate.
 */
const TINTS: Record<Bucket, readonly number[]> = {
  cottage: [0xffffff, 0xf2e2cf, 0xe8d8c8, 0xfff0dc],
  houses: [0xffffff, 0xf0ded0, 0xe6dcc8, 0xf6e8d4],
  flats: [0xffffff, 0xeae6de, 0xdcdde0, 0xf0ece2],
  shops: [0xffffff, 0xf4efe4, 0xe6eef2, 0xfaf2e6],
  office: [0xffffff, 0xe4ecf2, 0xdfe6ea, 0xeef4f8],
  tower: [0xffffff, 0xdde8f2, 0xe8eef4, 0xd6e2ee],
  hotel: [0xffffff, 0xf2e8d6, 0xeadfc8, 0xf8eeda],
  church: [0xffffff, 0xf0ece0, 0xe8e2d2, 0xf6f2e8],
  stadium: [0xffffff, 0xeef0f2, 0xe6e9ec, 0xf4f6f8],
  park: [0xffffff, 0xeaf4e6, 0xdff0da, 0xf2faee],
  statue: [0xffffff, 0xeceef0, 0xe4e8ea, 0xf2f4f6],
};

function tintFor(bucket: Bucket, randomBits: number): THREE.Color {
  const opts = TINTS[bucket];
  return new THREE.Color(opts[randomBits & 0x3] ?? 0xffffff);
}

/** One house to draw: where it stands and what colour it is. */
interface Placement {
  matrix: THREE.Matrix4;
  colour: THREE.Color;
}

/**
 * G6b per-window emissive band: a small procedural grid texture (bright window
 * cells on dark mullions) used as the house `emissiveMap`, so the night glow
 * reads as lit windows rather than a uniformly glowing block.
 */
function windowEmissiveMap(): THREE.DataTexture {
  const N = 8;
  const data = new Uint8Array(N * N * 4);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const lit = x % 4 < 3 && y % 4 < 3; // 3×3 window blocks, 1px dark border
      const i = (y * N + x) * 4;
      data[i] = lit ? 255 : 20;
      data[i + 1] = lit ? 224 : 18;
      data[i + 2] = lit ? 150 : 16;
      data[i + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 3); // grid of windows across each face / floors up
  tex.needsUpdate = true;
  return tex;
}

export class HouseRenderer {
  readonly group = new THREE.Group();
  private mat = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.75, flatShading: true, emissive: new THREE.Color(0xffcc66), emissiveIntensity: 0, emissiveMap: windowEmissiveMap() });
  private pools: Record<Bucket, InstancePool>;
  private dummy = new THREE.Object3D();

  /** G2/G6b: warm window glow at night (0 = day, 1 = full night). The emissiveMap
   *  bands it into lit windows rather than a glowing block. */
  setNight(factor: number): void {
    this.mat.emissiveIntensity = factor * 0.5;
  }

  constructor(private map: GameMap) {
    const tpl = templates();
    const mk = (b: Bucket, initial: number): InstancePool => new InstancePool(tpl[b], this.mat, this.group, initial);
    this.pools = {
      cottage: mk('cottage', 1024),
      houses: mk('houses', 1024),
      flats: mk('flats', 512),
      shops: mk('shops', 512),
      office: mk('office', 512),
      tower: mk('tower', 512),
      hotel: mk('hotel', 128),
      church: mk('church', 128),
      stadium: mk('stadium', 128),
      park: mk('park', 256),
      statue: mk('statue', 256),
    };
    this.rebuild();
  }

  rebuild(): void {
    const map = this.map;
    const placed: Record<Bucket, Placement[]> = {
      church: [], park: [], statue: [], cottage: [], houses: [], flats: [],
      shops: [], office: [], tower: [], stadium: [], hotel: [],
    };

    for (let t = 0; t < map.size; t++) {
      if (!isHouseTile(map, t)) continue;
      const id = getHouseType(map, t);
      const spec = HOUSE_FULL_BY_ID.get(id);

      // R4: a multi-tile house is drawn once, from its north tile. The other
      // tiles carry the continuation ids R3 writes (spec 102 §2.2) and have no
      // placeable flag — drawing them too would stack four stadiums on one
      // stadium, which is what a per-tile loop does without this check.
      if (spec && (spec.flags & BUILDING_HAS_1_TILE) === 0) continue;

      const pop = spec?.population ?? 0;
      const size = spec?.size ?? '1x1';
      const bucket = bucketOf(spec?.name, pop, size);
      // R3 writes the random-bits byte into m1; it was always zero before, so
      // every house of a type was identical in both height and colour.
      const rnd = map.m1[t] ?? 0;

      const h = map.tileSlope(t).minH * HEIGHT_STEP;
      const { w, d } = footprintScale(size);
      // A 2x2 house is anchored at its north tile but covers +x/+y, so its
      // centre is half a tile further along each axis it spans.
      this.dummy.position.set(
        map.tileX(t) + w / 2,
        h,
        map.tileY(t) + d / 2,
      );
      // Amenities keep their orientation (a park has no front); buildings take
      // one of four quarter turns, from the tile so it is stable across
      // rebuilds rather than reshuffling on every redraw.
      const fixed = bucket === 'park' || bucket === 'statue' || bucket === 'stadium';
      this.dummy.rotation.set(0, fixed ? 0 : ((t * 13) % 4) * (Math.PI / 2), 0);
      this.dummy.scale.set(w, heightOf(bucket, pop, rnd) / BASE_HEIGHT[bucket], d);
      this.dummy.updateMatrix();

      placed[bucket].push({ matrix: this.dummy.matrix.clone(), colour: tintFor(bucket, rnd) });
    }

    for (const b of Object.keys(placed) as Bucket[]) this.fill(this.pools[b], placed[b]);
  }

  private fill(pool: InstancePool, items: Placement[]): void {
    pool.ensure(items.length);
    for (let i = 0; i < items.length; i++) {
      const it = items[i]!;
      pool.setMatrixAt(i, it.matrix);
      pool.setColorAt(i, it.colour);
    }
    pool.count = items.length;
    pool.flush();
  }
}
