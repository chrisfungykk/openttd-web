/**
 * NewGRF sprite-group resolution — P14j. Links the parsed Action 1/2/3 records
 * (newgrf_groups.ts) and the VarAction2 VM (newgrf_var2.ts) into a resolver that,
 * given an entity id + cargo type + a variable provider, walks the sprite-group
 * tree to the final real sprite group and picks a sprite set.
 *
 * This is the deterministic backbone of "graphics come from the GRF": the render
 * layer calls the resolver to decide which decoded sprite set (P14d/P14g) to
 * billboard on a vehicle/house. Placing the billboard + supplying real per-feature
 * variables from live entities is the render-tier follow-up.
 *
 * Upstream: ref/openttd @ 15.3
 *   src/newgrf/newgrf_spritegroup.cpp:137-246 (SpriteGroup::Resolve chain)
 *   src/newgrf/newgrf_act3.cpp (feature→group mapping)
 */

import { resolveVar2, type Var2Context } from './newgrf_var2';
import type {
  FeatureMap,
  RealSpriteGroup,
  SpriteGroup,
  SpriteSet,
} from './newgrf_groups';

/** Upstream caps chain recursion (newgrf_spritegroup.cpp uses a small depth). */
const MAX_RESOLVE_DEPTH = 32;

/** A resolved sprite reference: the Action 1 set + the entry within it. */
export interface SpriteRef {
  /** Action 1 sprite-set id (SpriteSet.firstSet + offset). */
  setId: number;
  /** Entry index within the set (0..numEnts-1). */
  entry: number;
}

export interface GroupRegistry {
  /** All Action 2 groups by their group id. */
  groups: Map<number, SpriteGroup>;
  /** Action 1 sprite sets by set id (firstSet-based). */
  sets: Map<number, SpriteSet>;
}

/** Build a registry from parsed Action 1 sets + Action 2 groups. */
export function buildRegistry(groups: SpriteGroup[], sets: SpriteSet[]): GroupRegistry {
  const reg: GroupRegistry = { groups: new Map(), sets: new Map() };
  for (const g of groups) reg.groups.set(g.groupId, g);
  for (const s of sets) {
    for (let i = 0; i < s.numSets; i++) reg.sets.set(s.firstSet + i, s);
  }
  return reg;
}

export interface ResolveContext extends Var2Context {
  /**
   * Deterministic random value for randomized groups (upstream vehicle random
   * bits). The caller supplies it so resolution stays replay-stable. Default 0.
   */
  randomValue?: number;
}

/**
 * Resolve a group id down the sprite-group tree to a concrete real sprite group.
 * Returns null for an unknown id, a calculated-callback result (not a sprite group),
 * or if the chain exceeds the depth cap.
 */
export function resolveSpriteGroup(
  groupId: number,
  reg: GroupRegistry,
  ctx: ResolveContext,
  depth = 0,
): RealSpriteGroup | null {
  if (depth > MAX_RESOLVE_DEPTH) return null;
  const g = reg.groups.get(groupId);
  if (!g) return null;

  if (g.kind === 'real') return g;

  if (g.kind === 'deterministic') {
    const res = resolveVar2(g.var2, ctx);
    // A calculated result is a callback value, not a sprite group.
    if (res.calculated || res.group === null || res.group.calculated) return null;
    return resolveSpriteGroup(res.group.groupId, reg, ctx, depth + 1);
  }

  // Randomized: pick a sub-group by the caller's random value (deterministic).
  // Upstream masks the vehicle random bits by lowestRandBit; count is a power of 2.
  if (g.groups.length === 0) return null;
  const rand = (ctx.randomValue ?? 0) >>> 0;
  const idx = (rand >>> g.lowestRandBit) % g.groups.length;
  return resolveSpriteGroup(g.groups[idx]!, reg, ctx, depth + 1);
}

/**
 * Resolve the sprite group for an entity id + cargo type via an Action 3 feature
 * map. The id must be one the map applies to. The cargo-specific group is used if
 * mapped, else the map's default group. Cargo-class translation is deferred, so
 * `cargoType` is matched exactly against the map's cargo ids.
 */
export function resolveFeatureSprite(
  map: FeatureMap,
  id: number,
  cargoType: number,
  reg: GroupRegistry,
  ctx: ResolveContext,
): RealSpriteGroup | null {
  if (!map.ids.includes(id)) return null;
  const mapped = map.cargoMap.find((c) => c.ctype === cargoType);
  const groupId = mapped ? mapped.groupId : map.defaultGroup;
  return resolveSpriteGroup(groupId, reg, ctx);
}

/**
 * Pick the sprite reference from a resolved real group. `loading` selects the
 * loading-state set list (vehicles in a depot/loading) over the loaded list.
 * `index` selects among multiple sets (clamped); returns null if the group has
 * no sets for the requested state.
 */
export function pickSpriteSet(
  group: RealSpriteGroup,
  loading = false,
  index = 0,
): SpriteRef | null {
  const list = loading ? group.loading : group.loaded;
  if (list.length === 0) return null;
  const setId = list[Math.min(Math.max(index, 0), list.length - 1)]!;
  return { setId, entry: 0 };
}
