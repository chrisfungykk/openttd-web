/**
 * Default rail vehicle roster — exact port of upstream tables.
 *
 * Upstream: ref/openttd @ 15.3
 *   src/table/engines.h:413-538 (_orig_rail_vehicle_info, RVI rows)
 *   src/table/engines.h:102-224 (_orig_engine_info, MT/MM/MW rows 0-115)
 *   src/table/pricebase.h:26-27,53-55 (PR_BUILD_VEHICLE_TRAIN 400000,
 *   PR_BUILD_VEHICLE_WAGON 2000, PR_RUNNING_TRAIN_* 5600/5200/4800)
 *   src/engine.cpp:317-350 + src/economy.cpp:949-963:
 *   buy cost = (_price[base] * cost_factor) >> 8
 *
 * Speed unit: 1 = 1/1.6 mph (km-ish/h). Intro: days since 1920-01-01.
 */

export enum RailVehType {
  SingleHead = 0, // G
  MultiHead = 1, // M (dual head)
  Wagon = 2, // W
}

export enum EngineClass {
  Steam = 0,
  Diesel = 1,
  Electric = 2,
  Monorail = 3,
  Maglev = 4,
}

export enum RunningCostClass {
  Steam = 0, // PR_RUNNING_TRAIN_STEAM 5600
  Diesel = 1, // PR_RUNNING_TRAIN_DIESEL 5200
  Electric = 2, // PR_RUNNING_TRAIN_ELECTRIC 4800
  None = 3, // wagons
}

/** Climate bits. */
export const CLIMATE_T = 1;
export const CLIMATE_A = 2;
export const CLIMATE_S = 4;
export const CLIMATE_Y = 8;

export interface RailEngineSpec {
  id: number;
  name: string;
  vehType: RailVehType;
  costFactor: number;
  /** km-ish/h (1 unit = 1/1.6 mph); 0 for wagons (no limit). */
  maxSpeed: number;
  power: number; // hp
  weight: number; // tons
  runningCostFactor: number;
  runningCostClass: RunningCostClass;
  capacity: number;
  railType: number; // RailType enum: 0 rail, 1 electric, 2 mono, 3 maglev
  engClass: EngineClass;
  /** Days since 1920-01-01. */
  introDate: number;
  lifeLength: number; // years
  baseLife: number; // years
  cargo: string | null;
  climates: number;
  isMU: boolean;
}

type Row = [
  id: number, name: string, veh: 'G' | 'M' | 'W', cost: number, speed: number,
  power: number, weight: number, rc: number, rcc: 'S' | 'D' | 'E' | 'W',
  cap: number, rt: 'R' | 'C' | 'O' | 'L', ec: 'S' | 'D' | 'E' | 'N' | 'V' | 'A',
  intro: number, life: number, baseLife: number, cargo: string | null, climates: number,
];

const T = CLIMATE_T, A = CLIMATE_A, S = CLIMATE_S, Y = CLIMATE_Y;
const TASY = T | A | S | Y, TAS = T | A | S, TA = T | A, AS = A | S;

