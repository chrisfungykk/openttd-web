/**
 * Autoreplace / autorenew (pY) — GAP_CODE v2 backlog row 5.
 *
 * Upstream: ref/openttd @ 15.3 (`14ec60f2`)
 *   src/autoreplace_base.h:33-44    EngineRenew
 *   src/autoreplace.cpp:26-150      the renew list (lookup / add / remove)
 *   src/autoreplace_cmd.cpp:46-101  EnginesHaveCargoInCommon / CheckAutoreplaceValidity
 *   src/autoreplace_cmd.cpp:231-317 GetNewCargoTypeForReplace / GetNewEngineType
 *   src/vehicle.cpp:156-172         Vehicle::NeedsAutorenewing
 *   src/engine.cpp:1246-1280        IsEngineBuildable
 *   src/table/settings/company_settings.ini:51-88  the four company settings
 * Spec: docs/spec/38-autoreplace.md
 *
 * Pure + integer-only. Engines and vehicles enter through structural views, so
 * this module imports no roster and no vehicle class.
 */

import { ALL_GROUP, DEFAULT_GROUP, GroupFlag, type GroupVehicleType } from './groups';

/** No refit needed (upstream CARGO_NO_REFIT). */
export const NO_REFIT = null;
/** The replacement cannot carry what the old vehicle does (upstream INVALID_CARGO). */
export const CARGO_IMPOSSIBLE = 'invalid';

/** company_settings.ini:51-88 — the four settings this subsystem reads. */
export interface AutoreplaceSettings {
  /**
   * `engine_renew` (:52, upstream default true). We default it **off** so the
   * pinned determinism corpus is untouched — spec 38 §9.
   */
  engineRenew: boolean;
  /** `engine_renew_months` (:59, def 6, −12..12): signed offset around max_age. */
  engineRenewMonths: number;
  /** `engine_renew_money` (:71, def 100000): the reserve a replacement needs. */
  engineRenewMoney: number;
  /** `renew_keep_length` (:83, def false): wagon removal, per group-overridable. */
  renewKeepLength: boolean;
}

export function defaultAutoreplaceSettings(): AutoreplaceSettings {
  return { engineRenew: false, engineRenewMonths: 6, engineRenewMoney: 100000, renewKeepLength: false };
}

/** autoreplace_base.h:33-44. One rule per (from, group) pair. */
export interface EngineRenew {
  from: number;
  to: number;
  groupId: number;
  replaceWhenOld: boolean;
}

/** The engine properties the validity check reads (engine_type.h / *VehicleInfo). */
export interface RenewEngine {
  id: number;
  type: GroupVehicleType;
  /** Days since 1920-01-01 the engine becomes available. */
  introDate: number;
  /** Train only: rail type, and whether the part is a wagon. */
  railType?: number;
  isWagon?: boolean;
  /** Road only: tram or plain road vehicle. */
  isTram?: boolean;
  /** Aircraft only: the AIR_CTOL bit — a plane, not a helicopter. */
  isPlane?: boolean;
  /** Cargoes this engine can be refitted to; empty = carries nothing. */
  refitMask: readonly string[];
  /** The engine's own default cargo (null = no capacity). */
  defaultCargo: string | null;
  /**
   * Q1 (spec 93 §5): `EngineInfo::climates` (engine_type.h:204) — the
   * `LandscapeTypes` bitmask from `table/engines.h`. Bit `1 << landscape`,
   * with `Temperate = 0, Arctic = 1, Tropic = 2, Toyland = 3`
   * (landscape_type.h:16-22).
   *
   * All three roster tables have carried this mask since they were ported, and
   * nothing has ever read it. Optional here so that a caller not passing a
   * landscape behaves exactly as before — see `isEngineBuildable`.
   */
  climates?: number;
}

/** `LandscapeType` (landscape_type.h:16-22) as the bit index it is. */
export enum EngineLandscape {
  Temperate = 0,
  Arctic = 1,
  Tropic = 2,
  Toyland = 3,
}

/** Our string landscape names → the bit index `climates` is keyed by. */
export const LANDSCAPE_BIT: Readonly<Record<string, number>> = {
  temperate: EngineLandscape.Temperate,
  arctic: EngineLandscape.Arctic,
  tropic: EngineLandscape.Tropic,
  toyland: EngineLandscape.Toyland,
};

/**
 * The climate test on its own (`climates.Test(landscape)`, engine.cpp:148),
 * for callers that want it without `isEngineBuildable`'s date and type gates.
 *
 * An undefined mask or an unrecognised landscape name passes: "we don't know
 * this engine's climates" must not read as "available nowhere".
 */
export function engineInClimate(climates: number | undefined, landscape: string): boolean {
  if (climates === undefined) return true;
  const bit = LANDSCAPE_BIT[landscape];
  if (bit === undefined) return true;
  return (climates & (1 << bit)) !== 0;
}

