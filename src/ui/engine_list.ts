/**
 * Buy-vehicle engine list model (U4, spec 50 §1-§3) — pure.
 *
 * Ports the eleven engine sorters (`build_vehicle_gui.cpp:112-440`), the
 * per-type criteria table (`:491-540`), the cargo filter, and the
 * purchase-info panel rows (`:623-940`).
 *
 * The window works over a flat `EngineRow` the app projects from whichever
 * roster it is showing, so one model serves all four vehicle types (and stays
 * sim-free — the `src/ui/pix` boundary).
 */

/** Vehicle type, in upstream's `VehicleType` order (vehicle_type.h). */
export enum VehType {
  Train = 0,
  Road = 1,
  Ship = 2,
  Aircraft = 3,
}

/** The engine facts the list + panel need. */
export interface EngineRow {
  /** Roster index — upstream's `list_position`, the universal tie-break. */
  id: number;
  name: string;
  /** Purchase cost in money units (already through the price pipeline). */
  cost: number;
  /** Display max speed. */
  speed: number;
  /** Power in hp; 0 where the type has none (ships/aircraft/wagons). */
  power: number;
  /** Weight in tons. */
  weight: number;
  /** Running cost per year in money units. */
  runningCost: number;
  /** Default cargo capacity. */
  capacity: number;
  /** Cargo carried, or null for a pure engine. */
  cargo: string | null;
  /** Days since 1920-01-01 (our rosters' `introDate`). */
  introDate: number;
  /** Max reliability, 0..65535 as upstream stores it. */
  reliability: number;
  /** Service life in years. */
  lifeYears: number;
  /** Rail type name, for the panel's railtype row (trains only). */
  railType?: string;
  /**
   * Rail wagons sort as a separate block after the engines
   * (`TrainEnginesThenWagonsSorter`, build_vehicle_gui.cpp:340-349). Undefined
   * for every non-rail type.
   */
  isWagon?: boolean;
}

/** `EngineSortType` — the criteria, in `_engine_sort_listing` order. */
export enum EngineSort {
  EngineId = 0,
  Cost = 1,
  Speed = 2,
  Power = 3,
  TractiveEffort = 4,
  IntroDate = 5,
  Name = 6,
  RunningCost = 7,
  PowerVsRunningCost = 8,
  Reliability = 9,
  Capacity = 10,
}

export const ENGINE_SORT_NAMES: readonly string[] = [
  'Engine ID', 'Cost', 'Max speed', 'Power', 'Tractive effort',
  'Intro date', 'Name', 'Running cost', 'Power/run cost', 'Reliability',
  'Cargo capacity',
];

/**
 * Which criteria each vehicle type offers (`_engine_sort_listing`,
 * build_vehicle_gui.cpp:491-540). Ships and aircraft have no power, so they
 * drop power / tractive effort / power-vs-running-cost.
 */
export function sortCriteriaFor(type: VehType): EngineSort[] {
  const all = [
    EngineSort.EngineId, EngineSort.Cost, EngineSort.Speed, EngineSort.Power,
    EngineSort.TractiveEffort, EngineSort.IntroDate, EngineSort.Name,
    EngineSort.RunningCost, EngineSort.PowerVsRunningCost, EngineSort.Reliability,
    EngineSort.Capacity,
  ];
  if (type === VehType.Train || type === VehType.Road) return all;
  return all.filter((s) =>
    s !== EngineSort.Power && s !== EngineSort.TractiveEffort
    && s !== EngineSort.PowerVsRunningCost);
}

/**
 * `ToPercent16` (core/math_func.hpp:296-300) — upstream renders a uint16
 * fraction as `i * 101 >> 16`, *not* `i * 100 / 65535`. They disagree by a
 * point over much of the range: `RELIABILITY_START` (0x7ae0) is 48% by
 * upstream's formula — the value its own comment states (breakdown.ts:20) — and
 * 47% by the naive one. Every reliability readout in the GUI uses this.
 */
export function toPercent16(i: number): number {
  return (i * 101) >> 16;
}

/**
 * `GetDisplayMaxTractiveEffort` — `weight * 10 * te_coefficient / 256`. Our
 * specs carry no per-engine coefficient, so this is the default 0.3·256 = 76
 * case (spec 50 §6).
 */
export const TE_COEFFICIENT = 76;
export function tractiveEffort(weight: number): number {
  return Math.floor((weight * 10 * TE_COEFFICIENT) / 256);
}

