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
