/**
 * NewGRF houses — N4, spec 82. Pure, deterministic.
 *
 * Sits on top of S6's house base (`src/sim/data/houses.ts`, the 110 original
 * houses), the way N3's object registry sat on top of S6's objects: this
 * module parses feature 0x07's Action 0 property stream into a GRF-local
 * spec registry, and answers feature 0x07's variable scope — it does not
 * merge specs into S6's house table, run a callback, or advance a
 * construction stage on a real tile (spec 82 §7 — all deferred). Town growth
 * (`src/sim/town.ts`) is explicitly out of scope for this phase.
 *
 * Upstream: ref/openttd @ 15.3
 *   src/newgrf/newgrf_act0_houses.cpp:29-86    (IgnoreTownHouseProperty)
 *   src/newgrf/newgrf_act0_houses.cpp:96-356   (TownHouseChangeInfo: props 08-24)
 *   src/house.h:27-133                          (constants, BuildingFlag, HouseZone,
 *                                                 HouseExtraFlag, HouseSpec)
 *   src/newgrf_callbacks.h:341-356              (HouseCallbackMask)
 *   src/newgrf_house.cpp:235-245                (GetNumHouses)
 *   src/newgrf_house.cpp:254-305                (GetNearbyTileInformation, GetDistanceFromNearbyHouse)
 *   src/newgrf_house.cpp:310-454                (HouseScopeResolver::GetVariable)
 *   src/town_map.h:184-249                      (construction stage/tick packed counter)
 *   src/timer/timer_game_common.h:163-176       (ORIGINAL_BASE_YEAR, MAX_YEAR)
 *   src/gfx_type.h:282-302                       (Colours — prop 0x08's colour seed)
 */

import type { VarRead } from './newgrf_var2';
import { Reader } from './newgrf';

/** `GrfSpecFeature::GSF_HOUSES` (newgrf.h:84) — feature 0x07. */
export const GSF_HOUSES = 0x07;

/** `NEW_HOUSE_OFFSET` (house.h:27) — the 110 original houses occupy 0..109;
 * GRF-defined houses start here. Also the boundary prop 0x08's `subs_id`
 * must stay below (spec 82 §2). */
export const NEW_HOUSE_OFFSET = 110;

/** `NUM_HOUSES` (house.h:28) — total house id space. */
export const NUM_HOUSES = 4096;

/** `NUM_HOUSES_PER_GRF` (house.h:29) — the id-range bound for scanning; same
 * value as `NUM_HOUSES` upstream too. */
export const NUM_HOUSES_PER_GRF = 4096;

/** `HOUSE_NUM_ACCEPTS` (house.h:34) — prop 0x23's full cargo-slot count. */
export const HOUSE_NUM_ACCEPTS = 16;

/** `HOUSE_ORIGINAL_NUM_ACCEPTS` (house.h:35) — props 0x0D/0x0E/0x0F/0x1E only
 * ever touch the first 3 of the 16 slots (spec 82 §5). */
export const HOUSE_ORIGINAL_NUM_ACCEPTS = 3;

/** `TOWN_HOUSE_COMPLETED` (house.h:32) — the construction-stage sentinel a
 * finished house reports, regardless of its raw counter bits (spec 82 §9). */
export const TOWN_HOUSE_COMPLETED = 3;

/** `INVALID_HOUSE_ID` (house.h:in HouseID typedef comments) — `UINT16_MAX`. */
export const INVALID_HOUSE_ID = 0xffff;

/** `ORIGINAL_BASE_YEAR` (timer_game_common.h:163) — prop 0x0A's byte-offset base. */
export const ORIGINAL_BASE_YEAR = 1920;

/** `MAX_YEAR` (timer_game_common.h:176) — saturation value for both the
 * packed (prop 0x0A) and long (prop 0x22) year encodings. */
export const MAX_YEAR = 5000000;

/**
 * `BuildingFlag` (house.h:37-46) — prop 0x09's exact wire bit layout. Named
 * `Grf*` (not `BuildingFlag`, which S6 does not currently define) purely for
 * naming symmetry with `GrfObjectFlag`; there is no colliding S6 enum to
 * disambiguate against here (spec 82 §0 — unlike N3's objects).
 */
