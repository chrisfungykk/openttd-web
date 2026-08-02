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
import { resolveSpriteGroup, type GroupRegistry, type ResolveContext } from './newgrf_resolve';

/** Axis 0 = X, 1 = Y (`GetRailStationAxis`, station_map.h:503). */
export const AXIS_X = 0;
export const AXIS_Y = 1;

/** `SLOPE_EW = SLOPE_E | SLOPE_W` (slope_type.h) — var 0x67's axis-swap mask. */
const SLOPE_EW = 5;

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
    /** Animation frame (var 0x4A, `GetAnimationFrame`, :334-335). No per-tile
     * counter is driven here — see spec 86 §5; the caller supplies the frame
     * the same way every other ported feature does (e.g. `q.animationFrame`
     * in newgrf_objects.ts). */
    animationFrame?: number;
    /** This tile's own custom spec's grfid, for 0x68/0x6B's grfid comparison
     * (`this->st->speclist[GetCustomStationSpecIndex(this->tile)].grfid`,
     * :361, :389). Absent (built-in, non-GRF tile) reads as 0, matching a
     * default-constructed grfid. */
    specGrfId?: number;
    /** Vars 0x45 (rail continuation): map-layer facts about the 8 tiles
     * `GetRailContinuationInfo` scans (spec 86 §3) — supplied by the caller,
     * since it needs real map track state this module never carries. */
    railNeighbour?(dx: number, dy: number): RailNeighbourTile;
    /** Vars 0x66-0x6B (nearby-tile info, spec 86 §4): the tile at a decoded
     * (dx, dy) offset. Same "map-layer fact, sim only decodes + dispatches"
     * split as `ObjectTileQuery.nearbyTile` (newgrf_objects.ts). Passing
     * `dx = dy = 0` must resolve to this tile's own facts — upstream shortcuts
     * that case to `this->tile` directly (:341, :348) rather than calling
     * `GetNearbyTile`, which is only a micro-optimisation (parameter 0 decodes
     * to offset (0, 0) regardless of axis) and not reproduced here. */
    nearby?(dx: number, dy: number): NearbyStationTile;
  } | null;
}

/**
 * `GetRailContinuationInfo`'s per-neighbour map-layer facts (newgrf_station.cpp
 * :197-235) — everything the caller must resolve from the actual map.
 */
export interface RailNeighbourTile {
  /** TrackBits already resolved for this neighbour tile (0 = no track, or off
   * the map) — `TrackStatusToTrackBits(GetTileTrackStatus(...))` (:218). */
  trackBits: number;
  /** True when the neighbour is a tunnel/bridge ramp whose exit faces away
   * from this tile, so its track (still counted in the upper byte) does not
   * actually connect here (:223-227). */
  wrongTunnelBridgeExit?: boolean;
}

/**
 * Vars 0x66-0x6B's per-neighbour map-layer facts (`StationScopeResolver
 * ::GetVariable`, newgrf_station.cpp:339-397).
 */
export interface NearbyStationTile {
  /** Var 0x66/0x68 — this neighbour belongs to the *same station* as the
   * resolving tile (`TileBelongsToRailStation`, :342, :363) — not merely the
   * same spec, so it can be true across a mix of built-in and custom tiles. */
  sameStation: boolean;
  /** Var 0x66 — this neighbour's own animation frame. Read only when
   * `sameStation`; the variable is `0xFFFFFFFF` otherwise (:342). */
  animationFrame: number;
  /** Var 0x67 — `GetNearbyTileInformation`'s packed word for this neighbour
   * (commons.cpp:434-449), *before* the axis-dependent correction
   * `stationVariable` applies itself. Its low byte is the raw `Slope`, the
   * same source the swap check reads (:350-351), so no separate slope field
   * is needed here. */
  landInfo: number;
  /** Var 0x68/0x6A/0x6B — true when this neighbour has any station rail at
   * all (`HasStationTileRail`, :359); every other field only matters when
   * this is true. */
  hasStationRail: boolean;
  /** Var 0x68 — this neighbour's own station gfx byte and rail axis (0 = X,
   * 1 = Y), used for `GB(gfx, 1, 2)` and the "perpendicular" bit (:362, :364). */
  gfx: number;
  axis: number;
  /** Var 0x68/0x6A/0x6B — this neighbour's own custom spec
   * (`IsCustomStationSpecIndex`), or `null` on a built-in (non-GRF) tile. */
  spec: { grfId: number; localIdx: number } | null;
}

/**
 * `GetNearbyTile`'s offset decode, specialised to stations (newgrf_commons.cpp
 * :411-425). Stations always pass `signed_offsets = true` and an explicit
 * `axis` — the axis swap is what makes this differ from, say, an object's own
 * nearby-tile offset (`decodeOffset`, newgrf_objects.ts), which never swaps.
 * Industries mix signed and unsigned nibble decodes across their own
 * nearby-tile variables (newgrf_industries.cpp:262-302); stations never do —
 * this is the "differs per feature" case N5 flagged.
 */
