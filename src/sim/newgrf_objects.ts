/**
 * NewGRF objects — N3, spec 81. Pure, deterministic.
 *
 * Sits on top of S6's object base (`src/sim/objects.ts`, the five built-in
 * objects and their placement rules), the way N2's canal registry sat on top
 * of D9's Action 2/3 resolver: this module parses feature 0x0F's Action 0
 * property stream into a GRF-local spec registry, and answers feature 0x0F's
 * variable scope — it does not merge those specs into S6's object space, run
 * a callback, or animate a tile (spec 81 §7 — all three are deferred).
 *
 * Upstream: ref/openttd @ 15.3
 *   src/newgrf/newgrf_act0_objects.cpp:25-66    (IgnoreObjectProperty)
 *   src/newgrf/newgrf_act0_objects.cpp:76-200   (ObjectChangeInfo: props 08-19)
 *   src/newgrf_object.h:24-41                    (ObjectFlag, OBJECT_SIZE_1X1)
 *   src/newgrf_object.cpp:115-141                (ResetObjects, BindToClasses)
 *   src/newgrf_object.cpp:159-162                (GetRandomBits)
 *   src/newgrf_object.cpp:170-259                (nearby-tile/instance helpers)
 *   src/newgrf_object.cpp:262-375                (ObjectScopeResolver::GetVariable)
 *   src/newgrf_commons.cpp:411-449               (GetNearbyTile, GetNearbyTileInformation)
 *   src/object_type.h:16-41                      (ids, NUM_OBJECTS*, animation triggers)
 *   src/newgrf_callbacks.h:414-422               (ObjectCallbackMask)
 *   src/newgrf_animation_type.h:13-23            (AnimationStatus)
 */

import type { VarRead } from './newgrf_var2';
import { Reader } from './newgrf';

/** `GrfSpecFeature::GSF_OBJECTS` (newgrf.h:84) — the 16th feature, 0x0F. */
export const GSF_OBJECTS = 0x0f;

/** `NEW_OBJECT_OFFSET` (object_type.h:24) — where GRF object ids would start
 * once merged into S6's global object space. Not applied by this module: see
 * spec 81 §7, "the class/id registry merge". Kept for documentation/tests. */
export const NEW_OBJECT_OFFSET = 5;

/** `NUM_OBJECTS_PER_GRF` (object_type.h:26) — the id-range bound for scanning. */
export const NUM_OBJECTS_PER_GRF = 64000;

/** `NUM_OBJECTS` (object_type.h:25) — the bound var 0x64 checks a resolved
 * global type index against. Same value as `NUM_OBJECTS_PER_GRF` upstream too. */
export const NUM_OBJECTS = 64000;

/** `OBJECT_SIZE_1X1` (newgrf_object.h:43) — prop 0x0C's self-correcting fallback. */
export const OBJECT_SIZE_1X1 = 0x11;

/**
 * `ObjectFlag` (newgrf_object.h:25-40) — prop 0x10's exact wire bit layout.
 *
 * **Deliberately not `objects.ts`'s `ObjectFlag`.** S6's enum numbers its bits
 * by declaration order for its own placement logic and does not match this
 * layout (spec 81 §5) — only bits 4, 5 and 13 happen to agree. A GRF's raw
 * prop-0x10 word must be read through *this* enum, never S6's.
 */
export enum GrfObjectFlag {
  OnlyInScenedit = 1 << 0,
  CannotRemove = 1 << 1,
  Autoremove = 1 << 2,
  BuiltOnWater = 1 << 3,
  ClearIncome = 1 << 4,
  HasNoFoundation = 1 << 5,
  Animation = 1 << 6,
  OnlyInGame = 1 << 7,
  Uses2CC = 1 << 8,
  NotOnLand = 1 << 9,
  DrawWater = 1 << 10,
  AllowUnderBridge = 1 << 11,
  AnimRandomBits = 1 << 12,
  ScaleByWater = 1 << 13,
}