export enum GrfBuildingFlag {
  Size1x1 = 1 << 0,
  NotSloped = 1 << 1,
  Size2x1 = 1 << 2,
  Size1x2 = 1 << 3,
  Size2x2 = 1 << 4,
  IsAnimated = 1 << 5,
  IsChurch = 1 << 6,
  IsStadium = 1 << 7,
}

/**
 * `HouseZone` (house.h:51-66) — prop 0x13's packed word, split across two
 * disjoint bit ranges with an unused gap in between (spec 82 §6): zone bits
 * 0-4, climate bits 11-15, bits 5-10 assigned to nothing.
 */
export enum HouseZone {
  TownEdge = 0,
  TownOutskirt = 1,
  TownOuterSuburb = 2,
  TownInnerSuburb = 3,
  TownCentre = 4,
  ClimateSubarcticAboveSnow = 11,
  ClimateTemperate = 12,
  ClimateSubarcticBelowSnow = 13,
  ClimateSubtropic = 14,
  ClimateToyland = 15,
}

/** `HZ_ZONE_ALL` — the 5 zone bits, mask form (house.h, derived). */
export const HZ_ZONE_MASK = 0x001f;
/** `HZ_CLIMATE_ALL` — the 5 climate bits, mask form (house.h, derived). */
export const HZ_CLIMATE_MASK = 0xf800;

/** `HouseExtraFlag` (house.h:71-76) — prop 0x19's bit layout. */
export enum HouseExtraFlag {
  BuildingIsHistorical = 1 << 0,
  BuildingIsProtected = 1 << 1,
  SynchronisedCallback1B = 1 << 2,
  Callback1ARandomBits = 1 << 3,
}

/** `HouseCallbackMask` (newgrf_callbacks.h:341-356) — props 0x14 (low byte) +
 * 0x1D (high byte) combined into one 16-bit mask. */
export enum HouseCallbackMask {
  AllowConstruction = 1 << 0,
  AnimationNextFrame = 1 << 1,
  AnimationTriggerTileLoop = 1 << 2,
  AnimationTriggerConstructionStageChanged = 1 << 3,
  Colour = 1 << 4,
  CargoAcceptance = 1 << 5,
  AnimationSpeed = 1 << 6,
  Destruction = 1 << 7,
  AcceptCargo = 1 << 8,
  ProduceCargo = 1 << 9,
  DenyDestruction = 1 << 10,
  DrawFoundations = 1 << 11,
  Autoslope = 1 << 12,
}

/** `AnimationStatus` (newgrf_animation_type.h:13-17) — prop 0x1A's status
 * bit. Re-declared locally (not imported from `newgrf_objects.ts`, which is
 * out of bounds for this phase) — same values, same upstream source. */
export enum AnimationStatus {
  NonLooping = 0x00,
  Looping = 0x01,
  NoAnimation = 0xff,
}

/**
 * A GRF-local house spec (`HouseSpec`, house.h:78-133) — the Action 0 side.
 * Keyed by the id the GRF itself assigns (0..4095, including 0-109 when a
 * GRF redefines an original — spec 82 §2), not merged into S6's
 * `HOUSE_BY_ID` (spec 82 §7).
 */
