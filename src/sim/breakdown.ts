/**
 * Vehicle reliability aging + breakdowns — P4b (deterministic core, integer-only).
 *
 * Exact port of the upstream reliability curve, breakdown-chance roll, and breakdown
 * state machine. Pure functions over an injected `Randomizer` and a small mutable
 * state object, so the whole mechanic is oracle-testable in isolation; wiring the
 * per-vehicle state into trains/RVs/ships (+ hash/save) is the follow-up layer.
 *
 * Upstream: ref/openttd @ 15.3
 *   src/engine.cpp:646-688 (CalcEngineReliability — 3-phase curve)
 *   src/engine.cpp:755-792 (StartupOneEngine — reliability params + phase durations)
 *   src/vehicle.cpp:1276-1324 (_breakdown_chance table + CheckVehicleBreakdown)
 *   src/vehicle.cpp:1332-1392 (Vehicle::HandleBreakdown state machine)
 *   src/vehicle.cpp:178-193 (VehicleServiceInDepot — servicing reset)
 */

import type { Randomizer } from './random';

/** Base reliabilities as a fraction of UINT16_MAX (engine.cpp:763-769). */
export const RELIABILITY_START = 0x7ae0; // 48%
export const RELIABILITY_MAX = 0xbfff; // 75%
export const RELIABILITY_FINAL = 0x3fff; // 25%

/** GB(x, start, num): extract `num` bits of `x` at `start` (core/bitmath_func.hpp). */
function gb(x: number, start: number, num: number): number {
  return (x >>> start) & ((1 << num) - 1);
}
const clampU8 = (v: number): number => (v < 0 ? 0 : v > 0xff ? 0xff : v);
const clampU16 = (v: number): number => (v < 0 ? 0 : v > 0xffff ? 0xffff : v);

/** Per-engine reliability parameters, randomised once at engine startup. */
export interface EngineReliability {
  start: number;
  max: number;
  final: number;
  durationPhase1: number;
  durationPhase2: number;
  durationPhase3: number;
  /** Per-day reliability decay applied to each vehicle of this engine. */
  spdDec: number;
}

/**
 * StartupOneEngine (engine.cpp:766-787): draw the reliability params + phase
 * durations for one engine. `baseLifeYears` = EngineInfo.base_life; `decaySpeed`
 * = EngineInfo.decay_speed. Consumes exactly two Random() draws, in upstream order.
 */
export function startupEngineReliability(
  rng: Randomizer,
  baseLifeYears: number,
  decaySpeed: number,
): EngineReliability {
  const r1 = rng.next() >>> 0;
  const start = gb(r1, 16, 14) + RELIABILITY_START;
  const max = gb(r1, 0, 14) + RELIABILITY_MAX;

  const r2 = rng.next() >>> 0;
  const final = gb(r2, 16, 14) + RELIABILITY_FINAL;
  const durationPhase1 = gb(r2, 0, 5) + 7;
  const durationPhase2 = Math.max(0, gb(r2, 5, 4) + baseLifeYears * 12 - 96);
  const durationPhase3 = gb(r2, 9, 7) + 120;

  return { start, max, final, durationPhase1, durationPhase2, durationPhase3, spdDec: decaySpeed << 2 };
}

/**
 * CalcEngineReliability (engine.cpp:668-688): the engine's current reliability at
 * `ageMonths`. 3-phase curve — climb to max, plateau, decay to final. Integer
 * arithmetic truncates toward zero (C++ semantics) via Math.trunc.
 */
export function engineReliability(e: EngineReliability, ageMonths: number): number {
  let age = ageMonths;
  if (age < e.durationPhase1) {
    return Math.trunc((age * (e.max - e.start)) / e.durationPhase1) + e.start;
  }
  age -= e.durationPhase1;
  if (age < e.durationPhase2) return e.max;
  age -= e.durationPhase2;
  if (age < e.durationPhase3) {
    return Math.trunc((age * (e.final - e.max)) / e.durationPhase3) + e.max;
  }
  return e.final;
}

/** _breakdown_chance[64] — vehicle.cpp:1276-1285 (indexed by reliability>>10). */
export const BREAKDOWN_CHANCE: readonly number[] = [
  3, 3, 3, 3, 3, 3, 3, 3,
  4, 4, 5, 5, 6, 6, 7, 7,
  8, 8, 9, 9, 10, 10, 11, 11,
  12, 13, 13, 13, 13, 14, 15, 16,
  17, 19, 21, 25, 28, 31, 34, 37,
  40, 44, 48, 52, 56, 60, 64, 68,
  72, 80, 90, 100, 110, 120, 130, 140,
  150, 170, 190, 210, 230, 250, 250, 250,
];

/** Mutable per-vehicle breakdown state. */
export interface VehicleBreakdown {
  /** Current reliability (uint16), decays each day, reset on service. */
  reliability: number;
  /** Per-day decay (from the engine's spdDec, doubled past max age). */
  reliabilitySpdDec: number;
  /** State machine: 0 running, 1 broken, 2 break-now, >2 counting down. */
  breakdownCtr: number;
  /** Ticks the current breakdown lasts. */
  breakdownDelay: number;
  /** Failure-chance accumulator (uint8). */
  breakdownChance: number;
  /** Breakdowns since the last depot service. */
  breakdownsSinceService: number;
}

/** A fresh breakdown state for a newly built vehicle at `reliability`. */
export function newBreakdownState(reliability: number, spdDec: number): VehicleBreakdown {
  return {
    reliability,
    reliabilitySpdDec: spdDec,
    breakdownCtr: 0,
    breakdownDelay: 0,
    breakdownChance: 0,
    breakdownsSinceService: 0,
  };
}

