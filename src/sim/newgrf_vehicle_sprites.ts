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
  /**
   * D9 (spec 73 §4): `callback_param1` — variable 0x10 for this resolve. The
   * sprite-stack index rides in its high byte, which is how one chain draws
   * eight layers without a new byte format.
   */
  callbackParam1?: number;
  /** D9: the callback being asked, or absent for a plain sprite resolve. */
  callbackId?: number;
  /**
   * D9: temporary registers the resolve writes. Register 0x100 carries the
   * layer palette and the stack-continuation bit; supplying the array lets the
   * caller read them back afterwards, as upstream's resolver object does.
   */
  registers?: Int32Array;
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
    // D9 (spec 73 §4): variable 0x10 is `callback_param1`, which carries the
    // sprite-stack index in its high byte.
    case 0x10: return ok(v.callbackParam1 ?? 0);
    // D9: global variable 0x1A is the constant -1
    // (newgrf_act0_globalvar.cpp:500-502). It is how a VarAction2 loads a
    // literal: AND it with the mask you want. Unbound, every group that stores
    // a constant — which is how register 0x100 is written — takes its error
    // branch instead.
    case 0x1a: return ok(0xffffffff);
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
      // D9: the caller may supply the register array so it can read 0x100 back.
      ...(v.registers ? { temp: v.registers } : {}),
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

/* ------------------------------------------- D9 (spec 73): callbacks */

/** `CallbackID` (newgrf_callbacks.h:22-296) — the vehicle callbacks we bind. */
export enum VehicleCallback {
  NoCallback = 0x00,
  RandomTrigger = 0x01,
  /** Eighths the vehicle is *shorter* than 8/8 — 0 means full length. */
  Length = 0x11,
  LoadAmount = 0x12,
  RefitCapacity = 0x15,
  ArticEngine = 0x16,
  CargoSuffix = 0x19,
  AllowWagonAttach = 0x1d,
  AdditionalText = 0x23,
  ColourMapping = 0x2d,
  Periodic32Day = 0x32,
  ModifyProperty = 0x36,
}

/** `CALLBACK_FAILED` (newgrf_callbacks.h:439) — never a valid 15-bit result. */
export const CALLBACK_FAILED = 0xffff;

/** Register 0x100, where a resolve hands back the palette and the stack bit. */
export const REG_100 = 0x100;

/** `EngineMiscFlag::SpriteStack` — bit 7 (engine_type.h:191). */
export const ENGINE_FLAG_SPRITE_STACK = 1 << 7;

/** How many layers a stacking engine may draw (`VehicleSpriteSeq::seq`). */
export const MAX_SPRITE_STACK = 8;

/**
 * Walk the chain like `resolveGroupToSet`, but keep the *calculated* branch —
 * which is what makes a resolve a callback (spec 73 §1). Returns the callback
 * value, or `CALLBACK_FAILED` when the chain ended in a sprite group instead
 * (the GRF declined to answer).
 *
 * `registers` is the resolve's temporary array; register 0x100 is read out of
 * it afterwards, exactly as upstream's resolver object does.
 */
function resolveGroupToCallback(
  groupId: number, data: GrfVehicleData, v: VehicleSpriteState,
  registers: Int32Array, depth: number,
): number {
  if (depth > MAX_DEPTH) return CALLBACK_FAILED;
  // A group id with bit 15 set is itself a callback result (act2.cpp:298).
  if ((groupId & 0x8000) !== 0) return groupId & 0x7fff;
  const g = data.groups.get(groupId);
  if (!g) return CALLBACK_FAILED;

  if (g.kind === 'real') return CALLBACK_FAILED; // a sprite group, not an answer

  if (g.kind === 'deterministic') {
    const res = resolveVar2(g.var2, {
      getVariable: (variable, param) => vehicleVariable(v, variable, param, data.cargoTable),
      temp: registers,
    });
    if (res.calculated) return res.callback ?? CALLBACK_FAILED;
    if (res.group === null) return CALLBACK_FAILED;
    if (res.group.calculated) return res.group.groupId & 0x7fff;
    return resolveGroupToCallback(res.group.groupId, data, v, registers, depth + 1);
  }

  if (g.groups.length === 0) return CALLBACK_FAILED;
  const rand = (v.randomBits ?? 0) >>> 0;
  const idx = (rand >>> g.lowestRandBit) % g.groups.length;
  return resolveGroupToCallback(g.groups[idx]!, data, v, registers, depth + 1);
}

