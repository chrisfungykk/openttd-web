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

/** N1 (spec 79): the four landscapes, in `LandscapeType` order. */
export type Landscape = 'temperate' | 'arctic' | 'tropic' | 'toyland';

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

  // ---- N1 (spec 79): the non-temperate cargoes (cargo_const.h:68-94) ----
  // Note the *shared bitnums*: wheat/maize sit in slot 6 with grain, and
  // gold/diamonds in slot 10 with valuables. The bitnum is the
  // climate-independent translation slot (spec 70 §3), which is how a GRF
  // written for "slot 6" works in every climate. The payments differ, so these
  // are separate specs rather than renames — maize pays 4322, wheat 4778.
  wheat: { id: 'wheat', weight: 16, initialPayment: 4778, transitPeriods: [4, 40], freight: true,
    label: 'WHEA', bitnum: 6, classes: CargoClass.Bulk | CargoClass.Potable },
  maize: { id: 'maize', weight: 16, initialPayment: 4322, transitPeriods: [4, 40], freight: true,
    label: 'MAIZ', bitnum: 6, classes: CargoClass.Bulk | CargoClass.Potable },
  gold: { id: 'gold', weight: 8, initialPayment: 5802, transitPeriods: [10, 40], freight: true,
    label: 'GOLD', bitnum: 10, classes: CargoClass.Armoured },
  diamonds: { id: 'diamonds', weight: 2, initialPayment: 5802, transitPeriods: [10, 255], freight: true,
    label: 'DIAM', bitnum: 10, classes: CargoClass.Armoured },
  paper: { id: 'paper', weight: 16, initialPayment: 5461, transitPeriods: [7, 60], freight: true,
    label: 'PAPR', bitnum: 11, classes: CargoClass.PieceGoods },
  food: { id: 'food', weight: 16, initialPayment: 5688, transitPeriods: [0, 30], freight: true,
    label: 'FOOD', bitnum: 12,
    classes: CargoClass.Express | CargoClass.Refrigerated | CargoClass.Potable },
  fruit: { id: 'fruit', weight: 16, initialPayment: 4209, transitPeriods: [0, 15], freight: true,
    label: 'FRUT', bitnum: 13,
    classes: CargoClass.Bulk | CargoClass.Refrigerated | CargoClass.Potable },
  copper_ore: { id: 'copper_ore', weight: 16, initialPayment: 4892, transitPeriods: [12, 255], freight: true,
    label: 'CORE', bitnum: 14, classes: CargoClass.Bulk | CargoClass.NonPotable },
  water: { id: 'water', weight: 16, initialPayment: 4664, transitPeriods: [20, 80], freight: true,
    label: 'WATR', bitnum: 15, classes: CargoClass.Liquid | CargoClass.Potable },
  rubber: { id: 'rubber', weight: 16, initialPayment: 4437, transitPeriods: [2, 20], freight: true,
    label: 'RUBR', bitnum: 16, classes: CargoClass.Liquid | CargoClass.NonPotable },
  sugar: { id: 'sugar', weight: 16, initialPayment: 4437, transitPeriods: [20, 255], freight: true,
    label: 'SUGR', bitnum: 17, classes: CargoClass.Bulk | CargoClass.Potable },
  toys: { id: 'toys', weight: 2, initialPayment: 5574, transitPeriods: [25, 255], freight: true,
    label: 'TOYS', bitnum: 18, classes: CargoClass.PieceGoods },
  batteries: { id: 'batteries', weight: 4, initialPayment: 4322, transitPeriods: [2, 30], freight: true,
    label: 'BATT', bitnum: 19, classes: CargoClass.PieceGoods },
  sweets: { id: 'sweets', weight: 5, initialPayment: 6144, transitPeriods: [8, 40], freight: true,
    label: 'SWET', bitnum: 20, classes: CargoClass.Express },
  toffee: { id: 'toffee', weight: 16, initialPayment: 4778, transitPeriods: [14, 60], freight: true,
    label: 'TOFF', bitnum: 21, classes: CargoClass.Bulk },
  cola: { id: 'cola', weight: 16, initialPayment: 4892, transitPeriods: [5, 75], freight: true,
    label: 'COLA', bitnum: 22, classes: CargoClass.Liquid },
  candyfloss: { id: 'candyfloss', weight: 16, initialPayment: 5005, transitPeriods: [10, 25], freight: true,
    label: 'CTCD', bitnum: 23, classes: CargoClass.Bulk },
  bubbles: { id: 'bubbles', weight: 1, initialPayment: 5077, transitPeriods: [20, 80], freight: true,
    label: 'BUBL', bitnum: 24, classes: CargoClass.PieceGoods },
  plastic: { id: 'plastic', weight: 16, initialPayment: 4664, transitPeriods: [30, 255], freight: true,
    label: 'PLST', bitnum: 25, classes: CargoClass.Liquid },
  fizzy_drinks: { id: 'fizzy_drinks', weight: 2, initialPayment: 6250, transitPeriods: [30, 50], freight: true,
    label: 'FZDR', bitnum: 26, classes: CargoClass.PieceGoods },

  // Subtropic oil and wood are *separate entries with the same label* — a
  // second `_default_cargo` row differing only in payment (cargo_const.h:64,
  // :73). Keying by label alone would give tropic maps the temperate payment
  // and under-reward the whole subtropic economy (spec 79 §1).
  oil_tropic: { id: 'oil_tropic', weight: 16, initialPayment: 4892, transitPeriods: [25, 255], freight: true,
    label: 'OIL_', bitnum: 3, classes: CargoClass.Liquid | CargoClass.NonPotable },
  wood_tropic: { id: 'wood_tropic', weight: 16, initialPayment: 7964, transitPeriods: [15, 255], freight: true,
    label: 'WOOD', bitnum: 7, classes: CargoClass.PieceGoods },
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

