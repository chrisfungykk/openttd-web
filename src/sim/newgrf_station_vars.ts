/**
 * Station variables and Action 2/3 resolution — D12, spec 76. Pure.
 *
 * D8 and D11 both ended on the same deferral: a station's layout can be
 * *selected* by a VarAction2 chain on station variables. Without it a station
 * GRF draws one fixed layout per tile position; with it the same GRF draws a
 * different platform when cargo is waiting, a different end tile from a middle
 * tile, and D11's registers finally evaluate.
 *
 * Upstream: ref/openttd @ 15.3
 *   src/newgrf_station.cpp:120-155  (GetPlatformInfo)
 *   src/newgrf_station.cpp:158-195  (FindRailStationEnd / GetPlatformInfoHelper)
 *   src/newgrf_station.cpp:271-400  (StationScopeResolver::GetVariable)
 *   src/newgrf_station.cpp:505-545  (StationResolverObject::ResolveReal)
 *   src/newgrf_station.cpp:573-605  (the resolver's cargo pick)
 */

import type { VarRead } from './newgrf_var2';

/** Axis 0 = X, 1 = Y (`GetRailStationAxis`, station_map.h:503). */
export const AXIS_X = 0;
export const AXIS_Y = 1;

/**
 * `GetPlatformInfo` (newgrf_station.cpp:120-155) — the packed position dword a
 * station layout branches on most.
 *
 * The X-axis swap comes **first**, so `length` and `platforms` in the result are
 * along the station's own axis rather than the map's; skip it and every X-axis
 * station reports its dimensions transposed. Both distances are reported — bits
 * 0-3 from one end and 4-7 from the other — which is how a GRF draws different
 * art on the first and last tile without knowing the length. Everything
 * saturates at 15.
 */
export function platformInfo(
  axis: number, tile: number, platforms: number, length: number,
  x: number, y: number, centred: boolean,
): number {
  let p = platforms;
  let l = length;
  let px = x;
  let py = y;
  if (axis === AXIS_X) {
    [p, l] = [l, p];
    [px, py] = [py, px];
  }

  let res = 0;
  const sb = (val: number, start: number, len: number): void => {
    const mask = ((1 << len) - 1) << start;
    res = ((res & ~mask) | ((val << start) & mask)) >>> 0;
  };
  const clamp = (v: number, lo: number, hi: number): number => Math.min(Math.max(v, lo), hi);

  if (centred) {
    const cx = clamp(px - Math.trunc(p / 2), -8, 7);
    const cy = clamp(py - Math.trunc(l / 2), -8, 7);
    sb(cy & 0xf, 0, 4);
    sb(cx & 0xf, 4, 4);
  } else {
    sb(Math.min(15, py), 0, 4);
    sb(Math.min(15, l - py - 1), 4, 4);
    sb(Math.min(15, px), 8, 4);
    sb(Math.min(15, p - px - 1), 12, 4);
  }
  sb(Math.min(15, l), 16, 4);
  sb(Math.min(15, p), 20, 4);
  sb(tile & 0xff, 24, 8);
  return res >>> 0;
}

/** The station state a variable read needs. */
export interface StationVarState {
  /** Null in a purchase list, which has its own defaults (spec 76 §2). */
  station: {
    /** Platform count and length of the whole station, along its own axis. */
    platforms: number;
    length: number;
    /** This tile's position within it. */
    platform: number;
    tile: number;
    /** The run this tile belongs to when restricted by spec type / axis. */
    typeRun?: { platforms: number; length: number; platform: number; tile: number };
    axisRun?: { platforms: number; length: number; platform: number; tile: number };
    /** Station gfx byte — bit 0 is the axis. */
    gfx: number;
    /** Terrain type (0 temperate, 1 arctic, 2 tropic, 4 toyland). */
    terrain?: number;
    railType?: number;
    ownerInfo?: number;
    reserved?: boolean;
    /** Days since the original base year, clamped to 16 bits. */
    buildDate?: number;
  } | null;
}

const UNAVAILABLE: VarRead = { value: 0, available: false };
const ok = (v: number): VarRead => ({ value: v >>> 0, available: true });

/**
 * The purchase-list default for every platform variable (:277-281): one
 * platform, one tile, position 0, gfx 2. Upstream returns this rather than
 * "unavailable", so a GRF's buy-menu preview reads real numbers instead of
 * taking its error branch.
 */
export const PURCHASE_PLATFORM_INFO = 0x02110000;

