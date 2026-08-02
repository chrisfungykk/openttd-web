/**
 * NewGRF industry tiles — N5, spec 83 (feature 0x09). Pure, deterministic.
 *
 * Parses feature 0x09's Action 0 property stream into a GRF-local spec
 * registry, and answers feature 0x09's variable scope. Does not merge specs
 * into `src/sim/data/industries.ts`, run a callback, or wire tile acceptance
 * into `src/sim/industry.ts`'s live cargo flow (spec 83 §10 — all deferred).
 *
 * Upstream: ref/openttd @ 15.3
 *   src/newgrf/newgrf_act0_industries.cpp:32-62   (IgnoreIndustryTileProperty)
 *   src/newgrf/newgrf_act0_industries.cpp:72-202  (IndustrytilesChangeInfo: props 08-14)
 *   src/industry_type.h:48-60                      (id-space constants)
 *   src/industry_map.h:54                           (GFX_WATERTILE_SPECIALCHECK — shared with newgrf_industries.ts)
 *   src/newgrf_callbacks.h:400-409                  (IndustryTileCallbackMask)
 *   src/newgrf_industrytiles.cpp:1-200              (IndustryTileScopeResolver::GetVariable,
 *                                                     GetRelativePosition)
 *   src/newgrf_commons.h:303                        (GetNearbyTile signed_offsets default)
 */

import type { VarRead } from './newgrf_var2';
import { Reader } from './newgrf';

/** `GrfSpecFeature::GSF_INDUSTRYTILES` (newgrf.h:78) — feature 0x09. */
export const GSF_INDUSTRYTILES = 0x09;

/** `NEW_INDUSTRYTILEOFFSET` (industry_type.h:52) — original industry tiles
 * occupy 0..174; GRF-defined tiles start here, and prop 0x08's `subs_id`
 * must stay below this (spec 83 §1). */
export const NEW_INDUSTRYTILEOFFSET = 175;

/** `NUM_INDUSTRYTILES_PER_GRF` (industry_type.h:48) — id-range bound for scanning. */
export const NUM_INDUSTRYTILES_PER_GRF = 255;

/** `NUM_INDUSTRYTILES` (industry_type.h:53) — total industry-tile id space. */
export const NUM_INDUSTRYTILES = 512;

/** `INVALID_INDUSTRYTILE` (industry_type.h:51). */
export const INVALID_INDUSTRYTILE = 512;

/** `INDUSTRYTILE_NOANIM` (industry_type.h:50) — sentinel forced onto
 * `animProduction`/`animNext` on allocation (spec 83 §1), never inherited
 * from the substitute. */
export const INDUSTRYTILE_NOANIM = 0xff;

/** `INDUSTRY_NUM_INPUTS` (industry_type.h:57) — the *single* array size for
 * `acceptsCargo`/`acceptance`; unlike houses there is no smaller "original"
 * backing array, only classic props that address slots 0-2 (spec 83 §4). */
export const INDUSTRY_NUM_INPUTS = 16;

/** `INDUSTRY_ORIGINAL_NUM_INPUTS` (industry_type.h:59) — how many of the 16
 * slots props 0x0A/0x0B/0x0C can address. */
export const INDUSTRY_ORIGINAL_NUM_INPUTS = 3;

/** `GFX_WATERTILE_SPECIALCHECK` (industry_map.h:54) — not directly used by
 * this feature's props, but shared naming with `newgrf_industries.ts`'s
 * layout parser. */
export const GFX_WATERTILE_SPECIALCHECK = 0xff;

/** `IndustryTileSpecialFlag` (newgrf_industrytiles.h, prop 0x12). */
export enum IndustryTileSpecialFlag {
  NextFrameRandomBits = 1 << 0,
  AcceptsAllCargo = 1 << 1,
}

/** `IndustryTileCallbackMask` (newgrf_callbacks.h:400-409). */
export enum IndustryTileCallbackMask {
  AnimationNextFrame = 1 << 0,
  AnimationSpeed = 1 << 1,
  CargoAcceptance = 1 << 2,
  AcceptCargo = 1 << 3,
  ShapeCheck = 1 << 4,
  DrawFoundations = 1 << 5,
  Autoslope = 1 << 6,
}