/**
 * Cargo id for a four-character label, or null (`GetCargoTypeByLabel`).
 *
 * N1: two labels are **not unique** across the full table — subtropic oil and
 * wood are second `_default_cargo` rows sharing `OIL_`/`WOOD` with the
 * temperate ones and differing only in payment (spec 79 §1). Pass the landscape
 * to resolve to the entry that climate actually carries; without one the
 * temperate entry wins, which is the historical behaviour and correct for every
 * label that is unique.
 */
export function cargoByLabel(label: string, landscape?: Landscape): string | null {
  if (landscape !== undefined) {
    for (const id of CLIMATE_CARGO[landscape]) {
      if (id !== '' && CARGO_SPECS[id]?.label === label) return id;
    }
    return null;
  }
  for (const spec of Object.values(CARGO_SPECS)) {
    if (spec.label === label) return spec.id;
  }
  return null;
}

/* ------------------------------------------------------- N1 (spec 79) */

/**
 * `_default_climate_cargo` (cargo_const.h:103-110) — the twelve cargo slots each
 * climate offers, in slot order.
 *
 * An empty slot is upstream's void entry (`CT_INVALID`, indices 33/34): slot 11
 * is unused in temperate and slot 8 in arctic. `oil_tropic` and `wood_tropic`
 * are upstream's *second* rows for those labels, which pay more — see spec 79
 * §1 for why keying by label alone silently under-rewards a tropic economy.
 */
export const CLIMATE_CARGO: Record<Landscape, readonly string[]> = {
  temperate: [
    'passengers', 'coal', 'mail', 'oil', 'livestock', 'goods',
    'grain', 'wood', 'iron_ore', 'steel', 'valuables', '',
  ],
  arctic: [
    'passengers', 'coal', 'mail', 'oil', 'livestock', 'goods',
    'wheat', 'wood', '', 'paper', 'gold', 'food',
  ],
  tropic: [
    'passengers', 'rubber', 'mail', 'oil_tropic', 'fruit', 'goods',
    'maize', 'wood_tropic', 'copper_ore', 'water', 'diamonds', 'food',
  ],
  toyland: [
    'passengers', 'sugar', 'mail', 'toys', 'batteries', 'sweets',
    'toffee', 'cola', 'candyfloss', 'bubbles', 'plastic', 'fizzy_drinks',
  ],
};

/** The cargo ids a climate actually offers (the void slots dropped). */
export function cargoesForClimate(landscape: Landscape): string[] {
  return CLIMATE_CARGO[landscape].filter((c) => c !== '');
}

