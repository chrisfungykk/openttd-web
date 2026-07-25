/**
 * Vehicle-management logic: names, service intervals, refit masks + refit cost.
 *
 * Upstream: ref/openttd @ 15.3 (`14ec60f2`)
 *   src/vehicle_cmd.cpp:1078-1101  CmdRenameVehicle
 *   src/vehicle_cmd.cpp:1116-1140  CmdChangeServiceInt
 *   src/order_cmd.cpp:1865-1875    GetServiceIntervalClamped
 *   src/order_func.h:29-45         MIN/MAX/DEF_SERVINT_*
 *   src/company_cmd.cpp:1280-1290  CompanyServiceInterval
 *   src/vehicle_cmd.cpp:273-340    GetRefitCostFactor / GetRefitCost
 *   src/newgrf.cpp:647-770         CalculateRefitMasks (default class masks)
 *   src/table/cargo_const.h:57-86  cargo classes (MK rows)
 * Spec: docs/spec/35-vehicle-management.md
 *
 * Pure + integer-only: no map, no manager, no RNG. The managers call into this
 * for validation and cost, so every rule is unit-testable on its own.
 */

/** Vehicle kinds the management commands dispatch over. */
export type VehicleKind = 'train' | 'road' | 'ship' | 'air';

/* ------------------------------------------------------------------ names */

/** MAX_LENGTH_VEHICLE_NAME_CHARS (vehicle_type.h). */
export const MAX_LENGTH_VEHICLE_NAME_CHARS = 32;

/**
 * CmdRenameVehicle name validation (vehicle_cmd.cpp:1086-1092). Empty text is a
 * reset to the default name (always legal); otherwise the name must be under the
 * length cap and unique among the company's existing vehicle names.
 */
export function isValidVehicleName(name: string, existing: Iterable<string>): boolean {
  if (name === '') return true; // reset to default
  // Utf8StringLength counts code points, not UTF-16 units.
  if ([...name].length >= MAX_LENGTH_VEHICLE_NAME_CHARS) return false;
  for (const e of existing) if (e === name) return false; // IsUniqueVehicleName
  return true;
}

/* --------------------------------------------------------- service interval */

/** order_func.h:44-45 */
export const MIN_SERVINT_PERCENT = 5;
export const MAX_SERVINT_PERCENT = 90;
/** order_func.h:33-34 */
export const MIN_SERVINT_DAYS = 30;
export const MAX_SERVINT_DAYS = 800;
/** order_func.h:29-32 — per-type company defaults, in days. */
export const DEF_SERVINT_DAYS: Record<VehicleKind, number> = {
  train: 150, // DEF_SERVINT_DAYS_TRAINS
  road: 150, // DEF_SERVINT_DAYS_ROADVEH
  ship: 360, // DEF_SERVINT_DAYS_SHIPS
  air: 100, // DEF_SERVINT_DAYS_AIRCRAFT
};
/** order_func.h:43 */
export const DEF_SERVINT_PERCENT = 50;

/**
 * GetServiceIntervalClamped (order_cmd.cpp:1865-1875), calendar/day units (we do
 * not run wallclock units, so the minutes branch never applies — spec §2).
 */
export function serviceIntervalClamped(interval: number, isPercent: boolean): number {
  const lo = isPercent ? MIN_SERVINT_PERCENT : MIN_SERVINT_DAYS;
  const hi = isPercent ? MAX_SERVINT_PERCENT : MAX_SERVINT_DAYS;
  return Math.min(Math.max(interval | 0, lo), hi);
}

/** The service-interval fields a vehicle carries (vehicle_base.h SetServiceInterval*). */
export interface ServiceIntervalState {
  interval: number;
  isCustom: boolean;
  isPercent: boolean;
}

/**
 * CmdChangeServiceInt (vehicle_cmd.cpp:1116-1140). Returns the new state, or
 * null when the command is rejected (custom value outside the clamp range).
 * `companyIsPercent` is the company's servint_ispercent setting (default false).
 */