/** `StationScopeResolver::GetVariable` (newgrf_station.cpp:271-400). */
export function stationVariable(
  s: StationVarState, variable: number, _parameter = 0,
): VarRead {
  const st = s.station;

  if (!st) {
    switch (variable) {
      case 0x40: case 0x41: case 0x46: case 0x47: case 0x49:
        return ok(PURCHASE_PLATFORM_INFO);
      case 0x42: return ok(0); // rail type unknown in the purchase list
      case 0x43: return ok(0);
      case 0x44: return ok(2); // PBS status
      case 0x82: return ok(50);
      default: return UNAVAILABLE;
    }
  }

  const axis = st.gfx & 1;
  const whole = (centred: boolean): number =>
    platformInfo(axis, st.gfx, st.platforms, st.length, st.platform, st.tile, centred);
  const run = (
    r: { platforms: number; length: number; platform: number; tile: number } | undefined,
  ): number => (r
    ? platformInfo(axis, st.gfx, r.platforms, r.length, r.platform, r.tile, false)
    : whole(false));

  switch (variable) {
    case 0x40: return ok(whole(false));
    // `FindRailStationEnd` walks outward until the spec index or the axis
    // changes, which is what makes these differ from 0x40 (:158-179).
    case 0x41: return ok(run(st.typeRun));
    case 0x42: return ok(((st.terrain ?? 0) & 0xff) | (((st.railType ?? 0) & 0xff) << 8));
    case 0x43: return ok(st.ownerInfo ?? 0);
    case 0x44: return ok(st.reserved === true ? 7 : 4);
    // 0x45 (rail continuation) needs the eight-neighbour track scan (spec 76 §6).
    case 0x45: return ok(0);
    case 0x46: return ok(run(st.axisRun));
    case 0x47: return ok(run(st.typeRun ?? st.axisRun));
    case 0x49: return ok(whole(true));
    case 0x4a: return ok(0); // animation frame — no station animation here
    case 0x82: return ok(50);
    case 0x86: return ok(0);
    case 0xfa: return ok(Math.min(0xffff, st.buildDate ?? 0));
    default: return UNAVAILABLE;
  }
}

/* ------------------------------------------------ which sprite group */

/** Cargo sentinels a station spec's group map can carry (spec 70 §4). */
export const SG_DEFAULT_NA = -1;
export const SG_PURCHASE = -2;
export const SG_DEFAULT = -3;

/** Upstream's own default when Action 0 does not set one. */
export const DEFAULT_CARGO_THRESHOLD = 0;

export interface StationCargoState {
  /** Cargo waiting per cargo id. */
  waiting: ReadonlyMap<string, number>;
  /** Station footprint, for `DivByStationSize`. */
  width: number;
  height: number;
}

export interface StationSpecFlags {
  divByStationSize?: boolean;
  cargoThreshold?: number;
}

/**
 * `StationResolverObject`'s cargo pick (newgrf_station.cpp:573-605).
 *
 * The **first cargo with anything waiting wins**, in the GRF's own mapping
 * order — not the largest, and not the station's order. So a GRF that maps coal
 * before passengers shows its coal art whenever any coal is present.
 */
export function pickStationCargo(
  mappedCargoes: readonly string[], cargo: StationCargoState | null,
): string | number {
  if (!cargo) return SG_PURCHASE;
  for (const c of mappedCargoes) {
    if ((cargo.waiting.get(c) ?? 0) > 0) return c;
  }
  return SG_DEFAULT_NA;
}

/**
 * `StationResolverObject::ResolveReal` (newgrf_station.cpp:505-545).
 *
 * The **threshold splits the two lists**: below it the station ramps through
 * `loaded` (empty→busy), above it through `loading` (busy→overflowing). That is
 * a different meaning from the vehicle case (spec 65 §3), where `loading` means
 * "at a stop" — here both are cargo ramps and the threshold is the GRF's dial.
 *
 * `cargo` is clamped to 0xFFF *before* the division, which is what guarantees
 * the numerator cannot exceed `4096 - threshold` and so needs no second clamp.
 */
export function resolveStationReal(
  loaded: readonly number[], loading: readonly number[],
  cargoType: string | number, cargo: StationCargoState | null,
  flags: StationSpecFlags = {},
): number | null {
  if (!cargo) {
    if (loading.length > 0) return loading[0]!;
    return null;
  }

  let amount = 0;
  if (cargoType === SG_DEFAULT) {
    for (const n of cargo.waiting.values()) amount += n;
  } else if (typeof cargoType === 'string') {
    amount = cargo.waiting.get(cargoType) ?? 0;
  }
  // INVALID / SG_DEFAULT_NA / SG_PURCHASE all leave it at 0.

  if (flags.divByStationSize === true) {
    const size = cargo.width + cargo.height;
    if (size > 0) amount = Math.trunc(amount / size);
  }
  amount = Math.min(0xfff, amount);

  const threshold = flags.cargoThreshold ?? DEFAULT_CARGO_THRESHOLD;
  if (amount > threshold) {
    if (loading.length > 0) {
      const set = Math.trunc(((amount - threshold) * loading.length) / (4096 - threshold));
      return loading[Math.min(set, loading.length - 1)]!;
    }
  } else if (loaded.length > 0) {
    const set = Math.trunc((amount * loaded.length) / (threshold + 1));
    return loaded[Math.min(set, loaded.length - 1)]!;
  }

  if (loading.length > 0) return loading[0]!;
  return null;
}
