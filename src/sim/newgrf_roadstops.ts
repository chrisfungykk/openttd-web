/**
 * NewGRF road stops, feature 0x14 — Q1, spec 93 §2. Pure, deterministic.
 *
 * The ninth Action 0 feature parser, and the one Z1 deferred with an explicit
 * instruction: carry `grfDisabled` from the first commit rather than retrofit
 * it, and cover property 0x16 (the badge list) — road stops are one of the
 * three features whose *ignore* table handles its badge property, unlike
 * houses and industry tiles.
 *
 * Same shape as N3's objects and N5's industries: parse the property stream
 * into a GRF-local registry. Merging these specs into the game's road-stop
 * space, drawing them, and the class picker are later work (spec 93 §7).
 *
 * Upstream: ref/openttd @ 15.3
 *   src/newgrf/newgrf_act0_roadstops.cpp:26-67   (IgnoreRoadStopProperty)
 *   src/newgrf/newgrf_act0_roadstops.cpp:69-182  (RoadStopChangeInfo, props 08-16)
 *   src/newgrf_roadstop.h:33-73                  (class id + type/draw/flag enums)
 *   src/newgrf_roadstop.h:129-161                (RoadStopSpec, defaults)
 *   src/newgrf/newgrf_act0.cpp:112-139           (HandleChangeInfoResult)
 */

import { Reader } from './newgrf';

/** `GrfSpecFeature::GSF_ROADSTOPS` (newgrf.h) — feature 0x14. */
export const GSF_ROADSTOPS = 0x14;

/**
 * `NUM_ROADSTOPS_PER_GRF` — the id-range bound a record is checked against.
 * Road stops share stations' per-GRF ceiling (`NUM_STATIONS_PER_GRF`).
 */
export const NUM_ROADSTOPS_PER_GRF = 255;

/**
 * `bridgeable_info` is `std::array<BridgeableTileInfo, 6>`
 * (newgrf_roadstop.h:145). Props 0x13/0x14 read a count that may exceed it and
 * **discard the overflow** rather than reading fewer bytes — see §2.1.
 */
export const NUM_BRIDGEABLE_TILES = 6;

/** `RoadStopAvailabilityType` (newgrf_roadstop.h:45-51). */
export enum RoadStopAvailability {
  Passenger = 0,
  Freight = 1,
  All = 2,
}

/** `RoadStopDrawMode` (newgrf_roadstop.h:57-61) — a bit index, not a value. */
export enum RoadStopDrawMode {
  Road = 1 << 0,
  Overlay = 1 << 1,
  WaypGround = 1 << 2,
}

/** `RoadStopSpecFlag` (newgrf_roadstop.h:64-73) — bit indices as a mask. */
export enum RoadStopSpecFlag {
  Cb141RandomBits = 1 << 0,
  NoCatenary = 1 << 2,
  DriveThroughOnly = 1 << 3,
  NoAutoRoadConnection = 1 << 4,
  RoadOnly = 1 << 5,
  TramOnly = 1 << 6,
  DrawModeRegister = 1 << 8,
}

/** One entry of `bridgeable_info` (prop 0x13 height, prop 0x14 pillars). */
export interface BridgeableTileInfo {
  height: number;
  disallowedPillars: number;
}

/** A GRF-local road-stop spec (`RoadStopSpec`, newgrf_roadstop.h:129-161). */
export interface GrfRoadStopSpec {
  /** Prop 0x08 — the four-character class label, byte-swapped from the dword. */
  classId: string;
  /** Prop 0x0A — raw GRF string id, resolved later (spec 93 §6). */
  nameStringId: number;
  /** Prop 0x0B — raw GRF string id for the *class* name. */
  classNameStringId: number;
  stopType: number;
  drawMode: number;
  /** Prop 0x0D — the raw refit dword; translation is the cargo table's job. */
  cargoTriggers: number;
  animation: { frames: number; status: number; speed: number; triggers: number };
  callbackMask: number;
  /** Prop 0x12 — read as a dword for future-proofing; two bytes are used. */
  flags: number;
  bridgeableInfo: BridgeableTileInfo[];
  buildCostMultiplier: number;
  clearCostMultiplier: number;
}

