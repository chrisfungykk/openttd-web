/**
 * Train acceleration physics — exact port.
 *
 * Upstream: ref/openttd @ 15.3
 *   src/ground_vehicle.cpp:18-98 (PowerChanged, CargoChanged caches)
 *   src/ground_vehicle.cpp:100-183 (GetAcceleration)
 *   src/ground_vehicle.hpp:365-389 (DoUpdateSpeed)
 *   src/train.h:255-330 (physics accessors)
 *   src/train_cmd.cpp:307-370 (GetCurveSpeedLimit), 430-438
 *   (UpdateAcceleration), 3019-3029 (UpdateSpeed)
 *   src/vehicle_type.h:19 (GROUND_ACCELERATION 9800)
 * Spec: docs/spec/06-trains.md
 *
 * All arithmetic stays in exact-integer f64 range (<2^53): worst-case
 * air-drag term ≈ 6.2e14, safe.
 */

import { RailEngineSpec, RailVehType, EngineClass } from './data/rail_engines';

export const GROUND_ACCELERATION = 9800;
export const VEHICLE_LENGTH = 8;

export enum AccelModel {
  Original = 0,
  Realistic = 1, // default (game_settings.ini def=1)
}

export enum AccelStatus {
  Accel = 0,
  Brake = 1,
}

/** One vehicle part in a consist. */
export interface ConsistPart {
  spec: RailEngineSpec;
  /** Cargo weight addition in tonnes (0 in P4; cargo lands P6). */
  cargoWeight: number;
  /** Slope flags: 1 = going up, -1 = going down, 0 = level. */
  slopeDir: number;
  /**
   * Refitted cargo id (pV, CmdRefitVehicle). Null/absent = the spec's default
   * cargo. Never set by the corpus, so hashes stay byte-identical until a
   * refit command runs.
   */
  refitCargo?: string | null;
}

/** The cargo a consist part actually carries — the refit override, else the spec. */
export function partCargo(part: ConsistPart): string | null {
  return part.refitCargo ?? part.spec.cargo;
}

/** Cached consist physics (PowerChanged + CargoChanged). */
export interface ConsistCache {
  weight: number; // tonnes
  power: number; // hp
  maxTE: number; // N
  axleResistance: number;
  airDrag: number;
  slopeResistancePerPart: number[]; // N per part
  maxSpeed: number; // km/h-ish consist cap
  totalLength: number;
  numParts: number;
}

const TRACTIVE_EFFORT_DEFAULT = 76; // 0.30*256, engines.h RVI comment
const SLOPE_STEEPNESS_DEFAULT = 3; // game_settings.ini train_slope_steepness def=3

/** CargoChanged + PowerChanged — ground_vehicle.cpp:18-98. */
export function computeConsistCache(parts: readonly ConsistPart[]): ConsistCache {
  let weight = 0;
  const slopeRes: number[] = [];
  for (const p of parts) {
    const w = p.spec.weight + p.cargoWeight;
    weight += w;
    slopeRes.push(w * SLOPE_STEEPNESS_DEFAULT * 100);
  }
  weight = Math.max(1, weight);
  const axleResistance = 10 * weight;

  let power = 0;
  let maxTE = 0;
  let maxSpeed = 0xffff;
  for (const p of parts) {
    const partPower = p.spec.power;
    power += partPower;
    if (partPower > 0) maxTE += (p.spec.weight + p.cargoWeight) * TRACTIVE_EFFORT_DEFAULT;
    if (p.spec.maxSpeed > 0) maxSpeed = Math.min(maxSpeed, p.spec.maxSpeed);
  }
  maxTE = Math.floor((maxTE * GROUND_ACCELERATION) / 256);

  // Air drag (ground_vehicle.cpp:44-57); default air_drag prop = 0
  const displayMax = maxSpeed === 0xffff ? 0 : maxSpeed;
  const ad = displayMax <= 10 ? 192 : Math.max(Math.trunc(2048 / displayMax), 1);
  const airDrag = ad + Math.trunc((3 * ad * parts.length) / 20);

  return {
    weight,
    power,
    maxTE,
    axleResistance,
    airDrag,
    slopeResistancePerPart: slopeRes,
    maxSpeed,
    totalLength: parts.length * VEHICLE_LENGTH,
    numParts: parts.length,
  };
}

/** RollingFriction — train.h:302-308. */
function rollingFriction(speed: number): number {
  return Math.trunc((15 * (512 + speed)) / 512);
}

/** GetAcceleration — ground_vehicle.cpp:100-183. */
export function getAcceleration(
  cache: ConsistCache,
  parts: readonly ConsistPart[],
  curSpeed: number,
  mode: AccelStatus,
  engClass: EngineClass,
  inTunnel = false,
): number {
  const speed = curSpeed;
  const mass = cache.weight;
  const power = cache.power * 746;
  const maglev = engClass === EngineClass.Maglev;
  const area = inTunnel ? 28 : 14;

  let resistance = 0;
  if (!maglev) {
    resistance = cache.axleResistance;
    resistance += mass * rollingFriction(speed);
  }
  resistance += Math.trunc((area * cache.airDrag * speed * speed) / 1000);

  // Slope resistance
  let incl = 0;
  for (let i = 0; i < parts.length; i++) {
    const dir = parts[i]!.slopeDir;
    if (dir > 0) incl += cache.slopeResistancePerPart[i]!;
    else if (dir < 0) incl -= cache.slopeResistancePerPart[i]!;
  }
  resistance += incl;

  const maxTE = cache.maxTE;
  let force: number;
  if (speed > 0) {
    if (!maglev) {
      force = Math.trunc((power * 18) / (speed * 5));
      if (mode === AccelStatus.Accel && force > maxTE) force = maxTE;
    } else {
      force = Math.trunc(power / 25);
    }
  } else {
    force = mode === AccelStatus.Accel && !maglev ? Math.min(maxTE, power) : power;
    force = Math.max(force, mass * 8 + resistance);
  }

  const clampI32 = (v: number): number => Math.max(-0x80000000, Math.min(0x7fffffff, v));

  if (mode === AccelStatus.Accel) {
    if (force === resistance) return 0;
    const accel = clampI32(Math.trunc((force - resistance) / (mass * 4)));
    return force < resistance ? Math.min(-1, accel) : Math.max(1, accel);
  } else {
    return clampI32(Math.trunc(Math.min(-force - resistance, -10000) / mass));
  }
}