/** `ObjectAnimationTrigger` (object_type.h:36-40) — prop 0x13's bit layout. */
export enum ObjectAnimationTrigger {
  Built = 1 << 0,
  TileLoop = 1 << 1,
  TileLoopNorth = 1 << 2,
}

/** `ObjectCallbackMask` (newgrf_callbacks.h:414-421) — prop 0x15's bit layout. */
export enum ObjectCallbackMask {
  SlopeCheck = 1 << 0,
  AnimationNextFrame = 1 << 1,
  AnimationSpeed = 1 << 2,
  Colour = 1 << 3,
  FundMoreText = 1 << 4,
  Autoslope = 1 << 5,
}

/** `AnimationStatus` (newgrf_animation_type.h:13-17) — prop 0x11's status byte. */
export enum AnimationStatus {
  NonLooping = 0x00,
  Looping = 0x01,
  NoAnimation = 0xff,
}

/** Props 0x11-0x13, grouped as upstream's `AnimationInfo` groups them. */
export interface ObjectAnimationInfo {
  frames: number;
  status: AnimationStatus;
  speed: number;
  triggers: number;
}

/**
 * A GRF-local object spec (`ObjectSpec`, newgrf_object.h:60-108) — the
 * Action 0 side. Keyed by the id the GRF itself assigns (0..64000), not by
 * `ObjectType`; merging into S6's global space is deferred (spec 81 §7).
 */
export interface GrfObjectSpec {
  /** Prop 0x08 — '' until allocated (spec 81 §2: the *only* allocating prop). */
  classId: string;
  /** Prop 0x09 — raw GRF string id; string-mapping deferred (spec 81 §7). */
  classNameStringId: number;
  /** Prop 0x0A — raw GRF string id; string-mapping deferred (spec 81 §7). */
  nameStringId: number;
  /** Prop 0x0B — `LandscapeTypes` bitmask: bit0=temperate..bit3=toyland. */
  climates: number;
  /** Prop 0x0C — packed nibbles (low=X, high=Y); defaults `OBJECT_SIZE_1X1`. */
  size: number;
  /** Prop 0x0D. */
  buildCostMultiplier: number;
  /** Prop 0x0D (seeded) / 0x14 (overridden) — see §3. */
  clearCostMultiplier: number;
  /** Prop 0x0E. */
  introDate: number;
  /** Prop 0x0F. */
  endOfLifeDate: number;
  /** Prop 0x10 — `GrfObjectFlag` bits. */
  flags: number;
  /** Props 0x11-0x13. */
  animation: ObjectAnimationInfo;
  /** Prop 0x15 — `ObjectCallbackMask` bits. */
  callbackMask: number;
  /** Prop 0x16. */
  height: number;
  /** Prop 0x17 — defaults 1; only 1/2/4 are otherwise valid. */
  views: number;
  /** Prop 0x18. */
  genAmount: number;
}

function emptyObjectSpec(): GrfObjectSpec {
  return {
    classId: '',
    classNameStringId: 0,
    nameStringId: 0,
    climates: 0,
    size: OBJECT_SIZE_1X1,
    buildCostMultiplier: 0,
    clearCostMultiplier: 0,
    introDate: 0,
    endOfLifeDate: 0,
    flags: 0,
    animation: { frames: 0, status: AnimationStatus.NoAnimation, speed: 0, triggers: 0 },
    callbackMask: 0,
    height: 0,
    views: 1,
    genAmount: 0,
  };
}

/**
 * The spec registry plus class grouping (`ObjectSpec::BindToClasses`,
 * newgrf_object.cpp:115-122). A small class rather than a bare `Map`, so the
 * class grouping — which upstream computes once, after all GRFs load — has
 * somewhere to live without recomputing it inline at every lookup.
 */
export class ObjectClassRegistry {
  readonly specs = new Map<number, GrfObjectSpec>();