/**
 * CheckVehicleBreakdown (vehicle.cpp:1287-1324): decay reliability, then — unless
 * already broken / stopped / crawling — accumulate failure chance and possibly
 * schedule a breakdown. `curSpeed` gates the roll (<5 = no roll). `isShip` adds the
 * ship reliability bonus. Returns true if a breakdown was just scheduled.
 */
export function checkVehicleBreakdown(
  v: VehicleBreakdown,
  rng: Randomizer,
  curSpeed: number,
  stopped: boolean,
  isShip = false,
): boolean {
  // Decrease reliability (breakdowns enabled).
  v.reliability = Math.max(v.reliability - v.reliabilitySpdDec, 0);

  if (v.breakdownCtr !== 0 || stopped || curSpeed < 5) return false;

  const r = rng.next() >>> 0;

  // Increase chance of failure.
  let chance = v.breakdownChance + 1;
  if (chance16(1, 25, r)) chance += 25;
  v.breakdownChance = clampU8(chance);

  // Reliability value used in the comparison.
  let rel = v.reliability;
  if (isShip) rel += 0x6666;

  if (BREAKDOWN_CHANCE[clampU16(rel) >> 10]! <= v.breakdownChance) {
    v.breakdownCtr = gb(r, 16, 6) + 0x3f;
    v.breakdownDelay = gb(r, 24, 7) + 0x80;
    v.breakdownChance = 0;
    return true;
  }
  return false;
}

// Local chance16 over a supplied r (matches random.ts chance16I; avoids importing it).
function chance16(a: number, b: number, r: number): boolean {
  return (((r & 0xffff) * (b >>> 0) + Math.floor((b >>> 0) / 2)) >>> 16) < a >>> 0;
}

/** Result of a breakdown-machine step. */
export interface BreakdownStep {
  /** The vehicle is stopped for a breakdown this tick (zero its speed, don't advance). */
  stopped: boolean;
  /** The breakdown just started this tick (play sound/smoke). */
  justBrokeDown: boolean;
}

/**
 * HandleBreakdown (vehicle.cpp:1339-1392): advance the breakdown state machine one
 * tick. `tickCounter` gates the delay countdown (trains decrement every 4th tick).
 * `loading` freezes the pre-breakdown countdown. Non-aircraft only (aircraft never
 * stop for breakdowns).
 */
export function handleBreakdown(
  v: VehicleBreakdown,
  tickCounter: number,
  isTrain: boolean,
  loading = false,
): BreakdownStep {
  switch (v.breakdownCtr) {
    case 0:
      return { stopped: false, justBrokeDown: false };
    case 2: {
      v.breakdownCtr = 1;
      if (v.breakdownsSinceService !== 255) v.breakdownsSinceService++;
      // Fallthrough into the "broken" countdown; caller zeroes speed.
      countdownDelay(v, tickCounter, isTrain);
      return { stopped: true, justBrokeDown: true };
    }
    case 1:
      countdownDelay(v, tickCounter, isTrain);
      return { stopped: true, justBrokeDown: false };
    default:
      // >2: counting down to the breakdown; runs normally meanwhile.
      if (!loading) v.breakdownCtr--;
      return { stopped: false, justBrokeDown: false };
  }
}

function countdownDelay(v: VehicleBreakdown, tickCounter: number, isTrain: boolean): void {
  if ((tickCounter & (isTrain ? 3 : 1)) === 0) {
    if (--v.breakdownDelay === 0) v.breakdownCtr = 0;
  }
}

/**
 * Vehicle::HandleBreakdown, aircraft branch (vehicle.cpp:1339-1391): "This
 * function always returns false for aircraft, since these never stop for
 * breakdowns" (vehicle.cpp:1330). Case 2 just flags the vehicle broken — no
 * speed zero, no smoke-vs-countdown split, since there's nothing headless to
 * animate. Case 1 short-circuits *before* the delay countdown runs
 * (vehicle.cpp:1376), so `breakdownDelay` is never consulted for aircraft; the
 * broken flag instead clears on landing — see `clearAircraftBreakdown`.
 */
export function handleAircraftBreakdown(v: VehicleBreakdown, loading = false): boolean {
  switch (v.breakdownCtr) {
    case 0:
      return false;
    case 2:
      v.breakdownCtr = 1;
      if (v.breakdownsSinceService !== 255) v.breakdownsSinceService++;
      return true;
    case 1:
      return true;
    default:
      // >2: counting down to the breakdown; the OT_LOADING freeze (:1389) maps
      // to the caller's "at the gate" state.
      if (!loading) v.breakdownCtr--;
      return false;
  }
}

/**
 * HandleAircraftSmoke's "stop smoking when landed" clear (aircraft_cmd.cpp:
 * 1265-1271): once cur_speed < 10, VehState::AircraftBroken and breakdown_ctr
 * are reset directly — not via the delay countdown other vehicle types use.
 */
export function clearAircraftBreakdown(v: VehicleBreakdown): void {
  v.breakdownCtr = 0;
}

/**
 * VehicleServiceInDepot (vehicle.cpp:178-193): reset reliability to the engine's
 * current value and clear the breakdown accumulators. `engineReliabilityNow` is the
 * engine's reliability at the current game date.
 */
export function serviceVehicle(v: VehicleBreakdown, engineReliabilityNow: number): void {
  v.breakdownsSinceService = 0;
  v.reliability = engineReliabilityNow;
  v.breakdownChance = Math.floor(v.breakdownChance / 4);
}