export function decodeStationOffset(parameter: number, axis: number): readonly [number, number] {
  let x = parameter & 0x0f;
  let y = (parameter >>> 4) & 0x0f;
  if (x >= 8) x -= 16;
  if (y >= 8) y -= 16;
  if (axis === AXIS_Y) { const t = x; x = y; y = t; }
  return [x, y];
}

/** `DiagdirReachesTracks` collapsed to `TrackBits`, indexed by DiagDirection
 * (NE=0, SE=1, SW=2, NW=3 — direction_type.h). Derived from
 * `_exitdir_reaches_trackdirs` (table/track_data.h:13-18) by dropping each
 * Trackdir's direction, e.g. NE = `TRACK_BIT_X | TRACK_BIT_LOWER | TRACK_BIT_LEFT`
 * = 1 | 8 | 16 = 25. */
const DIAGDIR_REACHES_TRACKS: readonly number[] = [25, 22, 37, 42];

/**
 * The eight `{dx, dy, exit}` neighbours `GetRailContinuationInfo` scans, one
 * table per axis (newgrf_station.cpp:200-205). Offsets are `TileOffsByDir`
 * resolved through `_tileoffs_by_dir` (map.cpp:149-158); `exit` is the
 * DiagDirection that neighbour's track must reach back towards this tile for
 * the low-byte bit to be set.
 */
const X_AXIS_NEIGHBOURS: readonly { dx: number; dy: number; exit: number }[] = [
  { dx: 1, dy: 0, exit: 2 }, // DIR_SW -> DIAGDIR_SW
  { dx: -1, dy: 0, exit: 0 }, // DIR_NE -> DIAGDIR_NE
  { dx: 0, dy: 1, exit: 1 }, // DIR_SE -> DIAGDIR_SE
  { dx: 0, dy: -1, exit: 3 }, // DIR_NW -> DIAGDIR_NW
  { dx: 1, dy: 1, exit: 2 }, // DIR_S -> DIAGDIR_SW
  { dx: -1, dy: 1, exit: 0 }, // DIR_E -> DIAGDIR_NE
  { dx: 1, dy: -1, exit: 2 }, // DIR_W -> DIAGDIR_SW
  { dx: -1, dy: -1, exit: 0 }, // DIR_N -> DIAGDIR_NE
];

const Y_AXIS_NEIGHBOURS: readonly { dx: number; dy: number; exit: number }[] = [
  { dx: 0, dy: 1, exit: 1 }, // DIR_SE -> DIAGDIR_SE
  { dx: 0, dy: -1, exit: 3 }, // DIR_NW -> DIAGDIR_NW
  { dx: 1, dy: 0, exit: 2 }, // DIR_SW -> DIAGDIR_SW
  { dx: -1, dy: 0, exit: 0 }, // DIR_NE -> DIAGDIR_NE
  { dx: 1, dy: 1, exit: 1 }, // DIR_S -> DIAGDIR_SE
  { dx: 1, dy: -1, exit: 3 }, // DIR_W -> DIAGDIR_NW
  { dx: -1, dy: 1, exit: 1 }, // DIR_E -> DIAGDIR_SE
  { dx: -1, dy: -1, exit: 3 }, // DIR_N -> DIAGDIR_NW
];

/**
 * `GetRailContinuationInfo` (newgrf_station.cpp:197-235) — variable 0x45. Bit
 * `i+8` is set whenever the i-th neighbour has any track at all; bit `i` only
 * when that track actually reaches back towards this tile — the distinction
 * that lets a GRF draw a dead-end buffer stop differently from a through
 * track. A tunnel/bridge ramp facing the wrong way keeps its upper-byte bit
 * (there IS track there) but never sets the lower one (:223-227).
 */