export interface GrfHouseSpec {
  /** Prop 0x08 — the original house this spec was copied from (spec 82 §2). */
  substituteId: number;
  /** Prop 0x09 — `GrfBuildingFlag` bits; IsChurch/IsStadium force-cleared on
   * allocation regardless of the substitute (spec 82 §3). */
  buildingFlags: number;
  /** Prop 0x0A, decoded via `ORIGINAL_BASE_YEAR`/`MAX_YEAR` (spec 82 §4). May
   * be overridden by the "long" props 0x21/0x22, whichever parses last. */
  minYear: number;
  maxYear: number;
  /** Prop 0x0B. */
  population: number;
  /** Prop 0x0C. */
  mailGeneration: number;
  /** Props 0x0D/0x0E/0x0F (first 3), 0x1E (rewrites first 3), 0x23 (full 16) —
   * spec 82 §5. Slot 2's sign-selected cargo kind is not resolved (raw
   * magnitude only; kind deferred). */
  cargoAcceptance: number[];
  /** Prop 0x0F's raw signed byte — kept alongside `cargoAcceptance[2]`'s
   * magnitude so a caller with climate/cargo-table knowledge can resolve the
   * kind later (spec 82 §5, deferred). */
  goodsCargoSigned: number;
  /** Prop 0x1E/0x23 — raw translation-index bytes, one per accepted slot;
   * `CargoType` resolution deferred (spec 82 §7). */
  cargoTypes: number[];
  /** Prop 0x10. */
  removeRatingDecrease: number;
  /** Prop 0x11. */
  removalCost: number;
  /** Prop 0x12 — raw GRF string id; string-mapping deferred (spec 82 §7). */
  buildingNameStringId: number;
  /** Prop 0x13 — raw packed word; use `unpackHouseZones` (spec 82 §6). */
  buildingAvailability: number;
  /** Props 0x14 (low byte) + 0x1D (high byte) — `HouseCallbackMask` bits. */
  callbackMask: number;
  /** Prop 0x15 — raw override byte; registry effect deferred (spec 82 §7). */
  overrideId: number;
  /** Prop 0x16, clamped to [0, 63] (act0_houses.cpp). */
  processingTime: number;
  /** Prop 0x17 — four colours, each masked to 4 bits. Seeded to
   * `[RED, BLUE, ORANGE, GREEN]` on allocation, not copied from the
   * substitute (spec 82 §3). */
  randomColours: number[];
  /** Prop 0x18. */
  probability: number;
  /** Prop 0x19 — `HouseExtraFlag` bits. */
  extraFlags: number;
  /** Prop 0x1A — 7-bit frame count + 1-bit status, one byte (spec 82 §1). */
  animationFrames: number;
  animationStatus: AnimationStatus;
  /** Prop 0x1B, clamped to [2, 16]. */
  animationSpeed: number;
  /** Prop 0x1C — raw class id; cross-GRF class registry deferred (§7). */
  classId: number;
  /** Prop 0x1F. */
  minLifeSpan: number;
  /** Prop 0x24 — never actually reached (spec 82 §8): kept only so the
   * field exists if a future phase corrects the upstream gap. */
  badges: number[];
}

function emptyHouseSpec(substituteId: number): GrfHouseSpec {
  return {
    substituteId,
    buildingFlags: 0,
    minYear: ORIGINAL_BASE_YEAR,
    maxYear: MAX_YEAR,
    population: 0,
    mailGeneration: 0,
    cargoAcceptance: [0, 0, 0],
    goodsCargoSigned: 0,
    cargoTypes: [0xff, 0xff, 0xff],
    removeRatingDecrease: 0,
    removalCost: 0,
    buildingNameStringId: 0,
    buildingAvailability: 0,
    callbackMask: 0,
    overrideId: 0,
    processingTime: 0,
    randomColours: [4, 8, 12, 6], // RED, BLUE, ORANGE, GREEN — gfx_type.h:282-302
    probability: 0,
    extraFlags: 0,
    animationFrames: 0,
    animationStatus: AnimationStatus.NonLooping,
    animationSpeed: 2,
    classId: 0, // HOUSE_NO_CLASS
    minLifeSpan: 0,
    badges: [],
  };
}

/**
 * What the allocator copies from an existing original house
 * (`HouseSpec(*HouseSpec::Get(subs_id))`, act0_houses.cpp:130) — deliberately
 * not `HOUSE_BY_ID`'s `HouseSpec` shape (spec 82 §0): the parse module stays
 * decoupled from S6's default table, the way N2/N3 never import world state.
 * The caller bridges `src/sim/data/houses.ts` into this shape.
 */
export interface HouseSubstituteBase {
  buildingFlags: number;
  minYear: number;
  maxYear: number;
  population: number;
  mailGeneration: number;
  cargoAcceptance: readonly [number, number, number];
  cargoTypes: readonly [number, number, number];
  removeRatingDecrease: number;
  removalCost: number;
  buildingNameStringId: number;
  buildingAvailability: number;
  callbackMask: number;
  processingTime: number;
  probability: number;
  extraFlags: number;
  animationFrames: number;
  animationStatus: AnimationStatus;
  animationSpeed: number;
  classId: number;
  minLifeSpan: number;
}