/** The vehicle properties the replacement decision reads. */
export interface RenewVehicle {
  engineId: number;
  type: GroupVehicleType;
  groupId: number;
  /** Vehicle age in days, and max_age = lifelength × 366 (engine.cpp:445). */
  ageDays: number;
  maxAgeDays: number;
  /** Cargoes actually aboard (a train consist may carry several). */
  cargoes: readonly string[];
  /** Train only: is this part an engine (only engines autorenew, vehicle.cpp:169)? */
  isEngine?: boolean;
}

/* --------------------------------------------------------------- validity */

/**
 * EnginesHaveCargoInCommon (autoreplace_cmd.cpp:46-57): the union refit masks
 * must intersect, unless either is empty (an engine with no capacity replaces
 * anything).
 */
export function enginesHaveCargoInCommon(a: RenewEngine, b: RenewEngine): boolean {
  if (a.refitMask.length === 0 || b.refitMask.length === 0) return true;
  return a.refitMask.some((c) => b.refitMask.includes(c));
}

/**
 * IsEngineBuildable (engine.cpp:1246-1280), reduced to the checks that exist
 * here: same vehicle type and past the introduction date. (Company availability
 * and the rail/road-type availability sets are single-company no-ops.)
 *
 * Q1 adds the climate test upstream applies at `engine.cpp:148`, `:701` and
 * `:788`:
 *
 *     this->info.climates.Test(_settings_game.game_creation.landscape)
 *
 * **`landscape` is optional, and omitting it skips the test.** That is the
 * opt-in: every existing caller keeps its exact behaviour and the determinism
 * corpus is untouched, while a caller that passes a landscape gets upstream's
 * roster. Passing a landscape when an engine has no `climates` mask also
 * skips — the mask is data we may not have for a GRF-defined engine, and
 * "unknown" must not mean "unavailable everywhere".
 */
export function isEngineBuildable(
  e: RenewEngine, type: GroupVehicleType, dateDays: number, landscape?: string,
): boolean {
  if (e.type !== type || dateDays < e.introDate) return false;
  if (landscape === undefined) return true;
  return engineInClimate(e.climates, landscape);
}

/**
 * Rail compatibility for autoreplace (GetAllCompatibleRailTypes, railtypes.h):
 * rail and electric are mutually compatible, other types self-only.
 */
function railCompatible(a: number, b: number): boolean {
  if (a === b) return true;
  return (a === 0 && b === 1) || (a === 1 && b === 0);
}

/** CheckAutoreplaceValidity (autoreplace_cmd.cpp:60-101). */
export function checkAutoreplaceValidity(from: RenewEngine, to: RenewEngine, dateDays: number): boolean {
  if (!isEngineBuildable(to, from.type, dateDays)) return false;

  switch (from.type) {
    case 'train':
      // :72-78 — compatible rail types, and wagon-ness must match exactly.
      if (!railCompatible(from.railType ?? 0, to.railType ?? 0)) return false;
      if ((from.isWagon ?? false) !== (to.isWagon ?? false)) return false;
      break;
    case 'road':
      // :82-87 — a tram may only be replaced by a tram.
      if ((from.isTram ?? false) !== (to.isTram ?? false)) return false;
      break;
    case 'air':
      // :90-92 — the AIR_CTOL bit: no plane ↔ helicopter swaps.
      if ((from.isPlane ?? true) !== (to.isPlane ?? true)) return false;
      break;
    default: break; // ships have no extra constraint
  }
  return enginesHaveCargoInCommon(from, to);
}

/* ------------------------------------------------------------------ renew */

/**
 * NeedsAutorenewing (vehicle.cpp:156-172). `useRenewSetting` false is the
 * "is it old?" probe used by the `replace_when_old` branch.
 */
export function needsAutorenewing(
  v: RenewVehicle, s: AutoreplaceSettings, useRenewSetting = true,
): boolean {
  if (useRenewSetting && !s.engineRenew) return false;
  if (v.ageDays - v.maxAgeDays < s.engineRenewMonths * 30) return false;
  if (v.type === 'train' && !(v.isEngine ?? true)) return false; // only engines renew
  return true;
}

/**
 * GetNewCargoTypeForReplace (autoreplace_cmd.cpp:231-271). Returns the cargo to
 * refit the replacement to, `NO_REFIT` when none is needed, or
 * `CARGO_IMPOSSIBLE` when the swap cannot carry what the old vehicle does.
 *
 * The `VerifyAutoreplaceRefitForOrders` clause (:268) is a documented deferral
 * — our orders carry no refit field yet (spec 38 §9).
 */
export function newCargoTypeForReplace(
  v: RenewVehicle, to: RenewEngine, partOfChain: boolean,
): string | null | typeof CARGO_IMPOSSIBLE {
  if (to.refitMask.length === 0) return NO_REFIT; // :237 no capacity, nothing to refit

  const carried = [...new Set(v.cargoes)];
  if (carried.length > 1) {
    // :241-247 — mixed cargo only survives when the new engine takes it by default.
    return to.defaultCargo !== null && carried.every((c) => c === to.defaultCargo)
      ? NO_REFIT : CARGO_IMPOSSIBLE;
  }

  const cargo = carried[0];
  if (cargo === undefined) {
    // :249-263 — carries nothing: fine for anything but a train part in a chain.
    if (v.type !== 'train' || !partOfChain) return NO_REFIT;
    return NO_REFIT; // the consist scan is the caller's job (it holds the chain)
  }
  // :265-270 — the new engine must be able to take that cargo.
  return to.refitMask.includes(cargo) ? cargo : CARGO_IMPOSSIBLE;
}

