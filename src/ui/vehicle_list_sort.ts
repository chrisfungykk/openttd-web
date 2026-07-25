/**
 * Vehicle-list sorting / grouping / filtering (pU) — GAP_SCREENS v2 backlog
 * row 3 (`WID_VL_SORT_BY_PULLDOWN` / `SORT_ORDER` / `GROUP_BY_PULLDOWN` /
 * `FILTER_BY_CARGO`).
 *
 * Upstream: ref/openttd @ 15.3 (`14ec60f2`)
 *   src/vehicle_gui.cpp:56-70    the sorter function list (order = the dropdown)
 *   src/vehicle_gui.cpp:98-111   vehicle_group_none_sorter_names_calendar
 *   src/vehicle_gui.cpp:1434-1552 each sorter body
 *   src/vehicle_gui_base.h:69-74 GroupBy { GB_NONE, GB_SHARED_ORDERS }
 *
 * Pure + presentation-layer: operates on a flat row snapshot the app builds
 * from the sim, so no sim import and nothing here can affect determinism.
 *
 * Every upstream sorter falls back to `VehicleNumberSorter` on a tie
 * (`vehicle_gui.cpp:1434`), which is what makes the ordering stable.
 */

/** One vehicle as the list window sees it (the app fills this from the sim). */
export interface VehicleRow {
  /** Display text for the row. */
  text: string;
  /** 'train' | 'road' | 'ship' | 'aircraft'. */
  kind: string;
  /** Sim vehicle id — the `unitnumber` equivalent, and the tie-breaker. */
  id: number;
  /** Custom name, or '' when the vehicle has none (STR_VEHICLE_NAME default). */
  name: string;
  /** Vehicle age in days. */
  age: number;
  /** Remaining life in days (max_age − age) — VehicleTimeToLiveSorter. */
  timeToLive: number;
  profitThisYear: number;
  profitLastYear: number;
  /** Total cargo capacity across the consist — VehicleCargoSorter. */
  capacity: number;
  /** Cargo carried/carryable, for the cargo filter ('' = none). */
  cargo: string;
  /** Reliability 0..100 (%). */
  reliability: number;
  maxSpeed: number;
  /** Engine id — VehicleModelSorter. */
  model: number;
  /** Total purchase value of the consist — VehicleValueSorter. */
  value: number;
  /** Consist length in vehicle units — VehicleLengthSorter. */
  length: number;
  /** Signed lateness in ticks — VehicleTimetableDelaySorter. */
  lateness: number;
  /** Shared-order-list key (0 = not shared) — GB_SHARED_ORDERS grouping. */
  sharedOrderId: number;
}

/** Sort criteria, in the upstream dropdown order (vehicle_gui.cpp:98-111). */
export enum VehicleSort {
  Number = 0,
  Name = 1,
  Age = 2,
  ProfitThisYear = 3,
  ProfitLastYear = 4,
  Capacity = 5,
  Reliability = 6,
  MaxSpeed = 7,
  Model = 8,
  Value = 9,
  Length = 10,
  TimeToLive = 11,
  TimetableDelay = 12,
}

/** Dropdown labels, matching the STR_SORT_BY_* order (vehicle_gui.cpp:98-111). */
export const VEHICLE_SORT_NAMES: readonly string[] = [
  'Number', 'Name', 'Age', 'Profit this year', 'Profit last year',
  'Total capacity per cargo type', 'Reliability', 'Max speed', 'Model',
  'Value', 'Length', 'Time to live', 'Timetable delay',
];

/** GroupBy (vehicle_gui_base.h:69-74). */
export enum VehicleGroupBy {
  None = 0,
  SharedOrders = 1,
}

export const VEHICLE_GROUP_BY_NAMES: readonly string[] = ['Group by none', 'Group by shared orders'];

/** Natural comparison for names (StrNaturalCompare, vehicle_gui.cpp:1455). */
function naturalCompare(a: string, b: string): number {
  return a.localeCompare(b, 'en', { numeric: true, sensitivity: 'base' });
}

/** The display name a row sorts under: its custom name, else "<Kind> <id>". */
export function displayName(v: VehicleRow): string {
  return v.name !== '' ? v.name : `${v.kind} ${v.id}`;
}