/**
 * The spec registry (`HouseSpec::Get(id)` post-allocation). A small class
 * rather than a bare `Map`, matching `ObjectClassRegistry`'s shape.
 */
export class HouseSpecRegistry {
  readonly specs = new Map<number, GrfHouseSpec>();

  /**
   * Z1: the GRF was disabled by an unknown property (`CIR_UNKNOWN` →
   * `HandleChangeInfoResult` → `DisableGrf`, newgrf_act0.cpp:112-139;
   * newgrf.cpp:135-157). Upstream marks the whole GRF `GCS_DISABLED`, so
   * nothing it defined is used — the specs below are what the scan managed
   * before it stopped, and a caller must not apply them when this is set.
   */
  grfDisabled = false;

  get(id: number): GrfHouseSpec | null {
    return this.specs.get(id) ?? null;
  }

  /**
   * The *only* place a spec is created (spec 82 §2). Faithful to
   * `if (housespec == nullptr)`: called every time prop 0x08 targets `id`,
   * but only the first call actually does anything — later calls for the
   * same id are no-ops, matching upstream leaving `housespec` (and
   * everything already copied into it) untouched on a repeat.
   */
  allocate(id: number, substituteId: number, base: HouseSubstituteBase): GrfHouseSpec {
    let s = this.specs.get(id);
    if (s) return s;
    s = emptyHouseSpec(substituteId);
    s.buildingFlags = base.buildingFlags & ~(GrfBuildingFlag.IsChurch | GrfBuildingFlag.IsStadium); // act0_houses.cpp:143 — never inherited
    s.minYear = base.minYear;
    s.maxYear = base.maxYear;
    s.population = base.population;
    s.mailGeneration = base.mailGeneration;
    s.cargoAcceptance = [...base.cargoAcceptance];
    s.cargoTypes = [...base.cargoTypes];
    s.removeRatingDecrease = base.removeRatingDecrease;
    s.removalCost = base.removalCost;
    s.buildingNameStringId = base.buildingNameStringId;
    s.buildingAvailability = base.buildingAvailability;
    s.callbackMask = base.callbackMask;
    s.processingTime = base.processingTime;
    s.probability = base.probability;
    s.extraFlags = base.extraFlags;
    s.animationFrames = base.animationFrames;
    s.animationStatus = base.animationStatus;
    s.animationSpeed = base.animationSpeed;
    s.classId = base.classId;
    s.minLifeSpan = base.minLifeSpan;
    // randomColours intentionally left at emptyHouseSpec's seed (spec 82 §3) —
    // not copied from `base` even though upstream's HouseSpec copy-constructor
    // brings the substitute's colours along; GetHouseSpec then immediately
    // overwrites them the same way this allocator does.
    this.specs.set(id, s);
    return s;
  }
}

/** `packHouseZones`/`unpackHouseZones` — prop 0x13's word, split at the exact
 * bit ranges spec 82 §6 documents. Bits 5-10 are always zero on pack and
 * ignored on unpack: there is no `HouseZone` value that lives there. */
export function packHouseZones(zoneBits: number, climateBits: number): number {
  return ((zoneBits & HZ_ZONE_MASK) | ((climateBits << 11) & HZ_CLIMATE_MASK)) >>> 0;
}

export function unpackHouseZones(word: number): { zoneBits: number; climateBits: number } {
  return {
    zoneBits: word & HZ_ZONE_MASK,
    climateBits: (word & HZ_CLIMATE_MASK) >>> 11,
  };
}

/* --------------------------------------------------- construction stage (§9) */

/** `GetHouseConstructionTick` (town_map.h:~205) — the low 3 bits of the
 * shared 5-bit counter. Meaningless once `completed` (caller's job to gate). */
export function houseConstructionTick(counter: number): number {
  return counter & 0x07;
}

/** `GetHouseBuildingStage`'s non-completed branch (town_map.h:~199) — bits 3-4. */
export function houseConstructionStage(counter: number): number {
  return (counter >> 3) & 0x03;
}

/** `IncHouseConstructionTick` (town_map.h:~211) — a single 5-bit increment,
 * so a tick overflow (7->0) carries directly into the stage bits. */
export function incHouseConstructionCounter(counter: number): number {
  return (counter + 1) & 0x1f;
}

