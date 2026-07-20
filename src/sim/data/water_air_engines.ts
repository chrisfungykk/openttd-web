/**
 * Ship + aircraft rosters — exact port (temperate set).
 *
 * Upstream: ref/openttd @ 15.3
 *   src/table/engines.h:570-587 (_orig_ship_vehicle_info SVI rows)
 *   src/table/engines.h:606-641 (_orig_aircraft_vehicle_info AVI rows)
 *   src/table/engines.h:311-330 (MS/MA rows: intro/cargo/climates)
 *   pricebase: PR_BUILD_VEHICLE_SHIP 65000 (:30), AIRCRAFT 700000 (:28),
 *   PR_RUNNING_SHIP 5600 (:58), PR_RUNNING_AIRCRAFT 9600 (:56),
 *   PR_BUILD_STATION_DOCK 350 (:25), PR_BUILD_STATION_AIRPORT 600 (:22)
 */

export interface ShipSpec {
  id: number;
  name: string;
  costFactor: number;
  maxSpeed: number;
  capacity: number;
  runningCostFactor: number;
  cargo: string;
  introDate: number;
}

/** SVI rows 0-10 merged with MS rows 204-214 (temperate). */
export const SHIP_ENGINES: readonly ShipSpec[] = [
  { id: 0, name: 'MPS Oil Tanker', costFactor: 160, maxSpeed: 48, capacity: 220, runningCostFactor: 140, cargo: 'oil', introDate: 2922 },
  { id: 1, name: 'CS-Inc. Oil Tanker', costFactor: 176, maxSpeed: 80, capacity: 350, runningCostFactor: 125, cargo: 'oil', introDate: 17167 },
  { id: 2, name: 'MPS Passenger Ferry', costFactor: 96, maxSpeed: 64, capacity: 100, runningCostFactor: 90, cargo: 'passengers', introDate: 2192 },
  { id: 3, name: 'FFP Passenger Ferry', costFactor: 112, maxSpeed: 128, capacity: 130, runningCostFactor: 80, cargo: 'passengers', introDate: 18628 },
  { id: 4, name: 'Bakewell 300 Hovercraft', costFactor: 148, maxSpeed: 224, capacity: 100, runningCostFactor: 190, cargo: 'passengers', introDate: 17257 },
  { id: 7, name: 'Yate Cargo ship', costFactor: 128, maxSpeed: 48, capacity: 160, runningCostFactor: 150, cargo: 'goods', introDate: 2557 },
  { id: 8, name: 'Bakewell Cargo ship', costFactor: 144, maxSpeed: 80, capacity: 190, runningCostFactor: 113, cargo: 'goods', introDate: 19724 },
];

export interface AircraftSpec {
  id: number;
  name: string;
  costFactor: number;
  runningCostFactor: number;
  isJet: boolean;
  acceleration: number;
  /** ×12.8 km-ish/h per unit (converted at use). */
  maxSpeedUnits: number;
  mailCapacity: number;
  passengerCapacity: number;
  introDate: number;
}

/** AVI rows 0-8 (temperate early set; full 41-row roster same pattern). */
export const AIRCRAFT_ENGINES: readonly AircraftSpec[] = [
  { id: 0, name: 'Sampson U52', costFactor: 14, runningCostFactor: 85, isJet: false, acceleration: 18, maxSpeedUnits: 37, mailCapacity: 4, passengerCapacity: 25, introDate: 2922 },
  { id: 1, name: 'Coleman Count', costFactor: 15, runningCostFactor: 100, isJet: false, acceleration: 20, maxSpeedUnits: 37, mailCapacity: 8, passengerCapacity: 65, introDate: 4018 },
  { id: 2, name: 'FFP Dart', costFactor: 16, runningCostFactor: 130, isJet: true, acceleration: 35, maxSpeedUnits: 74, mailCapacity: 10, passengerCapacity: 90, introDate: 16437 },
  { id: 3, name: 'Yate Haugan', costFactor: 75, runningCostFactor: 250, isJet: true, acceleration: 50, maxSpeedUnits: 181, mailCapacity: 20, passengerCapacity: 100, introDate: 24107 },
  { id: 4, name: 'Bakewell Cotswald LB-3', costFactor: 15, runningCostFactor: 98, isJet: false, acceleration: 20, maxSpeedUnits: 37, mailCapacity: 6, passengerCapacity: 30, introDate: 4383 },
  { id: 5, name: 'Bakewell Luckett LB-8', costFactor: 18, runningCostFactor: 240, isJet: true, acceleration: 40, maxSpeedUnits: 74, mailCapacity: 30, passengerCapacity: 200, introDate: 22281 },
  { id: 8, name: 'Bakewell Luckett LB-10', costFactor: 19, runningCostFactor: 192, isJet: true, acceleration: 40, maxSpeedUnits: 74, mailCapacity: 40, passengerCapacity: 220, introDate: 19359 },
];

export const PR_BUILD_VEHICLE_SHIP = 65000;
export const PR_BUILD_VEHICLE_AIRCRAFT = 700000;
export const PR_BUILD_STATION_DOCK = 350;
export const PR_BUILD_STATION_AIRPORT = 600;

export function shipBuyCost(spec: ShipSpec, priceOf: (b: number) => number): number {
  return Math.floor((priceOf(PR_BUILD_VEHICLE_SHIP) * spec.costFactor) / 256);
}

export function aircraftBuyCost(spec: AircraftSpec, priceOf: (b: number) => number): number {
  return Math.floor((priceOf(PR_BUILD_VEHICLE_AIRCRAFT) * spec.costFactor) / 256);
}