export interface CallbackResult {
  /** The callback's value, or `CALLBACK_FAILED`. */
  value: number;
  failed: boolean;
  /** Register 0x100 after the resolve — the palette and the stack bit. */
  reg100: number;
}

/**
 * `GetVehicleCallback` (newgrf_engine.cpp:1198-1206): the same Action 2/3 chain
 * the sprite resolve walks, asked a question.
 *
 * We do not consult upstream's `callback_mask` (Action 0 property 0x17): we
 * attempt the resolve and read a non-callback result as failure, which reaches
 * the same answer more slowly and never a wrong one (spec 73 §6).
 */
export function resolveVehicleCallback(
  data: GrfVehicleData, v: VehicleSpriteState, callback: VehicleCallback,
  param1 = 0, _param2 = 0,
): CallbackResult {
  const map = selectFeatureMap(data, v);
  if (!map) return { value: CALLBACK_FAILED, failed: true, reg100: 0 };

  const registers = new Int32Array(0x110);
  // `callback_param1` is variable 0x10's value for this resolve; the stack
  // index rides in its high byte (spec 73 §4).
  const state: VehicleSpriteState = { ...v, callbackParam1: param1, callbackId: callback };
  const groupId = map.defaultGroup;
  const value = resolveGroupToCallback(groupId, data, state, registers, 0);
  return {
    value,
    failed: value === CALLBACK_FAILED,
    reg100: registers[REG_100] ?? 0,
  };
}

/** One layer of a stacked vehicle sprite. */
export interface SpriteStackLayer {
  /** Index among the GRF's own real sprites, as `resolveVehicleSprite` returns. */
  spriteIndex: number;
  /** Recolour palette for this layer; 0 means default recolouring. */
  pal: number;
}

/**
 * `GetCustomEngineSprite`'s stack loop (newgrf_engine.cpp:1105-1122).
 *
 * Each layer is a *separate resolve* of the same chain with the stack index in
 * `callback_param1`'s high byte — which is why stacking needs no new byte
 * format. Register 0x100's low word is the layer's palette (0 = default), and
 * **bit 31 continues the stack**; without `SpriteStack` the register is forced
 * to 0, so the loop ends after one layer whatever the GRF wrote.
 */
export function resolveVehicleSpriteStack(
  data: GrfVehicleData, v: VehicleSpriteState, imageType = 0,
): SpriteStackLayer[] {
  const stacking = ((v.engineFlags ?? 0) & ENGINE_FLAG_SPRITE_STACK) !== 0;
  const maxStack = stacking ? MAX_SPRITE_STACK : 1;
  const out: SpriteStackLayer[] = [];

  for (let stack = 0; stack < maxStack; stack++) {
    const registers = new Int32Array(0x110);
    const state: VehicleSpriteState = {
      ...v, callbackParam1: imageType | (stack << 8), registers,
    };
    const idx = resolveVehicleSprite(data, state);
    const reg100 = stacking ? (registers[REG_100] ?? 0) : 0;
    if (idx !== null) out.push({ spriteIndex: idx, pal: reg100 & 0xffff });
    if ((reg100 & (1 << 31)) === 0) break;
  }
  return out;
}

/** A vehicle's recolour, from `CBID_VEHICLE_COLOUR_MAPPING`. */
export interface ColourMapping {
  /** Recolour sprite id (bits 0-13 of the callback result). */
  recolour: number;
  /** Bit 14: apply the company livery on top rather than replacing it. */
  applyLivery: boolean;
}

/**
 * `GetEngineColourMap` (vehicle.cpp:2074-2098), the callback half.
 *
 * Two pieces of structure in one 16-bit result: bits 0-13 are the recolour
 * sprite, and bit 14 means "and *also* apply the company livery". Upstream
 * notes `PAL_NONE == 0`, so a bare `0x4000` coincides with "no palette" — which
 * is exactly why the bit-14 branch falls through to the livery.
 */
export function engineColourMap(
  data: GrfVehicleData, v: VehicleSpriteState,
): ColourMapping | null {
  const cb = resolveVehicleCallback(data, v, VehicleCallback.ColourMapping);
  if (cb.failed) return null;
  return {
    recolour: cb.value & 0x3fff,
    applyLivery: (cb.value & 0x4000) !== 0,
  };
}