export function changeServiceInterval(
  kind: VehicleKind,
  servInt: number,
  isCustom: boolean,
  isPercent: boolean,
  companyIsPercent = false,
): ServiceIntervalState | null {
  const percent = isCustom ? isPercent : companyIsPercent;
  if (isCustom) {
    // Upstream rejects rather than clamps: the value must already be in range.
    if (servInt !== serviceIntervalClamped(servInt, percent)) return null;
    return { interval: servInt, isCustom: true, isPercent: percent };
  }
  // Non-custom: the passed value is ignored and replaced by the company default.
  return { interval: DEF_SERVINT_DAYS[kind], isCustom: false, isPercent: percent };
}

/* ------------------------------------------------------------ refit masks */

/** CargoClass (cargo_type.h). Bit values are ours; only set-membership matters. */
export enum CargoClass {
  Passengers = 1 << 0,
  Mail = 1 << 1,
  Express = 1 << 2,
  Armoured = 1 << 3,
  Bulk = 1 << 4,
  PieceGoods = 1 << 5,
  Liquid = 1 << 6,
  Refrigerated = 1 << 7,
  Hazardous = 1 << 8,
  Covered = 1 << 9,
  Oversized = 1 << 10,
  Powderized = 1 << 11,
  NonPotable = 1 << 12,
  Potable = 1 << 13,
}

/**
 * Cargo classes for the temperate set — cargo_const.h:57-86 (`MK` rows, last
 * column). Keyed by our cargo ids (src/sim/data/cargo.ts).
 */
export const CARGO_CLASSES: Record<string, number> = {
  passengers: CargoClass.Passengers,
  coal: CargoClass.Bulk | CargoClass.NonPotable,
  mail: CargoClass.Mail,
  oil: CargoClass.Liquid | CargoClass.NonPotable,
  livestock: CargoClass.PieceGoods | CargoClass.NonPotable,
  goods: CargoClass.Express,
  grain: CargoClass.Bulk | CargoClass.Potable,
  wood: CargoClass.PieceGoods,
  iron_ore: CargoClass.Bulk | CargoClass.NonPotable,
  steel: CargoClass.PieceGoods,
  valuables: CargoClass.Armoured,
};

/** All original cargoes (newgrf.cpp:649-652 original_known_cargoes). */
export const ORIGINAL_CARGOES: readonly string[] = Object.keys(CARGO_CLASSES);

/** A default class mask row: what a vehicle kind may/may not be refitted to. */
interface ClassMask {
  allowed: number;
  disallowed: number;
}

/**
 * `_default_refit_masks` (newgrf.cpp:677-690), temperate rows only — matched on
 * the vehicle's **default cargo label**. Used for train wagons + road vehicles.
 */
const DEFAULT_REFIT_MASKS: Record<string, ClassMask> = {
  passengers: { allowed: CargoClass.Passengers, disallowed: 0 },
  mail: { allowed: CargoClass.Mail, disallowed: 0 },
  valuables: { allowed: CargoClass.Armoured, disallowed: CargoClass.Liquid },
  coal: { allowed: CargoClass.Bulk, disallowed: 0 },
  oil: { allowed: CargoClass.Liquid, disallowed: 0 },
  goods: {
    allowed: CargoClass.PieceGoods | CargoClass.Express,
    disallowed: CargoClass.Liquid | CargoClass.Passengers,
  },
};

/** What sort of engine we are computing a refit mask for (newgrf.cpp:693-742). */
export type RefitEngineKind =
  | { kind: 'aircraft' }
  | { kind: 'ship'; defaultCargo: string }
  | { kind: 'trainEngine' }
  | { kind: 'wagonOrRoad'; defaultCargo: string };

/**
 * CalculateRefitMasks (newgrf.cpp:647-770) for the default (no-NewGRF) roster:
 * build the class mask, expand it over the cargo table, subtract the disallowed
 * classes, then apply the wagon/road `ctt_exclude_mask` (all original cargoes,
 * minus the engine's own default cargo).
 *
 * Returns the set of cargo ids the engine can be refitted to.
 */