/** `GetHouseBuildingStage` (town_map.h:~199) — the completed flag overrides
 * the counter entirely; the counter's bit-space is repurposed once complete
 * (spec 82 §9), so it must never be read unconditionally. */
export function houseBuildingStage(completed: boolean, counter: number): number {
  return completed ? TOWN_HOUSE_COMPLETED : houseConstructionStage(counter);
}

/* ------------------------------------------------------------ property table */

/** `SkipBadgeList` (newgrf_act0.cpp:72-78) — a word count, then that many words. */
function skipBadgeList(r: Reader): void {
  let count = r.u16();
  while (count-- > 0) r.u16();
}

/**
 * One property, applied to an already-allocated spec (`TownHouseChangeInfo`,
 * act0_houses.cpp:96-356). Returns false for an unknown property, which ends
 * the record's remaining properties (spec 82 §1, matching N3's convention).
 */
function readHouseProp(r: Reader, prop: number, spec: GrfHouseSpec): boolean {
  switch (prop) {
    case 0x08: // substitute/new-house id — allocator-only; already consumed
               // by the time readHouseProp runs (scanHouseSpecs handles it)
      r.u8();
      return true;
    case 0x09: spec.buildingFlags = r.u8(); return true;
    case 0x0a: { // packed years — each byte an ORIGINAL_BASE_YEAR offset, >150 saturates (spec 82 §4)
      const years = r.u16();
      const lo = years & 0xff;
      const hi = (years >> 8) & 0xff;
      spec.minYear = lo > 150 ? MAX_YEAR : ORIGINAL_BASE_YEAR + lo;
      spec.maxYear = hi > 150 ? MAX_YEAR : ORIGINAL_BASE_YEAR + hi;
      return true;
    }
    case 0x0b: spec.population = r.u8(); return true;
    case 0x0c: spec.mailGeneration = r.u8(); return true;
    case 0x0d: spec.cargoAcceptance[0] = r.u8(); return true;
    case 0x0e: spec.cargoAcceptance[1] = r.u8(); return true;
    case 0x0f: { // signed byte — sign selects cargo kind (deferred), magnitude is the level (spec 82 §5)
      const v = r.u8();
      const signed = v >= 0x80 ? v - 0x100 : v;
      spec.goodsCargoSigned = signed;
      spec.cargoAcceptance[2] = Math.abs(signed);
      return true;
    }
    case 0x10: spec.removeRatingDecrease = r.u16(); return true;
    case 0x11: spec.removalCost = r.u8(); return true;
    case 0x12: spec.buildingNameStringId = r.u16(); return true;
    case 0x13: spec.buildingAvailability = r.u16(); return true;
    case 0x14: spec.callbackMask = (spec.callbackMask & 0xff00) | r.u8(); return true;
    case 0x15: spec.overrideId = r.u8(); return true;
    case 0x16: spec.processingTime = Math.min(r.u8(), 63); return true;
    case 0x17: // four random colours, each masked to 4 bits — overwrites the alloc-time seed
      spec.randomColours = [r.u8() & 0x0f, r.u8() & 0x0f, r.u8() & 0x0f, r.u8() & 0x0f];
      return true;
    case 0x18: spec.probability = r.u8(); return true;
    case 0x19: spec.extraFlags = r.u8(); return true;
    case 0x1a: { // frame count (7 bits) + status (1 bit), one byte (spec 82 §1)
      const v = r.u8();
      spec.animationFrames = v & 0x7f;
      spec.animationStatus = (v & 0x80) !== 0 ? AnimationStatus.Looping : AnimationStatus.NonLooping;
      return true;
    }
    case 0x1b: spec.animationSpeed = Math.min(Math.max(r.u8(), 2), 16); return true;
    case 0x1c: spec.classId = r.u8(); return true;
    case 0x1d: spec.callbackMask = (spec.callbackMask & 0x00ff) | (r.u8() << 8); return true;
    case 0x1e: { // dword: only the first HOUSE_ORIGINAL_NUM_ACCEPTS bytes are used (spec 82 §5)
      const packed = r.u32();
      if (packed === 0xffffffff) return true; // "leave unchanged" sentinel — bytes still consumed above
      for (let i = 0; i < HOUSE_ORIGINAL_NUM_ACCEPTS; i++) {
        spec.cargoTypes[i] = (packed >>> (i * 8)) & 0xff;
      }
      return true;
    }
    case 0x1f: spec.minLifeSpan = r.u8(); return true;
    case 0x20: { // cargo acceptance watch list — count-prefixed translation indices, read and discarded (spec 82 §7)
      const n = r.u8();
      r.skip(n);
      return true;
    }
    case 0x21: spec.minYear = r.u16(); return true; // "long" year — absolute, no offset, no saturation
    case 0x22: { const v = r.u16(); spec.maxYear = v === 0xffff ? MAX_YEAR : v; return true; }
    case 0x23: { // full 16-slot rewrite — count-prefixed (type, acceptance) pairs (spec 82 §5)
      const n = r.u8();
      const types: number[] = [];
      const levels: number[] = [];
      for (let i = 0; i < n; i++) {
        types.push(r.u8());
        levels.push(r.u8());
      }
      spec.cargoTypes = types;
      spec.cargoAcceptance = levels;
      return true;
    }
    case 0x24: // badge list — see spec 82 §8: upstream never reaches this via
               // `IgnoreTownHouseProperty` before allocation, but a scan that
               // has already allocated does reach here
      skipBadgeList(r);
      return true;
    default:
      return false;
  }
}