/**
 * One comparison under a criterion, *before* direction is applied. Returns a
 * negative/zero/positive number in upstream's `r = va - vb` sense.
 *
 * `PowerVsRunningCost` is excluded — its rule is not a plain difference
 * (build_vehicle_gui.cpp:278-310) and lives in `compareEngines`.
 */
function rawCompare(a: EngineRow, b: EngineRow, sort: EngineSort): number {
  switch (sort) {
    case EngineSort.Cost: return a.cost - b.cost;
    case EngineSort.Speed: return a.speed - b.speed;
    case EngineSort.Power: return a.power - b.power;
    case EngineSort.TractiveEffort:
      return tractiveEffort(a.weight) - tractiveEffort(b.weight);
    case EngineSort.IntroDate: return a.introDate - b.introDate;
    case EngineSort.Name: return a.name.localeCompare(b.name);
    case EngineSort.RunningCost: return a.runningCost - b.runningCost;
    case EngineSort.Reliability: return a.reliability - b.reliability;
    case EngineSort.Capacity: return a.capacity - b.capacity;
    case EngineSort.EngineId:
    default: return a.id - b.id;
  }
}

/**
 * The full comparison, direction included. Returns <0 when `a` sorts first.
 *
 * Two upstream properties matter and are pinned by the oracle:
 *  - every sorter falls back to `EngineNumberSorter` on a tie (`:136` et al),
 *    which is what makes the order total;
 *  - direction flips the *comparison*, not the list — so descending is not the
 *    reverse of ascending for tied entries, which keep their id order.
 */
export function compareEngines(
  a: EngineRow, b: EngineRow, sort: EngineSort, ascending: boolean,
): number {
  const dir = ascending ? 1 : -1;
  if (sort === EngineSort.PowerVsRunningCost) {
    // build_vehicle_gui.cpp:278-310, verbatim in structure.
    const ra = a.runningCost;
    const rb = b.runningCost;
    if (ra === 0) {
      if (rb === 0) {
        if (a.power === b.power) return a.id - b.id;
        return dir * (a.power - b.power);
      }
      return -1; // `!_engine_sort_direction` — a free-to-run engine wins outright
    }
    if (rb === 0) return 1;
    const va = a.power / ra;
    const vb = b.power / rb;
    // Both powerless: upstream falls back to the *reversed* running-cost sorter
    // (`:307`) to preserve the old wagon ordering.
    if (va === 0 && vb === 0) return dir * (rb - ra);
    if (va === vb) return a.id - b.id;
    return dir * (va < vb ? -1 : 1);
  }
  const r = rawCompare(a, b, sort);
  if (r === 0) return a.id - b.id; // EngineNumberSorter tie-break
  return dir * r;
}

/**
 * Sort a copy of the list.
 *
 * Rail lists are sorted in **two blocks** — engines first, then wagons
 * (build_vehicle_gui.cpp:1437-1446 runs `TrainEnginesThenWagonsSorter` and then
 * two `EngList_SortPartial` calls, one per block). The engine/wagon split is
 * *not* affected by the sort direction: upstream forces
 * `_engine_sort_direction = false` for that first pass (`:1438`), so wagons stay
 * after engines even in a descending list.
 */
export function sortEngines(
  rows: readonly EngineRow[], sort: EngineSort, ascending = true,
): EngineRow[] {
  const cmp = (a: EngineRow, b: EngineRow): number => compareEngines(a, b, sort, ascending);
  const engines = rows.filter((e) => !e.isWagon).sort(cmp);
  const wagons = rows.filter((e) => e.isWagon).sort(cmp);
  return [...engines, ...wagons];
}

/** `CargoFilterCriteria` (cargotype.h). */
export const CF_ANY = '*';
export const CF_NONE = '-';

/**
 * Filter by cargo (`CF_ANY` everything, `CF_NONE` engines that carry nothing,
 * else engines carrying that cargo) and by the hidden set
 * (build_vehicle_gui.cpp:1460 — hidden engines are skipped unless shown).
 */
export function filterEngines(
  rows: readonly EngineRow[],
  cargo: string,
  hidden: ReadonlySet<number>,
  showHidden: boolean,
): EngineRow[] {
  return rows.filter((e) => {
    if (!showHidden && hidden.has(e.id)) return false;
    if (cargo === CF_ANY) return true;
    if (cargo === CF_NONE) return e.cargo === null;
    return e.cargo === cargo;
  });
}

