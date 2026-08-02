/**
 * NewGRF canals — N2, spec 80. Pure, deterministic.
 *
 * The Action 0/1/2/3 machinery is general after D7-D12; each *feature* still
 * needs its own property table and variable scope. Canals are the smallest
 * such feature — two properties, four variables, one callback — which is why
 * they establish the per-feature template N3-N6 follow.
 *
 * Upstream: ref/openttd @ 15.3
 *   src/newgrf.h:24-42                        (CanalFeature, CanalProperties)
 *   src/newgrf/newgrf_act0_canals.cpp:25-53   (CanalChangeInfo: props 08/09)
 *   src/newgrf_canal.cpp:55-106                (CanalScopeResolver::GetVariable)
 *   src/newgrf_canal.cpp:126-178               (GetCanalSprite / GetCanalSpriteOffset)
 *   src/newgrf_canal.h:18-28                   (CFF_HAS_FLAT_SPRITE, WaterFeature)
 *   src/water_cmd.cpp:802-814                  (DrawCanalWater's flat-sprite fallback)
 */

import type { VarRead } from './newgrf_var2';
import { Reader } from './newgrf';

/**
 * `CanalFeature` (newgrf.h:25-36) — nine drawing roles, not nine buildable
 * canal types. A GRF that only wants prettier rivers touches 5 and 6 and
 * leaves canals alone.
 */
export enum CanalFeature {
  WaterSlope = 0, // canal ground, sloped and flat
  Locks = 1, // lock structures
  Dikes = 2, // canal edging
  Icon = 3, // toolbar icon
  Docks = 4, // dock structures
  RiverSlope = 5, // river ground
  RiverEdge = 6, // river edging
  RiverGui = 7, // river toolbar icon
  Buoy = 8, // buoys
}

/** `CF_END` (newgrf.h:35) — one past the last feature; also the id-range cap. */
export const CF_END = 9;

/** `GrfSpecFeature::GSF_CANALS` (newgrf.h:74) — Action 0/2/3 feature byte. */
export const GSF_CANALS = 0x05;

/** `CanalCallbackMask::SpriteOffset`, bit 0 — the only canal callback at 15.3. */
export const CANAL_CB_SPRITE_OFFSET = 1 << 0;

/** `CFF_HAS_FLAT_SPRITE` (newgrf_canal.h:19) — the GRF's set starts with flat water. */
export const CFF_HAS_FLAT_SPRITE = 1 << 0;

/** `CALLBACK_FAILED` (newgrf_callbacks.h:439) — never a valid 15-bit result. */
export const CALLBACK_FAILED = 0xffff;

/** `CanalProperties` (newgrf.h:38-42) — props 0x08 and 0x09, one byte each. */
export interface CanalProperties {
  callbackMask: number;
  flags: number;
}

function emptyCanalProperties(): CanalProperties {
  return { callbackMask: 0, flags: 0 };
}

/**
 * `_water_feature` (newgrf_canal.h:22): properties per canal feature. A small
 * class rather than a bare array so the per-feature template N3-N6 follow has
 * somewhere to grow (root sprite groups, GRF ownership) without reshaping the
 * property table again.
 */
export class CanalRegistry {
  readonly properties: CanalProperties[] = Array.from({ length: CF_END }, emptyCanalProperties);

  /**
   * Z1: the GRF was disabled by an unknown property (`CIR_UNKNOWN` →
   * `HandleChangeInfoResult` → `DisableGrf`, newgrf_act0.cpp:112-139;
   * newgrf.cpp:135-157). Upstream marks the whole GRF `GCS_DISABLED`, so
   * nothing it defined is used — the specs below are what the scan managed
   * before it stopped, and a caller must not apply them when this is set.
   */
  grfDisabled = false;

  get(feature: CanalFeature | number): CanalProperties {
    return this.properties[feature]!;
  }
}

/** A GRF record, as `readRecords` produces them (matches `StationScanRecord`). */
export interface CanalScanRecord {
  data: Uint8Array;
  isRealSprite: boolean;
}

/**
 * `CanalChangeInfo` (newgrf_act0_canals.cpp:25-53). Reads exactly two
 * properties, one byte each, once per id in the `first..last` run — the
 * property byte appears once in the stream, its value repeats per id.
 *
 * Returns false for an unknown property, which ends this record's remaining
 * properties: Action 0 is a stream, so an unwidth property cannot be skipped
 * (spec 80 §2 — "the property is skipped", not the GRF disabled).
 */