/** `AnimationStatus` (newgrf_animation_type.h:13-17) — re-declared locally
 * (not imported from `newgrf_houses.ts`/`newgrf_objects.ts`, out of bounds
 * for this phase), same values, same upstream source. */
export enum AnimationStatus {
  NonLooping = 0x00,
  Looping = 0x01,
  NoAnimation = 0xff,
}

/**
 * A GRF-local industry tile spec (`IndustryTileSpec`). Keyed by the id the
 * GRF itself assigns (0..511, including 0-174 when a GRF redefines an
 * original), not merged into any S6 table (spec 83 §0).
 */
export interface GrfIndustryTileSpec {
  /** Prop 0x08 — the original tile this spec was copied from (spec 83 §1). */
  substituteId: number;
  /** Prop 0x09 — raw override byte; registry effect deferred (spec 83 §11). */
  overrideId: number;
  /** Props 0x0A/0x0B/0x0C (classic, slots 0-2, clamped [0,16] unsigned) and
   * 0x13 (variable-length, up to 16 slots, **signed** int8, unclamped) —
   * spec 83 §6. Slot value `-1` (`INVALID_CARGO` sentinel-adjacent) means
   * "unset" for a 0x13 slot beyond what was written. */
  acceptsCargo: number[];
  acceptance: number[];
  /** Prop 0x0D — `IndustryTileSpecialFlag` bits are folded in separately as
   * `specialFlags`; this raw byte is `land_shape_flags` (foundation/slope
   * behaviour), stored unresolved. */
  landShapeFlags: number;
  /** Props 0x0E (low) — `IndustryTileCallbackMask` bits. */
  callbackMask: number;
  /** Prop 0x0F — frame count + status byte, packed as one word on the wire. */
  animationFrames: number;
  animationStatus: AnimationStatus;
  /** Prop 0x10, clamped to [1, 16] (act0_industries.cpp). */
  animationSpeed: number;
  /** Prop 0x11 — `IndustryAnimationTrigger` bits. */
  animationTriggers: number;
  /** Prop 0x12 — `IndustryTileSpecialFlag` bits. */
  specialFlags: number;
  /** Forced on allocation (spec 83 §1), never inherited from the substitute. */
  animProduction: number;
  animNext: number;
}

function emptyIndustryTileSpec(substituteId: number): GrfIndustryTileSpec {
  return {
    substituteId,
    overrideId: 0,
    acceptsCargo: new Array(INDUSTRY_NUM_INPUTS).fill(0xff), // INVALID_CARGO
    acceptance: new Array(INDUSTRY_NUM_INPUTS).fill(0),
    landShapeFlags: 0,
    callbackMask: 0,
    animationFrames: 0,
    animationStatus: AnimationStatus.NonLooping,
    animationSpeed: 1,
    animationTriggers: 0,
    specialFlags: 0,
    animProduction: INDUSTRYTILE_NOANIM,
    animNext: INDUSTRYTILE_NOANIM,
  };
}

/**
 * What the allocator copies from an existing original industry tile
 * (`IndustryTileSpec(*GetIndustryTileSpec(subs_id))`,
 * act0_industries.cpp:~85). Decoupled from any S6 default table — the
 * caller bridges whatever original-tile data it has into this shape.
 */
export interface IndustryTileSubstituteBase {
  acceptsCargo: readonly number[]; // length INDUSTRY_NUM_INPUTS
  acceptance: readonly number[]; // length INDUSTRY_NUM_INPUTS
  landShapeFlags: number;
  callbackMask: number;
  animationFrames: number;
  animationStatus: AnimationStatus;
  animationSpeed: number;
  animationTriggers: number;
  specialFlags: number;
}

/**
 * The spec registry (`GetIndustryTileSpec(id)` post-allocation). Small class
 * rather than a bare `Map`, matching `HouseSpecRegistry`/`ObjectClassRegistry`.
 */
export class IndustryTileSpecRegistry {
  readonly specs = new Map<number, GrfIndustryTileSpec>();

