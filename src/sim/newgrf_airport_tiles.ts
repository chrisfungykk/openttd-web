/**
 * NewGRF airport tiles — N6, spec 85 (feature 0x11). Pure, deterministic.
 *
 * Parses feature 0x11's Action 0 property stream into a GRF-local spec
 * registry, and answers feature 0x11's variable scope. Does not merge specs
 * into any S6 default table, run a callback, or wire animation stepping
 * into a live tile driver (spec 85 §0 — all deferred).
 *
 * Upstream: ref/openttd @ 15.3
 *   src/newgrf/newgrf_act0_airports.cpp:176-262 (AirportTilesChangeInfo: props 08-12)
 *   src/newgrf/newgrf_act0.cpp:95-138           (HandleChangeInfoResult — CIR_* -> DisableGrf)
 *   src/airport.h                                (id-space constants)
 *   src/newgrf_airporttiles.h:1-96                (AirportTileSpec, resolvers)
 *   src/newgrf_airporttiles.cpp:164-203           (AirportTileScopeResolver::GetVariable,
 *                                                   GetRelativePosition)
 *   src/newgrf_callbacks.h:427-434                (AirportTileCallbackMask)
 *   src/station_type.h:103-111                    (AirportAnimationTrigger)
 */

import type { VarRead } from './newgrf_var2';
import { Reader } from './newgrf';

/** `GrfSpecFeature::GSF_AIRPORTTILES` (newgrf.h) — feature 0x11. */
export const GSF_AIRPORTTILES = 0x11;

/** `NEW_AIRPORTTILE_OFFSET` (airport.h) — original airport tiles occupy
 * 0..73; GRF-defined tiles start here, and prop 0x08's `subs_id` must stay
 * below this (spec 85 §1.2). */
export const NEW_AIRPORTTILE_OFFSET = 74;

/** `NUM_AIRPORTTILES_PER_GRF` (airport.h) — id-range bound for scanning. */
export const NUM_AIRPORTTILES_PER_GRF = 255;

/** `NUM_AIRPORTTILES` (airport.h) — total airport-tile id space. */
export const NUM_AIRPORTTILES = 256;

/** `INVALID_AIRPORTTILE` (airport.h) — == `NUM_AIRPORTTILES`. */
export const INVALID_AIRPORTTILE = 256;

/** `AirportTileCallbackMask` (newgrf_callbacks.h:427-434) — non-sequential,
 * gaps at bit positions 2 and 3; preserved bit-for-bit, not renumbered. */
export enum AirportTileCallbackMask {
  AnimationNextFrame = 1 << 0,
  AnimationSpeed = 1 << 1,
  ShapeCheck = 1 << 4,
  DrawFoundations = 1 << 5,
  Autoslope = 1 << 6,
}

/** `AirportAnimationTrigger` (station_type.h:103-111) — sequential. */
export enum AirportAnimationTrigger {
  Built = 1 << 0,
  TileLoop = 1 << 1,
  NewCargo = 1 << 2,
  CargoTaken = 1 << 3,
  AcceptanceTick = 1 << 4,
  AirplaneTouchdown = 1 << 5,
}

/** `AnimationStatus` (newgrf_animation_type.h) — re-declared locally (not
 * imported from `newgrf_houses.ts`/`newgrf_industry_tiles.ts`, out of
 * bounds for this phase), same values, same upstream source. */
export enum AnimationStatus {
  NonLooping = 0x00,
  Looping = 0x01,
  NoAnimation = 0xff,
}

/** A GRF-local airport tile spec (`AirportTileSpec`). Keyed by the id the
 * GRF itself assigns (0..255, including 0-73 when a GRF redefines an
 * original), not merged into any S6 table (spec 85 §0). */