/** The signed key each sorter compares; ties fall back to the vehicle number. */
function sortKey(v: VehicleRow, by: VehicleSort): number {
  switch (by) {
    case VehicleSort.Age: return v.age; // :1459
    case VehicleSort.ProfitThisYear: return v.profitThisYear; // :1466
    case VehicleSort.ProfitLastYear: return v.profitLastYear; // :1473
    case VehicleSort.Capacity: return v.capacity; // :1480
    case VehicleSort.Reliability: return v.reliability; // :1500
    case VehicleSort.MaxSpeed: return v.maxSpeed; // :1506
    case VehicleSort.Model: return v.model; // :1513
    case VehicleSort.Value: return v.value; // :1520
    case VehicleSort.Length: return v.length; // :1533
    case VehicleSort.TimeToLive: return v.timeToLive; // :1540
    case VehicleSort.TimetableDelay: return v.lateness; // :1547
    default: return v.id; // Number (:1435)
  }
}

/**
 * Sort a row list. `descending` is the `WID_VL_SORT_ORDER` arrow: upstream
 * reverses the comparator, keeping the number tie-break in the same direction.
 */
export function sortVehicleRows(
  rows: readonly VehicleRow[],
  by: VehicleSort,
  descending = false,
): VehicleRow[] {
  const out = [...rows];
  out.sort((a, b) => {
    let r: number;
    if (by === VehicleSort.Name) {
      r = naturalCompare(displayName(a), displayName(b)); // :1441
    } else {
      r = sortKey(a, by) - sortKey(b, by);
    }
    if (r === 0) return a.id - b.id; // VehicleNumberSorter tie-break
    return descending ? -r : r;
  });
  return out;
}

/**
 * `WID_VL_FILTER_BY_CARGO`: keep only rows carrying/able to carry `cargo`.
 * A null/empty filter is the upstream "all cargoes" entry.
 */
export function filterVehicleRows(rows: readonly VehicleRow[], cargo: string | null): VehicleRow[] {
  if (!cargo) return [...rows];
  return rows.filter((v) => v.cargo === cargo);
}

/** A rendered list section: an optional header plus its rows. */
export interface VehicleListSection {
  header: string | null;
  rows: VehicleRow[];
}

/**
 * Group + sort + filter in the upstream order: filter, then group, then sort
 * within each group (`BuildVehicleList` → `SortVehicleList`). GB_NONE yields a
 * single unheaded section; GB_SHARED_ORDERS one section per shared order list,
 * ordered by the lowest vehicle number in each (so the output stays stable).
 */
export function buildVehicleList(
  rows: readonly VehicleRow[],
  opts: { sortBy?: VehicleSort; descending?: boolean; groupBy?: VehicleGroupBy; cargo?: string | null } = {},
): VehicleListSection[] {
  const by = opts.sortBy ?? VehicleSort.Number;
  const desc = opts.descending ?? false;
  const filtered = filterVehicleRows(rows, opts.cargo ?? null);

  if ((opts.groupBy ?? VehicleGroupBy.None) === VehicleGroupBy.None) {
    return [{ header: null, rows: sortVehicleRows(filtered, by, desc) }];
  }

  const groups = new Map<number, VehicleRow[]>();
  for (const v of filtered) {
    const key = v.sharedOrderId;
    const g = groups.get(key);
    if (g) g.push(v);
    else groups.set(key, [v]);
  }
  const keys = [...groups.keys()].sort((a, b) => {
    const la = Math.min(...groups.get(a)!.map((v) => v.id));
    const lb = Math.min(...groups.get(b)!.map((v) => v.id));
    return la - lb;
  });
  return keys.map((k) => ({
    header: k === 0 ? 'Not in a shared order list' : `Shared orders #${k}`,
    rows: sortVehicleRows(groups.get(k)!, by, desc),
  }));
}

/** Flatten sections to display strings (headers prefixed, rows indented). */
export function vehicleListLines(sections: readonly VehicleListSection[]): string[] {
  const out: string[] = [];
  for (const s of sections) {
    if (s.header !== null) out.push(`— ${s.header} —`);
    for (const r of s.rows) out.push(s.header === null ? r.text : `  ${r.text}`);
  }
  return out;
}

/**
 * Map a flattened line index back to the vehicle it renders, or null for a
 * group header (so a header click is a no-op, as upstream).
 */
export function vehicleAtLine(
  sections: readonly VehicleListSection[],
  line: number,
): VehicleRow | null {
  let i = 0;
  for (const s of sections) {
    if (s.header !== null) {
      if (i === line) return null;
      i++;
    }
    for (const r of s.rows) {
      if (i === line) return r;
      i++;
    }
  }
  return null;
}