/**
 * `MixedCargoType` (cargo_type.h:81-86) — a cargo a table entry names *by role*,
 * because which one it is depends on the climate.
 *
 * Upstream resolves these with `GetActiveCargoLabel` over an ordered candidate
 * list (newgrf.cpp:630-638): the first candidate the active climate carries
 * wins. That is what makes one `farm` row produce grain in temperate, wheat in
 * arctic and maize in tropic without three rows — and reading the placeholder
 * as a literal cargo gives an arctic farm a cargo its climate does not have.
 */
export const MIXED_CARGO: Record<string, readonly string[]> = {
  'mixed:grain': ['grain', 'wheat', 'maize'],
  'mixed:livestock': ['livestock', 'fruit'],
  'mixed:valuables': ['valuables', 'gold', 'diamonds'],
  // Not upstream `MixedCargoType` values: oil and wood vary by climate through
  // a *shared label* instead (two `_default_cargo` rows, differing only in
  // payment — spec 79 §1). Upstream resolves them by looking the label up in
  // the active climate, which is the same operation, so they go through the
  // same mechanism here rather than getting a parallel one.
  'mixed:oil': ['oil', 'oil_tropic'],
  'mixed:wood': ['wood', 'wood_tropic'],
};

/** Whether an id is a mixed-cargo placeholder rather than a real cargo. */
export function isMixedCargo(id: string): boolean {
  return id in MIXED_CARGO;
}

/**
 * Resolve a (possibly mixed) cargo id against a climate.
 *
 * `GetActiveCargoLabel` (newgrf.cpp:626-642) walks the candidates in order and
 * takes the first the climate carries. A plain cargo passes through; a
 * placeholder with no candidate in this climate returns null, which is how a
 * spec says "this cargo does not exist here".
 */
export function resolveCargo(id: string, landscape: Landscape): string | null {
  const candidates = MIXED_CARGO[id];
  if (candidates === undefined) return climateHasCargo(landscape, id) ? id : null;
  for (const c of candidates) if (climateHasCargo(landscape, c)) return c;
  return null;
}

/** Whether a climate carries a cargo at all. */
export function climateHasCargo(landscape: Landscape, cargo: string): boolean {
  return CLIMATE_CARGO[landscape].includes(cargo);
}

/**
 * `_climate_dependent_cargo_labels` (cargotype.cpp:49) — 12 slots indexed by
 * *cargo index*, used by GRFs below version 7. A slot the climate does not
 * have holds `CT_INVALID`, which we spell as the empty string.
 *
 * N1: this is now genuinely per-climate. Before the non-temperate rosters
 * existed it read the first twelve specs in declaration order, which happened
 * to be the temperate roster; with 30 specs declared that coincidence is gone,
 * so it reads the roster table.
 */
export function climateDependentCargoTable(landscape: Landscape = 'temperate'): string[] {
  return CLIMATE_CARGO[landscape].map((id) => (id === '' ? '' : CARGO_SPECS[id]?.label ?? ''));
}

/**
 * `_climate_independent_cargo_labels` (cargotype.cpp:56) — 32 slots indexed by
 * `bitnum`, used by version 7+ GRFs.
 *
 * "Climate-independent" names the *indexing*, not the contents:
 * `SetupCargoForClimate` (cargotype.cpp:71-101) fills **both** tables from the
 * active climate's roster, and a bitnum no active cargo claims stays
 * `CT_INVALID`. The difference between the two is that a bitnum means the same
 * thing in every climate, so a GRF written for "slot 6" gets grain, wheat or
 * maize as appropriate — where a *slot* index means whatever that climate put
 * there.
 *
 * N1: before the non-temperate rosters this walked every declared spec, which
 * was the same thing while only temperate existed. It is not any more — walking
 * all 30 would tell a temperate GRF that slot 16 is rubber, a cargo the map
 * cannot carry, and the shared slots (6, 10) would resolve to whichever entry
 * happened to be declared last.
 */
export function climateIndependentCargoTable(landscape: Landscape = 'temperate'): string[] {
  const out: string[] = new Array<string>(32).fill('');
  for (const id of cargoesForClimate(landscape)) {
    const spec = CARGO_SPECS[id];
    if (spec) out[spec.bitnum] = spec.label;
  }
  return out;
}
