/**
 * NewGRF vehicle sprites — D1, spec 65. Pure, deterministic, integer-only.
 *
 * P2 (spec 62) counted Action 1 sprite sets so the Action 5 override table
 * stayed aligned with the file; the sets themselves went nowhere. This module
 * turns them into addressable ranges of the GRF's own real sprites, resolves an
 * Action 3 map + Action 2 group tree down to one of those ranges, and picks the
 * sprite within it for a vehicle's direction.
 *
 * Upstream: ref/openttd @ 15.3
 *   src/newgrf/newgrf_internal.h:88-155  (AddSpriteSets / GetSprite / GetNumEnts)
 *   src/newgrf/newgrf_act2.cpp:296-336   (GetGroupFromGroupID / CreateGroupFromGroupID)
 *   src/newgrf_spritegroup.cpp:274-281   (RealSpriteGroup::Resolve)
 *   src/newgrf_engine.cpp:1012-1035      (VehicleResolverObject::ResolveReal)
 *   src/newgrf_engine.cpp:1105-1128      (GetCustomEngineSprite)
 *   src/train_cmd.cpp:494-512            (Train::GetImage — custom → default)
 */

import { parseAction1, parseAction2, parseAction3, type FeatureMap, type SpriteGroup } from './newgrf_groups';
import { resolveVar2, type VarRead } from './newgrf_var2';
import { cargoTranslationTable, translateCargo } from './newgrf_cargo';
import { CARGO_SPECS } from './data/cargo';
import type { ScanRecord } from './newgrf_act5';

/** `GrfSpecFeature` values we draw (newgrf.h). */
export enum GrfFeature { Trains = 0x00, RoadVehicles = 0x01, Ships = 0x02, Aircraft = 0x03 }

/**
 * One Action 1 sprite set: a contiguous run of the GRF's own real sprites
 * (`SpriteSet` in newgrf_internal.h:57, filled by `AddSpriteSets` :98-106).
 * `first` is an index among the GRF's real sprites in file order — the same
 * numbering `scanSpriteBlocks` produces and `GrfAssets.entryByIndex` consumes.
 */
export interface SpriteRange {
  first: number;
  count: number;
}

/**
 * Everything one GRF contributes to vehicle drawing. Upstream clears this state
 * per file (`newgrf_internal.h:84`), so it is never merged across the list.
 */
export interface GrfVehicleData {
  /** `(feature << 16) | setId` → range. Set-id spaces are per-feature. */
  sets: Map<number, SpriteRange>;
  /** Action 2 groups by group id (the whole file's, all features). */
  groups: Map<number, SpriteGroup>;
  /** Action 3 maps for vehicle features, in file order. */
  maps: FeatureMap[];
  /**
   * D6 (spec 70 §4): the cargo translation table this GRF's Action 3 cargo
   * ids are read through. D1 matched them raw, which meant a GRF's "cargo 5"
   * resolved to our fifth cargo by declaration order rather than to whatever
   * `GOOD` is here.
   */
  cargoTable: readonly string[];
}

const setKey = (feature: number, setId: number): number => (feature << 16) | (setId & 0xffff);

/** Is this feature one of the four vehicle features? */
export function isVehicleFeature(feature: number): boolean {
  return feature >= GrfFeature.Trains && feature <= GrfFeature.Aircraft;
}

/**
 * Walk a GRF's records the way `LoadNextSprite` does, recording Action 1 sets
 * against the running real-sprite counter plus every Action 2 group and Action 3
 * map.
 *
 * The counter is the same one spec 62 §4 tracks: Action 1 and Action 5 sprites
 * are positional, so a block we do not handle still advances it. Getting that
 * wrong shifts every set that follows.
 */
export function scanVehicleSprites(
  records: readonly ScanRecord[],
  opts: { cargoTable?: readonly string[]; grfVersion?: number } = {},
): GrfVehicleData {
  const data: GrfVehicleData = {
    sets: new Map(), groups: new Map(), maps: [],
    // D6 (spec 70 §3): the GRF's own table if it supplied one, else the
    // version-appropriate default — upstream's own fallback order.
    cargoTable: cargoTranslationTable(opts.cargoTable, opts.grfVersion ?? 8),
  };
  let realIndex = 0;

  for (const rec of records) {
    if (rec.isRealSprite) {
      realIndex++;
      continue;
    }
    if (rec.data.length === 0) continue;
    const action = rec.data[0]!;

    if (action === 0x01) {
      const set = parseAction1(rec.data);
      // AddSpriteSets (internal.h:98-106): set i starts at first_sprite +
      // i*numents. A later Action 1 for the same (feature, id) replaces the
      // earlier one — GRFs redefine set 0 once per engine.
      for (let i = 0; i < set.numSets; i++) {
        data.sets.set(setKey(set.feature, set.firstSet + i), {
          first: realIndex + i * set.numEnts,
          count: set.numEnts,
        });
      }
      continue;
    }

    if (action === 0x02) {
      try {
        const g = parseAction2(rec.data);
        data.groups.set(g.groupId, g);
      } catch {
        // A group we cannot parse contributes nothing rather than failing the
        // whole file — same tolerance as the Action 14 walk.
      }
      continue;
    }

    if (action === 0x03) {
      try {
        const m = parseAction3(rec.data);
        if (isVehicleFeature(m.feature)) data.maps.push(m);
      } catch { /* ignore a malformed map */ }
    }
  }

  return data;
}