  /**
   * Z1: the GRF was disabled by an unknown property (`CIR_UNKNOWN` →
   * `HandleChangeInfoResult` → `DisableGrf`, newgrf_act0.cpp:112-139;
   * newgrf.cpp:135-157). Upstream marks the whole GRF `GCS_DISABLED`, so
   * nothing it defined is used — the specs below are what the scan managed
   * before it stopped, and a caller must not apply them when this is set.
   */
  grfDisabled = false;

  get(id: number): GrfIndustryTileSpec | null {
    return this.specs.get(id) ?? null;
  }

  /**
   * The *only* place a spec is created (spec 83 §1). Faithful to
   * `if (tsp == nullptr)`: called every time prop 0x08 targets `id`, but only
   * the first call does anything — later calls for the same id are no-ops.
   * **Unlike industries' (and houses') allocator, there is no `subs_id ==
   * 0xFF` disable branch** — the caller is expected to have already rejected
   * an out-of-range `subs_id` before calling this (spec 83 §1).
   */
  allocate(id: number, substituteId: number, base: IndustryTileSubstituteBase): GrfIndustryTileSpec {
    let s = this.specs.get(id);
    if (s) return s;
    s = emptyIndustryTileSpec(substituteId);
    s.acceptsCargo = [...base.acceptsCargo];
    s.acceptance = [...base.acceptance];
    s.landShapeFlags = base.landShapeFlags;
    s.callbackMask = base.callbackMask;
    s.animationFrames = base.animationFrames;
    s.animationStatus = base.animationStatus;
    s.animationSpeed = base.animationSpeed;
    s.animationTriggers = base.animationTriggers;
    s.specialFlags = base.specialFlags;
    // animProduction/animNext intentionally left at emptyIndustryTileSpec's
    // INDUSTRYTILE_NOANIM seed (spec 83 §1) — never copied from `base`.
    this.specs.set(id, s);
    return s;
  }
}

/* ------------------------------------------------------------ property table */

/** `SkipBadgeList` (newgrf_act0.cpp:72-78) — a word count, then that many words. */
function skipBadgeList(r: Reader): void {
  let count = r.u16();
  while (count-- > 0) r.u16();
}

/**
 * One property, applied to an already-allocated spec (`IndustrytilesChangeInfo`,
 * act0_industries.cpp:72-202). Returns false for an unknown property, ending
 * the record's remaining properties (spec 83 §2.2).
 */
function readIndustryTileProp(r: Reader, prop: number, spec: GrfIndustryTileSpec): boolean {
  switch (prop) {
    case 0x08: // substitute id — allocator-only; already consumed by scanIndustryTileSpecs
      r.u8();
      return true;
    case 0x09: spec.overrideId = r.u8(); return true;
    case 0x0a: case 0x0b: case 0x0c: { // classic acceptance, slot prop-0x0A: cargo byte + clamped-unsigned acceptance byte
      const slot = prop - 0x0a;
      const cargo = r.u8();
      const acc = r.u8();
      spec.acceptsCargo[slot] = cargo;
      spec.acceptance[slot] = Math.min(Math.max(acc, 0), 16);
      return true;
    }
    case 0x0d: spec.landShapeFlags = r.u8(); return true;
    case 0x0e: spec.callbackMask = r.u8(); return true;
    case 0x0f: { // frames (byte) + status (byte)
      spec.animationFrames = r.u8();
      const status = r.u8();
      spec.animationStatus = status === 0 ? AnimationStatus.NonLooping : status === 1 ? AnimationStatus.Looping : AnimationStatus.NoAnimation;
      return true;
    }
    case 0x10: spec.animationSpeed = Math.min(Math.max(r.u8(), 1), 16); return true;
    case 0x11: spec.animationTriggers = r.u8(); return true;
    case 0x12: spec.specialFlags = r.u8(); return true;
    case 0x13: { // variable-length: count-prefixed (cargo byte, SIGNED int8 acceptance byte) pairs — spec 83 §6
      const n = r.u8();
      const cargoes: number[] = [];
      const accepts: number[] = [];
      for (let i = 0; i < n && i < INDUSTRY_NUM_INPUTS; i++) {
        cargoes.push(r.u8());
        const v = r.u8();
        accepts.push(v >= 0x80 ? v - 0x100 : v); // signed, NOT clamped
      }
      // Slots beyond n are reset (upstream fills the rest of the array with
      // INVALID_CARGO / 0 when this variable-length prop is present).
      for (let i = n; i < INDUSTRY_NUM_INPUTS; i++) {
        cargoes.push(0xff);
        accepts.push(0);
      }
      spec.acceptsCargo = cargoes;
      spec.acceptance = accepts;
      return true;
    }
    case 0x14:
      // Badge list (ReadBadgeList upstream), not a ground-sprite word.
      // Badges are deferred (spec 83 §11); consume the word-count-prefixed
      // list so the reader stays aligned, but store nothing.
      skipBadgeList(r);
      return true;
    default:
      return false;
  }
}

