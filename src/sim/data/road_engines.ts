/**
 * Default road vehicle roster — exact port.
 *
 * Upstream: ref/openttd @ 15.3
 *   src/table/engines.h:673-767 (_orig_road_vehicle_info ROV rows)
 *   src/table/engines.h:223-311 (MR rows 116-203: intro/cargo/climates)
 *   src/table/pricebase.h:29 (PR_BUILD_VEHICLE_ROAD 14000), :57
 *   (PR_RUNNING_ROADVEH 1600)
 *
 * RV max_speed is in half-km/h-ish units (movement halves it); weight is
 * quarter-tons per upstream RV weight semantics.
 */

export interface RoadEngineSpec {
  id: number;
  name: string;
  costFactor: number;
  runningCostFactor: number;
  maxSpeed: number; // half-units
  capacity: number;
  weight: number; // 1/4 t
  power: number; // hp (×10 upstream scale for RVs)
  cargo: string;
  introDate: number;
  climates: number;
  /** EngineMiscFlag::RoadIsTram (engine_type.h:180) — set by a tram NewGRF (P8b).
   *  No default tram engines exist upstream; undefined = a normal road vehicle. */
  tram?: boolean;
}

const T = 1, A = 2, S = 4;
const TAS = T | A | S, TA = T | A;

type R = [id: number, name: string, cost: number, rc: number, speed: number, cap: number, w: number, p: number, cargo: string, intro: number, climates: number];

// ROV rows merged with MR rows (temperate/arctic/tropic subset; toyland P8)
const ROWS: readonly R[] = [
  [0, 'MPS Regal Bus', 120, 91, 112, 31, 42, 9, 'passengers', 3378, TAS],
  [1, 'Hereford Leopard Bus', 140, 128, 176, 35, 60, 12, 'passengers', 16071, TAS],
  [2, 'Foster Bus', 150, 178, 224, 37, 70, 15, 'passengers', 24107, TAS],
  [3, 'Foster MkII Superbus', 160, 240, 255, 40, 100, 25, 'passengers', 32142, TAS],
  [7, 'Balogh Coal Truck', 108, 90, 96, 20, 38, 12, 'coal', 5479, TA],
  [8, 'Uhl Coal Truck', 128, 168, 176, 25, 48, 22, 'coal', 20089, TA],
  [9, 'DW Coal Truck', 138, 240, 224, 28, 69, 45, 'coal', 33969, TA],
  [10, 'MPS Mail Truck', 115, 90, 96, 22, 38, 12, 'mail', 5479, TAS],
  [11, 'Reynard Mail Truck', 135, 168, 176, 28, 48, 22, 'mail', 21550, TAS],
  [12, 'Perry Mail Truck', 145, 240, 224, 30, 69, 45, 'mail', 35795, TAS],
  [16, 'Witcombe Oil Tanker', 110, 90, 96, 21, 38, 12, 'oil', 5479, TAS],
  [17, 'Foster Oil Tanker', 140, 168, 176, 25, 48, 22, 'oil', 19359, TAS],
  [18, 'Perry Oil Tanker', 150, 240, 224, 27, 69, 45, 'oil', 31047, TAS],
  [19, 'Talbott Livestock Van', 105, 90, 96, 14, 38, 12, 'livestock', 5479, TA],
  [20, 'Uhl Livestock Van', 130, 168, 176, 16, 48, 22, 'livestock', 21915, TA],
  [21, 'Foster Livestock Van', 140, 240, 224, 18, 69, 45, 'livestock', 37256, TA],
  [22, 'Balogh Goods Truck', 107, 90, 96, 14, 38, 12, 'goods', 5479, TAS],
  [23, 'Craighead Goods Truck', 130, 168, 176, 16, 48, 22, 'goods', 19724, TAS],
  [24, 'Goss Goods Truck', 140, 240, 224, 18, 69, 45, 'goods', 31047, TAS],
  [25, 'Hereford Grain Truck', 114, 90, 96, 20, 38, 12, 'grain', 5479, TAS],
  [26, 'Thomas Grain Truck', 133, 168, 176, 25, 48, 22, 'grain', 21185, TAS],
  [27, 'Goss Grain Truck', 143, 240, 224, 30, 69, 45, 'grain', 32873, TAS],
  [28, 'Witcombe Wood Truck', 118, 90, 96, 20, 38, 12, 'wood', 5479, TAS],
  [29, 'Foster Wood Truck', 137, 168, 176, 22, 48, 22, 'wood', 19724, TAS],
  [30, 'Moreland Wood Truck', 147, 240, 224, 24, 69, 45, 'wood', 35430, TAS],
  [31, 'MPS Iron Ore Truck', 121, 90, 96, 22, 38, 12, 'iron_ore', 5479, T],
  [32, 'Uhl Iron Ore Truck', 140, 168, 176, 25, 48, 22, 'iron_ore', 20820, T],
  [33, 'Chippy Iron Ore Truck', 150, 240, 224, 27, 69, 45, 'iron_ore', 33238, T],
  [34, 'Balogh Steel Truck', 112, 90, 96, 15, 38, 12, 'steel', 5479, T],
  [35, 'Uhl Steel Truck', 135, 168, 176, 18, 48, 22, 'steel', 21185, T],
  [36, 'Kelling Steel Truck', 145, 240, 224, 20, 69, 45, 'steel', 31777, T],
  [37, 'Balogh Armoured Truck', 145, 90, 96, 12, 38, 12, 'valuables', 5479, TAS],
  [38, 'Uhl Armoured Truck', 170, 168, 176, 15, 48, 22, 'valuables', 22281, TAS],
  [39, 'Foster Armoured Truck', 180, 240, 224, 16, 69, 45, 'valuables', 33603, TAS],
];

export const ROAD_ENGINES: readonly RoadEngineSpec[] = ROWS.map((r) => ({
  id: r[0],
  name: r[1],
  costFactor: r[2],
  runningCostFactor: r[3],
  maxSpeed: r[4],
  capacity: r[5],
  weight: r[6],
  power: r[7],
  cargo: r[8],
  introDate: r[9],
  climates: r[10],
}));

export const PR_BUILD_VEHICLE_ROAD = 14000;
export const PR_RUNNING_ROADVEH = 1600;

export function roadEngineBuyCost(spec: RoadEngineSpec, priceOf: (base: number) => number): number {
  return Math.floor((priceOf(PR_BUILD_VEHICLE_ROAD) * spec.costFactor) / 256);
}