/** The vehicle state a sprite group resolves against (spec 65 §3, §6). */
export interface VehicleSpriteState {
  feature: GrfFeature;
  /** GRF-local engine id (Action 3 lists local ids). */
  engineId: number;
  /** `Direction` 0-7. */
  direction: number;
  /** Cargo currently carried, for the loaded/loading set choice. */
  cargoCount: number;
  cargoCap: number;
  /**
   * Cargo carried, by our cargo id (`'coal'`). D6: Action 3's cargo ids are
   * GRF-local and are translated before matching (spec 70 §4). Undefined means
   * "unknown", which takes the map's default group — the same branch upstream
   * takes for a cargo the GRF did not map.
   */
  cargoType?: string;
  /** True only while the vehicle is in the loading state and its order allows it. */
  loading: boolean;
  /** Position within its consist and the consist's length, both in vehicles. */
  positionInConsist?: number;
  consistLength?: number;
  motionCounter?: number;
  buildYear?: number;
  lastServiceDate?: number;
  maxSpeed?: number;
  numOrders?: number;
  companyInfo?: number;
  engineFlags?: number;
  /** Deterministic random bits for randomized groups. */
  randomBits?: number;
  /** Lead engine's local id, for wagon-override selection (spec 65 §7). */
  leadEngineId?: number;
}

const UNAVAILABLE: VarRead = { value: 0, available: false };
const ok = (value: number): VarRead => ({ value: value >>> 0, available: true });

/**
 * Vehicle VarAction2 variables (newgrf_engine.cpp:415-470, spec 65 §6).
 *
 * A variable we have no state for reports **unavailable**, not 0: a group that
 * branches on it must take its error branch rather than the branch for "zero",
 * which would silently pick wrong art.
 */
export function vehicleVariable(
  v: VehicleSpriteState, variable: number, parameter: number,
  cargoTable: readonly string[] = [],
): VarRead {
  switch (variable) {
    case 0x0c: return v.numOrders === undefined ? UNAVAILABLE : ok(v.numOrders);
    // PositionHelper packs position | length << 8, both counted in vehicles.
    case 0x40:
    case 0x41: {
      if (v.positionInConsist === undefined || v.consistLength === undefined) return UNAVAILABLE;
      return ok((v.positionInConsist & 0xff) | ((v.consistLength & 0xff) << 8));
    }
    case 0x42: {
      // cargo_classes | common_cargo_type << 8 | subtype << 16 | user data << 24,
      // with the common cargo's *bit number* substituted in bits 8-15 (:462).
      // D6: the *bit number* is the translation table's slot for this cargo
      // (spec 70 §3), which is what a GRF expects to read back.
      const label = v.cargoType === undefined ? '' : CARGO_SPECS[v.cargoType]?.label ?? '';
      const slot = label === '' ? 0 : Math.max(0, cargoTable.indexOf(label));
      return ok(((slot & 0xff) << 8) >>> 0);
    }
    case 0x43: return v.companyInfo === undefined ? UNAVAILABLE : ok(v.companyInfo);
    case 0x46: return v.motionCounter === undefined ? UNAVAILABLE : ok(v.motionCounter);
    case 0x48: return v.engineFlags === undefined ? UNAVAILABLE : ok(v.engineFlags);
    case 0x49: return v.buildYear === undefined ? UNAVAILABLE : ok(v.buildYear);
    case 0x4b: return v.lastServiceDate === undefined ? UNAVAILABLE : ok(v.lastServiceDate);
    case 0x4c: return v.maxSpeed === undefined ? UNAVAILABLE : ok(v.maxSpeed);
    // We have no articulated parts, so both halves are genuinely zero (:448).
    case 0x4d: return ok(0);
    // Count of an engine id in the consist — we model one engine per chain slot,
    // so it is 1 when the parameter names this vehicle's engine.
    case 0x60: return ok(v.engineId === parameter ? 1 : 0);
    default: return UNAVAILABLE;
  }
}