/**
 * `IgnoreIndustryTileProperty` (act0_industries.cpp:32-62) — the same
 * property widths as `readIndustryTileProp`, but consumes without writing.
 * Used when a non-0x08 property names an id that has not been allocated yet.
 */
function ignoreIndustryTileProperty(r: Reader, prop: number): boolean {
  switch (prop) {
    case 0x09: case 0x0d: case 0x0e: case 0x10: case 0x11: case 0x12:
      r.u8();
      return true;
    case 0x0a: case 0x0b: case 0x0c: case 0x0f:
      r.u16();
      return true;
    // NOTE: upstream `IgnoreIndustryTileProperty` (newgrf_act0_industries.cpp
    // :32-62) has NO case for 0x14 — a genuine ignore-table gap (mirrors
    // houses' prop 0x24 gap, spec 82 §8). Falls through to `default: return
    // false`, so prop 0x14 targeting an unallocated tile id is CIR_UNKNOWN,
    // not silently skipped. Do not "fix" this by adding a case here.
    case 0x13: {
      const n = r.u8();
      r.skip(n * 2);
      return true;
    }
    default:
      return false;
  }
}

/** A GRF record, as `readRecords` produces them (matches `HouseScanRecord`). */
export interface IndustryTileScanRecord {
  data: Uint8Array;
  isRealSprite: boolean;
}

/**
 * Scan a GRF's Action 0 feature-0x09 records into an `IndustryTileSpecRegistry`.
 *
 * Structurally the same walk as N4's `scanHouseSpecs` — `<00> <feature>
 * <num-props> <num-ids> <first-id (extByte)> <props…>` — with the
 * copy-once allocator (spec 83 §1) and no 0xFF-disable branch (unlike
 * houses/industries' own prop 0x08).
 */
