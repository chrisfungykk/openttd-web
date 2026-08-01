/**
 * Cargo specs — temperate set (all-climate rows land with P8/P9 content).
 *
 * Upstream: ref/openttd @ 15.3, src/table/cargo_const.h:58-100 (MK rows),
 * src/timer/timer_game_tick.h:81 (CARGO_AGING_TICKS 185).
 * Spec: docs/spec/08-stations-cargo.md
 */

/**
 * `CargoClass` (cargotype.h:49-67) — D6, spec 70 §1. Sixteen bits; the eleven
 * default cargoes use the ones below.
 */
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
  NotPourable = 1 << 12,
  Potable = 1 << 13,
  NonPotable = 1 << 14,
  Special = 1 << 15,
}

export interface CargoSpec {
  id: string;
  /** Unit weight in 1/16 t. */
  weight: number;
  initialPayment: number;
  transitPeriods: [number, number];
  /**
   * `is_freight` (cargotype.h:85) — a *separate* field from the classes, and
   * it feeds exactly one thing: the train freight weight multiplier
   * (cargotype.cpp:255-259). It is not a routing property (spec 70 §2).
   */
  freight: boolean;
  /** D6: `CargoClass` bitmask (cargo_const.h:58-76). */
  classes: number;
  /** D6: the four-character `CargoLabel` (cargo_type.h:29-39). */
  label: string;
  /** D6: `bitnum`, the climate-independent translation slot (cargo_const.h). */
  bitnum: number;
}

export const CARGO_AGING_TICKS = 185;

export const CARGO_SPECS: Record<string, CargoSpec> = {
  passengers: { id: 'passengers', weight: 1, initialPayment: 3185, transitPeriods: [0, 24], freight: false,
    label: 'PASS', bitnum: 0, classes: CargoClass.Passengers },
  coal: { id: 'coal', weight: 16, initialPayment: 5916, transitPeriods: [7, 255], freight: true,
    label: 'COAL', bitnum: 1, classes: CargoClass.Bulk | CargoClass.NonPotable },
  mail: { id: 'mail', weight: 4, initialPayment: 4550, transitPeriods: [20, 90], freight: false,
    label: 'MAIL', bitnum: 2, classes: CargoClass.Mail },
  oil: { id: 'oil', weight: 16, initialPayment: 4437, transitPeriods: [25, 255], freight: true,
    label: 'OIL_', bitnum: 3, classes: CargoClass.Liquid | CargoClass.NonPotable },
  livestock: { id: 'livestock', weight: 3, initialPayment: 4322, transitPeriods: [4, 18], freight: true,
    label: 'LVST', bitnum: 4, classes: CargoClass.PieceGoods | CargoClass.NonPotable },
  goods: { id: 'goods', weight: 8, initialPayment: 6144, transitPeriods: [5, 28], freight: true,
    label: 'GOOD', bitnum: 5, classes: CargoClass.Express },
  grain: { id: 'grain', weight: 16, initialPayment: 4778, transitPeriods: [4, 40], freight: true,
    label: 'GRAI', bitnum: 6, classes: CargoClass.Bulk | CargoClass.Potable },
  wood: { id: 'wood', weight: 16, initialPayment: 5005, transitPeriods: [15, 255], freight: true,
    label: 'WOOD', bitnum: 7, classes: CargoClass.PieceGoods },
  iron_ore: { id: 'iron_ore', weight: 16, initialPayment: 5120, transitPeriods: [9, 255], freight: true,
    label: 'IORE', bitnum: 8, classes: CargoClass.Bulk | CargoClass.NonPotable },
  steel: { id: 'steel', weight: 16, initialPayment: 5688, transitPeriods: [7, 255], freight: true,
    label: 'STEL', bitnum: 9, classes: CargoClass.PieceGoods },
  valuables: { id: 'valuables', weight: 2, initialPayment: 7509, transitPeriods: [1, 32], freight: true,
    label: 'VALU', bitnum: 10, classes: CargoClass.Armoured },
};