/**
 * A fresh spec carries upstream's field initialisers (newgrf_roadstop.h:133-143):
 * `stop_type = ROADSTOPTYPE_ALL`, `draw_mode = {Road, Overlay}`, and both cost
 * multipliers at 16. Those are defaults on the struct, not properties — a GRF
 * that sets no property still gets them.
 */
function emptyRoadStopSpec(): GrfRoadStopSpec {
  return {
    classId: '',
    nameStringId: 0,
    classNameStringId: 0,
    stopType: RoadStopAvailability.All,
    drawMode: RoadStopDrawMode.Road | RoadStopDrawMode.Overlay,
    cargoTriggers: 0,
    animation: { frames: 0, status: 0, speed: 0, triggers: 0 },
    callbackMask: 0,
    flags: 0,
    bridgeableInfo: Array.from({ length: NUM_BRIDGEABLE_TILES }, () => ({
      height: 0, disallowedPillars: 0,
    })),
    buildCostMultiplier: 16,
    clearCostMultiplier: 16,
  };
}

/**
 * The spec registry, matching the shape N3-N6 settled on: a class holding the
 * map plus the GRF-level disable flag, rather than a bare `Map`.
 */
export class RoadStopSpecRegistry {
  readonly specs = new Map<number, GrfRoadStopSpec>();

  /**
   * Z1's flag, present from this parser's first commit as instructed. Set when
   * an unknown property disabled the whole GRF (`CIR_UNKNOWN` →
   * `HandleChangeInfoResult` → `DisableGrf`, act0.cpp:112-139). A caller must
   * discard everything below when this is set — upstream's GRF never reaches
   * activation at all (newgrf.cpp:1830).
   */
  grfDisabled = false;

  get(id: number): GrfRoadStopSpec | null {
    return this.specs.get(id) ?? null;
  }

  /** Allocate on first touch. Only prop 0x08 may call this (§2.1). */
  specFor(id: number): GrfRoadStopSpec {
    let s = this.specs.get(id);
    if (!s) {
      s = emptyRoadStopSpec();
      this.specs.set(id, s);
    }
    return s;
  }
}

/** A GRF record, as `readRecords` produces them. */
export interface RoadStopScanRecord {
  data: Uint8Array;
  isRealSprite: boolean;
}

/** `SkipBadgeList` (newgrf_act0.cpp:72-78) — a word count, then that many words. */
function skipBadgeList(r: Reader): void {
  let count = r.u16();
  while (count-- > 0) r.u16();
}

/**
 * One property applied to an allocated spec (`RoadStopChangeInfo`,
 * act0_roadstops.cpp:90-178). Returns false for an unknown property, which is
 * `CIR_UNKNOWN` — Action 0 is a byte stream, so a property of unknown width
 * cannot be skipped and the GRF must be disabled.
 *
 * **The highest defined property is 0x16.** There are no road-stop properties
 * 0x17-0x1A; they fall into the `default` and disable the GRF, which is the
 * behaviour a GRF written against a newer spec deserves.
 */