export interface GrfAirportTileSpec {
  /** Prop 0x08 — the original tile this spec was copied from (spec 85 §1.2). */
  substituteId: number;
  /** Prop 0x09 — raw override byte; registry effect deferred (spec 85 §4.2). */
  overrideId: number;
  /** Prop 0x0E — `AirportTileCallbackMask` bits. */
  callbackMask: number;
  /** Prop 0x0F (frames, byte) — forced to 0 on allocation (spec 85 §1.2),
   * never inherited from the substitute (`tsp->animation = {}`). */
  animationFrames: number;
  /** Prop 0x0F (status, byte) — forced on allocation. */
  animationStatus: AnimationStatus;
  /** Prop 0x10 — **not clamped** (spec 85 §4.2), forced to 0 on allocation. */
  animationSpeed: number;
  /** Prop 0x11 — `AirportAnimationTrigger` bits, forced to 0 on allocation. */
  animationTriggers: number;
  /** Never written by any Action 0 property — only ever inherited from the
   * substitute (`animation_special_flags`, newgrf_airporttiles.h). Carried
   * for completeness; no `readAirportTileProp` case touches it, faithful to
   * upstream having none either (spec 85 §4.2). */
  animationSpecialFlags: number;
}

function emptyAirportTileSpec(substituteId: number): GrfAirportTileSpec {
  return {
    substituteId,
    overrideId: 0,
    callbackMask: 0,
    animationFrames: 0,
    animationStatus: AnimationStatus.NonLooping,
    animationSpeed: 0,
    animationTriggers: 0,
    animationSpecialFlags: 0,
  };
}

/**
 * What the allocator copies from an existing original airport tile
 * (`AirportTileSpec(*AirportTileSpec::Get(subs_id))`, act0_airports.cpp:~206).
 * Decoupled from any S6 default table — the caller bridges whatever
 * original-tile data it has into this shape (mirrors
 * `IndustryTileSubstituteBase`, spec 83 §1).
 */
export interface AirportTileSubstituteBase {
  callbackMask: number;
  animationSpecialFlags: number;
}

/**
 * The spec registry (`AirportTileSpec::Get(id)` post-allocation). Small
 * class rather than a bare `Map`, matching `IndustryTileSpecRegistry`.
 */
export class AirportTileSpecRegistry {
  readonly specs = new Map<number, GrfAirportTileSpec>();

  /**
   * Z1: the GRF was disabled by an unknown property (`CIR_UNKNOWN` →
   * `HandleChangeInfoResult` → `DisableGrf`, newgrf_act0.cpp:112-139;
   * newgrf.cpp:135-157). Upstream marks the whole GRF `GCS_DISABLED`, so
   * nothing it defined is used — the specs below are what the scan managed
   * before it stopped, and a caller must not apply them when this is set.
   */
  grfDisabled = false;

  get(id: number): GrfAirportTileSpec | null {
    return this.specs.get(id) ?? null;
  }

  /**
   * The *only* place a spec is created (spec 85 §1.2). Faithful to
   * `*this->tiles[airpttile] == nullptr`: called every time prop 0x08
   * targets `id`, but only the first call does anything — later calls for
   * the same id are no-ops. **Unlike airports' own allocator, there is no
   * `subs_id == 0xff` disable branch** — the caller is expected to have
   * already rejected an out-of-range `subs_id` before calling this. On
   * first allocation the animation fields are always reset to the "no
   * animation" seed (`tsp->animation = {}`), regardless of what the
   * substitute held — `callbackMask`/`animationSpecialFlags` are the only
   * fields actually copied from `base`.
   */
  allocate(id: number, substituteId: number, base: AirportTileSubstituteBase): GrfAirportTileSpec {
    let s = this.specs.get(id);
    if (s) return s;
    s = emptyAirportTileSpec(substituteId);
    s.callbackMask = base.callbackMask;
    s.animationSpecialFlags = base.animationSpecialFlags;
    // animationFrames/animationStatus/animationSpeed/animationTriggers stay
    // at emptyAirportTileSpec's blank seed (spec 85 §1.2) — never copied.
    this.specs.set(id, s);
    return s;
  }
}

/* ------------------------------------------------------------ property table */

/** `SkipBadgeList` (newgrf_act0.cpp:72-78) — a word count, then that many
 * words. Upstream passes `GSF_TRAMTYPES` instead of `GSF_AIRPORTTILES` here
 * (act0_airports.cpp:251-252) — likely a genuine copy-paste bug, harmless
 * to this port either way since the feature id isn't threaded through a
 * width-only skip (spec 85 §4.2). */