/**
 * GetTransportedGoodsIncome — economy.cpp:965-1025 (default path, no GRF
 * callback). All-integer; BigMulS = i64 mul + arithmetic shift.
 * @param transitPeriods cargo aging periods (1 per 185 ticks in transit).
 */
export function transportedGoodsIncome(
  numPieces: number,
  dist: number,
  transitPeriods: number,
  cargo: CargoSpec,
  currentPayment = cargo.initialPayment, // ×inflation>>16 when inflation lands
): number {
  const MIN_TF = 31;
  const MAX_TF = 255;
  const FRAC = 16; // 1 << 4

  const p1 = cargo.transitPeriods[0];
  const p2 = cargo.transitPeriods[1];
  const over1 = Math.max(transitPeriods - p1, 0);
  const over2 = Math.max(over1 - p2, 0);
  let overMax = MIN_TF - MAX_TF;
  if (p2 > MAX_TF - MIN_TF) {
    overMax += transitPeriods - p1;
  } else {
    overMax += 2 * (transitPeriods - p1) - p2;
  }

  // BigMulS(a, b, shift): products stay < 2^53 for realistic inputs
  // (dist ≤ 8192, tf ≤ 255*16, num ≤ 65535, payment ≤ ~2^17) — max ~2^49.
  const bigMulS = (a: number, b: number, shift: number): number =>
    Math.floor((a * b) / Math.pow(2, shift));

  if (overMax > 0) {
    const tf = Math.max(Math.trunc((2 * MIN_TF * FRAC * FRAC) / (overMax + 2 * FRAC)), 1);
    return bigMulS(dist * tf * numPieces, currentPayment, 21 + 4);
  } else {
    const tf = Math.max(MAX_TF - over1 - over2, MIN_TF);
    return bigMulS(dist * tf * numPieces, currentPayment, 21);
  }
}

/* ------------------------------------------------------- D6 (spec 70) */

/** `IsCargoInClass` — does this cargo carry the given class bit? */
export function isCargoInClass(cargo: string, cls: CargoClass): boolean {
  const spec = CARGO_SPECS[cargo];
  return !!spec && (spec.classes & cls) !== 0;
}

/**
 * The MCF's "express" test (mcf.cpp:288-290): passengers, mail *or* the
 * Express class route by time rather than distance.
 *
 * S1 approximated this as `!freight`, and spec 70 §2 records why that was
 * wrong: **goods is `freight: true` and `CargoClass::Express`**, so upstream
 * routes it by time and the approximation routed it by distance.
 */
export function isExpressCargo(cargo: string): boolean {
  return isCargoInClass(cargo, CargoClass.Passengers)
    || isCargoInClass(cargo, CargoClass.Mail)
    || isCargoInClass(cargo, CargoClass.Express);
}

/** Cargo id for a four-character label, or null (`GetCargoTypeByLabel`). */
export function cargoByLabel(label: string): string | null {
  for (const spec of Object.values(CARGO_SPECS)) {
    if (spec.label === label) return spec.id;
  }
  return null;
}

/**
 * `_climate_dependent_cargo_labels` (cargotype.cpp:49) — 12 slots indexed by
 * *cargo index*, used by GRFs below version 7. A slot the climate does not
 * have holds `CT_INVALID`, which we spell as the empty string.
 */
export function climateDependentCargoTable(): string[] {
  const out: string[] = new Array<string>(12).fill('');
  Object.values(CARGO_SPECS).forEach((spec, i) => { out[i] = spec.label; });
  return out;
}

/**
 * `_climate_independent_cargo_labels` (cargotype.cpp:56) — 32 slots indexed by
 * `bitnum`, used by version 7+ GRFs. Same labels, different indexing; keeping
 * the two apart now means adding a climate is data rather than code.
 */
export function climateIndependentCargoTable(): string[] {
  const out: string[] = new Array<string>(32).fill('');
  for (const spec of Object.values(CARGO_SPECS)) out[spec.bitnum] = spec.label;
  return out;
}
