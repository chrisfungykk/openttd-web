/**
 * Instanced tree rendering — low-poly stylized silhouettes, one instanced
 * mesh pair (trunk + canopy) per species family so the four climates read
 * distinctly at a glance.
 *
 * Growth stage scales the tree; count places up to 4 per tile with
 * deterministic in-tile offsets. Species families follow the upstream tree-type
 * ranges (tree_map.h:26-44) already ported in `sim/trees.ts`.
 */

import * as THREE from 'three/webgpu';
import { GameMap, TileType } from '../sim/map';
import {
  getTreeCount,
  getTreeGrowth,
  getTreeType,
  TreeGrowth,
  TREE_SUB_ARCTIC,
  TREE_RAINFOREST,
  TREE_CACTUS,
  TREE_SUB_TROPICAL,
  TREE_TOYLAND,
} from '../sim/trees';
import { isRoadTile, getRoadTileType, RoadTileType } from '../sim/road';
import { HEIGHT_STEP } from './terrain';
import { InstancePool } from './instances';

/** Deterministic in-tile offsets for up to 4 trees (quarter positions). */
const TREE_OFFSETS: ReadonlyArray<readonly [number, number]> = [
  [0.3, 0.3],
  [0.7, 0.6],
  [0.4, 0.75],
  [0.72, 0.28],
];

/** The silhouette families, keyed by upstream tree-type range. */
export enum TreeSpecies {
  Temperate = 0,
  Arctic = 1,
  Rainforest = 2,
  Cactus = 3,
  SubTropical = 4,
  Toyland = 5,
}

/**
 * R4: the silhouette family a *map* uses, for decorations that have no tile to
 * read a tree type from (street trees). Tropic gets palms rather than cactus —
 * a cactus-lined avenue is not what a desert town looks like, and the rainforest
 * half of a tropic map is where the towns are anyway.
 */
export function treeSpeciesForLandscape(landscape: string): TreeSpecies {
  switch (landscape) {
    case 'arctic': return TreeSpecies.Arctic;
    case 'tropic': return TreeSpecies.SubTropical;
    case 'toyland': return TreeSpecies.Toyland;
    default: return TreeSpecies.Temperate;
  }
}

/** Map an upstream tree type to its silhouette family (tree_map.h:26-44). */
export function treeSpecies(type: number): TreeSpecies {
  if (type >= TREE_TOYLAND) return TreeSpecies.Toyland;
  if (type >= TREE_SUB_TROPICAL) return TreeSpecies.SubTropical;
  if (type >= TREE_CACTUS) return TreeSpecies.Cactus;
  if (type >= TREE_RAINFOREST) return TreeSpecies.Rainforest;
  if (type >= TREE_SUB_ARCTIC) return TreeSpecies.Arctic;
  return TreeSpecies.Temperate;
}

function growthScale(g: TreeGrowth): number {
  switch (g) {
    case TreeGrowth.Growing1: return 0.35;
    case TreeGrowth.Growing2: return 0.55;
    case TreeGrowth.Growing3: return 0.8;
    case TreeGrowth.Grown: return 1.0;
    case TreeGrowth.Dying1: return 0.95;
    case TreeGrowth.Dying2: return 0.9;
    case TreeGrowth.Dead: return 0.7;
  }
}

interface SpeciesLook {
  /** Canopy geometry, already translated so y=0 sits at the ground. */
  canopy(): THREE.BufferGeometry;
  canopyColor: number;
  trunkColor: number;
  /** Trunk height; 0 suppresses the trunk entirely (cactus). */
  trunkHeight: number;
}

const LOOKS: Record<TreeSpecies, SpeciesLook> = {
  // Broadleaf: rounded crown on a short trunk.
  [TreeSpecies.Temperate]: {
    canopy: () => {
      const g = new THREE.SphereGeometry(0.2, 7, 5);
      g.scale(1, 0.85, 1);
      g.translate(0, 0.42, 0);
      return g;
    },
    canopyColor: 0x2f5d24,
    trunkColor: 0x5d4034,
    trunkHeight: 0.25,
  },
  // Conifer: tall narrow spire, blue-green.
  [TreeSpecies.Arctic]: {
    canopy: () => {
      const g = new THREE.ConeGeometry(0.15, 0.62, 6);
      g.translate(0, 0.48, 0);
      return g;
    },
    canopyColor: 0x1f4433,
    trunkColor: 0x4a3428,
    trunkHeight: 0.22,
  },
  // Jungle: broad flat-topped canopy, tall trunk, saturated green.
  [TreeSpecies.Rainforest]: {
    canopy: () => {
      const g = new THREE.ConeGeometry(0.28, 0.3, 7);
      g.translate(0, 0.62, 0);
      return g;
    },
    canopyColor: 0x1d5c1a,
    trunkColor: 0x6b5138,
    trunkHeight: 0.5,
  },
  // Cactus: a bare column, no trunk/canopy split.
  [TreeSpecies.Cactus]: {
    canopy: () => {
      const g = new THREE.CylinderGeometry(0.07, 0.09, 0.45, 6);
      g.translate(0, 0.22, 0);
      return g;
    },
    canopyColor: 0x3f6b34,
    trunkColor: 0x3f6b34,
    trunkHeight: 0,
  },
  // Palm: small crown on a bare tall trunk.
  [TreeSpecies.SubTropical]: {
    canopy: () => {
      const g = new THREE.ConeGeometry(0.22, 0.16, 6);
      g.rotateX(Math.PI); // fronds splay downward
      g.translate(0, 0.56, 0);
      return g;
    },
    canopyColor: 0x4a7a23,
    trunkColor: 0x8a7350,
    trunkHeight: 0.5,
  },
  // Toyland: candy-bright lollipop.
  [TreeSpecies.Toyland]: {
    canopy: () => {
      const g = new THREE.SphereGeometry(0.21, 8, 6);
      g.translate(0, 0.5, 0);
      return g;
    },
    canopyColor: 0xd94f9a,
    trunkColor: 0x7ac6e0,
    trunkHeight: 0.32,
  },
};