export function railContinuationInfo(
  axis: number, neighbourAt: (dx: number, dy: number) => RailNeighbourTile,
): number {
  const table = axis === AXIS_X ? X_AXIS_NEIGHBOURS : Y_AXIS_NEIGHBOURS;
  let res = 0;
  for (let i = 0; i < table.length; i++) {
    const { dx, dy, exit } = table[i]!;
    const nb = neighbourAt(dx, dy);
    if (nb.trackBits === 0) continue;
    res |= 1 << (i + 8);
    if (nb.wrongTunnelBridgeExit === true) continue;
    if ((nb.trackBits & DIAGDIR_REACHES_TRACKS[exit]!) !== 0) res |= 1 << i;
  }
  return res >>> 0;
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
  s: StationVarState, variable: number, parameter = 0,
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
    // Falls back to the old constant-zero default when no track scan is wired.
    case 0x45: return st.railNeighbour ? ok(railContinuationInfo(axis, st.railNeighbour)) : ok(0);
    case 0x46: return ok(run(st.axisRun));
    case 0x47: return ok(run(st.typeRun ?? st.axisRun));
    case 0x49: return ok(whole(true));
    // `GetAnimationFrame(this->tile)` (:334-335) — no per-tile frame counter
    // exists in sim (spec 86 §5); the caller supplies it, same as every other
    // ported NewGRF feature's animation frame (e.g. newgrf_objects.ts's
    // `q.animationFrame`).
    case 0x4a: return ok(st.animationFrame ?? 0);
    // Vars 0x66-0x6B (:339-397) need real map-layer facts about a neighbour
    // tile; without a `nearby` provider they report unavailable exactly like
    // any other variable this module does not bind.
    case 0x66: {
      if (!st.nearby) return UNAVAILABLE;
      const nt = st.nearby(...decodeStationOffset(parameter, axis));
      return ok(nt.sameStation ? nt.animationFrame : 0xffffffff);
    }
    case 0x67: {
      if (!st.nearby) return UNAVAILABLE;
      const nt = st.nearby(...decodeStationOffset(parameter, axis));
      // Y-axis stations swap x/y (platformInfo does too) so the land info's
      // east/west slope bits also need swapping when they disagree (:350-353).
      const swap = axis === AXIS_Y && ((nt.landInfo & 1) !== ((nt.landInfo >>> 2) & 1));
      return ok((nt.landInfo ^ (swap ? SLOPE_EW : 0)) >>> 0);
    }
    case 0x68: {
      if (!st.nearby) return UNAVAILABLE;
      const nt = st.nearby(...decodeStationOffset(parameter, axis));
      if (!nt.hasStationRail) return ok(0xffffffff);
      const perpendicular = nt.axis !== axis ? 1 : 0;
      const sameStation = nt.sameStation ? 1 : 0;
      let res = (((nt.gfx >>> 1) & 0x3) << 12) | (perpendicular << 11) | (sameStation << 10);
      if (nt.spec) {
        const ourGrfId = st.specGrfId ?? 0;
        res |= (1 << (nt.spec.grfId !== ourGrfId ? 9 : 8)) | Math.min(nt.spec.localIdx, 0xff);
      }
      return ok(res >>> 0);
    }
    case 0x6a: {
      if (!st.nearby) return UNAVAILABLE;
      const nt = st.nearby(...decodeStationOffset(parameter, axis));
      if (!nt.hasStationRail) return ok(0xffffffff);
      return ok(nt.spec ? nt.spec.grfId >>> 0 : 0);
    }
    case 0x6b: {
      if (!st.nearby) return UNAVAILABLE;
      const nt = st.nearby(...decodeStationOffset(parameter, axis));
      if (!nt.hasStationRail) return ok(0xffffffff);
      if (!nt.spec) return ok(0xfffe);
      return ok(nt.spec.grfId === (st.specGrfId ?? 0) ? nt.spec.localIdx >>> 0 : 0xfffe);
    }
    case 0x82: return ok(50);
    case 0x86: return ok(0);
    case 0xfa: return ok(Math.min(0xffff, st.buildDate ?? 0));
    default: return UNAVAILABLE;
  }
}

/**
 * `StationScopeResolver::GetRandomBits` (newgrf_station.cpp:239-242) — the
 * resolver's own random source for `RandomizedSpriteGroup` branch selection,
 * not a `GetVariable` read (that is var 0x5F, left unbound below — see spec
 * 86 §5). Combines the station-wide bits with the per-tile bits shifted to
 * the high half; both are persisted state that belongs to `station.ts`, so —
 * the same split as every other ported feature's random bits (e.g.
 * `objectRandomBits`, newgrf_objects.ts:516) — the caller supplies them.
 */
export function stationRandomBits(hasStation: boolean, stationBits: number, tileBits: number): number {
  return hasStation ? ((stationBits & 0xffff) | ((tileBits & 0xffff) << 16)) >>> 0 : 0;
}

/**
 * `StationScopeResolver::GetRandomTriggers` (newgrf_station.cpp:245-248) —
 * `st->waiting_random_triggers`, the pending-trigger bitmask a `Randomized`
 * group's `cmpAll`/`triggers` fields test against. Persisted per-station
 * state, so the caller supplies it (same split as `stationRandomBits` above).
 */
export function stationRandomTriggers(hasStation: boolean, triggers: number): number {
  return hasStation ? (triggers & 0xff) >>> 0 : 0;
}

