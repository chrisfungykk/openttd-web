/**
 * Cargo specs — temperate set (all-climate rows land with P8/P9 content).
 *
 * Upstream: ref/openttd @ 15.3, src/table/cargo_const.h:58-100 (MK rows),
 * src/timer/timer_game_tick.h:81 (CARGO_AGING_TICKS 185).
 * Spec: docs/spec/08-stations-cargo.md
 */

export interface CargoSpec {
  id: string;
  /** Unit weight in 1/16 t. */
  weight: number;
  initialPayment: number;
  transitPeriods: [number, number];
  freight: boolean;
}

export const CARGO_AGING_TICKS = 185;

export const CARGO_SPECS: Record<string, CargoSpec> = {
  passengers: { id: 'passengers', weight: 1, initialPayment: 3185, transitPeriods: [0, 24], freight: false },
  coal: { id: 'coal', weight: 16, initialPayment: 5916, transitPeriods: [7, 255], freight: true },
  mail: { id: 'mail', weight: 4, initialPayment: 4550, transitPeriods: [20, 90], freight: false },
  oil: { id: 'oil', weight: 16, initialPayment: 4437, transitPeriods: [25, 255], freight: true },
  livestock: { id: 'livestock', weight: 3, initialPayment: 4322, transitPeriods: [4, 18], freight: true },
  goods: { id: 'goods', weight: 8, initialPayment: 6144, transitPeriods: [5, 28], freight: true },
  grain: { id: 'grain', weight: 16, initialPayment: 4778, transitPeriods: [4, 40], freight: true },
  wood: { id: 'wood', weight: 16, initialPayment: 5005, transitPeriods: [15, 255], freight: true },
  iron_ore: { id: 'iron_ore', weight: 16, initialPayment: 5120, transitPeriods: [9, 255], freight: true },
  steel: { id: 'steel', weight: 16, initialPayment: 5688, transitPeriods: [7, 255], freight: true },
  valuables: { id: 'valuables', weight: 2, initialPayment: 7509, transitPeriods: [1, 32], freight: true },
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
