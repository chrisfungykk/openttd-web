/**
 * pU — vehicle-list sort / group / filter (GAP_SCREENS v2 backlog row 3,
 * `WID_VL_SORT_BY_PULLDOWN` / `SORT_ORDER` / `GROUP_BY_PULLDOWN` /
 * `FILTER_BY_CARGO`). Pure presentation over a row snapshot ⇒ no sim touch.
 */

import { describe, expect, it } from 'vitest';
import {
  buildVehicleList, displayName, filterVehicleRows, sortVehicleRows, vehicleAtLine,
  vehicleListLines, VehicleGroupBy, VehicleSort, VEHICLE_SORT_NAMES,
  VEHICLE_GROUP_BY_NAMES, type VehicleRow,
} from '../../src/ui/vehicle_list_sort';

function row(over: Partial<VehicleRow> & { id: number }): VehicleRow {
  return {
    text: `#${over.id}`, kind: 'train', name: '', age: 0, timeToLive: 0,
    profitThisYear: 0, profitLastYear: 0, capacity: 0, cargo: '', reliability: 100,
    maxSpeed: 0, model: 0, value: 0, length: 1, lateness: 0, sharedOrderId: 0,
    ...over,
  };
}

const ROWS: VehicleRow[] = [
  row({ id: 3, name: 'Zeta', age: 100, profitThisYear: 50, capacity: 10, cargo: 'coal', maxSpeed: 90, sharedOrderId: 1 }),
  row({ id: 1, name: 'Alpha', age: 300, profitThisYear: -20, capacity: 40, cargo: 'coal', maxSpeed: 60, sharedOrderId: 2 }),
  row({ id: 2, name: '', age: 200, profitThisYear: 50, capacity: 25, cargo: 'oil', maxSpeed: 120, sharedOrderId: 1 }),
];

const ids = (rs: readonly VehicleRow[]): number[] => rs.map((r) => r.id);

describe('pU sorters (vehicle_gui.cpp:1434-1552)', () => {
  it('the dropdown lists all 13 upstream criteria in order (:98-111)', () => {
    expect(VEHICLE_SORT_NAMES).toHaveLength(13);
    expect(VEHICLE_SORT_NAMES[0]).toBe('Number');
    expect(VEHICLE_SORT_NAMES[VehicleSort.TimetableDelay]).toBe('Timetable delay');
    expect(VEHICLE_GROUP_BY_NAMES).toHaveLength(2); // GB_NONE, GB_SHARED_ORDERS
  });

  it('sorts by number (VehicleNumberSorter, :1435)', () => {
    expect(ids(sortVehicleRows(ROWS, VehicleSort.Number))).toEqual([1, 2, 3]);
  });

  it('sorts by name naturally, unnamed vehicles under their default name (:1441)', () => {
    // Defaults are "train 2" etc.; "Alpha" < "train 2" < "Zeta" is not the
    // ordering — natural, case-insensitive compare gives Alpha, train 2, Zeta.
    expect(displayName(ROWS[2]!)).toBe('train 2');
    expect(ids(sortVehicleRows(ROWS, VehicleSort.Name))).toEqual([1, 2, 3]);
  });

  it('sorts by age, profit, capacity, max speed (:1459-1511)', () => {
    expect(ids(sortVehicleRows(ROWS, VehicleSort.Age))).toEqual([3, 2, 1]);
    expect(ids(sortVehicleRows(ROWS, VehicleSort.Capacity))).toEqual([3, 2, 1]);
    expect(ids(sortVehicleRows(ROWS, VehicleSort.MaxSpeed))).toEqual([1, 3, 2]);
  });

  it('falls back to the vehicle number on a tie (every sorter, :1435)', () => {
    // ids 2 and 3 both have profitThisYear 50 → the lower number wins.
    expect(ids(sortVehicleRows(ROWS, VehicleSort.ProfitThisYear))).toEqual([1, 2, 3]);
  });

  it('the sort-order arrow reverses the comparator but keeps ties by number', () => {
    expect(ids(sortVehicleRows(ROWS, VehicleSort.Age, true))).toEqual([1, 2, 3]);
    const tied = [row({ id: 5, age: 1 }), row({ id: 4, age: 1 })];
    expect(ids(sortVehicleRows(tied, VehicleSort.Age, true))).toEqual([4, 5]);
  });

  it('sorting does not mutate the input list', () => {
    const before = ids(ROWS);
    sortVehicleRows(ROWS, VehicleSort.Age);
    expect(ids(ROWS)).toEqual(before);
  });
});