// engines.h:419-538 (RVI) merged with :107-224 (MT/MM/MW)
const ROWS: readonly Row[] = [
  [0, 'Kirby Paul Tank (Steam)', 'G', 7, 64, 300, 47, 50, 'S', 0, 'R', 'S', 1827, 15, 30, null, T],
  [1, 'MJS 250 (Diesel)', 'G', 8, 80, 600, 65, 65, 'D', 0, 'R', 'D', 12784, 22, 30, null, AS],
  [2, 'Ploddyphut Choo-Choo', 'G', 10, 72, 400, 85, 90, 'S', 0, 'R', 'S', 9497, 20, 50, null, Y],
  [3, 'Powernaut Choo-Choo', 'G', 15, 96, 900, 130, 130, 'S', 0, 'R', 'S', 11688, 20, 30, null, Y],
  [4, 'Mightymover Choo-Choo', 'G', 19, 112, 1000, 140, 145, 'S', 0, 'R', 'S', 16802, 20, 30, null, Y],
  [5, 'Ploddyphut Diesel', 'G', 16, 120, 1400, 95, 125, 'D', 0, 'R', 'D', 18993, 20, 30, null, Y],
  [6, 'Powernaut Diesel', 'G', 20, 152, 2000, 120, 135, 'D', 0, 'R', 'D', 20820, 20, 30, null, Y],
  [7, 'Wills 2-8-0 (Steam)', 'G', 14, 88, 1100, 145, 130, 'S', 0, 'R', 'S', 8766, 20, 30, null, AS],
  [8, "Chaney 'Jubilee' (Steam)", 'G', 13, 112, 1000, 131, 120, 'S', 0, 'R', 'S', 5114, 21, 30, null, T],
  [9, "Ginzu 'A4' (Steam)", 'G', 19, 128, 1200, 162, 140, 'S', 0, 'R', 'S', 5479, 20, 30, null, T],
  [10, "SH '8P' (Steam)", 'G', 22, 144, 1600, 170, 130, 'S', 0, 'R', 'S', 12419, 23, 25, null, T],
  [11, 'Manley-Morel DMU (Diesel)', 'M', 11, 112, 600, 32, 85, 'D', 38, 'R', 'D', 13149, 12, 30, 'passengers', T],
  [12, "'Dash' (Diesel)", 'M', 14, 120, 700, 38, 70, 'D', 40, 'R', 'D', 23376, 15, 35, 'passengers', T],
  [13, "SH/Hendry '25' (Diesel)", 'G', 15, 128, 1250, 72, 95, 'D', 0, 'R', 'D', 14976, 18, 28, null, T],
  [14, "UU '37' (Diesel)", 'G', 17, 144, 1750, 101, 120, 'D', 0, 'R', 'D', 14245, 20, 30, null, T],
  [15, "Floss '47' (Diesel)", 'G', 18, 160, 2580, 112, 140, 'D', 0, 'R', 'D', 15341, 22, 33, null, T],
  [16, 'CS 4000 (Diesel)', 'G', 23, 96, 4000, 150, 135, 'D', 0, 'R', 'D', 14976, 20, 25, null, AS],
  [17, 'CS 2400 (Diesel)', 'G', 16, 112, 2400, 120, 105, 'D', 0, 'R', 'D', 16437, 20, 30, null, AS],
  [18, 'Centennial (Diesel)', 'G', 30, 112, 6600, 207, 155, 'D', 0, 'R', 'D', 18993, 22, 30, null, AS],
  [19, 'Kelling 3100 (Diesel)', 'G', 18, 104, 1500, 110, 105, 'D', 0, 'R', 'D', 13880, 22, 30, null, AS],
  [20, 'Turner Turbo (Diesel)', 'M', 35, 160, 3500, 95, 205, 'D', 0, 'R', 'D', 20454, 22, 30, null, AS],
  [21, 'MJS 1000 (Diesel)', 'G', 21, 104, 2200, 120, 145, 'D', 0, 'R', 'D', 16071, 22, 30, null, AS],
  [22, "SH '125' (Diesel)", 'M', 20, 200, 4500, 70, 190, 'D', 4, 'R', 'D', 20820, 20, 25, 'mail', T],
  [23, "SH '30' (Electric)", 'G', 26, 160, 3600, 84, 180, 'E', 0, 'C', 'E', 16437, 23, 30, null, T],
  [24, "SH '40' (Electric)", 'G', 30, 176, 5000, 82, 205, 'E', 0, 'C', 'E', 19359, 23, 80, null, T],
  [25, "'T.I.M.' (Electric)", 'M', 40, 240, 7000, 90, 240, 'E', 0, 'C', 'E', 23376, 25, 30, null, T],
  [26, "'AsiaStar' (Electric)", 'M', 43, 264, 8000, 95, 250, 'E', 0, 'C', 'E', 26298, 25, 50, null, T],
  [27, 'Passenger Carriage', 'W', 247, 0, 0, 25, 0, 'W', 40, 'R', 'A', 1827, 20, 50, 'passengers', TASY],
  [28, 'Mail Van', 'W', 228, 0, 0, 21, 0, 'W', 30, 'R', 'A', 1827, 20, 50, 'mail', TASY],
  [29, 'Coal Truck', 'W', 176, 0, 0, 18, 0, 'W', 30, 'R', 'A', 1827, 20, 50, 'coal', TA],
  [30, 'Oil Tanker', 'W', 200, 0, 0, 24, 0, 'W', 30, 'R', 'A', 1827, 20, 50, 'oil', TAS],
  [31, 'Livestock Van', 'W', 192, 0, 0, 20, 0, 'W', 25, 'R', 'A', 1827, 20, 50, 'livestock', TA],
  [32, 'Goods Van', 'W', 190, 0, 0, 21, 0, 'W', 25, 'R', 'A', 1827, 20, 50, 'goods', TAS],
  [33, 'Grain Hopper', 'W', 182, 0, 0, 19, 0, 'W', 30, 'R', 'A', 1827, 20, 50, 'grain', TAS],
  [34, 'Wood Truck', 'W', 181, 0, 0, 16, 0, 'W', 30, 'R', 'A', 1827, 20, 50, 'wood', TAS],
  [35, 'Iron Ore Hopper', 'W', 179, 0, 0, 19, 0, 'W', 30, 'R', 'A', 1827, 20, 50, 'iron_ore', T],
  [36, 'Steel Truck', 'W', 196, 0, 0, 18, 0, 'W', 20, 'R', 'A', 1827, 20, 50, 'steel', T],
  [37, 'Armoured Van', 'W', 255, 0, 0, 30, 0, 'W', 20, 'R', 'A', 1827, 20, 50, 'valuables', TAS],
  [38, 'Food Van', 'W', 191, 0, 0, 22, 0, 'W', 25, 'R', 'A', 1827, 20, 50, 'food', AS],
  [39, 'Paper Truck', 'W', 196, 0, 0, 18, 0, 'W', 20, 'R', 'A', 1827, 20, 50, 'paper', A],
  [40, 'Copper Ore Hopper', 'W', 179, 0, 0, 19, 0, 'W', 30, 'R', 'A', 1827, 20, 50, 'copper_ore', S],
  [41, 'Water Tanker', 'W', 199, 0, 0, 25, 0, 'W', 25, 'R', 'A', 1827, 20, 50, 'water', S],
  [42, 'Fruit Truck', 'W', 182, 0, 0, 18, 0, 'W', 25, 'R', 'A', 1827, 20, 50, 'fruit', S],
  [43, 'Rubber Truck', 'W', 185, 0, 0, 19, 0, 'W', 21, 'R', 'A', 1827, 20, 50, 'rubber', S],
  [44, 'Sugar Truck', 'W', 176, 0, 0, 19, 0, 'W', 30, 'R', 'A', 1827, 20, 50, 'sugar', Y],
  [45, 'Candyfloss Hopper', 'W', 178, 0, 0, 20, 0, 'W', 30, 'R', 'A', 1827, 20, 50, 'cotton_candy', Y],
  [46, 'Toffee Hopper', 'W', 192, 0, 0, 20, 0, 'W', 30, 'R', 'A', 1827, 20, 50, 'toffee', Y],
  [47, 'Bubble Van', 'W', 190, 0, 0, 21, 0, 'W', 20, 'R', 'A', 1827, 20, 50, 'bubbles', Y],
  [48, 'Cola Tanker', 'W', 182, 0, 0, 24, 0, 'W', 25, 'R', 'A', 1827, 20, 50, 'cola', Y],
  [49, 'Sweet Van', 'W', 181, 0, 0, 21, 0, 'W', 25, 'R', 'A', 1827, 20, 50, 'candy', Y],
  [50, 'Toy Van', 'W', 183, 0, 0, 21, 0, 'W', 20, 'R', 'A', 1827, 20, 50, 'toys', Y],
  [51, 'Battery Truck', 'W', 196, 0, 0, 18, 0, 'W', 22, 'R', 'A', 1827, 20, 50, 'batteries', Y],
  [52, 'Fizzy Drink Truck', 'W', 193, 0, 0, 18, 0, 'W', 25, 'R', 'A', 1827, 20, 50, 'fizzy_drinks', Y],
  [53, 'Plastic Truck', 'W', 191, 0, 0, 18, 0, 'W', 30, 'R', 'A', 1827, 20, 50, 'plastic', Y],
  // Monorail
  [54, "'X2001' (Electric)", 'G', 52, 304, 9000, 95, 230, 'E', 0, 'O', 'N', 28490, 20, 50, null, TAS],
  [55, "'Millennium Z1' (Electric)", 'M', 60, 336, 10000, 85, 240, 'E', 25, 'O', 'N', 31047, 20, 50, 'passengers', TAS],
  [56, 'Wizzowow Z99', 'G', 53, 320, 5000, 95, 230, 'E', 0, 'O', 'N', 28855, 20, 50, null, Y],
  [57, 'Passenger Carriage', 'W', 247, 0, 0, 25, 0, 'W', 45, 'O', 'A', 1827, 20, 50, 'passengers', TASY],
  [58, 'Mail Van', 'W', 228, 0, 0, 21, 0, 'W', 35, 'O', 'A', 1827, 20, 50, 'mail', TASY],
  [59, 'Coal Truck', 'W', 176, 0, 0, 18, 0, 'W', 35, 'O', 'A', 1827, 20, 50, 'coal', TA],
  [60, 'Oil Tanker', 'W', 200, 0, 0, 24, 0, 'W', 35, 'O', 'A', 1827, 20, 50, 'oil', TAS],
  [61, 'Livestock Van', 'W', 192, 0, 0, 20, 0, 'W', 30, 'O', 'A', 1827, 20, 50, 'livestock', TA],
  [62, 'Goods Van', 'W', 190, 0, 0, 21, 0, 'W', 30, 'O', 'A', 1827, 20, 50, 'goods', TAS],
  [63, 'Grain Hopper', 'W', 182, 0, 0, 19, 0, 'W', 35, 'O', 'A', 1827, 20, 50, 'grain', TAS],
  [64, 'Wood Truck', 'W', 181, 0, 0, 16, 0, 'W', 35, 'O', 'A', 1827, 20, 50, 'wood', TAS],
  [65, 'Iron Ore Hopper', 'W', 179, 0, 0, 19, 0, 'W', 35, 'O', 'A', 1827, 20, 50, 'iron_ore', T],
  [66, 'Steel Truck', 'W', 196, 0, 0, 18, 0, 'W', 25, 'O', 'A', 1827, 20, 50, 'steel', T],
  [67, 'Armoured Van', 'W', 255, 0, 0, 30, 0, 'W', 25, 'O', 'A', 1827, 20, 50, 'valuables', TAS],
  [68, 'Food Van', 'W', 191, 0, 0, 22, 0, 'W', 30, 'O', 'A', 1827, 20, 50, 'food', AS],
  [69, 'Paper Truck', 'W', 196, 0, 0, 18, 0, 'W', 25, 'O', 'A', 1827, 20, 50, 'paper', A],
  [70, 'Copper Ore Hopper', 'W', 179, 0, 0, 19, 0, 'W', 35, 'O', 'A', 1827, 20, 50, 'copper_ore', S],
  [71, 'Water Tanker', 'W', 199, 0, 0, 25, 0, 'W', 30, 'O', 'A', 1827, 20, 50, 'water', S],
  [72, 'Fruit Truck', 'W', 182, 0, 0, 18, 0, 'W', 30, 'O', 'A', 1827, 20, 50, 'fruit', S],
  [73, 'Rubber Truck', 'W', 185, 0, 0, 19, 0, 'W', 26, 'O', 'A', 1827, 20, 50, 'rubber', S],
  [74, 'Sugar Truck', 'W', 176, 0, 0, 19, 0, 'W', 35, 'O', 'A', 1827, 20, 50, 'sugar', Y],
  [75, 'Candyfloss Hopper', 'W', 178, 0, 0, 20, 0, 'W', 35, 'O', 'A', 1827, 20, 50, 'cotton_candy', Y],
  [76, 'Toffee Hopper', 'W', 192, 0, 0, 20, 0, 'W', 35, 'O', 'A', 1827, 20, 50, 'toffee', Y],
  [77, 'Bubble Van', 'W', 190, 0, 0, 21, 0, 'W', 25, 'O', 'A', 1827, 20, 50, 'bubbles', Y],
  [78, 'Cola Tanker', 'W', 182, 0, 0, 24, 0, 'W', 30, 'O', 'A', 1827, 20, 50, 'cola', Y],
  [79, 'Sweet Van', 'W', 181, 0, 0, 21, 0, 'W', 30, 'O', 'A', 1827, 20, 50, 'candy', Y],
  [80, 'Toy Van', 'W', 183, 0, 0, 21, 0, 'W', 25, 'O', 'A', 1827, 20, 50, 'toys', Y],
  [81, 'Battery Truck', 'W', 196, 0, 0, 18, 0, 'W', 27, 'O', 'A', 1827, 20, 50, 'batteries', Y],
  [82, 'Fizzy Drink Truck', 'W', 193, 0, 0, 18, 0, 'W', 30, 'O', 'A', 1827, 20, 50, 'fizzy_drinks', Y],
  [83, 'Plastic Truck', 'W', 191, 0, 0, 18, 0, 'W', 35, 'O', 'A', 1827, 20, 50, 'plastic', Y],
  // Maglev
  [84, "Lev1 'Leviathan' (Electric)", 'G', 70, 400, 10000, 105, 250, 'E', 0, 'L', 'V', 36525, 20, 50, null, TAS],
  [85, "Lev2 'Cyclops' (Electric)", 'G', 74, 448, 12000, 120, 253, 'E', 0, 'L', 'V', 39447, 20, 50, null, TAS],
  [86, "Lev3 'Pegasus' (Electric)", 'G', 82, 480, 15000, 130, 254, 'E', 0, 'L', 'V', 42004, 20, 50, null, TAS],
  [87, "Lev4 'Chimaera' (Electric)", 'M', 95, 640, 20000, 150, 255, 'E', 0, 'L', 'V', 42735, 20, 50, null, TAS],
  [88, 'Wizzowow Rocketeer', 'G', 70, 480, 10000, 120, 250, 'E', 0, 'L', 'V', 36891, 20, 60, null, Y],
  [89, 'Passenger Carriage', 'W', 247, 0, 0, 25, 0, 'W', 47, 'L', 'A', 1827, 20, 50, 'passengers', TASY],
  [90, 'Mail Van', 'W', 228, 0, 0, 21, 0, 'W', 37, 'L', 'A', 1827, 20, 50, 'mail', TASY],
  [91, 'Coal Truck', 'W', 176, 0, 0, 18, 0, 'W', 37, 'L', 'A', 1827, 20, 50, 'coal', TA],
  [92, 'Oil Tanker', 'W', 200, 0, 0, 24, 0, 'W', 37, 'L', 'A', 1827, 20, 50, 'oil', TAS],
  [93, 'Livestock Van', 'W', 192, 0, 0, 20, 0, 'W', 32, 'L', 'A', 1827, 20, 50, 'livestock', TA],
  [94, 'Goods Van', 'W', 190, 0, 0, 21, 0, 'W', 32, 'L', 'A', 1827, 20, 50, 'goods', TAS],
  [95, 'Grain Hopper', 'W', 182, 0, 0, 19, 0, 'W', 37, 'L', 'A', 1827, 20, 50, 'grain', TAS],
  [96, 'Wood Truck', 'W', 181, 0, 0, 16, 0, 'W', 37, 'L', 'A', 1827, 20, 50, 'wood', TAS],
  [97, 'Iron Ore Hopper', 'W', 179, 0, 0, 19, 0, 'W', 37, 'L', 'A', 1827, 20, 50, 'iron_ore', T],
  [98, 'Steel Truck', 'W', 196, 0, 0, 18, 0, 'W', 27, 'L', 'A', 1827, 20, 50, 'steel', T],
  [99, 'Armoured Van', 'W', 255, 0, 0, 30, 0, 'W', 27, 'L', 'A', 1827, 20, 50, 'valuables', TAS],
  [100, 'Food Van', 'W', 191, 0, 0, 22, 0, 'W', 32, 'L', 'A', 1827, 20, 50, 'food', AS],
  [101, 'Paper Truck', 'W', 196, 0, 0, 18, 0, 'W', 27, 'L', 'A', 1827, 20, 50, 'paper', A],
  [102, 'Copper Ore Hopper', 'W', 179, 0, 0, 19, 0, 'W', 37, 'L', 'A', 1827, 20, 50, 'copper_ore', S],
  [103, 'Water Tanker', 'W', 199, 0, 0, 25, 0, 'W', 32, 'L', 'A', 1827, 20, 50, 'water', S],
  [104, 'Fruit Truck', 'W', 182, 0, 0, 18, 0, 'W', 32, 'L', 'A', 1827, 20, 50, 'fruit', S],
  [105, 'Rubber Truck', 'W', 185, 0, 0, 19, 0, 'W', 28, 'L', 'A', 1827, 20, 50, 'rubber', S],
  [106, 'Sugar Truck', 'W', 176, 0, 0, 19, 0, 'W', 37, 'L', 'A', 1827, 20, 50, 'sugar', Y],
  [107, 'Candyfloss Hopper', 'W', 178, 0, 0, 20, 0, 'W', 37, 'L', 'A', 1827, 20, 50, 'cotton_candy', Y],
  [108, 'Toffee Hopper', 'W', 192, 0, 0, 20, 0, 'W', 37, 'L', 'A', 1827, 20, 50, 'toffee', Y],
  [109, 'Bubble Van', 'W', 190, 0, 0, 21, 0, 'W', 27, 'L', 'A', 1827, 20, 50, 'bubbles', Y],
  [110, 'Cola Tanker', 'W', 182, 0, 0, 24, 0, 'W', 32, 'L', 'A', 1827, 20, 50, 'cola', Y],
  [111, 'Sweet Van', 'W', 181, 0, 0, 21, 0, 'W', 32, 'L', 'A', 1827, 20, 50, 'candy', Y],
  [112, 'Toy Van', 'W', 183, 0, 0, 21, 0, 'W', 27, 'L', 'A', 1827, 20, 50, 'toys', Y],
  [113, 'Battery Truck', 'W', 196, 0, 0, 18, 0, 'W', 29, 'L', 'A', 1827, 20, 50, 'batteries', Y],
  [114, 'Fizzy Drink Truck', 'W', 193, 0, 0, 18, 0, 'W', 32, 'L', 'A', 1827, 20, 50, 'fizzy_drinks', Y],
  [115, 'Plastic Truck', 'W', 191, 0, 0, 18, 0, 'W', 37, 'L', 'A', 1827, 20, 50, 'plastic', Y],
];