export function refitMask(engine: RefitEngineKind): string[] {
  let cm: ClassMask;
  let excludeOriginals = false;
  let defaultCargo: string | null = null;

  switch (engine.kind) {
    case 'aircraft':
      // newgrf.cpp:693-696 — aircraft default to "light" cargoes.
      cm = {
        allowed: CargoClass.Passengers | CargoClass.Mail | CargoClass.Armoured | CargoClass.Express,
        disallowed: CargoClass.Liquid,
      };
      break;
    case 'ship':
      defaultCargo = engine.defaultCargo;
      // newgrf.cpp:697-722 — ferry / tanker / cargo ship by default cargo.
      if (engine.defaultCargo === 'passengers') {
        cm = { allowed: CargoClass.Passengers, disallowed: 0 };
      } else if (engine.defaultCargo === 'oil') {
        cm = { allowed: CargoClass.Liquid, disallowed: 0 };
      } else {
        // Non-toyland cargo ship (:717-721).
        cm = {
          allowed: CargoClass.Mail | CargoClass.Armoured | CargoClass.Express |
            CargoClass.Bulk | CargoClass.PieceGoods,
          disallowed: CargoClass.Liquid | CargoClass.Passengers,
        };
      }
      break;
    case 'trainEngine':
      // newgrf.cpp:723-728 — train engines default to all cargoes.
      cm = {
        allowed: CargoClass.Passengers | CargoClass.Mail | CargoClass.Armoured |
          CargoClass.Express | CargoClass.Bulk | CargoClass.PieceGoods | CargoClass.Liquid,
        disallowed: 0,
      };
      break;
    default: {
      // newgrf.cpp:729-742 — wagons + road vehicles classified by default cargo.
      defaultCargo = engine.defaultCargo;
      cm = DEFAULT_REFIT_MASKS[engine.defaultCargo] ?? { allowed: 0, disallowed: 0 };
      excludeOriginals = true; // ctt_exclude_mask = original_known_cargoes (:739)
      break;
    }
  }

  const out: string[] = [];
  for (const [cargo, classes] of Object.entries(CARGO_CLASSES)) {
    // :760-762 — mask from allowed classes, not_mask from disallowed classes.
    if ((classes & cm.allowed) === 0) continue;
    if ((classes & cm.disallowed) !== 0) continue;
    // :769-770 — apply ctt_exclude_mask, with the default cargo cleared (:746).
    if (excludeOriginals && cargo !== defaultCargo && ORIGINAL_CARGOES.includes(cargo)) continue;
    out.push(cargo);
  }
  return out;
}

/* -------------------------------------------------------------- refit cost */

/**
 * GetRefitCostFactor (vehicle_cmd.cpp:273-293), default roster (no NewGRF
 * callback): the factor is the engine's `refit_cost`, or 0 when the vehicle
 * already carries the target cargo. Every original engine has refit_cost 0
 * (table/engines.h:29-91 macros), so `refitCost` on the stock roster is 0.
 */
export function refitCostFactor(engineRefitCost: number, currentCargo: string | null, newCargo: string): number {
  return currentCargo !== newCargo ? engineRefitCost : 0;
}

/**
 * GetRefitCost (vehicle_cmd.cpp:305-340): `GetPrice(base_price, factor, -10)`,
 * i.e. `(price[base] * factor) >> 10`, with the train factor doubled first.
 * `basePrice` is the already-inflation-adjusted price for the vehicle's build
 * base (PR_BUILD_VEHICLE_TRAIN/WAGON/ROAD/SHIP/AIRCRAFT).
 */
export function refitCost(basePrice: number, costFactor: number, isTrain: boolean): number {
  const factor = isTrain ? costFactor << 1 : costFactor; // :329
  // GetPrice(..., shift = -10) → arithmetic right shift by 10 (economy.cpp:949).
  return factor < 0
    ? -Math.floor((basePrice * -factor) / 1024)
    : Math.floor((basePrice * factor) / 1024);
}