  /**
   * Z1: the GRF was disabled by an unknown property (`CIR_UNKNOWN` →
   * `HandleChangeInfoResult` → `DisableGrf`, newgrf_act0.cpp:112-139;
   * newgrf.cpp:135-157). Upstream marks the whole GRF `GCS_DISABLED`, so
   * nothing it defined is used — the specs below are what the scan managed
   * before it stopped, and a caller must not apply them when this is set.
   */
  grfDisabled = false;

  /** Get-or-create — the allocation point every non-ignored property uses. */
  specFor(id: number): GrfObjectSpec {
    let s = this.specs.get(id);
    if (!s) this.specs.set(id, (s = emptyObjectSpec()));
    return s;
  }

  get(id: number): GrfObjectSpec | null {
    return this.specs.get(id) ?? null;
  }

  /**
   * Group allocated specs by class id, ascending by object id within each
   * class (`BindToClasses`, :117-121 — `IsEnabled()` is `views > 0`, which is
   * unreachable here since 0x17 never leaves `views` at 0, spec 81 §3; kept
   * for parity with the upstream guard).
   */
  byClass(): Map<string, number[]> {
    const out = new Map<string, number[]>();
    for (const [id, spec] of this.specs) {
      if (spec.views === 0 || spec.classId === '') continue;
      const arr = out.get(spec.classId);
      if (arr) arr.push(id);
      else out.set(spec.classId, [id]);
    }
    for (const arr of out.values()) arr.sort((a, b) => a - b);
    return out;
  }
}

/** A GRF record, as `readRecords` produces them (matches `StationScanRecord`). */
export interface ObjectScanRecord {
  data: Uint8Array;
  isRealSprite: boolean;
}

/**
 * One property, applied to an already-allocated spec. Returns false for an
 * unknown property, which (as in N2/D8) ends this record's remaining
 * properties — Action 0 is a stream, so an unwidth property cannot be skipped.
 */
function readObjectProp(r: Reader, prop: number, spec: GrfObjectSpec): boolean {
  switch (prop) {
    case 0x08: { // Class ID — big-endian in the file, same read shape as station prop 08
      const b = [r.u8(), r.u8(), r.u8(), r.u8()];
      spec.classId = String.fromCharCode(...b);
      return true;
    }
    case 0x09: spec.classNameStringId = r.u16(); return true;
    case 0x0a: spec.nameStringId = r.u16(); return true;
    case 0x0b: spec.climates = r.u8(); return true;
    case 0x0c: { // size — either nibble zero resets to 1x1 (act0_objects.cpp:128-131)
      const size = r.u8();
      const x = size & 0x0f;
      const y = (size >> 4) & 0x0f;
      spec.size = (x === 0 || y === 0) ? OBJECT_SIZE_1X1 : size;
      return true;
    }
    case 0x0d: // build cost multiplier — also seeds the clear multiplier (:134-137)
      spec.buildCostMultiplier = r.u8();
      spec.clearCostMultiplier = spec.buildCostMultiplier;
      return true;
    case 0x0e: spec.introDate = r.u32(); return true;
    case 0x0f: spec.endOfLifeDate = r.u32(); return true;
    case 0x10: spec.flags = r.u16(); return true;
    case 0x11: // animation info — frames then status, two bytes (:153-154)
      spec.animation.frames = r.u8();
      spec.animation.status = r.u8();
      return true;
    case 0x12: spec.animation.speed = r.u8(); return true;
    case 0x13: spec.animation.triggers = r.u16(); return true;
    case 0x14: spec.clearCostMultiplier = r.u8(); return true; // overrides 0x0D's seed
    case 0x15: spec.callbackMask = r.u16(); return true;
    case 0x16: spec.height = r.u8(); return true;
    case 0x17: { // views — anything but 1/2/4 resets to 1 (:179-182)
      const v = r.u8();
      spec.views = (v === 1 || v === 2 || v === 4) ? v : 1;
      return true;
    }
    case 0x18: spec.genAmount = r.u8(); return true;
    case 0x19: // badge list — length-prefixed, read and discarded (spec 81 §7)
      skipBadgeList(r);
      return true;
    default:
      return false;
  }
}