describe('pU cargo filter (WID_VL_FILTER_BY_CARGO)', () => {
  it('null keeps everything; a cargo keeps only its carriers', () => {
    expect(filterVehicleRows(ROWS, null)).toHaveLength(3);
    expect(ids(filterVehicleRows(ROWS, 'coal'))).toEqual([3, 1]);
    expect(filterVehicleRows(ROWS, 'grain')).toEqual([]);
  });
});

describe('pU grouping (GroupBy, vehicle_gui_base.h:69-74)', () => {
  it('GB_NONE is a single unheaded section', () => {
    const s = buildVehicleList(ROWS, { groupBy: VehicleGroupBy.None });
    expect(s).toHaveLength(1);
    expect(s[0]!.header).toBeNull();
    expect(ids(s[0]!.rows)).toEqual([1, 2, 3]);
  });

  it('GB_SHARED_ORDERS splits by shared list, ordered by lowest vehicle number', () => {
    const s = buildVehicleList(ROWS, { groupBy: VehicleGroupBy.SharedOrders });
    expect(s.map((x) => x.header)).toEqual(['Shared orders #2', 'Shared orders #1']);
    expect(ids(s[0]!.rows)).toEqual([1]);
    expect(ids(s[1]!.rows)).toEqual([2, 3]);
  });

  it('vehicles with no shared list get their own labelled section', () => {
    const s = buildVehicleList([row({ id: 9 })], { groupBy: VehicleGroupBy.SharedOrders });
    expect(s[0]!.header).toBe('Not in a shared order list');
  });

  it('filter applies before grouping', () => {
    const s = buildVehicleList(ROWS, { groupBy: VehicleGroupBy.SharedOrders, cargo: 'oil' });
    expect(s).toHaveLength(1);
    expect(ids(s[0]!.rows)).toEqual([2]);
  });

  it('sorting applies within each group', () => {
    const s = buildVehicleList(ROWS, {
      groupBy: VehicleGroupBy.SharedOrders, sortBy: VehicleSort.MaxSpeed, descending: true,
    });
    expect(ids(s[1]!.rows)).toEqual([2, 3]); // 120 then 90
  });
});

describe('pU line flattening + click mapping', () => {
  it('ungrouped lines are the row texts in sorted order', () => {
    const s = buildVehicleList(ROWS, {});
    expect(vehicleListLines(s)).toEqual(['#1', '#2', '#3']);
  });

  it('grouped lines interleave headers and indented rows', () => {
    const s = buildVehicleList(ROWS, { groupBy: VehicleGroupBy.SharedOrders });
    expect(vehicleListLines(s)).toEqual([
      '— Shared orders #2 —', '  #1',
      '— Shared orders #1 —', '  #2', '  #3',
    ]);
  });

  it('a click on a header maps to null, on a row to that vehicle', () => {
    const s = buildVehicleList(ROWS, { groupBy: VehicleGroupBy.SharedOrders });
    expect(vehicleAtLine(s, 0)).toBeNull(); // header
    expect(vehicleAtLine(s, 1)!.id).toBe(1);
    expect(vehicleAtLine(s, 2)).toBeNull(); // header
    expect(vehicleAtLine(s, 4)!.id).toBe(3);
    expect(vehicleAtLine(s, 99)).toBeNull(); // out of range
  });

  it('ungrouped click indices line up 1:1 with the sorted rows', () => {
    const s = buildVehicleList(ROWS, { sortBy: VehicleSort.Age });
    expect(vehicleAtLine(s, 0)!.id).toBe(3);
    expect(vehicleAtLine(s, 2)!.id).toBe(1);
  });
});
