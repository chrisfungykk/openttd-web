/**
 * Generic objects (S6, spec 60 §1) — pure.
 *
 * `_original_objects` (table/object_land.h:121-127) and `CmdBuildObject`'s
 * validation (object_cmd.cpp:210-296). Owned land and the company HQ already
 * exist here under other names (B6's `LandManager`, W4's `hqTile`); this adds
 * the transmitter and lighthouse as placeable objects and models the whole
 * table so the ids line up with upstream.
 */

import { GameMap, TileType, Slope } from './map';
import { LandscapeType } from './tgp';

/** `OBJECT_*` (object_type.h:18-22). */
export enum ObjectType {
  Transmitter = 0,
  Lighthouse = 1,
  Statue = 2,
  OwnedLand = 3,
  Hq = 4,
}
export const OBJECT_END = 5;

/** `ObjectFlag` (object_type.h) — the bits we act on. */
export enum ObjectFlag {
  CannotRemove = 1 << 0,
  OnlyInScenedit = 1 << 1,
  OnlyInGame = 1 << 2,
  Autoremove = 1 << 3,
  ClearIncome = 1 << 4,
  HasNoFoundation = 1 << 5,
  ScaleByWater = 1 << 6,
  BuiltOnWater = 1 << 7,
  NotOnLand = 1 << 8,
}

export interface ObjectSpec {
  id: ObjectType;
  name: string;
  /** Packed size: high nibble / low nibble, selected by the view (`:226`). */
  size: number;
  buildCostMultiplier: number;
  clearCostMultiplier: number;
  height: number;
  /** Landscapes this object may appear in. */
  climates: readonly LandscapeType[];
  /** Worldgen placement amount. */
  genAmount: number;
  flags: number;
  views: number;
}

const T: LandscapeType = 'temperate';
const A: LandscapeType = 'arctic';
const S: LandscapeType = 'tropic';
const Y: LandscapeType = 'toyland';

/** `_original_objects` (object_land.h:121-127), in id order. */
export const OBJECT_SPECS: readonly ObjectSpec[] = [
  {
    id: ObjectType.Transmitter, name: 'Transmitter', size: 0x11,
    buildCostMultiplier: 0, clearCostMultiplier: 0, height: 10,
    climates: [T, A, S], genAmount: 15, views: 1,
    flags: ObjectFlag.CannotRemove | ObjectFlag.OnlyInScenedit,
  },
  {
    id: ObjectType.Lighthouse, name: 'Lighthouse', size: 0x11,
    buildCostMultiplier: 0, clearCostMultiplier: 0, height: 8,
    climates: [T, A], genAmount: 8, views: 1,
    flags: ObjectFlag.CannotRemove | ObjectFlag.OnlyInScenedit | ObjectFlag.ScaleByWater,
  },
  {
    id: ObjectType.Statue, name: 'Statue', size: 0x11,
    buildCostMultiplier: 0, clearCostMultiplier: 0, height: 5,
    climates: [T, S, A, Y], genAmount: 0, views: 1,
    // Both flags: upstream disallows building it anywhere, since the town
    // authority places statues itself ("Happens in special case!").
    flags: ObjectFlag.CannotRemove | ObjectFlag.OnlyInGame | ObjectFlag.OnlyInScenedit,
  },
  {
    id: ObjectType.OwnedLand, name: 'Owned land', size: 0x11,
    buildCostMultiplier: 10, clearCostMultiplier: 10, height: 0,
    climates: [T, S, A, Y], genAmount: 0, views: 1,
    flags: ObjectFlag.Autoremove | ObjectFlag.OnlyInGame | ObjectFlag.ClearIncome
      | ObjectFlag.HasNoFoundation,
  },
  {
    id: ObjectType.Hq, name: 'Company headquarters', size: 0x22,
    buildCostMultiplier: 0, clearCostMultiplier: 0, height: 7,
    climates: [T, S, A, Y], genAmount: 0, views: 1,
    flags: ObjectFlag.CannotRemove | ObjectFlag.OnlyInGame,
  },
];

export function objectSpec(type: number): ObjectSpec | null {
  return OBJECT_SPECS[type] ?? null;
}

/**
 * The footprint of `type` in view `view` (object_cmd.cpp:226-227). Which nibble
 * of `size` is X depends on bit 0 of the view, so a rotated object swaps its
 * dimensions rather than needing a second spec.
 */
export function objectSize(spec: ObjectSpec, view = 0): { x: number; y: number } {
  const swapped = (view & 1) !== 0;
  return {
    x: (spec.size >> (swapped ? 4 : 0)) & 0xf,
    y: (spec.size >> (swapped ? 0 : 4)) & 0xf,
  };
}

/** `PR_BUILD_OBJECT` base (pricebase.h:61). */
export const PR_BUILD_OBJECT_BASE = 40;

/** Build cost: the base price times the spec's multiplier (0 ⇒ free). */
export function objectBuildCost(spec: ObjectSpec, basePrice: number): number {
  return basePrice * spec.buildCostMultiplier;
}

export type ObjectError =
  | 'bad-type' | 'wrong-game-mode' | 'bad-view' | 'no-town'
  | 'off-map' | 'on-water' | 'must-be-on-water' | 'bad-slope' | 'occupied';

export interface ObjectPlacement {
  ok: boolean;
  /** The tiles the object occupies, in row-major order. */
  tiles: number[];
  cost: number;
  error?: ObjectError;
}

/** What `canBuildObject` needs to know about the world. */
export interface ObjectContext {
  map: GameMap;
  /** True in the scenario editor or during worldgen. */
  editor: boolean;
  /** Number of towns — an object needs at least one (`:224`). */
  townCount: number;
  basePrice: number;
  /** Tiles already occupied by something that must be cleared first. */
  isClear?: (tile: number) => boolean;
}