const VEH_MAP = { G: RailVehType.SingleHead, M: RailVehType.MultiHead, W: RailVehType.Wagon } as const;
const RCC_MAP = { S: RunningCostClass.Steam, D: RunningCostClass.Diesel, E: RunningCostClass.Electric, W: RunningCostClass.None } as const;
const RT_MAP = { R: 0, C: 1, O: 2, L: 3 } as const;
const EC_MAP = { S: EngineClass.Steam, D: EngineClass.Diesel, E: EngineClass.Electric, N: EngineClass.Monorail, V: EngineClass.Maglev, A: EngineClass.Steam } as const;

export const RAIL_ENGINES: readonly RailEngineSpec[] = ROWS.map((r) => ({
  id: r[0],
  name: r[1],
  vehType: VEH_MAP[r[2]],
  costFactor: r[3],
  maxSpeed: r[4],
  power: r[5],
  weight: r[6],
  runningCostFactor: r[7],
  runningCostClass: RCC_MAP[r[8]],
  capacity: r[9],
  railType: RT_MAP[r[10]],
  engClass: EC_MAP[r[11]],
  introDate: r[12],
  lifeLength: r[13],
  baseLife: r[14],
  cargo: r[15],
  climates: r[16],
  isMU: r[2] === 'M' && (r[0] === 11 || r[0] === 12 || r[0] === 20 || r[0] === 25 || r[0] === 26 || r[0] === 55),
}));