/**
 * `IgnoreTownHouseProperty` (act0_houses.cpp:29-86) — the same property
 * widths as `readHouseProp`, but consumes without writing. Used when a
 * non-0x08 property names an id that has not been allocated yet (spec 82
 * §2). **0x24 is deliberately absent**, matching upstream's own gap exactly
 * (spec 82 §8) — the port does not "fix" it.
 */
function ignoreHouseProperty(r: Reader, prop: number): boolean {
  switch (prop) {
    case 0x0b: case 0x0c: case 0x0f: case 0x11: case 0x14: case 0x15:
    case 0x16: case 0x18: case 0x19: case 0x1b: case 0x1c: case 0x1d:
    case 0x1f:
      r.u8();
      return true;
    case 0x0a: case 0x10: case 0x12: case 0x13: case 0x1a: case 0x21: case 0x22:
      r.u16();
      return true;
    case 0x0d: case 0x0e:
      r.u8();
      return true;
    case 0x17:
      r.skip(4);
      return true;
    case 0x1e:
      r.u32();
      return true;
    case 0x20: {
      const n = r.u8();
      r.skip(n);
      return true;
    }
    case 0x23: {
      const n = r.u8();
      r.skip(n * 2);
      return true;
    }
    default:
      return false;
  }
}

/** A GRF record, as `readRecords` produces them (matches `ObjectScanRecord`). */
export interface HouseScanRecord {
  data: Uint8Array;
  isRealSprite: boolean;
}

/**
 * Scan a GRF's Action 0 feature-0x07 records into a `HouseSpecRegistry`.
 *
 * Structurally the same walk as N3's `scanObjectSpecs` — `<00> <feature>
 * <num-props> <num-ids> <first-id (extByte)> <props…>`, one property value
 * per id per property — but the allocator (prop 0x08) copies from an
 * existing original house rather than starting blank (spec 82 §2), so it
 * needs `getSubstitute` to supply that base. `getSubstitute` returning `null`
 * (an out-of-range or disabled `subs_id`) rejects the allocation exactly as
 * upstream's own bounds check does (act0_houses.cpp:124-128) — the id stays
 * unallocated and later non-0x08 properties for it fall through to
 * `ignoreHouseProperty` until a valid 0x08 arrives.
 */
