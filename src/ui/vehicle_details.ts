/**
 * UI2 — vehicle-details pane formatting (the "details" tab of OTTD's vehicle
 * window). Pure text formatting over a plain VehicleDetail snapshot, so each
 * detail row's wording is unit-testable independent of the pix window that draws
 * it. Presentation-only — no sim import (the app builds the snapshot), matching
 * the src/ui non-pix boundary.
 *
 * Upstream row order + wording: ref/openttd @ 15.3
 *   src/vehicle_gui.cpp:2587-2591  age / max-age + running cost per year
 *                                  (STR_VEHICLE_INFO_AGE_RUNNING_COST_YR / _AGE)
 *   src/vehicle_gui.cpp:2601       weight / power / max speed (train original-accel
 *                                  STR_VEHICLE_INFO_WEIGHT_POWER_MAX_SPEED)
 *   src/vehicle_gui.cpp:2620       profit this year / last year
 *                                  (STR_VEHICLE_INFO_PROFIT_THIS_YEAR_LAST_YEAR)
 *   src/vehicle_gui.cpp:2633       reliability + breakdowns-since-service
 *                                  (STR_VEHICLE_INFO_RELIABILITY_BREAKDOWNS)
 *   src/train_gui.cpp:446,458      total cargo-capacity header + per-cargo rows
 *                                  (STR_VEHICLE_DETAILS_TRAIN_TOTAL_CAPACITY*)
 *
 * Faithful subset: the realistic-accel max-TE variant (:2603), the feeder-share
 * footer (:464), and the per-cargo freight multiplier (:456) are outside this
 * snapshot (documented deferral).
 */

/** A per-cargo capacity total (train_gui.cpp:458). */
export interface CargoCapacity {
  cargo: string;
  amount: number;
}

/** A snapshot of a vehicle's details, computed by the app from the sim vehicle. */
export interface VehicleDetail {
  /** Vehicle age in whole game years. */
  ageYears: number;
  /** Design max age in years (spec base_life). */
  maxAgeYears: number;
  /** Running cost per game year, raw money. */
  runningCost: number;
  /** Consist max speed, km/h (0 = unpowered). */
  maxSpeed: number;
  /** Consist weight, tonnes. */
  weight: number;
  /** Consist power, hp. */
  power: number;
  /** Profit this game year, raw money. */
  profitThisYear: number;
  /** Profit last game year, raw money. */
  profitLastYear: number;
  /** Reliability as a whole percent (0-100). */
  reliability: number;
  /** Breakdowns since the last service. */
  breakdownsSince: number;
  /** Total capacity per cargo type (empty ⇒ no cargo capacity). */
  capacities: CargoCapacity[];
}

/** Signed money with a leading sign kept for negatives (profit can be red). */
function money(v: number): string {
  return v < 0 ? `-£${Math.abs(v)}` : `£${v}`;
}

/**
 * The detail rows in OTTD's draw order (age+cost, weight/power/speed, profit,
 * reliability, then the capacity header + one row per cargo).
 */
export function vehicleDetailLines(d: VehicleDetail): string[] {
  const lines: string[] = [
    // vehicle_gui.cpp:2587-2591
    `Age: ${d.ageYears} years (max ${d.maxAgeYears}) · Running cost: ${money(d.runningCost)}/yr`,
    // vehicle_gui.cpp:2601
    `Weight: ${d.weight} t · Power: ${d.power} hp · Max speed: ${d.maxSpeed} km/h`,
    // vehicle_gui.cpp:2620
    `Profit this year: ${money(d.profitThisYear)} (last year: ${money(d.profitLastYear)})`,
    // vehicle_gui.cpp:2633
    `Reliability: ${d.reliability}% · Breakdowns since service: ${d.breakdownsSince}`,
    // train_gui.cpp:446 header
    'Total capacity:',
  ];
  if (d.capacities.length === 0) {
    lines.push('  (no cargo capacity)');
  } else {
    // train_gui.cpp:458 per-cargo row
    for (const c of d.capacities) lines.push(`  ${c.cargo}: ${c.amount}`);
  }
  return lines;
}

/**
 * A lightweight vehicle-detail snapshot for road vehicles / ships / aircraft
 * (pD2). These managers don't track consist weight/power/profit/reliability the
 * way trains do, so their pane shows the fields that exist: type, state, speed,
 * cargo capacity, current load, and route length. vehicle_gui.cpp shows the same
 * per-type subset (RoadVehicle/Ship/Aircraft details are simpler than a train's).
 */
export interface SimpleVehicleDetail {
  /** 'Road' | 'Ship' | 'Aircraft'. */
  kind: string;
  name: string;
  /** Numeric sim state (matches the fleet-list wording). */
  state: number;
  maxSpeed: number;
  /** 'km/h' for ships, 'units' for aircraft speed-units. */
  speedUnit: string;
  /** Current cargo carried. */
  loaded: number;
  /** Number of stops in the route loop. */
  stops: number;
  crashed?: boolean;
  /** Per-cargo capacity (aircraft carry passengers + mail). */
  capacities: CargoCapacity[];
}

export function simpleVehicleDetailLines(d: SimpleVehicleDetail): string[] {
  const cap = d.capacities.length
    ? d.capacities.map((c) => `${c.cargo} ${c.amount}`).join(', ')
    : '(none)';
  return [
    `${d.kind}: ${d.name}${d.crashed ? ' · CRASHED' : ''}`,
    `State: ${d.state}`,
    `Max speed: ${d.maxSpeed} ${d.speedUnit}`,
    `Capacity: ${cap}`,
    `Loaded: ${d.loaded}`,
    `Route stops: ${d.stops}`,
  ];
}

/* --------------------------------------------------- pU servicing interval */