/**
 * `TriggerArea` coverage per `StationAnimationTrigger` (newgrf_station.cpp
 * :906-917) — 0 = TA_TILE, 1 = TA_WHOLE, 2 = TA_PLATFORM (`TriggerArea`,
 * newgrf_station.h). Purely static NewGRF-independent data: which tiles a
 * trigger event visits is `GetRailTileArea`'s job, using real map/station
 * tile lists that belong to `station.ts` (out of scope here — spec 86 §5).
 */
export const STATION_ANIMATION_TRIGGER_AREA: readonly number[] = [
  0, // Built -> TA_TILE
  1, // NewCargo -> TA_WHOLE
  1, // CargoTaken -> TA_WHOLE
  2, // VehicleArrives -> TA_PLATFORM
  2, // VehicleDeparts -> TA_PLATFORM
  2, // VehicleLoads -> TA_PLATFORM
  1, // AcceptanceTick -> TA_WHOLE
  0, // TileLoop -> TA_TILE
  2, // PathReservation -> TA_PLATFORM
];

/**
 * `TriggerArea` coverage per `StationRandomTrigger`
 * (`TriggerStationRandomisation`, newgrf_station.cpp:951-953).
 */
export const STATION_RANDOM_TRIGGER_AREA: readonly number[] = [
  1, 1, 2, 2, 2, 2, // NewCargo/CargoTaken -> TA_WHOLE; the rest -> TA_PLATFORM
];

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

/* ------------------------------------------------ temp-storage registers */

/** CBID_NO_CALLBACK (newgrf_callbacks.h:24) — a relocation resolve is not a
 * callback, so var 0x0C always reads this. */
const CBID_NO_CALLBACK = 0;

/** `SPR_RAIL_PLATFORM_Y_FRONT` (table/sprites.h:408) — relocation offsets are
 * relative to this sprite ("to accommodate for weird NewGRF specs",
 * newgrf_station.cpp:610). */
export const SPR_RAIL_PLATFORM_Y_FRONT = 1069;

/**
 * The generic scope-resolver variables a relocation resolve needs
 * (newgrf_spritegroup.cpp's `GetVariable`, cited spec 76 §5): 0x0C is always
 * `CBID_NO_CALLBACK`, 0x10 is the `var10` being resolved — this is
 * `object.callback_param1`, and it is what `StationResolverObject` reassigns
 * per var10 (`object.callback_param1 = var10`, :626) — 0x18 is the (unused
 * here) second callback parameter. Everything else is an ordinary station
 * variable read.
 */
export function stationRelocationVariable(
  state: StationVarState, var10: number, variable: number, parameter: number,
): VarRead {
  switch (variable) {
    case 0x0c: return ok(CBID_NO_CALLBACK);
    case 0x10: return ok(var10 >>> 0);
    case 0x18: return ok(0);
    default: return stationVariable(state, variable, parameter);
  }
}

/**
 * `GetCustomStationRelocation` (newgrf_station.cpp:622-635) — this is the
 * Action 1/2/3 chain D11's `prepareLayout`/`processRegisters` were built to
 * consume but never had: for one `var10` value, resolve the spec's root
 * sprite-group tree (the same tree the cargo pick in §4 above walks) down to
 * a `RealSpriteGroup`, and use `resolveStationReal` to turn its loaded/loading
 * sprite lists into one concrete sprite id, exactly as the cargo-pick call
 * already tested in D12.
 *
 * Upstream is explicit that `ProcessRegisters` "must be called no matter the
 * type of the sprite resolve result" (:629-631) — register side effects
 * happen during the *walk*, not from its answer — so this always returns a
 * register array, even when nothing resolves (`offset` is then 0, matching a
 * zero-length `ResultSpriteGroup`, :617-618).
 *
 * `temp` is a fresh `TemporaryStorageArray` per call (newgrf_storage.h:173-182
 * — cleared per top-level resolve), matching `SpriteGroup::Resolve` clearing
 * `ResolverObject::temp_store` before each var10's walk.
 */
export function resolveStationRelocation(
  rootGroupId: number,
  registry: GroupRegistry,
  state: StationVarState,
  var10: number,
  cargoType: string | number,
  cargo: StationCargoState | null,
  flags: StationSpecFlags = {},
  randomValue = 0,
): { offset: number; registers: number[] } {
  const temp = new Int32Array(0x110);
  const ctx: ResolveContext = {
    temp,
    randomValue,
    getVariable: (variable, parameter) => stationRelocationVariable(state, var10, variable, parameter),
  };

  const leaf = resolveSpriteGroup(rootGroupId, registry, ctx);
  let offset = 0;
  if (leaf) {
    const sprite = resolveStationReal(leaf.loaded, leaf.loading, cargoType, cargo, flags);
    if (sprite !== null) offset = (sprite - SPR_RAIL_PLATFORM_Y_FRONT) | 0;
  }
  return { offset, registers: Array.from(temp) };
}