/** UpdateAcceleration (original model) — train_cmd.cpp:430-438. */
export function originalAcceleration(cache: ConsistCache): number {
  return Math.max(1, Math.min(255, Math.trunc(cache.power / cache.weight) * 4));
}

export interface SpeedState {
  curSpeed: number;
  subspeed: number;
  progress: number;
}

/** DoUpdateSpeed — ground_vehicle.hpp:365-389. Returns advance distance. */
export function doUpdateSpeed(
  st: SpeedState,
  accel: number,
  minSpeed: number,
  maxSpeed: number,
): number {
  const spdAcc = st.subspeed + accel;
  st.subspeed = spdAcc & 0xff;

  let tempmax = maxSpeed;
  if (st.curSpeed > maxSpeed) {
    tempmax = Math.max(st.curSpeed - Math.trunc(st.curSpeed / 10) - 1, maxSpeed);
  }

  st.curSpeed = Math.max(Math.min(st.curSpeed + (spdAcc >> 8), tempmax), minSpeed);

  // GetAdvanceSpeed (vehicle_base.h:400-403)
  let scaled = Math.trunc((st.curSpeed * 3) / 4);
  scaled += st.progress;
  st.progress = 0;
  return scaled;
}

/** Train::UpdateSpeed — train_cmd.cpp:3019-3029. */
export function updateTrainSpeed(
  st: SpeedState,
  cache: ConsistCache,
  parts: readonly ConsistPart[],
  model: AccelModel,
  mode: AccelStatus,
  engClass: EngineClass,
  currentMaxSpeed: number,
): number {
  if (model === AccelModel.Original) {
    const accel = originalAcceleration(cache) * (mode === AccelStatus.Brake ? -4 : 2);
    return doUpdateSpeed(st, accel, 0, currentMaxSpeed);
  }
  const accel = getAcceleration(cache, parts, st.curSpeed, mode, engClass);
  return doUpdateSpeed(st, accel, mode === AccelStatus.Brake ? 0 : 2, currentMaxSpeed);
}

/**
 * GetCurveSpeedLimit — train_cmd.cpp:307-370 (realistic model only).
 * @param dirDiffs list of direction changes (in 45° steps, signed: -1 left,
 *   +1 right, ±2 = 90°) at each part boundary, with part positions.
 */
export function curveSpeedLimit(
  partDirs: readonly number[], // 8-way direction per part
  partLengths: readonly number[], // cached_veh_length per part (8)
  railtypeCurveSpeed = 0, // rail 0, mono 1, maglev 2 (railtypes.h curve_speed)
): number {
  const ABS_MAX = 0xffff;
  let maxSpeed = ABS_MAX;

  const curvecount = [0, 0];
  let numcurve = 0;
  let sum = 0;
  let pos = 0;
  let lastpos = -1;

  for (let i = 0; i + 1 < partDirs.length; i++, pos += partLengths[i - 1] ?? VEHICLE_LENGTH) {
    const thisDir = partDirs[i]!;
    const nextDir = partDirs[i + 1]!;
    const dirdiff = ((nextDir - thisDir) & 7);
    if (dirdiff === 0) continue;

    if (dirdiff === 7) curvecount[0]!++; // 45 left
    if (dirdiff === 1) curvecount[1]!++; // 45 right
    if (dirdiff === 7 || dirdiff === 1) {
      if (lastpos !== -1) {
        numcurve++;
        sum += pos - lastpos;
        if (pos - lastpos <= VEHICLE_LENGTH && maxSpeed > 88) {
          maxSpeed = 88;
        }
      }
      lastpos = pos;
    }

    if (dirdiff === 2 || dirdiff === 6) {
      maxSpeed = 61;
    }
  }

  if (numcurve > 0 && maxSpeed > 88) {
    if (curvecount[0] === 1 && curvecount[1] === 1) {
      maxSpeed = ABS_MAX;
    } else {
      let avg = Math.ceil(sum / VEHICLE_LENGTH);
      avg = Math.trunc(avg / numcurve);
      const c = Math.max(1, Math.min(12, avg));
      maxSpeed = 232 - (13 - c) * (13 - c);
    }
  }

  if (maxSpeed !== ABS_MAX) {
    // Railtype curve speed advantage (train_cmd.cpp:359-363):
    // max_speed += (max_speed / 2) * curve_speed
    maxSpeed += Math.trunc(maxSpeed / 2) * railtypeCurveSpeed;
  }

  return maxSpeed;
}

export function isWagon(spec: RailEngineSpec): boolean {
  return spec.vehType === RailVehType.Wagon;
}