/**
 * `IgnoreObjectProperty` (act0_objects.cpp:25-66) — the same property widths
 * as `readObjectProp`, but consumes without writing. Used only when a
 * non-0x08 property names an id that has not been allocated yet (spec 81 §2):
 * the byte stream must stay aligned even though the value is discarded.
 */
function ignoreObjectProperty(r: Reader, prop: number): boolean {
  switch (prop) {
    case 0x0b: case 0x0c: case 0x0d: case 0x12: case 0x14: case 0x16: case 0x17: case 0x18:
      r.u8();
      return true;
    case 0x09: case 0x0a: case 0x10: case 0x11: case 0x13: case 0x15:
      r.u16();
      return true;
    case 0x08: case 0x0e: case 0x0f:
      r.u32();
      return true;
    case 0x19:
      skipBadgeList(r);
      return true;
    default:
      return false;
  }
}

/** `SkipBadgeList` (newgrf_act0.cpp:72-78) — a word count, then that many words. */
function skipBadgeList(r: Reader): void {
  let count = r.u16();
  while (count-- > 0) r.u16();
}

/**
 * Scan a GRF's Action 0 feature-0x0F records into an `ObjectClassRegistry`.
 *
 * Structurally the same walk as N2's `scanCanalRegistry` and D8's
 * `scanStationSpecs` — `<00> <feature> <num-props> <num-ids> <first-id>
 * <props…>`, one property value per id per property — but with the allocator
 * gate spec 81 §2 documents: only prop 0x08 may allocate a fresh spec.
 */
export function scanObjectSpecs(records: readonly ObjectScanRecord[]): ObjectClassRegistry {
  const registry = new ObjectClassRegistry();

  for (const rec of records) {
    if (rec.isRealSprite || rec.data.length < 5) continue;
    if (rec.data[0] !== 0x00) continue;
    const r = new Reader(rec.data);
    r.u8(); // action
    if (r.u8() !== GSF_OBJECTS) continue;
    const numProps = r.u8();
    const numIds = r.u8();
    const firstId = r.extByte();
    const last = firstId + numIds;

    if (last > NUM_OBJECTS_PER_GRF) continue; // CIR_INVALID_ID — malformed range, skip the record

    try {
      for (let p = 0; p < numProps; p++) {
        const prop = r.u8();
        for (let id = firstId; id < last; id++) {
          const existing = registry.get(id);
          if (prop !== 0x08 && !existing) {
            if (!ignoreObjectProperty(r, prop)) { registry.grfDisabled = true; return registry; } // CIR_UNKNOWN → DisableGrf
            continue;
          }
          const spec = registry.specFor(id);
          if (!readObjectProp(r, prop, spec)) { registry.grfDisabled = true; return registry; } // CIR_UNKNOWN → DisableGrf
        }
      }
    } catch {
      // A malformed record contributes what it managed, rather than throwing —
      // the same tolerance the canal, station and vehicle-sprite walks take.
      return registry;
    }
  }
  return registry;
}

/* -------------------------------------------------------- the variable scope */

const UNAVAILABLE: VarRead = { value: 0xffffffff, available: false };
const ok = (v: number): VarRead => ({ value: v >>> 0, available: true });

/** Var 0x60's three outcomes (`GetObjectIDAtOffset`, newgrf_object.cpp:170-189). */
export type NearbyObjectId =
  | { kind: 'none' } // 0xFFFF: not an object tile
  | { kind: 'other-grf' } // 0xFFFE: a default object, or one from a different GRF
  | { kind: 'same-grf'; localId: number; view: number };

/**
 * What vars 0x60-0x63 need about one offset tile, resolved by the caller —
 * the geometry/registry ownership split spec 81 §6 draws, matching N2's
 * `isWatered` callback for the dike map.
 */