const ALL_SPECIES: TreeSpecies[] = [
  TreeSpecies.Temperate,
  TreeSpecies.Arctic,
  TreeSpecies.Rainforest,
  TreeSpecies.Cactus,
  TreeSpecies.SubTropical,
  TreeSpecies.Toyland,
];

interface SpeciesPools {
  trunks: InstancePool | null;
  canopies: InstancePool;
  canopyMat: THREE.MeshStandardNodeMaterial;
}

/** One decorative street tree: where it stands, and which tile it belongs to. */
export interface StreetTree {
  tile: number;
  x: number;
  z: number;
  h: number;
}

/**
 * R4: street trees — a small tree on the verge between a town road and a house.
 *
 * Purely decorative: no tile carries one, the sim does not know they exist, and
 * nothing reads them back. That is deliberate — a tree the sim owned would be a
 * `TileType.Trees` tile, which would block the house the town is trying to build
 * there. These are computed from map state on each rebuild and drawn into the
 * existing tree pools.
 *
 * Placement rule, chosen to look planted rather than scattered: a `Normal` road
 * tile with a house on one side and road continuing on the axis across it gets
 * one tree, on the *house* side, offset to the verge. So trees line the streets
 * that have buildings on them and leave open country road bare — which is where
 * they read as a town rather than as scenery.
 *
 * Pure and export-ed so it is testable without three.js, following
 * `lampPostPlacements` (road.ts:26).
 */
export function streetTreePlacements(map: GameMap): StreetTree[] {
  const out: StreetTree[] = [];
  const DIRS: ReadonlyArray<readonly [number, number]> = [[0, -1], [1, 0], [0, 1], [-1, 0]];
  for (let t = 0; t < map.size; t++) {
    if (!isRoadTile(map, t) || getRoadTileType(map, t) !== RoadTileType.Normal) continue;
    const x = map.tileX(t);
    const y = map.tileY(t);
    // One tree per tile at most, and only every other tile along a street —
    // a tree on every verge is a hedge, not an avenue.
    if ((x + y) % 2 !== 0) continue;
    for (const [dx, dy] of DIRS) {
      const nx = x + dx;
      const ny = y + dy;
      if (!map.isValidXY(nx, ny)) continue;
      if (map.getTileType(map.tileXY(nx, ny)) !== TileType.House) continue;
      // Along the verge, not on the tile's corner: `lampPostPlacements`
      // (road.ts:26) puts its post at ±0.42 on the same axis, and a tree at the
      // same corner would grow through the lamp. Offsetting *across* the street
      // axis by a third of a tile puts the two side by side, which is where
      // they are on a real street.
      const alongX = dx !== 0 ? 0 : 0.32;
      const alongZ = dy !== 0 ? 0 : 0.32;
      out.push({
        tile: t,
        x: x + 0.5 + dx * 0.34 + alongX,
        z: y + 0.5 + dy * 0.34 + alongZ,
        h: map.tileSlope(t).minH * HEIGHT_STEP,
      });
      break;
    }
  }
  return out;
}

export class TreeRenderer {
  readonly group = new THREE.Group();
  private pools = new Map<TreeSpecies, SpeciesPools>();
  private dummy = new THREE.Object3D();