function readCanalProp(r: Reader, prop: number, first: number, last: number, props: CanalProperties[]): boolean {
  switch (prop) {
    case 0x08: // callback mask
      for (let id = first; id < last; id++) props[id]!.callbackMask = r.u8();
      return true;
    case 0x09: // flags
      for (let id = first; id < last; id++) props[id]!.flags = r.u8();
      return true;
    default:
      return false;
  }
}

/**
 * Scan a GRF's Action 0 feature-0x05 records into a `CanalRegistry`.
 *
 * The id-range check and loop are both upstream's exact (and both oddly
 * bounded) shape (act0_canals.cpp:29,34): **`last > CF_END`**, admitting
 * `last == CF_END`, and **`id < last`**, which then stops one short of it — so
 * a GRF declaring "features 0 through 9" (`numIds` = 9) writes ids 0-8 and is
 * accepted, while `numIds` = 10 (`last` = 10 > `CF_END`) is rejected outright.
 */
export function scanCanalRegistry(records: readonly CanalScanRecord[]): CanalRegistry {
  const registry = new CanalRegistry();

  for (const rec of records) {
    if (rec.isRealSprite || rec.data.length < 5) continue;
    if (rec.data[0] !== 0x00) continue;
    const r = new Reader(rec.data);
    r.u8(); // action
    if (r.u8() !== GSF_CANALS) continue;
    const numProps = r.u8();
    const numIds = r.u8();
    const firstId = r.extByte();
    const last = firstId + numIds;

    // Z1: `CIR_INVALID_ID` shares `DisableGrf` with `CIR_UNKNOWN`
    // (newgrf_act0.cpp:131-138 — the `CIR_UNKNOWN` case falls *through* into
    // it), so a malformed id range disables the GRF rather than skipping one
    // record. N2 read this as "skip"; the fallthrough says otherwise.
    if (last > CF_END) { registry.grfDisabled = true; return registry; }

    try {
      for (let p = 0; p < numProps; p++) {
        const prop = r.u8();
        // Z1: CIR_UNKNOWN → DisableGrf, not "bail this record". N2 recorded
        // the divergence deliberately and deferred reconciling it to Z1.
        if (!readCanalProp(r, prop, firstId, last, registry.properties)) {
          registry.grfDisabled = true;
          return registry;
        }
      }
    } catch {
      // A malformed record contributes what it managed, rather than throwing —
      // the same tolerance the station and vehicle-sprite walks take.
      return registry;
    }
  }
  return registry;
}

/* -------------------------------------------------------- the four variables */

const UNAVAILABLE: VarRead = { value: 0xffffffff, available: false };
const ok = (v: number): VarRead => ({ value: v >>> 0, available: true });

/**
 * `DIKE_MAP` (newgrf_canal.cpp:85-96) — variable 0x82's eight neighbour
 * offsets, in the exact bit order upstream's diagram comment gives (four
 * edges then four corners, not a compass sweep). Each `dx`/`dy` is the tile
 * offset from `TileAddXY`; the direction upstream then asks that neighbour
 * about (back toward this tile) is map geometry this module has no tile grid
 * to compute, so `dikeMap`'s caller supplies the per-offset watered test.
 */
export interface DikeMapEntry {
  bit: number;
  dx: number;
  dy: number;
  /** Upstream's compass label (newgrf_canal.cpp:78-83 diagram), for reading only. */
  dir: string;
}

export const DIKE_MAP: readonly DikeMapEntry[] = [
  { bit: 0, dx: -1, dy: 0, dir: 'NE' },
  { bit: 1, dx: 0, dy: 1, dir: 'SE' },
  { bit: 2, dx: 1, dy: 0, dir: 'SW' },
  { bit: 3, dx: 0, dy: -1, dir: 'NW' },
  { bit: 4, dx: -1, dy: 1, dir: 'E' },
  { bit: 5, dx: 1, dy: 1, dir: 'S' },
  { bit: 6, dx: 1, dy: -1, dir: 'W' },
  { bit: 7, dx: -1, dy: -1, dir: 'N' },
];