function skipBadgeList(r: Reader): void {
  let count = r.u16();
  while (count-- > 0) r.u16();
}

/**
 * One property, applied to an already-allocated spec
 * (`AirportTilesChangeInfo`, act0_airports.cpp:197-258). Returns false for
 * an unknown property, ending the record's remaining properties (spec 85
 * §7).
 */
function readAirportTileProp(r: Reader, prop: number, spec: GrfAirportTileSpec): boolean {
  switch (prop) {
    case 0x09: spec.overrideId = r.u8(); return true;
    case 0x0e: spec.callbackMask = r.u8(); return true;
    case 0x0f: { // frames (byte) + status (byte)
      spec.animationFrames = r.u8();
      const status = r.u8();
      spec.animationStatus = status === 0 ? AnimationStatus.NonLooping : status === 1 ? AnimationStatus.Looping : AnimationStatus.NoAnimation;
      return true;
    }
    case 0x10: spec.animationSpeed = r.u8(); return true; // NOT clamped (spec 85 §4.2)
    case 0x11: spec.animationTriggers = r.u8(); return true;
    case 0x12:
      // Badge list (ReadBadgeList upstream) — deferred (spec 85 §0); consume
      // the word-count-prefixed list so the reader stays aligned.
      skipBadgeList(r);
      return true;
    default:
      return false;
  }
}

/** A GRF record, as `readRecords` produces them (matches `AirportScanRecord`). */
export interface AirportTileScanRecord {
  data: Uint8Array;
  isRealSprite: boolean;
}

/**
 * Scan a GRF's Action 0 feature-0x11 records into an `AirportTileSpecRegistry`.
 *
 * There is no `IgnoreAirportTileProperty` table upstream (spec 85 §2) — the
 * inline guard `prop != 0x08 && tsp == nullptr` returns `CIR_INVALID_ID`
 * (which disables the whole GRF, act0.cpp:112-127) for *any* other property
 * targeting an unallocated id — including prop 0x09, which (unlike
 * airports' own guard) is given no exemption here either (spec 85 §4.2).
 * This port bails the whole scan immediately in that situation.
 */
export function scanAirportTileSpecs(
  records: readonly AirportTileScanRecord[],
  getSubstitute: (subsId: number) => AirportTileSubstituteBase | null,
): AirportTileSpecRegistry {
  const registry = new AirportTileSpecRegistry();

  for (const rec of records) {
    if (rec.isRealSprite || rec.data.length < 5) continue;
    if (rec.data[0] !== 0x00) continue;
    const r = new Reader(rec.data);
    r.u8(); // action
    if (r.u8() !== GSF_AIRPORTTILES) continue;
    const numProps = r.u8();
    const numIds = r.u8();
    const firstId = r.extByte();
    const last = firstId + numIds;

    if (last > NUM_AIRPORTTILES_PER_GRF) continue; // CIR_INVALID_ID — malformed range, skip the record

    try {
      for (let p = 0; p < numProps; p++) {
        const prop = r.u8();
        for (let id = firstId; id < last; id++) {
          if (prop === 0x08) {
            const subsId = r.u8();
            if (subsId >= NEW_AIRPORTTILE_OFFSET) continue; // silent ignore, no write (spec 85 §1.2)
            const base = getSubstitute(subsId);
            if (base === null) continue;
            registry.allocate(id, subsId, base); // no-op if `id` was already allocated
            continue;
          }
          const existing = registry.get(id);
          if (!existing) return registry; // no ignore table — bail (spec 85 §2, §7)
          if (!readAirportTileProp(r, prop, existing)) { registry.grfDisabled = true; return registry; } // CIR_UNKNOWN → DisableGrf
        }
      }
    } catch {
      // Malformed record contributes what it managed, rather than throwing —
      // also stands in for upstream's GRF-disable-on-overflow behaviour,
      // which this module has no mechanism for (spec 85 §7).
      return registry;
    }
  }
  return registry;
}

