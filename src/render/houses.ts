/**
 * House rendering (G-P3) — five archetype silhouettes bucketed from the house
 * spec (church, monument/park, cottage, townhouse, tower block) instead of the
 * old two flat boxes. Industries moved to render/industries.ts. Each archetype
 * is a merged, vertex-coloured geometry drawn by one growable InstancePool.
 */

import * as THREE from 'three/webgpu';
import { GameMap } from '../sim/map';
import { isHouseTile, getHouseType } from '../sim/town';
import { HOUSE_BY_ID } from '../sim/data/houses';
import { HEIGHT_STEP } from './terrain';
import { InstancePool } from './instances';
import { box, cone, roof, merge } from './models';

type Bucket = 'church' | 'monument' | 'cottage' | 'townhouse' | 'tower';

/** Map a house spec to a silhouette bucket (name keyword + population). */
function bucketOf(name: string | undefined, pop: number): Bucket {
  if (name && /CHURCH/.test(name)) return 'church';
  if (pop === 0) return 'monument'; // parks, fountains, statues
  if (pop < 50) return 'cottage';
  if (pop < 130) return 'townhouse';
  return 'tower';
}

function templates(): Record<Bucket, THREE.BufferGeometry> {
  return {
    cottage: merge([box(0.5, 0.3, 0.5, 0xc8a87c), roof(0.6, 0.26, 0.6, 0x8a4b32, 0, 0.3, 0)]),
    townhouse: merge([box(0.55, 0.6, 0.5, 0xb89068), roof(0.62, 0.28, 0.56, 0x6e4028, 0, 0.6, 0)]),
    tower: merge([box(0.5, 1.05, 0.5, 0x93a3b3), box(0.54, 0.08, 0.54, 0x6f8090, 0, 1.05, 0)]),
    church: merge([box(0.42, 0.45, 0.6, 0xcdc4b0), roof(0.5, 0.22, 0.66, 0x5a5048, 0, 0.45, 0), cone(0.1, 0.55, 0x4a4038, 0, 0.45, -0.28, 6)]),
    monument: merge([box(0.7, 0.05, 0.7, 0x3f6d3a), cone(0.09, 0.32, 0xb0b4ba, 0, 0.05, 0, 6)]),
  };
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
      townhouse: mk('townhouse', 1024),
      tower: mk('tower', 512),
      church: mk('church', 128),
      monument: mk('monument', 128),
    };
    this.rebuild();
  }

  rebuild(): void {
    const map = this.map;
    const mats: Record<Bucket, THREE.Matrix4[]> = { church: [], monument: [], cottage: [], townhouse: [], tower: [] };
    for (let t = 0; t < map.size; t++) {
      if (!isHouseTile(map, t)) continue;
      const spec = HOUSE_BY_ID.get(getHouseType(map, t));
      const bucket = bucketOf(spec?.name, spec?.population ?? 0);
      const h = map.tileSlope(t).minH * HEIGHT_STEP;
      this.dummy.position.set(map.tileX(t) + 0.5, h, map.tileY(t) + 0.5);
      this.dummy.rotation.set(0, ((t * 13) % 4) * (Math.PI / 2), 0);
      this.dummy.scale.setScalar(1);
      this.dummy.updateMatrix();
      mats[bucket].push(this.dummy.matrix.clone());
    }
    for (const b of Object.keys(mats) as Bucket[]) this.fill(this.pools[b], mats[b]);
  }

  private fill(pool: InstancePool, mats: THREE.Matrix4[]): void {
    pool.ensure(mats.length);
    for (let i = 0; i < mats.length; i++) pool.setMatrixAt(i, mats[i]!);
    pool.count = mats.length;
    pool.flush();
  }
}