/* ------------------------------------------------------------------ list */

/**
 * The per-company renew list (autoreplace.cpp). Newest-first, matching
 * upstream's head insertion (:112), so the hash order is upstream's order.
 */
export class RenewList {
  private rules: EngineRenew[] = [];

  /** All rules, newest-first (the upstream traversal order). */
  all(): readonly EngineRenew[] { return this.rules; }
  get size(): number { return this.rules.length; }

  /**
   * GetEngineReplacement (:26-35): match `from` plus `GroupIsInGroup(group,
   * rule.group)` — a rule on a parent group covers its children.
   */
  private find(engine: number, group: number, inGroup: (search: number, g: number) => boolean): EngineRenew | undefined {
    return this.rules.find((r) => r.from === engine && inGroup(group, r.groupId));
  }

  /**
   * EngineReplacement (:64-84): the group lookup, the ALL_GROUP fallback that
   * `ReplaceProtection` opts out of, and the `replace_when_old` resolution.
   */
  replacementFor(
    engine: number,
    group: number,
    inGroup: (search: number, g: number) => boolean,
    hasFlag: (group: number, flag: GroupFlag) => boolean,
    isRealGroup: (group: number) => boolean,
  ): { to: number | null; replaceWhenOld: boolean } {
    let er = this.find(engine, group, inGroup);
    // :67 — the global (ALL_GROUP) rule applies unless the group opts out.
    if (er === undefined
        && (group === DEFAULT_GROUP
            || (isRealGroup(group) && !hasFlag(group, GroupFlag.ReplaceProtection)))) {
      er = this.find(engine, ALL_GROUP, inGroup);
    }
    if (er === undefined) return { to: null, replaceWhenOld: false };
    // :75-77 — replacing with the same model only ever happens when old.
    return { to: er.to, replaceWhenOld: er.to === engine ? true : er.replaceWhenOld };
  }

  /**
   * AddEngineReplacement (:96-116): update in place when a rule for exactly
   * this (from, group) exists, else prepend.
   */
  add(from: number, to: number, groupId: number, replaceWhenOld: boolean): boolean {
    const er = this.rules.find((r) => r.from === from && r.groupId === groupId);
    if (er) {
      er.to = to;
      er.replaceWhenOld = replaceWhenOld;
      return true;
    }
    this.rules.unshift({ from, to, groupId, replaceWhenOld });
    return true;
  }

  /**
   * RemoveEngineReplacement (:126-150). Note the **exact** group match here,
   * unlike the GroupIsInGroup lookup. Returns false when nothing matched
   * (upstream CMD_ERROR).
   */
  remove(from: number, groupId: number): boolean {
    const i = this.rules.findIndex((r) => r.from === from && r.groupId === groupId);
    if (i < 0) return false;
    this.rules.splice(i, 1);
    return true;
  }

  /** Drop every rule for a group (CmdDeleteGroup, group_cmd.cpp:414-416). */
  removeGroup(groupId: number): void {
    this.rules = this.rules.filter((r) => r.groupId !== groupId);
  }

  /** RemoveAllEngineReplacement (:42-53). */
  clear(): void { this.rules = []; }

  toJSON(): EngineRenew[] { return this.rules.map((r) => ({ ...r })); }
  load(rules: readonly EngineRenew[]): void { this.rules = rules.map((r) => ({ ...r })); }
}

/**
 * GetNewEngineType (autoreplace_cmd.cpp:281-317): which engine should replace
 * this vehicle? Returns the engine id, or null for "leave it alone".
 * `available` is `IsEngineBuildable` for the current date.
 */
export function newEngineType(
  v: RenewVehicle,
  list: RenewList,
  settings: AutoreplaceSettings,
  alwaysReplace: boolean,
  deps: {
    inGroup: (search: number, g: number) => boolean;
    hasFlag: (group: number, flag: GroupFlag) => boolean;
    isRealGroup: (group: number) => boolean;
    available: (engineId: number) => boolean;
  },
): number | null {
  const { to, replaceWhenOld } = list.replacementFor(
    v.engineId, v.groupId, deps.inGroup, deps.hasFlag, deps.isRealGroup,
  );
  let e = to;
  // :294 — a "when old" rule waits until the vehicle actually is old.
  if (!alwaysReplace && replaceWhenOld && !needsAutorenewing(v, settings, false)) e = null;
  // :297-300 — an available explicit replacement wins outright.
  if (e !== null && deps.available(e)) return e;
  // :302 — else plain autorenew rebuilds the same engine.
  if (needsAutorenewing(v, settings)) e = v.engineId;
  if (e === null || deps.available(e)) return e;
  return null; // :306 upstream reports "vehicle not available"; we decline the swap
}