/**
 * `VehicleResolverObject::ResolveReal` (engine.cpp:1012-1035): pick which of a
 * real group's sprite-set ids applies. The index is the cargo fill fraction
 * scaled to the number of sets, so 3 loaded sets give empty/half/full art.
 */
export function resolveRealSet(
  loaded: readonly number[], loading: readonly number[], v: VehicleSpriteState,
): number | null {
  const inMotion = !v.loading;
  const list = inMotion ? loaded : loading;
  const total = list.length;
  if (total === 0) return null;
  let set = Math.floor((v.cargoCount * total) / Math.max(1, v.cargoCap));
  set = Math.min(set, total - 1);
  return list[set] ?? null;
}

/** Upstream caps the resolve chain; the same depth as the P14j resolver. */
const MAX_DEPTH = 32;

/**
 * Walk a group id down the sprite-group tree to a sprite set id.
 *
 * The kind of the group decides what its u16 payloads mean (spec 65 §2): a real
 * group's `loaded`/`loading` entries are **Action 1 set ids**, while a
 * deterministic group's ranges hold **Action 2 group ids**. Bit 15 set is a
 * callback result in both cases and is not a sprite.
 */
function resolveGroupToSet(
  groupId: number, data: GrfVehicleData, v: VehicleSpriteState, depth: number,
): number | null {
  if (depth > MAX_DEPTH) return null;
  if ((groupId & 0x8000) !== 0) return null; // callback result, not a sprite
  const g = data.groups.get(groupId);
  if (!g) return null;

  if (g.kind === 'real') return resolveRealSet(g.loaded, g.loading, v);

  if (g.kind === 'deterministic') {
    const res = resolveVar2(g.var2, {
      getVariable: (variable, param) => vehicleVariable(v, variable, param, data.cargoTable),
    });
    if (res.calculated || res.group === null || res.group.calculated) return null;
    return resolveGroupToSet(res.group.groupId, data, v, depth + 1);
  }

  // Randomized: the caller's random bits pick a sub-group, so replay is stable.
  if (g.groups.length === 0) return null;
  const rand = (v.randomBits ?? 0) >>> 0;
  const idx = (rand >>> g.lowestRandBit) % g.groups.length;
  return resolveGroupToSet(g.groups[idx]!, data, v, depth + 1);
}

/**
 * The Action 3 map that applies to this vehicle, or null.
 *
 * A wagon-override map (spec 14, idcount bit 7) lists *engine* ids and applies
 * to a vehicle hauled by one of them, so it is preferred over the vehicle's own
 * map when the lead engine matches (spec 65 §7). Later maps win among equals:
 * upstream's per-engine assignment is last-write.
 */
export function selectFeatureMap(data: GrfVehicleData, v: VehicleSpriteState): FeatureMap | null {
  let own: FeatureMap | null = null;
  let override: FeatureMap | null = null;
  for (const m of data.maps) {
    if (m.feature !== v.feature) continue;
    if (m.wagonOverride) {
      if (v.leadEngineId !== undefined && m.ids.includes(v.leadEngineId)) override = m;
    } else if (m.ids.includes(v.engineId)) {
      own = m;
    }
  }
  return override ?? own;
}

/**
 * Resolve a vehicle to one of the GRF's own real sprites, or null to fall back
 * to the base-set sprite (`Train::GetImage`, train_cmd.cpp:494-512 — every
 * failure below is an empty `VehicleSpriteSeq`, and upstream falls back too).
 *
 * The returned index is among the GRF's *real* sprites in file order.
 */
export function resolveVehicleSprite(data: GrfVehicleData, v: VehicleSpriteState): number | null {
  const map = selectFeatureMap(data, v);
  if (!map) return null;

  // D6 (spec 70 §4): the map's cargo ids are GRF-local and go through the
  // translation table; a sentinel (purchase list / default-NA) or an id this
  // climate does not carry matches nothing, so the default group applies.
  const mapped = v.cargoType === undefined
    ? undefined
    : map.cargoMap.find((c) => {
      const t = translateCargo(c.ctype, data.cargoTable, map.feature);
      return t.kind === 'cargo' && t.cargo === v.cargoType;
    });
  const groupId = mapped ? mapped.groupId : map.defaultGroup;
  const setId = resolveGroupToSet(groupId, data, v, 0);
  if (setId === null) return null;

  const range = data.sets.get(setKey(v.feature, setId));
  if (!range || range.count === 0) return null;

  // GetCustomEngineSprite (engine.cpp:1117): base + (direction % num_sprites) —
  // modulo, not mask, so a 4-entry set covers all 8 directions.
  const dir = ((v.direction % 8) + 8) % 8;
  return range.first + (dir % range.count);
}