/** The cargo options offered, derived from the roster (plus ANY / NONE). */
export function cargoFilterOptions(
  rows: readonly EngineRow[],
): { label: string; value: string }[] {
  const cargos = [...new Set(rows.map((e) => e.cargo).filter((c): c is string => c !== null))];
  cargos.sort();
  return [
    { label: 'All cargo types', value: CF_ANY },
    { label: 'None', value: CF_NONE },
    ...cargos.map((c) => ({ label: c, value: c })),
  ];
}

/** A displayed list row: name plus the criterion the list is sorted by. */
export function engineListLine(
  e: EngineRow,
  sort: EngineSort,
  money: (n: number) => string = (n) => `£${n.toLocaleString()}`,
): string {
  switch (sort) {
    case EngineSort.Cost: return `${e.name}  ${money(e.cost)}`;
    case EngineSort.Speed: return `${e.name}  ${e.speed} km/h`;
    case EngineSort.Power: return `${e.name}  ${e.power} hp`;
    case EngineSort.TractiveEffort: return `${e.name}  ${tractiveEffort(e.weight)} kN`;
    case EngineSort.RunningCost: return `${e.name}  ${money(e.runningCost)}/yr`;
    case EngineSort.Capacity: return `${e.name}  ${e.capacity}`;
    case EngineSort.Reliability:
      return `${e.name}  ${toPercent16(e.reliability)}%`;
    default: return e.name;
  }
}

/** Days-since-1920 → calendar year (our rosters' `introDate` convention). */
export function introYear(introDate: number): number {
  return 1920 + Math.floor(introDate / 365);
}

/**
 * The purchase-info panel rows (`DrawVehiclePurchaseInfo`,
 * build_vehicle_gui.cpp:623-940). Rows upstream omits per type are omitted
 * here too: no railtype outside trains, no power/tractive effort for ships and
 * aircraft, and no running-cost row when the engine has none.
 */
export function purchaseInfoLines(
  e: EngineRow,
  type: VehType,
  money: (n: number) => string = (n) => `£${n.toLocaleString()}`,
): string[] {
  const out: string[] = [];
  out.push(`Cost: ${money(e.cost)}   Weight: ${e.weight} t`);
  if (type === VehType.Train && e.railType) out.push(`Railtype: ${e.railType}`);
  const hasPower = type === VehType.Train || type === VehType.Road;
  if (hasPower) {
    out.push(`Speed: ${e.speed} km/h   Power: ${e.power} hp`);
    out.push(`Max. tractive effort: ${tractiveEffort(e.weight)} kN`);
  } else {
    out.push(`Speed: ${e.speed} km/h`);
  }
  if (e.runningCost !== 0) out.push(`Running cost: ${money(e.runningCost)}/yr`);
  out.push(`Capacity: ${e.capacity}${e.cargo ? ` ${e.cargo}` : ''}`);
  out.push(`Design: ${introYear(e.introDate)}   Life: ${e.lifeYears} years`);
  out.push(`Reliability: ${toPercent16(e.reliability)}%`);
  return out;
}

// ---- hidden-engine set (spec 50 §2) -------------------------------------

const HIDDEN_KEY = 'ottd.hiddenEngines';

/**
 * `WID_BV_SHOW_HIDE` hides an engine from the purchase list. Upstream stores it
 * per company in the savegame; we have no NewGRF variants and one company, so
 * it is a presentation-only preference — never in the sim hash. A corrupt store
 * is dropped rather than thrown on (the V5 mask policy).
 */
export function loadHiddenEngines(): Set<number> {
  try {
    const raw = localStorage.getItem(HIDDEN_KEY);
    if (!raw) return new Set();
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((n): n is number => typeof n === 'number'));
  } catch {
    return new Set();
  }
}

export function saveHiddenEngines(hidden: ReadonlySet<number>): void {
  try {
    localStorage.setItem(HIDDEN_KEY, JSON.stringify([...hidden]));
  } catch {
    /* storage disabled — the preference stays in memory for this session */
  }
}

/** Toggle one engine's hidden flag, returning the new set. */
export function toggleHidden(hidden: ReadonlySet<number>, id: number): Set<number> {
  const next = new Set(hidden);
  if (!next.delete(id)) next.add(id);
  return next;
}
