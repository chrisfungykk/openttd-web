/**
 * Retro sprite-billboard mode (G-P4) — the toggle that swaps the 3D low-poly
 * models for the classic OpenTTD look using real (freely-licensed) OpenGFX
 * sprites. Trees and town buildings become nearest-filtered, DOS-palette sprite
 * billboards anchored to their tiles; the 3D tree/house layers hide while it's
 * on. This wires the previously-dead `sprite.ts` / `sprite_billboard.ts`
 * pipeline to live assets (`grf_assets.ts`).
 *
 * Sprites batch by shared material per sprite id; a per-mode tile cap keeps the
 * THREE.Sprite count bounded (atlas/instanced billboards are a future upgrade).
 */

import * as THREE from 'three/webgpu';
import { GameMap, TileType } from '../sim/map';
import { isHouseTile, getHouseType } from '../sim/town';
import { getTreeCount, getTreeType } from '../sim/trees';
import { HEIGHT_STEP } from './terrain';
import { spriteTexture } from './sprite_billboard';
import type { GrfAssets } from './grf_assets';

// Grown temperate tree sprites (rightmost of each 7-stage growth group) +
// town-building sprites, identified from the OpenGFX base set (tools/contact.ts).
const TREE_SPRITES = [1582, 1589, 1596, 1603, 1610, 1617, 1631, 1638];
const HOUSE_SPRITES = [1421, 1428, 1435, 1442, 1450, 1461, 1468, 1475];
const MAX_SPRITES = 6000; // bound the THREE.Sprite count on big maps

export class RetroRenderer {
  readonly group = new THREE.Group();
  private materials = new Map<number, THREE.SpriteMaterial | null>();
  private built = false;

  constructor(private map: GameMap, private assets: GrfAssets) {
    this.group.visible = false;
  }

  /** A shared nearest-filtered sprite material per global sprite id (cached). */
  private materialFor(id: number): THREE.SpriteMaterial | null {
    if (this.materials.has(id)) return this.materials.get(id)!;
    const spr = this.assets.getSprite(id);
    let mat: THREE.SpriteMaterial | null = null;
    if (spr) {
      const tex = spriteTexture(spr, this.assets.isIndexed(id));
      mat = new THREE.SpriteMaterial({ map: tex, transparent: true });
      // Stash the source dimensions for scaling.
      (mat as unknown as { _w: number; _h: number })._w = spr.width;
      (mat as unknown as { _w: number; _h: number })._h = spr.height;
    }
    this.materials.set(id, mat);
    return mat;
  }

  private addSprite(id: number, x: number, y: number, z: number): boolean {
    const mat = this.materialFor(id);
    if (!mat) return false;
    const w = (mat as unknown as { _w: number })._w;
    const h = (mat as unknown as { _h: number })._h;
    const s = new THREE.Sprite(mat);
    const PX_PER_TILE = 26; // OpenGFX normal-zoom ≈ this many px per world tile
    const sw = w / PX_PER_TILE;
    const sh = h / PX_PER_TILE;
    s.scale.set(sw, sh, 1);
    s.position.set(x, y + sh / 2, z);
    this.group.add(s);
    return true;
  }

  /** Build the sprite billboards once (lazy — first time the mode is enabled). */
  private build(): void {
    if (this.built) return;
    this.built = true;
    const map = this.map;
    let count = 0;
    // Trees are far more numerous than houses; stride them to stay under the cap.
    let treeTiles = 0;
    for (let t = 0; t < map.size; t++) if (map.getTileType(t) === TileType.Trees) treeTiles++;
    const treeStride = Math.max(1, Math.ceil(treeTiles / (MAX_SPRITES - 1000)));
    let treeSeen = 0;
    for (let t = 0; t < map.size && count < MAX_SPRITES; t++) {
      const type = map.getTileType(t);
      const x = map.tileX(t) + 0.5;
      const z = map.tileY(t) + 0.5;
      const h = map.tileSlope(t).minH * HEIGHT_STEP;
      if (type === TileType.Trees) {
        if (getTreeCount(map, t) === 0) continue;
        if (treeSeen++ % treeStride !== 0) continue;
        // G5: sprite keyed to the tile's actual tree species (not tile position),
        // so a given species always renders its own sprite.
        const spr = TREE_SPRITES[getTreeType(map, t) % TREE_SPRITES.length]!;
        if (this.addSprite(spr, x, h, z)) count++;
      } else if (isHouseTile(map, t)) {
        // G5: sprite keyed to the house spec id.
        const spr = HOUSE_SPRITES[getHouseType(map, t) % HOUSE_SPRITES.length]!;
        if (this.addSprite(spr, x, h, z)) count++;
      }
    }
  }

  get spriteCount(): number { return this.group.children.length; }

  setEnabled(on: boolean): void {
    if (on) this.build();
    this.group.visible = on;
  }
}
