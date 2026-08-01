/**
 * U4 oracles — the buy-vehicle engine list + vehicle-view models (spec 50).
 * Ports of build_vehicle_gui.cpp:112-440 (the sorters), :491-540 (the per-type
 * criteria table), :278-310 (`EnginePowerVsRunningCostSorter`), :623-940
 * (`DrawVehiclePurchaseInfo`), and vehicle_widget.h:14-33 (`WID_VV_*`).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import {
  sortEngines, compareEngines, filterEngines, cargoFilterOptions, engineListLine,
  purchaseInfoLines, sortCriteriaFor, tractiveEffort, introYear,
  loadHiddenEngines, saveHiddenEngines, toggleHidden,
  toPercent16,
  EngineSort, ENGINE_SORT_NAMES, CF_ANY, CF_NONE, VehType, TE_COEFFICIENT,
  type EngineRow,
} from '../../src/ui/engine_list';
import {
  vehicleActions, vehicleViewLines, vehicleViewTitle, FollowCam,
} from '../../src/ui/vehicle_view';

const eng = (over: Partial<EngineRow> & { id: number }): EngineRow => ({
  name: `E${over.id}`,
  cost: 100,
  speed: 100,
  power: 500,
  weight: 50,
  runningCost: 200,
  capacity: 40,
  cargo: 'coal',
  introDate: 0,
  reliability: 0x7ae0,
  lifeYears: 20,
  ...over,
});

describe('sort criteria per vehicle type (build_vehicle_gui.cpp:491-540)', () => {
  it('trains and road vehicles offer all eleven', () => {
    expect(sortCriteriaFor(VehType.Train)).toHaveLength(11);
    expect(sortCriteriaFor(VehType.Road)).toHaveLength(11);
    expect(ENGINE_SORT_NAMES).toHaveLength(11);
  });

  it('ships and aircraft drop power, tractive effort and power/run-cost', () => {
    for (const t of [VehType.Ship, VehType.Aircraft]) {
      const c = sortCriteriaFor(t);
      expect(c).toHaveLength(8);
      expect(c).not.toContain(EngineSort.Power);
      expect(c).not.toContain(EngineSort.TractiveEffort);
      expect(c).not.toContain(EngineSort.PowerVsRunningCost);
    }
  });

  it('engine id is always first (upstream lists it first for every type)', () => {
    for (const t of [VehType.Train, VehType.Road, VehType.Ship, VehType.Aircraft]) {
      expect(sortCriteriaFor(t)[0]).toBe(EngineSort.EngineId);
    }
  });
});

describe('sorters (build_vehicle_gui.cpp:112-440)', () => {
  it('sorts by each plain criterion ascending', () => {
    const rows = [eng({ id: 2, cost: 300 }), eng({ id: 1, cost: 100 }), eng({ id: 3, cost: 200 })];
    expect(sortEngines(rows, EngineSort.Cost).map((e) => e.id)).toEqual([1, 3, 2]);
    expect(sortEngines(rows, EngineSort.EngineId).map((e) => e.id)).toEqual([1, 2, 3]);
  });

  it('descending flips the comparison', () => {
    const rows = [eng({ id: 1, speed: 100 }), eng({ id: 2, speed: 300 }), eng({ id: 3, speed: 200 })];
    expect(sortEngines(rows, EngineSort.Speed, false).map((e) => e.id)).toEqual([2, 3, 1]);
  });

  it('every sorter falls back to the engine id on a tie (EngineNumberSorter)', () => {
    // Three engines with an identical cost: id order must survive.
    const rows = [eng({ id: 3, cost: 50 }), eng({ id: 1, cost: 50 }), eng({ id: 2, cost: 50 })];
    expect(sortEngines(rows, EngineSort.Cost).map((e) => e.id)).toEqual([1, 2, 3]);
  });

  it('direction does NOT reverse tied entries — the id tie-break is absolute', () => {
    const rows = [eng({ id: 3, cost: 50 }), eng({ id: 1, cost: 50 }), eng({ id: 2, cost: 50 })];
    // Upstream flips the comparison, not the list, so ties keep ascending ids.
    expect(sortEngines(rows, EngineSort.Cost, false).map((e) => e.id)).toEqual([1, 2, 3]);
  });

  it('sorts by name and by intro date', () => {
    const rows = [
      eng({ id: 1, name: 'Zebra', introDate: 300 }),
      eng({ id: 2, name: 'Alpha', introDate: 100 }),
    ];
    expect(sortEngines(rows, EngineSort.Name).map((e) => e.id)).toEqual([2, 1]);
    expect(sortEngines(rows, EngineSort.IntroDate).map((e) => e.id)).toEqual([2, 1]);
  });

  it('sorts by tractive effort, which derives from weight', () => {
    const rows = [eng({ id: 1, weight: 90 }), eng({ id: 2, weight: 30 })];
    expect(sortEngines(rows, EngineSort.TractiveEffort).map((e) => e.id)).toEqual([2, 1]);
    // weight * 10 * 76 / 256
    expect(tractiveEffort(90)).toBe(Math.floor((90 * 10 * TE_COEFFICIENT) / 256));
  });

  it('sortEngines does not mutate its input', () => {
    const rows = [eng({ id: 2 }), eng({ id: 1 })];
    sortEngines(rows, EngineSort.EngineId);
    expect(rows.map((e) => e.id)).toEqual([2, 1]);
  });

  it('the order is total: sorting a shuffled list is stable across runs', () => {
    const rows = [5, 3, 1, 4, 2].map((id) => eng({ id, cost: id % 2 === 0 ? 10 : 10 }));
    const a = sortEngines(rows, EngineSort.Cost).map((e) => e.id);
    const b = sortEngines([...rows].reverse(), EngineSort.Cost).map((e) => e.id);
    expect(a).toEqual(b);
  });
});

describe('TrainEnginesThenWagonsSorter (build_vehicle_gui.cpp:340-349, :1437-1446)', () => {
  it('wagons sort as a block after the engines, whatever the criterion', () => {
    const rows = [
      eng({ id: 1, cost: 900, isWagon: true }),
      eng({ id: 2, cost: 100 }),
      eng({ id: 3, cost: 50, isWagon: true }),
      eng({ id: 4, cost: 800 }),
    ];
    // Cheapest first *within* each block; wagons never rise above an engine.
    expect(sortEngines(rows, EngineSort.Cost).map((e) => e.id)).toEqual([2, 4, 3, 1]);
  });

  it('the split survives a descending sort (upstream forces dir=false, :1438)', () => {
    const rows = [
      eng({ id: 1, cost: 900, isWagon: true }),
      eng({ id: 2, cost: 100 }),
      eng({ id: 4, cost: 800 }),
    ];
    expect(sortEngines(rows, EngineSort.Cost, false).map((e) => e.id)).toEqual([4, 2, 1]);
  });

  it('a list with no wagon flag is one block (road/ship/aircraft)', () => {
    const rows = [eng({ id: 2, cost: 100 }), eng({ id: 1, cost: 50 })];
    expect(sortEngines(rows, EngineSort.Cost).map((e) => e.id)).toEqual([1, 2]);
  });
});

describe('EnginePowerVsRunningCostSorter (build_vehicle_gui.cpp:278-310)', () => {
  const sortPvR = (rows: EngineRow[], asc = true): number[] =>
    sortEngines(rows, EngineSort.PowerVsRunningCost, asc).map((e) => e.id);

  it('ranks by power / running cost', () => {
    const rows = [
      eng({ id: 1, power: 100, runningCost: 100 }), // 1.0
      eng({ id: 2, power: 400, runningCost: 100 }), // 4.0
      eng({ id: 3, power: 200, runningCost: 100 }), // 2.0
    ];
    expect(sortPvR(rows)).toEqual([1, 3, 2]);
  });

  it('a zero running cost wins outright, in either direction (:289-296)', () => {
    const free = eng({ id: 9, power: 1, runningCost: 0 });
    const paid = eng({ id: 1, power: 999, runningCost: 10 });
    expect(sortPvR([paid, free])).toEqual([9, 1]);
    expect(sortPvR([paid, free], false)).toEqual([9, 1]);
  });

  it('two zero-cost engines compare on power, tie-breaking on id (:290-294)', () => {
    const rows = [
      eng({ id: 1, power: 100, runningCost: 0 }),
      eng({ id: 2, power: 300, runningCost: 0 }),
      eng({ id: 3, power: 100, runningCost: 0 }),
    ];
    expect(sortPvR(rows)).toEqual([1, 3, 2]);
  });

  it('two powerless engines fall back to the REVERSED running cost (:307)', () => {
    // Wagons: no power, so upstream orders them by descending running cost to
    // keep the old wagon ordering.
    const rows = [
      eng({ id: 1, power: 0, runningCost: 10 }),
      eng({ id: 2, power: 0, runningCost: 90 }),
    ];
    expect(sortPvR(rows)).toEqual([2, 1]);
  });

  it('equal ratios tie-break on the engine id (:308)', () => {
    const rows = [
      eng({ id: 3, power: 200, runningCost: 100 }),
      eng({ id: 1, power: 400, runningCost: 200 }),
    ];
    expect(sortPvR(rows)).toEqual([1, 3]);
  });

  it('compareEngines is antisymmetric for this criterion', () => {
    const a = eng({ id: 1, power: 100, runningCost: 50 });
    const b = eng({ id: 2, power: 300, runningCost: 50 });
    const ab = compareEngines(a, b, EngineSort.PowerVsRunningCost, true);
    const ba = compareEngines(b, a, EngineSort.PowerVsRunningCost, true);
    expect(Math.sign(ab)).toBe(-Math.sign(ba));
  });
});

describe('cargo filter + hidden engines (build_vehicle_gui.cpp:1460)', () => {
  const rows = [
    eng({ id: 1, cargo: 'coal' }),
    eng({ id: 2, cargo: 'passengers' }),
    eng({ id: 3, cargo: null }),
  ];

  it('CF_ANY passes everything, CF_NONE only cargo-less engines', () => {
    expect(filterEngines(rows, CF_ANY, new Set(), false).map((e) => e.id)).toEqual([1, 2, 3]);
    expect(filterEngines(rows, CF_NONE, new Set(), false).map((e) => e.id)).toEqual([3]);
  });

  it('a cargo id passes only engines carrying it', () => {
    expect(filterEngines(rows, 'coal', new Set(), false).map((e) => e.id)).toEqual([1]);
    expect(filterEngines(rows, 'nope', new Set(), false)).toEqual([]);
  });

  it('hidden engines are skipped unless show-hidden is on', () => {
    const hidden = new Set([2]);
    expect(filterEngines(rows, CF_ANY, hidden, false).map((e) => e.id)).toEqual([1, 3]);
    expect(filterEngines(rows, CF_ANY, hidden, true).map((e) => e.id)).toEqual([1, 2, 3]);
  });

  it('the cargo options are ANY + NONE + the roster cargoes, sorted, deduped', () => {
    const opts = cargoFilterOptions([...rows, eng({ id: 4, cargo: 'coal' })]);
    expect(opts.map((o) => o.value)).toEqual([CF_ANY, CF_NONE, 'coal', 'passengers']);
  });
});

describe('list line + purchase info (build_vehicle_gui.cpp:623-940)', () => {
  const money = (n: number): string => `$${n}`;

  it('the list line shows the sorted-by figure', () => {
    const e = eng({ id: 1, name: 'Kirby', cost: 5000, speed: 88, power: 300, capacity: 40 });
    expect(engineListLine(e, EngineSort.Cost, money)).toBe('Kirby  $5000');
    expect(engineListLine(e, EngineSort.Speed, money)).toBe('Kirby  88 km/h');
    expect(engineListLine(e, EngineSort.Power, money)).toBe('Kirby  300 hp');
    expect(engineListLine(e, EngineSort.EngineId, money)).toBe('Kirby');
  });

  it('a rail engine panel has the railtype row and both power rows', () => {
    const lines = purchaseInfoLines(
      eng({ id: 1, railType: 'Rail' }), VehType.Train, money,
    );
    expect(lines.some((l) => l.startsWith('Railtype:'))).toBe(true);
    expect(lines.some((l) => l.includes('Power:'))).toBe(true);
    expect(lines.some((l) => l.startsWith('Max. tractive effort:'))).toBe(true);
  });

  it('a road vehicle drops the railtype row but keeps power (:679-700)', () => {
    const lines = purchaseInfoLines(eng({ id: 1 }), VehType.Road, money);
    expect(lines.some((l) => l.startsWith('Railtype:'))).toBe(false);
    expect(lines.some((l) => l.includes('Power:'))).toBe(true);
  });

  it('ships and aircraft drop power and tractive effort too', () => {
    for (const t of [VehType.Ship, VehType.Aircraft]) {
      const lines = purchaseInfoLines(eng({ id: 1 }), t, money);
      expect(lines.some((l) => l.includes('Power:'))).toBe(false);
      expect(lines.some((l) => l.startsWith('Max. tractive effort:'))).toBe(false);
      expect(lines.some((l) => l.startsWith('Speed:'))).toBe(true);
    }
  });

  it('a free-to-run engine has no running-cost row (:664-668)', () => {
    const lines = purchaseInfoLines(eng({ id: 1, runningCost: 0 }), VehType.Train, money);
    expect(lines.some((l) => l.startsWith('Running cost:'))).toBe(false);
  });

  it('reliability renders through ToPercent16 (math_func.hpp:296-300)', () => {
    // `i * 101 >> 16`, not `i * 100 / 65535`: RELIABILITY_START (0x7ae0) is the
    // 48% its own upstream comment states, where the naive formula says 47%.
    expect(toPercent16(0x7ae0)).toBe(48);
    expect(Math.floor((0x7ae0 * 100) / 65535)).toBe(47); // the wrong one
    expect(toPercent16(0)).toBe(0);
    expect(toPercent16(65535)).toBe(100);
    const lines = purchaseInfoLines(eng({ id: 1, reliability: 0x7ae0 }), VehType.Ship, money);
    expect(lines.some((l) => l === 'Reliability: 48%')).toBe(true);
  });

  it('introYear converts days-since-1920', () => {
    expect(introYear(0)).toBe(1920);
    expect(introYear(365 * 30)).toBe(1950);
  });
});

describe('hidden-engine store', () => {
  beforeEach(() => {
    const data = new Map<string, string>();
    (globalThis as unknown as { localStorage: Storage }).localStorage = {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => void data.set(k, v),
      removeItem: (k: string) => void data.delete(k),
      clear: () => data.clear(),
      key: () => null,
      length: 0,
    } as unknown as Storage;
  });

  it('round-trips through storage', () => {
    saveHiddenEngines(new Set([1, 4]));
    expect([...loadHiddenEngines()].sort()).toEqual([1, 4]);
  });

  it('toggles an id on and off without mutating the input', () => {
    const a = new Set([1]);
    const b = toggleHidden(a, 2);
    expect([...b].sort()).toEqual([1, 2]);
    expect([...toggleHidden(b, 1)]).toEqual([2]);
    expect([...a]).toEqual([1]); // untouched
  });

  it('a corrupt store yields an empty set rather than throwing', () => {
    localStorage.setItem('ottd.hiddenEngines', '{not json');
    expect(loadHiddenEngines().size).toBe(0);
    localStorage.setItem('ottd.hiddenEngines', '{"a":1}');
    expect(loadHiddenEngines().size).toBe(0);
  });
});

describe('vehicle view (vehicle_widget.h:14-33)', () => {
  it('every type gets the shared actions', () => {
    for (const t of [VehType.Train, VehType.Road, VehType.Ship, VehType.Aircraft]) {
      const ids = vehicleActions(t).map((a) => a.id);
      for (const shared of ['startStop', 'locate', 'depot', 'orders', 'details', 'clone']) {
        expect(ids).toContain(shared);
      }
    }
  });

  it('WID_VV_SELECT_REFIT_TURN: road vehicles show turn-around instead of refit', () => {
    const road = vehicleActions(VehType.Road).map((a) => a.id);
    expect(road).toContain('turn');
    expect(road).not.toContain('refit');
    const ship = vehicleActions(VehType.Ship).map((a) => a.id);
    expect(ship).toContain('refit');
    expect(ship).not.toContain('turn');
  });

  it('WID_VV_FORCE_PROCEED_SEL: only trains get the reverse action', () => {
    expect(vehicleActions(VehType.Train).map((a) => a.id)).toContain('reverse');
    for (const t of [VehType.Road, VehType.Ship, VehType.Aircraft]) {
      expect(vehicleActions(t).map((a) => a.id)).not.toContain('reverse');
    }
  });

  it('every action has a tooltip', () => {
    for (const a of vehicleActions(VehType.Train)) expect(a.tooltip.length).toBeGreaterThan(0);
  });

  it('the status rows report position, speed, profit and reliability', () => {
    const lines = vehicleViewLines({
      id: 3, type: VehType.Train, name: 'Train #3', x: 10, y: 20,
      speed: 64, status: 'Running', profitThisYear: 1234, reliability: 0x7ae0,
    }, (n) => `$${n}`);
    expect(lines[0]).toBe('Running');
    expect(lines).toContain('Speed: 64 km/h');
    expect(lines).toContain('Profit this year: $1234');
    expect(lines).toContain('Reliability: 48%');
    expect(lines).toContain('Position: 10, 20');
  });

  it('the caption is the vehicle name (WID_VV_CAPTION)', () => {
    expect(vehicleViewTitle({ name: 'Train #7' })).toBe('Train #7');
  });
});

describe('FollowCam', () => {
  it('starts inactive, follows, and stops', () => {
    const f = new FollowCam();
    expect(f.active).toBe(false);
    expect(f.id).toBeNull();
    f.follow(VehType.Ship, 12);
    expect(f.active).toBe(true);
    expect(f.id).toBe(12);
    expect(f.type).toBe(VehType.Ship);
    f.stop();
    expect(f.active).toBe(false);
  });

  it('following a second vehicle replaces the first', () => {
    const f = new FollowCam();
    f.follow(VehType.Train, 1);
    f.follow(VehType.Road, 2);
    expect(f.id).toBe(2);
    expect(f.type).toBe(VehType.Road);
  });
});