export function scanHouseSpecs(
  records: readonly HouseScanRecord[],
  getSubstitute: (subsId: number) => HouseSubstituteBase | null,
): HouseSpecRegistry {
  const registry = new HouseSpecRegistry();

  for (const rec of records) {
    if (rec.isRealSprite || rec.data.length < 5) continue;
    if (rec.data[0] !== 0x00) continue;
    const r = new Reader(rec.data);
    r.u8(); // action
    if (r.u8() !== GSF_HOUSES) continue;
    const numProps = r.u8();
    const numIds = r.u8();
    const firstId = r.extByte();
    const last = firstId + numIds;

    if (last > NUM_HOUSES_PER_GRF) continue; // CIR_INVALID_ID — malformed range, skip the record

    try {
      for (let p = 0; p < numProps; p++) {
        const prop = r.u8();
        for (let id = firstId; id < last; id++) {
          if (prop === 0x08) {
            const subsId = r.u8();
            if (subsId === 0xff) {
              // Disables an original in place (id < NEW_HOUSE_OFFSET); a
              // no-op byte-consume for anything else (spec 82 §2). This
              // module has no "enabled" registry to flip, so there is
              // nothing further to do either way.
              continue;
            }
            if (subsId >= NEW_HOUSE_OFFSET) continue; // rejected: not an original (act0_houses.cpp:126-129)
            const base = getSubstitute(subsId);
            if (base === null) continue; // caller has no such original — treat as rejected
            registry.allocate(id, subsId, base); // no-op if `id` was already allocated (spec 82 §2)
            continue;
          }
          const existing = registry.get(id);
          if (!existing) {
            if (!ignoreHouseProperty(r, prop)) { registry.grfDisabled = true; return registry; } // CIR_UNKNOWN → DisableGrf
            continue;
          }
          if (!readHouseProp(r, prop, existing)) { registry.grfDisabled = true; return registry; } // CIR_UNKNOWN → DisableGrf
        }
      }
    } catch {
      // A malformed record contributes what it managed, rather than
      // throwing — the same tolerance N2/N3's walks take. Also stands in
      // for upstream's GRF-disable-on-overflow behaviour for prop 0x23
      // (spec 82 §5): this module has no disable mechanism, so an
      // out-of-bounds read here is the closest available approximation.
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
 * nibbles only. Re-declared locally (not imported from `newgrf_objects.ts`,
 * out of bounds for this phase) — identical formula, identical source.
 */
export function decodeOffset(parameter: number): readonly [number, number] {
  let x = parameter & 0x0f;
  let y = (parameter >> 4) & 0x0f;
  if (x >= 8) x -= 16;
  if (y >= 8) y -= 16;
  return [x, y];
}

/** Vars 0x63/0x66/0x67's shared offset-tile shape (`GetHouseNearby`-style
 * lookup). Note the three variables do NOT share one "not a house" default —
 * spec 82 §7 keeps each variable's own fallback separate rather than
 * flattening them into one constant. */
export type NearbyHouseTile =
  | { isHouse: false }
  | { isHouse: true; animationFrame: number; classAndId: number; grfId: number };

/** What vars 0x62/0x63/0x66/0x67 need about one offset tile, resolved by the
 * caller — the geometry/registry split spec 82 §7 draws, matching N3's
 * `NearbyTile` delegate. */
export interface HouseTileQuery {
  /** Whether this resolve has a concrete tile, vs. a purchase-list preview
   * or a pre-placement callback run before a house exists (spec 82 §7). */
  hasTile: boolean;
  /** Var 0x40 — low bits when `hasTile`. */
  isHouseTile: boolean;
  buildingStage: number;
  tileHash2Bit: number;
  /** Var 0x40's no-tile fallback — the requested preview view. */
  previewView: number;
  /** Var 0x41. */
  houseAge: number;
  /** Var 0x42. */
  townZone: number;
  /** Var 0x43. */
  terrainType: number;
  /** Var 0x44/0x60/0x61. */
  counts: HouseCountQuery;
  /** Var 0x45 — whether the town is still being generated (map generation)
   * vs. expanded later; the same value in both modes upstream. */
  generatingWorld: boolean;
  /** Var 0x46. */
  animationFrame: number;
  /** Var 0x47. */
  tileX: number;
  tileY: number;
  /** Vars 0x62/0x63/0x66/0x67: the tile at a decoded offset. */
  nearbyTile(dx: number, dy: number): NearbyHouseTile;
  /** Var 0x62's packed word — shared machinery this module does not repack;
   * supplied already-packed, ungated by house-ness (spec 82 §7). */
  nearbyTileInfo(dx: number, dy: number): number;
  /** Var 0x65 — delegated spiral search (spec 82 §7.2). */
  distanceToNearbyHouse(parameter: number): number;
}

/** Var 0x44/0x60/0x61's registry lookups, delegated in full (spec 82 §7.1). */
export interface HouseCountQuery {
  /** `GetNumHouses`'s packed word (newgrf_house.cpp:235-245) for a given id. */
  countsFor(houseId: number): number;
  /** `_house_mngr.GetID(localId, grfId)` — var 0x61's override lookup. */
  resolveHouseId(localId: number, grfId: number): number | null;
}

/**
 * `HouseScopeResolver::GetVariable` (newgrf_house.cpp:310-454). Unlike N3's
 * objects, houses answer every variable in both modes (spec 82 §7) — the
 * `!hasTile` branch uses simple constant/formula fallbacks rather than
 * marking most variables unavailable. Var 0x64 (station cargo-acceptance
 * history) and 0x7A (badges) are always unavailable — both deferred
 * entirely (spec 82 §7.2, §7.3).
 */
export function houseVariable(q: HouseTileQuery, variable: number, parameter: number): VarRead {
  if (!q.hasTile) {
    switch (variable) {
      case 0x40: return ok(TOWN_HOUSE_COMPLETED | (q.previewView << 2));
      case 0x45: return ok(q.generatingWorld ? 1 : 0);
      case 0x66: return ok(0xffffffff);
      case 0x41: case 0x42: case 0x43: case 0x44: case 0x46: case 0x47:
      case 0x60: case 0x61: case 0x62: case 0x63: case 0x65: case 0x67:
        return ok(0);
      default:
        return UNAVAILABLE; // 0x64, 0x7A, and anything unrecognized
    }
  }

  switch (variable) {
    case 0x40: // construction stage (low bits) + tile hash (high 2 bits) (:340-343)
      return ok((q.isHouseTile ? q.buildingStage : 0) | (q.tileHash2Bit << 2));
    case 0x41: // building age in years (:345-346)
      return ok(q.isHouseTile ? q.houseAge : 0);
    case 0x42: // town zone (:348)
      return ok(q.townZone);
    case 0x43: // terrain type (:350)
      return ok(q.terrainType);
    case 0x44: // count of this house id/class, map+town (:352, GetNumHouses)
      return ok(q.counts.countsFor(parameter));
    case 0x45: // town generation phase (:354)
      return ok(q.generatingWorld ? 1 : 0);
    case 0x46: // animation frame (:356)
      return ok(q.isHouseTile ? q.animationFrame : 0);
    case 0x47: // tileY<<16 | tileX (:358)
      return ok(((q.tileY << 16) | q.tileX) >>> 0);
    case 0x60: // counts for an arbitrary original house id (:360-364)
      return ok(parameter < NEW_HOUSE_OFFSET ? q.counts.countsFor(parameter) : 0);
    case 0x61: { // counts for an arbitrary new house of a given GRF (:366-378)
      const resolved = q.counts.resolveHouseId(parameter & 0xff, (parameter >> 8) & 0xff);
      return ok(resolved === null ? 0 : q.counts.countsFor(resolved));
    }
    case 0x62: // packed nearby-tile info at offset (:380, GetNearbyTileInformation)
      return ok(q.nearbyTileInfo(...decodeOffset(parameter)));
    case 0x63: { // animation frame at offset — 0 if not a house tile (:382-388)
      const nt = q.nearbyTile(...decodeOffset(parameter));
      return ok(nt.isHouse ? nt.animationFrame : 0);
    }
    case 0x64: // cargo acceptance history of nearby stations — Station registry, out of scope (spec 82 §7.2)
      return UNAVAILABLE;
    case 0x65: // Manhattan distance to nearest matching house (:397-400, GetDistanceFromNearbyHouse)
      return ok(q.distanceToNearbyHouse(parameter));
    case 0x66: { // class+id of nearby house tile — 0xFFFFFFFF if not a house (:402-408)
      const nt = q.nearbyTile(...decodeOffset(parameter));
      return ok(nt.isHouse ? nt.classAndId : 0xffffffff);
    }
    case 0x67: { // GRFID of nearby house tile — 0xFFFFFFFF if not a house (:410-416)
      const nt = q.nearbyTile(...decodeOffset(parameter));
      return ok(nt.isHouse ? nt.grfId : 0xffffffff);
    }
    default:
      return UNAVAILABLE; // 0x7A (badges, deferred) and anything unrecognized
  }
}