/** Buy price bases (pricebase.h:26-27). */
export const PR_BUILD_VEHICLE_TRAIN = 400000;
export const PR_BUILD_VEHICLE_WAGON = 2000;
/** Running cost bases (pricebase.h:53-55). */
export const RUNNING_COST_BASES: Record<RunningCostClass, number> = {
  [RunningCostClass.Steam]: 5600,
  [RunningCostClass.Diesel]: 5200,
  [RunningCostClass.Electric]: 4800,
  [RunningCostClass.None]: 0,
};

/**
 * Engine buy cost — engine.cpp:317-350 + economy.cpp:949-963.
 * cost = computedPrice(base) * cost_factor >> 8, where computedPrice applies
 * the same ×6/inflation/>>19 pipeline as other prices (PCAT_CONSTRUCTION).
 */
export function engineBuyCost(spec: RailEngineSpec, priceOf: (base: number) => number): number {
  const base = spec.vehType === RailVehType.Wagon ? PR_BUILD_VEHICLE_WAGON : PR_BUILD_VEHICLE_TRAIN;
  return Math.floor((priceOf(base) * spec.costFactor) / 256);
}

/** Running cost per year — vehicle running uses PCAT_RUNNING (×vehicle_costs). */
export function engineRunningCost(spec: RailEngineSpec, priceOf: (base: number) => number): number {
  if (spec.runningCostClass === RunningCostClass.None) return 0;
  return Math.floor((priceOf(RUNNING_COST_BASES[spec.runningCostClass]) * spec.runningCostFactor) / 256);
}