/**
 * Variable 0x82, the dike map (newgrf_canal.cpp:85-96). **The sense is
 * inverted**: a bit is set when the neighbour at that offset is *not*
 * watered — a "needs a dike here" map, not a "water is here" map. Reading it
 * the natural way draws canal edging on precisely the tiles that should have
 * none.
 *
 * `isWatered(dx, dy)` stands in for `IsWateredTile(TileAddXY(tile, dx, dy),
 * <dir back toward tile>)`; the caller owns tile geometry and the per-offset
 * direction, this function only owns the bit layout and the inversion.
 */
export function dikeMap(isWatered: (dx: number, dy: number) => boolean): number {
  let bits = 0;
  for (const e of DIKE_MAP) {
    if (!isWatered(e.dx, e.dy)) bits |= 1 << e.bit;
  }
  return bits >>> 0;
}

/** The tile state `canalVariable` needs — the sim/render split's read side. */
export interface CanalTileQuery {
  /** `GetTileZ(tile)` (:63), before the lock correction. */
  height: number;
  /**
   * True when this tile is water, a lock, and its *upper* half (:66-69) — the
   * one correction 0x80 applies, so both halves of a lock report the same
   * height and a GRF drawing a lock sees no step through its own structure.
   */
  isLockUpperHalf: boolean;
  /** `GetTerrainType(tile)` (:72). */
  terrainType: number;
  /** `IsTileType(tile, MP_WATER)` (:58, :99) — gates both 0x82 and 0x83. */
  isWaterTile: boolean;
  /** `GetWaterTileRandomBits(tile)` (:58, :99), when `isWaterTile`. */
  randomBits: number;
  /** The eight dike-map neighbour tests, offsets per `DIKE_MAP` (:85-96). */
  isWatered: (dx: number, dy: number) => boolean;
}

/**
 * `CanalScopeResolver::GetVariable` (newgrf_canal.cpp:61-106). An unhandled
 * variable returns `available: false` — the VM's "this GRF asked for
 * something I do not have" path, not a crash.
 */
export function canalVariable(q: CanalTileQuery, variable: number): VarRead {
  switch (variable) {
    case 0x80: // tile height, with the lock-upper-half correction
      return ok(q.isLockUpperHalf ? q.height - 1 : q.height);
    case 0x81: // terrain type
      return ok(q.terrainType);
    case 0x82: // dike map — inverted sense, 4-edges-then-4-corners order
      return ok(dikeMap(q.isWatered));
    case 0x83: // random bits, water tiles only (a dock — a station — reads 0)
      return ok(q.isWaterTile ? q.randomBits : 0);
    default:
      return UNAVAILABLE;
  }
}

/* -------------------------------------------------------- the sprite offset callback */

/**
 * `GetCanalSpriteOffset` (newgrf_canal.cpp:171-178). Only asks the GRF when
 * `CanalCallbackMask::SpriteOffset` is set in this feature's callback mask,
 * and the callback's result is **added** to the current offset rather than
 * replacing it — a GRF can shuffle within its own sprite set without knowing
 * the built-in layout. `CALLBACK_FAILED` (or the mask bit being clear) leaves
 * the offset unchanged.
 *
 * `cb` is the already-resolved `CBID_CANALS_SPRITE_OFFSET` (0x147) result;
 * running the Action 2/3 chain to produce it is the caller's concern (spec
 * 80 §7 — N2 wires the property/variable/callback shape, not the sprite
 * group graph itself).
 */
export function canalSpriteOffset(props: CanalProperties, curOffset: number, cb: number): number {
  if ((props.callbackMask & CANAL_CB_SPRITE_OFFSET) === 0) return curOffset;
  if (cb === CALLBACK_FAILED) return curOffset;
  return (curOffset + cb) >>> 0;
}

/* -------------------------------------------------------- the flat-sprite fallback */

/**
 * `DrawCanalWater` (water_cmd.cpp:802-814). Two independent fallbacks for one
 * sprite: the built-in flat-water sprite is always the starting point, the
 * GRF is only asked for a replacement when `CFF_HAS_FLAT_SPRITE` is set (a
 * promise about the GRF's set layout, not a request to be asked), and even
 * then a `0` result (`GetCanalSprite`'s "no group, or an empty one" answer)
 * falls back to the built-in art regardless.
 */
export function flatWaterSprite(builtinFlatWater: number, props: CanalProperties, grfSprite: number): number {
  if ((props.flags & CFF_HAS_FLAT_SPRITE) === 0) return builtinFlatWater;
  return grfSprite !== 0 ? grfSprite : builtinFlatWater;
}