function readRoadStopProp(r: Reader, prop: number, spec: GrfRoadStopSpec): boolean {
  switch (prop) {
    case 0x08: {
      // Class ID. Upstream reads a dword and `std::byteswap`es it (:96-97):
      // the value is a four-character label stored big-endian, like a GRF id.
      // Reading four bytes in order is the same thing without the round trip.
      const b = [r.u8(), r.u8(), r.u8(), r.u8()];
      spec.classId = String.fromCharCode(...b);
      return true;
    }
    case 0x09: spec.stopType = r.u8(); return true;
    case 0x0a: spec.nameStringId = r.u16(); return true;
    case 0x0b: spec.classNameStringId = r.u16(); return true;
    case 0x0c: spec.drawMode = r.u8(); return true;
    case 0x0d: spec.cargoTriggers = r.u32(); return true;
    case 0x0e: // animation info — frames then status, two bytes under one prop
      spec.animation.frames = r.u8();
      spec.animation.status = r.u8();
      return true;
    case 0x0f: spec.animation.speed = r.u8(); return true;
    case 0x10: spec.animation.triggers = r.u16(); return true;
    case 0x11: spec.callbackMask = r.u8(); return true;
    case 0x12: spec.flags = r.u32(); return true; // sized 4, two bytes used (:139)
    case 0x13: {
      // Minimum bridge height per tile layout (:142-152). The count may exceed
      // the 6-entry array; upstream reads every byte and stores only the first
      // six. Reading fewer would desynchronise the stream.
      const tiles = r.extByte();
      for (let j = 0; j < tiles; j++) {
        const v = r.u8();
        if (j < NUM_BRIDGEABLE_TILES) spec.bridgeableInfo[j]!.height = v;
      }
      return true;
    }
    case 0x14: {
      // Disallowed bridge pillars per tile layout (:154-164), same overflow rule.
      const tiles = r.extByte();
      for (let j = 0; j < tiles; j++) {
        const v = r.u8();
        if (j < NUM_BRIDGEABLE_TILES) spec.bridgeableInfo[j]!.disallowedPillars = v;
      }
      return true;
    }
    case 0x15: // cost multipliers — build then clear, two bytes (:166-168)
      spec.buildCostMultiplier = r.u8();
      spec.clearCostMultiplier = r.u8();
      return true;
    case 0x16: // badge list — read and discarded, as everywhere else
      skipBadgeList(r);
      return true;
    default:
      return false;
  }
}

/**
 * `IgnoreRoadStopProperty` (act0_roadstops.cpp:26-67) — the same widths,
 * consumed without writing, for a property naming an id prop 0x08 has not
 * allocated.
 *
 * Two entries look wrong and are not. 0x0E and 0x15 each read *two bytes* in
 * the real parser and appear here under `ReadWord` — the same byte count with
 * different framing, which is exactly what an ignore table needs. And 0x16 is
 * covered, unlike the house and industry-tile tables (Z1 pinned that asymmetry
 * as an upstream bug we mirror on purpose).
 */
function ignoreRoadStopProperty(r: Reader, prop: number): boolean {
  switch (prop) {
    case 0x09: case 0x0c: case 0x0f: case 0x11:
      r.u8();
      return true;
    case 0x0a: case 0x0b: case 0x0e: case 0x10: case 0x15:
      r.u16();
      return true;
    case 0x08: case 0x0d: case 0x12:
      r.u32();
      return true;
    case 0x13: case 0x14:
      r.skip(r.extByte());
      return true;
    case 0x16:
      skipBadgeList(r);
      return true;
    default:
      return false;
  }
}

/**
 * Scan a GRF's Action 0 feature-0x14 records into a `RoadStopSpecRegistry`.
 *
 * The walk every feature parser shares: `<00> <feature> <num-props> <num-ids>
 * <first-id (extByte)> <props…>`, one value per id per property, with only
 * prop 0x08 permitted to allocate.
 */
export function scanRoadStopSpecs(records: readonly RoadStopScanRecord[]): RoadStopSpecRegistry {
  const registry = new RoadStopSpecRegistry();

  for (const rec of records) {
    if (rec.isRealSprite || rec.data.length < 5) continue;
    if (rec.data[0] !== 0x00) continue;
    const r = new Reader(rec.data);
    r.u8(); // action
    if (r.u8() !== GSF_ROADSTOPS) continue;
    const numProps = r.u8();
    const numIds = r.u8();
    const firstId = r.extByte();
    const last = firstId + numIds;

    if (last > NUM_ROADSTOPS_PER_GRF) continue; // CIR_INVALID_ID — malformed range

    try {
      for (let p = 0; p < numProps; p++) {
        const prop = r.u8();
        for (let id = firstId; id < last; id++) {
          const existing = registry.get(id);
          if (prop !== 0x08 && !existing) {
            if (!ignoreRoadStopProperty(r, prop)) { registry.grfDisabled = true; return registry; }
            continue;
          }
          const spec = registry.specFor(id);
          if (!readRoadStopProp(r, prop, spec)) { registry.grfDisabled = true; return registry; }
        }
      }
    } catch {
      // A malformed record contributes what it managed rather than throwing —
      // the tolerance every sibling walk takes.
      return registry;
    }
  }

  return registry;
}