/**
 * `CmdBuildObject`'s validation (object_cmd.cpp:214-296).
 *
 * The slope rule is the one worth stating: the anchor tile's slope sets the
 * allowed height, and a non-flat anchor raises it by one (`:277-278`), so an
 * object may sit on a slope but every tile of it must reach the same level.
 */
export function canBuildObject(
  ctx: ObjectContext, tile: number, type: number, view = 0,
): ObjectPlacement {
  const fail = (error: ObjectError): ObjectPlacement => ({ ok: false, tiles: [], cost: 0, error });

  const spec = objectSpec(type);
  if (!spec) return fail('bad-type');
  if ((spec.flags & ObjectFlag.OnlyInScenedit) !== 0 && !ctx.editor) return fail('wrong-game-mode');
  if ((spec.flags & ObjectFlag.OnlyInGame) !== 0 && ctx.editor
      && (spec.flags & ObjectFlag.OnlyInScenedit) === 0) {
    return fail('wrong-game-mode');
  }
  if (view >= spec.views) return fail('bad-view');
  if (ctx.townCount === 0) return fail('no-town');

  const { map } = ctx;
  const { x: sx, y: sy } = objectSize(spec, view);
  const x0 = map.tileX(tile);
  const y0 = map.tileY(tile);
  if (x0 + sx > map.sizeX || y0 + sy > map.sizeY) return fail('off-map');


  const tiles: number[] = [];
  for (let dy = 0; dy < sy; dy++) {
    for (let dx = 0; dx < sx; dx++) tiles.push(map.tileXY(x0 + dx, y0 + dy));
  }

  const allowWater = (spec.flags & (ObjectFlag.BuiltOnWater | ObjectFlag.NotOnLand)) !== 0;
  const allowGround = (spec.flags & ObjectFlag.NotOnLand) === 0;
  // Owned land is the exception: it may sit on any slope (`:233-235`).
  const anySlope = spec.id === ObjectType.OwnedLand;

  // The anchor's slope sets the level every tile must reach; a non-flat anchor
  // raises it by one, which is how an object sits on a slope (`:277-278`).
  const anchor = map.tileSlope(tile);
  const allowedZ = anchor.minH + (anchor.slope === Slope.Flat ? 0 : 1);

  for (const t of tiles) {
    const water = map.getTileType(t) === TileType.Water;
    if (water && !allowWater) return fail('on-water');
    if (!water && !allowGround) return fail('must-be-on-water');
    if (ctx.isClear && !ctx.isClear(t)) return fail('occupied');
    if (anySlope) continue;
    const s = map.tileSlope(t);
    if (s.slope !== Slope.Flat) return fail('bad-slope');
    if (s.minH !== allowedZ) return fail('bad-slope');
  }

  return { ok: true, tiles, cost: objectBuildCost(spec, ctx.basePrice) };
}

/** One placed object. */
export interface PlacedObject {
  id: number;
  type: ObjectType;
  /** The north tile — the anchor the footprint is measured from. */
  tile: number;
  view: number;
  owner: number;
}

/** The object pool. Empty until something is placed, so the hash is untouched. */
export class ObjectManager {
  readonly objects = new Map<number, PlacedObject>();
  /** tile → object id, for every tile of every footprint. */
  readonly byTile = new Map<number, number>();
  private nextId = 1;

  place(map: GameMap, type: ObjectType, tile: number, view = 0, owner = 1): PlacedObject | null {
    const spec = objectSpec(type);
    if (!spec) return null;
    const id = this.nextId++;
    const obj: PlacedObject = { id, type, tile, view, owner };
    this.objects.set(id, obj);
    for (const t of footprint(map, spec, tile, view)) this.byTile.set(t, id);
    return obj;
  }

  at(tile: number): PlacedObject | null {
    const id = this.byTile.get(tile);
    return id === undefined ? null : this.objects.get(id) ?? null;
  }

  /** Remove an object and free every tile of its footprint. */
  remove(map: GameMap, id: number): boolean {
    const obj = this.objects.get(id);
    if (!obj) return false;
    const spec = objectSpec(obj.type);
    if (spec) for (const t of footprint(map, spec, obj.tile, obj.view)) this.byTile.delete(t);
    return this.objects.delete(id);
  }

  /** Ascending id — `Object::Iterate()`, and the deterministic order. */
  all(): PlacedObject[] {
    return [...this.objects.keys()].sort((a, b) => a - b).map((id) => this.objects.get(id)!);
  }

  serialize(): { objects: PlacedObject[]; nextId: number } {
    return { objects: this.all(), nextId: this.nextId };
  }
  restore(data: { objects: PlacedObject[]; nextId: number }, map: GameMap): void {
    this.objects.clear();
    this.byTile.clear();
    for (const o of data.objects) {
      this.objects.set(o.id, { ...o });
      const spec = objectSpec(o.type);
      if (spec) for (const t of footprint(map, spec, o.tile, o.view)) this.byTile.set(t, o.id);
    }
    this.nextId = data.nextId;
  }
}

/** Every tile an object of this spec covers from `tile`. */
export function footprint(
  map: GameMap, spec: ObjectSpec, tile: number, view = 0,
): number[] {
  const { x: sx, y: sy } = objectSize(spec, view);
  const x0 = map.tileX(tile);
  const y0 = map.tileY(tile);
  const out: number[] = [];
  for (let dy = 0; dy < sy; dy++) {
    for (let dx = 0; dx < sx; dx++) {
      if (x0 + dx >= map.sizeX || y0 + dy >= map.sizeY) continue;
      out.push(map.tileXY(x0 + dx, y0 + dy));
    }
  }
  return out;
}