export function scanIndustryTileSpecs(
  records: readonly IndustryTileScanRecord[],
  getSubstitute: (subsId: number) => IndustryTileSubstituteBase | null,
): IndustryTileSpecRegistry {
  const registry = new IndustryTileSpecRegistry();

  for (const rec of records) {
    if (rec.isRealSprite || rec.data.length < 5) continue;
    if (rec.data[0] !== 0x00) continue;
    const r = new Reader(rec.data);
    r.u8(); // action
    if (r.u8() !== GSF_INDUSTRYTILES) continue;
    const numProps = r.u8();
    const numIds = r.u8();
    const firstId = r.extByte();
    const last = firstId + numIds;

    if (last > NUM_INDUSTRYTILES_PER_GRF) continue; // CIR_INVALID_ID — malformed range, skip the record

    try {
      for (let p = 0; p < numProps; p++) {
        const prop = r.u8();
        for (let id = firstId; id < last; id++) {
          if (prop === 0x08) {
            const subsId = r.u8();
            if (subsId >= NEW_INDUSTRYTILEOFFSET) continue; // rejected: no 0xFF-disable branch here (spec 83 §1)
            const base = getSubstitute(subsId);
            if (base === null) continue;
            registry.allocate(id, subsId, base); // no-op if `id` was already allocated
            continue;
          }
          const existing = registry.get(id);
          if (!existing) {
            if (!ignoreIndustryTileProperty(r, prop)) { registry.grfDisabled = true; return registry; } // CIR_UNKNOWN → DisableGrf
            continue;
          }
          if (!readIndustryTileProp(r, prop, existing)) { registry.grfDisabled = true; return registry; } // CIR_UNKNOWN → DisableGrf
        }
      }
    } catch {
      // Malformed record contributes what it managed, rather than throwing —
      // also stands in for upstream's GRF-disable-on-overflow behaviour,
      // which this module has no mechanism for (spec 83 §2.2).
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
 * nibbles. Industry TILES use this signed form throughout — vars 0x60/0x61
 * pass it explicitly, 0x62 takes the header default (`= true`) — unlike
 * industries' own 0x60-0x63, which mix signed and unsigned per-variable
 * (spec 83 §8).
 */
export function decodeOffsetSigned(parameter: number): readonly [number, number] {
  let x = parameter & 0x0f;
  let y = (parameter >> 4) & 0x0f;
  if (x >= 8) x -= 16;
  if (y >= 8) y -= 16;
  return [x, y];
}

/**
 * `IndustryTileScopeResolver::GetVariable` (newgrf_industrytiles.cpp:62-103).
 * Unlike industries' resolver there is no top-level tile-validity gate —
 * every case assumes a concrete tile and computes unconditionally; 0x40 and
 * 0x44 additionally check "is this tile actually MP_INDUSTRY" and fall back
 * to 0 rather than being gated on tile *existence* (spec 83 §9).
 */
export interface IndustryTileQuery {
  /** Var 0x40/0x44's own gate — "is `this->tile` actually this industry's
   * tile" (`IsTileType(this->tile, MP_INDUSTRY)`), not a general
   * tile-validity flag. */
  isIndustryTile: boolean;
  /** Var 0x40 — `GetIndustryConstructionStage`, 0-3; only meaningful when
   * `isIndustryTile`. */
  constructionStage: number;
  /** Var 0x41 — terrain type, unconditional. */
  terrainType: number;
  /** Var 0x42 — town zone of the nearest town, unconditional. */
  townZone: number;
  /** Var 0x43 — `GetRelativePosition`: `((y&0xF)<<20)|((x&0xF)<<16)|(y<<8)|x`
   * relative to the industry's northernmost tile; caller supplies the
   * already-packed word (geometry is map state, out of this module's
   * reach). */
  relativePosition: number;
  /** Var 0x44 — animation frame 0-255; only meaningful when `isIndustryTile`. */
  animationFrame: number;
  /** Var 0x60 — packed nearby land info + "same industry" bit
   * (`GetNearbyIndustryTileInformation`, signed offset, only re-tiles when
   * `parameter != 0`). */
  nearbyTileInfo(dx: number, dy: number): number;
  /** Var 0x61 — animation frame at a nearby tile if it belongs to the same
   * industry, else `0xFFFFFFFF` (upstream `UINT_MAX`, NOT 0 — spec 83 §9). */
  nearbyAnimationFrame(dx: number, dy: number): number;
  /** Var 0x62 — industry-tile id at a nearby offset (`GetIndustryIDAtOffset`). */
  nearbyTileId(dx: number, dy: number): number;
}

export function industryTileVariable(q: IndustryTileQuery, variable: number, parameter: number): VarRead {
  switch (variable) {
    case 0x40: return ok(q.isIndustryTile ? q.constructionStage : 0);
    case 0x41: return ok(q.terrainType);
    case 0x42: return ok(q.townZone);
    case 0x43: return ok(q.relativePosition);
    case 0x44: return ok(q.isIndustryTile ? q.animationFrame : 0);
    case 0x60: { // parameter==0 uses this tile itself; caller's delegate is expected to honour that (upstream skips the re-tile step)
      if (parameter === 0) return ok(q.nearbyTileInfo(0, 0));
      const [dx, dy] = decodeOffsetSigned(parameter);
      return ok(q.nearbyTileInfo(dx, dy));
    }
    case 0x61: { const [dx, dy] = decodeOffsetSigned(parameter); return ok(q.nearbyAnimationFrame(dx, dy)); }
    case 0x62: { const [dx, dy] = decodeOffsetSigned(parameter); return ok(q.nearbyTileId(dx, dy)); }
    case 0x7a: // badges — deferred (spec 83 §11)
      return UNAVAILABLE;
    default:
      return UNAVAILABLE;
  }
}