/* -------------------------------------------------------- the variable scope */

const UNAVAILABLE: VarRead = { value: 0xffffffff, available: false };
const ok = (v: number): VarRead => ({ value: v >>> 0, available: true });

/**
 * `GetNearbyTile`'s offset decode (newgrf_commons.cpp:411-425), signed
 * nibbles — same shape as industry tiles' own `decodeOffsetSigned`,
 * re-declared locally per module-independence convention (spec 83 §8).
 */
export function decodeOffsetSigned(parameter: number): readonly [number, number] {
  let x = parameter & 0x0f;
  let y = (parameter >> 4) & 0x0f;
  if (x >= 8) x -= 16;
  if (y >= 8) y -= 16;
  return [x, y];
}

/**
 * `GetRelativePosition` (shared free function, `extern`-declared in
 * newgrf_airporttiles.cpp — the exact same formula industry tiles' own var
 * 0x43 uses): `((y&0xF)<<20)|((x&0xF)<<16)|(y<<8)|x`. Re-declared locally
 * (not cross-imported) per this port's per-module-independence convention.
 */
export function packRelativePosition(dx: number, dy: number): number {
  const xByte = dx & 0xff;
  const yByte = dy & 0xff;
  return (((dy & 0xf) << 20) | ((dx & 0xf) << 16) | (yByte << 8) | xByte) >>> 0;
}

/**
 * `AirportTileScopeResolver::GetVariable` (newgrf_airporttiles.cpp:164-203).
 * Unlike airports' own resolver, there is no top-level station-null gate to
 * model — upstream itself asserts a station always exists (matching
 * industry tiles' resolver shape, spec 83 §9). Every case is unconditional
 * given a concrete tile.
 */
export interface AirportTileQuery {
  /** Var 0x41 — terrain type at this tile. */
  terrainType: number;
  /** Var 0x42 — town-radius-group of the closest town. */
  townZone: number;
  /** Var 0x43's already-decoded relative offset from the airport's own
   * tile; caller supplies `(dx, dy)`, this module packs the word via
   * `packRelativePosition`. */
  relativeDx: number;
  relativeDy: number;
  /** Var 0x44 — animation frame at this tile. */
  animationFrame: number;
  /** Var 0x60 — packed nearby land info + "same airport" bit
   * (`GetNearbyAirportTileInformation`); `parameter === 0` skips re-tiling
   * (caller is expected to honour that by returning this tile's own
   * info — matches industry tiles' own 0x60 special case, spec 83 §9). */
  nearbyTileInfo(dx: number, dy: number): number;
  /** Var 0x61 — animation frame at a nearby tile if it belongs to this
   * station's airport, else `0xFFFFFFFF` (upstream `UINT_MAX`, NOT 0). */
  nearbyAnimationFrame(dx: number, dy: number): number;
  /** Var 0x62 — airport-tile id at a nearby offset
   * (`GetAirportTileIDAtOffset`, cross-GRF override lookup deferred). */
  nearbyTileId(dx: number, dy: number): number;
}

export function airportTileVariable(q: AirportTileQuery, variable: number, parameter: number): VarRead {
  switch (variable) {
    case 0x41: return ok(q.terrainType);
    case 0x42: return ok(q.townZone);
    case 0x43: return ok(packRelativePosition(q.relativeDx, q.relativeDy));
    case 0x44: return ok(q.animationFrame);
    case 0x60: { // parameter==0 uses this tile itself; caller's delegate is expected to honour that
      if (parameter === 0) return ok(q.nearbyTileInfo(0, 0));
      const [dx, dy] = decodeOffsetSigned(parameter);
      return ok(q.nearbyTileInfo(dx, dy));
    }
    case 0x61: { const [dx, dy] = decodeOffsetSigned(parameter); return ok(q.nearbyAnimationFrame(dx, dy)); }
    case 0x62: { const [dx, dy] = decodeOffsetSigned(parameter); return ok(q.nearbyTileId(dx, dy)); }
    case 0x7a: // badges — deferred (spec 85 §0)
      return UNAVAILABLE;
    default:
      return UNAVAILABLE;
  }
}