export interface NearbyTile {
  /** Var 0x60. */
  object: NearbyObjectId;
  /** Vars 0x61/0x63: is this tile occupied by the *same object instance*
   * being resolved (not merely the same class/GRF, unlike var 0x60). */
  sameObject: boolean;
  /** Var 0x61, when `sameObject` (else 0). */
  randomBits: number;
  /** Var 0x62's `GetNearbyTileInformation` word — shared machinery this
   * module does not repack; supplied already-packed (spec 81 §6). */
  tileInfo: number;
  /** Var 0x63, when `sameObject` (else 0) — deferred backing, spec 81 §7. */
  animationFrame: number;
}

/** Var 0x64's registry lookup, delegated in full — spec 81 §7. */
export interface ClosestInstanceQuery {
  /** `ObjectOverrideManager::GetID(localId, grfId)` — a resolved global type
   * index, or null when there is none. */
  resolveObjectType(localId: number, grfId: number): number | null;
  /** `Object::GetTypeCount(idx)` and `GetClosestObject(tile, idx, current)`. */
  instanceStats(idx: number): { count: number; distance: number };
}

/** The tile state `objectVariable` needs — the sim/render split's read side. */
export interface ObjectTileQuery {
  /** Whether this resolve has a concrete built object, vs. a GUI preview or
   * a placement/slope-check callback run before one exists (spec 81 §4). */
  hasObject: boolean;
  /** Var 0x40 — this tile's offset from the object's north tile. */
  relX: number;
  relY: number;
  /** Var 0x41. */
  slope: number;
  terrainType: number;
  /** Var 0x42. */
  buildDate: number;
  currentDate: number;
  /** Var 0x43, when `hasObject` (deferred backing, spec 81 §7). */
  animationFrame: number;
  /** Var 0x44. */
  tileOwner: number;
  currentCompany: number;
  /** Var 0x45/0x46 — the closest town, already resolved by the caller
   * (`obj->town` when `hasObject`, else the nearest one to the tile). */
  townZone: number;
  townManhattanDistance: number;
  townDistanceSquare: number;
  /** Var 0x47, when `hasObject`. */
  objectColour: number;
  /** Var 0x48 — the built object's view when `hasObject`, else the resolver's
   * requested (preview) view. */
  view: number;
  /** Vars 0x60-0x63: the tile at a decoded offset. */
  nearbyTile(dx: number, dy: number): NearbyTile;
  /** Var 0x64. */
  closestInstance: ClosestInstanceQuery;
  /** Var 0x64 — register 0x100 (the GRFID search key set by a prior `sto`). */
  reg100: number;
  /** Var 0x64 — this GRF's own id, substituted for `reg100 === 0xFFFFFFFF`. */
  ownGrfId: number;
}

/**
 * `GetNearbyTile`'s offset decode (newgrf_commons.cpp:411-425), signed
 * nibbles only — the rail-station axis swap it also does can never trigger
 * for an object tile (spec 81 §6), so it is not modeled here.
 */
export function decodeOffset(parameter: number): readonly [number, number] {
  let x = parameter & 0x0f;
  let y = (parameter >> 4) & 0x0f;
  if (x >= 8) x -= 16;
  if (y >= 8) y -= 16;
  return [x, y];
}

function nearbyObjectIdValue(id: NearbyObjectId): number {
  switch (id.kind) {
    case 'none': return 0xffff;
    case 'other-grf': return 0xfffe;
    case 'same-grf': return (id.localId | (id.view << 16)) >>> 0;
  }
}

/**
 * `GetCountAndDistanceOfClosestInstance` (newgrf_object.cpp:235-259). Register
 * 0x100 selects the search: 0 means "a default object type" (`localId` is
 * already the global index — no registry lookup), `0xFFFFFFFF` substitutes
 * this GRF's own id, anything else searches that GRF's objects. An
 * unresolvable type, or one past `NUM_OBJECTS`, reports zero count and the
 * "nothing found" distance `0xFFFF`.
 */