/**
 * Servicing-interval control (pU) — GAP_SCREENS v2 backlog row 2
 * (`WID_VD_INCREASE/DECREASE_SERVICING_INTERVAL`, `WID_VD_SERVICE_INTERVAL_DROPDOWN`,
 * `WID_VD_SERVICING_INTERVAL`).
 *
 * Upstream: `vehicle_gui.cpp:2711-2733` (the ± buttons and the units dropdown),
 * `:2519-2526` (the interval readout). The step is ±10, or ±5 with ctrl held
 * (`:2718`); the new value is clamped and posted as a **custom** interval
 * (`:2722-2725`) — so nudging the arrows always switches the vehicle off the
 * company default, exactly as upstream.
 *
 * Presentation-only: the clamp itself lives in the sim (`vehicle_manage.ts`,
 * spec 35 §2) and the change is applied by the `vehicle_service_int` command.
 */

/** The dropdown entries (`_service_interval_dropdown_calendar`, :2732). */
export const SERVICE_INTERVAL_UNITS: readonly string[] = ['Company default', 'Days', 'Percent'];

/** vehicle_gui.cpp:2718 — ±10 normally, ±5 with ctrl. */
export function serviceIntervalStep(ctrlPressed: boolean): number {
  return ctrlPressed ? 5 : 10;
}

/**
 * The value an arrow click should post: current ± step, clamped to the range
 * for the current units. `clamp` is the sim's `serviceIntervalClamped` (passed
 * in to keep this module sim-free). Returns null when the clamp leaves the
 * value unchanged — upstream returns early rather than posting (`:2723`).
 */
export function nextServiceInterval(
  current: number,
  increase: boolean,
  isPercent: boolean,
  ctrlPressed: boolean,
  clamp: (v: number, isPercent: boolean) => number,
): number | null {
  const mod = increase ? serviceIntervalStep(ctrlPressed) : -serviceIntervalStep(ctrlPressed);
  const next = clamp(current + mod, isPercent);
  return next === current ? null : next;
}

/**
 * The interval readout row (`STR_VEHICLE_DETAILS_SERVICING_INTERVAL_*`, :2525).
 * A non-custom vehicle shows the company default it inherited.
 */
export function serviceIntervalLine(
  interval: number,
  isCustom: boolean,
  isPercent: boolean,
): string {
  const value = isPercent ? `${interval}%` : `${interval} days`;
  return `Servicing interval: ${value}${isCustom ? '' : ' (company default)'}`;
}

/** The dropdown index for the vehicle's current units (:2733). */
export function serviceIntervalDropdownIndex(isCustom: boolean, isPercent: boolean): number {
  if (!isCustom) return 0;
  return isPercent ? 2 : 1;
}

/* ------------------------------------------------------ Q6 (spec 97 §6) */

/**
 * `WID_VD_DETAILS_*` — the train detail window's four tabs
 * (vehicle_gui.cpp, `TrainDetailsWindowTabs`).
 *
 * A train is the only vehicle type with tabs, because it is the only one with
 * a *consist*: the other three have one unit, so upstream shows their details
 * flat. That asymmetry is why this enum is train-specific rather than general.
 */
export enum TrainDetailTab {
  /** Per-unit cargo carried. */
  CargoCarried = 0,
  /** Per-unit name, age, running cost. */
  Info = 1,
  /** Per-unit capacity. */
  Capacity = 2,
  /** Whole-consist totals, one row per cargo. */
  TotalCargo = 3,
}

export const TRAIN_DETAIL_TAB_NAMES: readonly string[] = [
  'Cargo', 'Info', 'Capacity', 'Total cargo',
];

/** One unit of a consist, as the tabs read it. */
export interface ConsistPart {
  name: string;
  /** Days since built. */
  ageDays: number;
  /** Yearly running cost. */
  runningCost: number;
  cargo: string | null;
  capacity: number;
  /** Units currently aboard this part. */
  carried: number;
}

/**
 * The rows for one tab (`TrainDetailsCargoTab` and its three siblings).
 *
 * Every tab is a projection of the same consist, which is exactly why they are
 * one function over a tab id rather than four: a change to how a unit is
 * described has one place to land.
 */
export function trainDetailTabLines(parts: readonly ConsistPart[], tab: TrainDetailTab): string[] {
  if (parts.length === 0) return ['(empty consist)'];

  switch (tab) {
    case TrainDetailTab.CargoCarried:
      return parts.map((p, i) => (p.cargo === null || p.capacity === 0
        ? `${i + 1}. ${p.name}: no cargo`
        : `${i + 1}. ${p.name}: ${p.carried}/${p.capacity} ${p.cargo}`));

    case TrainDetailTab.Info:
      return parts.map((p, i) => `${i + 1}. ${p.name}  age ${Math.floor(p.ageDays / 365)}y  ${p.runningCost}/yr`);

    case TrainDetailTab.Capacity:
      return parts.map((p, i) => (p.capacity === 0
        ? `${i + 1}. ${p.name}: -`
        : `${i + 1}. ${p.name}: ${p.capacity} ${p.cargo ?? ''}`.trimEnd()));

    case TrainDetailTab.TotalCargo: {
      // One row per cargo across the whole consist — the tab that exists
      // because a 20-wagon train's per-unit list is unreadable.
      const totals = new Map<string, { carried: number; capacity: number }>();
      for (const p of parts) {
        if (p.cargo === null || p.capacity === 0) continue;
        const t = totals.get(p.cargo) ?? { carried: 0, capacity: 0 };
        t.carried += p.carried;
        t.capacity += p.capacity;
        totals.set(p.cargo, t);
      }
      if (totals.size === 0) return ['(no capacity)'];
      return [...totals.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([cargo, t]) => `${cargo}: ${t.carried}/${t.capacity}`);
    }
  }
}