  constructor(private map: GameMap) {
    for (const species of ALL_SPECIES) {
      const look = LOOKS[species];
      const canopyMat = new THREE.MeshStandardNodeMaterial({
        color: look.canopyColor,
        roughness: 0.85,
      });
      // R1.3: pools start small and grow to the actual instance count.
      const canopies = new InstancePool(look.canopy(), canopyMat, this.group, 1024);
      let trunks: InstancePool | null = null;
      if (look.trunkHeight > 0) {
        const trunkGeo = new THREE.CylinderGeometry(0.03, 0.05, look.trunkHeight, 5);
        trunkGeo.translate(0, look.trunkHeight / 2, 0);
        trunks = new InstancePool(
          trunkGeo,
          new THREE.MeshStandardNodeMaterial({ color: look.trunkColor, roughness: 0.9 }),
          this.group,
          1024,
        );
      }
      this.pools.set(species, { trunks, canopies, canopyMat });
    }
    this.rebuild();
  }

  /** G-P5 seasonal foliage tint (autumn/winter), multiplies the canopy colours. */
  setSeasonTint(c: THREE.Color): void {
    for (const species of ALL_SPECIES) {
      const look = LOOKS[species];
      const pools = this.pools.get(species)!;
      // Cactus and toyland foliage don't turn with the seasons.
      if (species === TreeSpecies.Cactus || species === TreeSpecies.Toyland) {
        pools.canopyMat.color.setHex(look.canopyColor);
        continue;
      }
      pools.canopyMat.color.copy(c);
    }
  }

  /**
   * J4 (spec 91 §3): the LOD budget — at most this many trees per tile, and
   * whether trunks are worth instancing. A trunk is a 5-sided cylinder 0.05
   * units across, so it is sub-pixel well before the canopy above it is, and
   * dropping it halves the layer's instance count for no visible change.
   * Defaults are "draw everything", so a caller that never sets them behaves
   * exactly as before J4.
   */
  private maxPerTile = TREE_OFFSETS.length;
  private drawTrunks = true;

  /**
   * R4: which silhouette a street tree uses. Set by the app from the map's
   * landscape, so a tropic town gets palms rather than oaks. Temperate by
   * default — every existing caller constructs the renderer without one.
   */
  climateSpecies: TreeSpecies = TreeSpecies.Temperate;

  /** Returns true if the budget actually changed (so the caller can rebuild). */
  setLodBudget(maxPerTile: number, drawTrunks: boolean): boolean {
    const capped = Math.min(Math.max(maxPerTile, 0), TREE_OFFSETS.length);
    if (capped === this.maxPerTile && drawTrunks === this.drawTrunks) return false;
    this.maxPerTile = capped;
    this.drawTrunks = drawTrunks;
    return true;
  }

  /** Full instance rebuild from map state (linear scan; throttled by caller). */
  rebuild(): void {
    const map = this.map;
    const mats = new Map<TreeSpecies, THREE.Matrix4[]>();
    for (const species of ALL_SPECIES) mats.set(species, []);

    for (let t = 0; t < map.size; t++) {
      if (map.getTileType(t) !== TileType.Trees) continue;
      const x = map.tileX(t);
      const y = map.tileY(t);
      // The budget thins each tile rather than dropping whole tiles, so a
      // forest stays a forest at distance — it just stops being 4 meshes deep.
      const count = Math.min(getTreeCount(map, t), this.maxPerTile);
      const scale = growthScale(getTreeGrowth(map, t));
      const h = map.tileHeight(t) * HEIGHT_STEP;
      const bucket = mats.get(treeSpecies(getTreeType(map, t)))!;

      for (let i = 0; i < count; i++) {
        const [ox, oy] = TREE_OFFSETS[i]!;
        this.dummy.position.set(x + ox, h, y + oy);
        this.dummy.scale.setScalar(scale);
        this.dummy.rotation.y = ((t * 7 + i * 13) % 16) * (Math.PI / 8);
        this.dummy.updateMatrix();
        bucket.push(this.dummy.matrix.clone());
      }
    }

    for (const p of streetTreePlacements(map)) {
      // R4: one small tree on the verge of a house-facing road tile. Purely
      // decorative — no tile carries it and nothing in the sim knows — so it is
      // computed from map state each rebuild rather than stored, and drops out
      // entirely when the tree budget is tight.
      this.dummy.position.set(p.x, p.h, p.z);
      this.dummy.scale.setScalar(0.62);
      this.dummy.rotation.y = (p.tile % 16) * (Math.PI / 8);
      this.dummy.updateMatrix();
      mats.get(this.climateSpecies)!.push(this.dummy.matrix.clone());
    }

    for (const species of ALL_SPECIES) {
      const pools = this.pools.get(species)!;
      const list = mats.get(species)!;
      pools.canopies.ensure(list.length);
      pools.trunks?.ensure(list.length);
      for (let i = 0; i < list.length; i++) {
        pools.canopies.setMatrixAt(i, list[i]!);
        pools.trunks?.setMatrixAt(i, list[i]!);
      }
      pools.canopies.count = list.length;
      pools.canopies.flush();
      if (pools.trunks) {
        pools.trunks.count = this.drawTrunks ? list.length : 0;
        pools.trunks.flush();
      }
    }
  }
}