function closestInstanceValue(q: ObjectTileQuery, localId: number): number {
  let grfId = q.reg100 >>> 0;
  let idx: number;
  if (grfId === 0) {
    idx = localId;
  } else {
    if (grfId === 0xffffffff) grfId = q.ownGrfId >>> 0;
    const resolved = q.closestInstance.resolveObjectType(localId, grfId);
    if (resolved === null) return 0xffff;
    idx = resolved;
  }
  if (idx >= NUM_OBJECTS) return 0xffff;
  const { count, distance } = q.closestInstance.instanceStats(idx);
  return (((count & 0xffff) << 16) | Math.min(distance, 0xffff)) >>> 0;
}

/**
 * `ObjectScopeResolver::GetVariable` (newgrf_object.cpp:262-375). Four
 * variables — 0x40, 0x43, 0x47, 0x63 — only exist when there is a concrete
 * object (spec 81 §4's gate switch never lets them reach the shared switch
 * otherwise); everything else answers the same way in both modes, using
 * whichever pair of `ObjectTileQuery` fields matches the mode. An unhandled
 * variable (including 0x7A — badges, deferred entirely) is `available: false`.
 */
export function objectVariable(q: ObjectTileQuery, variable: number, parameter: number): VarRead {
  const objectOnly = variable === 0x40 || variable === 0x43 || variable === 0x47 || variable === 0x63;
  if (objectOnly && !q.hasObject) return UNAVAILABLE;

  switch (variable) {
    case 0x40: // relative position (:315-320) — no masking, upstream writes the raw fields
      return ok((q.relY << 20) | (q.relX << 16) | (q.relY << 8) | q.relX);
    case 0x41: // tile slope + terrain type (:323)
      return ok((q.slope << 8) | q.terrainType);
    case 0x42: // construction date — current date with no object, else the build date (:286,326)
      return ok(q.hasObject ? q.buildDate : q.currentDate);
    case 0x43: // animation frame — object only, gated above (:329, deferred backing spec 81 §7)
      return ok(q.animationFrame);
    case 0x44: // founder — the acting company with no object, else the tile owner (:289,332)
      return ok(q.hasObject ? q.tileOwner : q.currentCompany);
    case 0x45: // town zone (16) + clamped Manhattan distance (:335)
      return ok((q.townZone << 16) | Math.min(q.townManhattanDistance, 0xffff));
    case 0x46: // squared Euclidean distance to town (:338)
      return ok(q.townDistanceSquare);
    case 0x47: // object colour — object only, gated above (:341)
      return ok(q.objectColour);
    case 0x48: // view — the requested preview view with no object, else the built view (:292,344)
      return ok(q.view);
    case 0x60: // object id at offset (:347)
      return ok(nearbyObjectIdValue(q.nearbyTile(...decodeOffset(parameter)).object));
    case 0x61: { // random bits at offset, only if it's this same object instance (:350-353)
      const nt = q.nearbyTile(...decodeOffset(parameter));
      return ok(nt.sameObject ? nt.randomBits : 0);
    }
    case 0x62: { // nearby tile info + "is same object" bit (:356)
      const nt = q.nearbyTile(...decodeOffset(parameter));
      return ok(nt.tileInfo | ((nt.sameObject ? 1 : 0) << 8));
    }
    case 0x63: { // animation frame at offset, only if it's this same object instance (:359-362) — object only, gated above
      const nt = q.nearbyTile(...decodeOffset(parameter));
      return ok(nt.sameObject ? nt.animationFrame : 0);
    }
    case 0x64: // count + distance of closest instance of a type (:365)
      return ok(closestInstanceValue(q, parameter));
    default:
      return UNAVAILABLE;
  }
}

/**
 * `ObjectScopeResolver::GetRandomBits` (newgrf_object.cpp:159-162) — the
 * resolver's own random source (Action 2's "random" branch selection), not a
 * variable read. Zero off an object tile, same guard shape as N2's var 0x83.
 */
export function objectRandomBits(isObjectTile: boolean, randomBits: number): number {
  return isObjectTile ? randomBits >>> 0 : 0;
}
