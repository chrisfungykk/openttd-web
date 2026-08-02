/**
 * NewGRF industries — N5, spec 83, feature 0x0A (`GSF_INDUSTRIES`). Pure,
 * deterministic parse + variable-scope resolution only.
 *
 * Sits alongside N5's industry-tiles module (`newgrf_industry_tiles.ts`,
 * feature 0x09) the way N4's houses module sat on top of S6's house base:
 * this parses feature 0x0A's Action 0 property stream into a GRF-local spec
 * registry and answers feature 0x0A's variable scope. It does not merge
 * specs into `src/sim/data/industries.ts`, run a production/placement
 * callback, or touch `src/sim/industry.ts`/`save.ts` (spec 83 §10 — all
 * deferred).
 *
 * Upstream: ref/openttd @ 15.3
 *   src/newgrf/newgrf_act0_industries.cpp:210-297 (IgnoreIndustryProperty)
 *   src/newgrf/newgrf_act0_industries.cpp:337-702 (IndustriesChangeInfo: props 08-29)
 *   src/newgrf/newgrf_act0_industries.cpp:304-327 (ValidateIndustryLayout)
 *   src/industrytype.h:24-31                       (IndustryLifeType)
 *   src/industrytype.h:59-82                       (IndustryBehaviour)
 *   src/industry_type.h                            (id-space constants)
 *   src/newgrf_callbacks.h:378-395                  (IndustryCallbackMask)
 *   src/newgrf_industries.cpp:41-47                (MapNewGRFIndustryType)
 *   src/newgrf_industries.cpp:57-104                (GetIndustryIDAtOffset, GetClosestIndustry,
 *                                                     GetCountAndDistanceOfClosestInstance)
 *   src/newgrf_industries.cpp:165-428               (IndustriesScopeResolver::GetVariable)
 */

import type { VarRead } from './newgrf_var2';
import { Reader } from './newgrf';

/** `GrfSpecFeature::GSF_INDUSTRIES` (newgrf.h) — feature 0x0A. */
export const GSF_INDUSTRIES = 0x0a;

/** `NEW_INDUSTRYOFFSET` (industry_type.h) — the original industries occupy
 * 0..36; GRF-defined industries start here. Also the boundary prop 0x08's
 * `subs_id` must stay below (spec 83 §1). */
export const NEW_INDUSTRYOFFSET = 37;

/** `NUM_INDUSTRYTYPES_PER_GRF` (industry_type.h) — the id-range bound for
 * scanning a single GRF's records. */
export const NUM_INDUSTRYTYPES_PER_GRF = 128;

/** `NUM_INDUSTRYTYPES` (industry_type.h) — total industry-type id space. */
export const NUM_INDUSTRYTYPES = 240;

/** `IT_INVALID` (industry_type.h). */
export const IT_INVALID = 0xff;

/** `INDUSTRY_NUM_INPUTS`/`INDUSTRY_NUM_OUTPUTS` (industry_type.h) — the full
 * 16-slot cargo arrays props 0x25-0x28 can address (spec 83 §6). */
export const INDUSTRY_NUM_INPUTS = 16;
export const INDUSTRY_NUM_OUTPUTS = 16;

/** `INDUSTRY_ORIGINAL_NUM_INPUTS`/`INDUSTRY_ORIGINAL_NUM_OUTPUTS`
 * (industry_type.h) — the classic props (0x10/0x11) only ever touch this
 * many of the 16 slots (spec 83 §4). */
export const INDUSTRY_ORIGINAL_NUM_INPUTS = 3;
export const INDUSTRY_ORIGINAL_NUM_OUTPUTS = 2;

/** `GFX_WATERTILE_SPECIALCHECK` (industry_map.h) — layout-tile sentinel gfx
 * value that reinterprets x/y as signed int8 (spec 83 §3). Re-declared
 * locally, same value as industry-tiles' own copy — not imported across
 * newgrf_*.ts modules by convention. */
export const GFX_WATERTILE_SPECIALCHECK = 0xff;

/** `CHECK_NOTHING` (industrytype.h) — the `check_proc` forced onto every
 * freshly allocated spec (act0_industries.cpp:384), never inherited from the
 * substitute (spec 83 §1). */
export const CHECK_NOTHING = 0;

/**
 * `IndustryLifeType` (industrytype.h:24-31) — an `EnumBitSet`, NOT a
 * mutually-exclusive selector (spec 83 §7). Value 0 is the upstream
 * `INDUSTRYLIFE_BLACK_HOLE` sentinel (no cargo relationship at all).
 */
export enum IndustryLifeType {
  Extractive = 1 << 0,
  Organic = 1 << 1,
  Processing = 1 << 2,
}

/**
 * `IndustryBehaviour` (industrytype.h:59-82, prop 0x1A) — 20-bit flag set,
 * bit index = upstream declaration order (spec 83 §7).
 */
export enum IndustryBehaviour {
  PlantFields = 1 << 0,
  CutTrees = 1 << 1,
  BuiltOnWater = 1 << 2,
  Town1200More = 1 << 3,
  OnlyInTown = 1 << 4,
  OnlyNearTown = 1 << 5,
  PlantOnBuild = 1 << 6,
  DontIncrProd = 1 << 7,
  Before1950 = 1 << 8,
  After1960 = 1 << 9,
  AIAirShipRoutes = 1 << 10,
  AirplaneAttacks = 1 << 11,
  ChopperAttacks = 1 << 12,
  CanSubsidence = 1 << 13,
  ProdMultiHandling = 1 << 14,
  ProdCallbackRandom = 1 << 15,
  NoBuildMapCreation = 1 << 16,
  CanCloseLastInstance = 1 << 17,
  CargoTypesUnlimited = 1 << 18,
  NoPaxProdClamp = 1 << 19,
}

/**
 * `IndustryCallbackMask` (newgrf_callbacks.h:378-395, props 0x21/0x22
 * packed lo/hi into one 16-bit field) — 15 bits.
 */
export enum IndustryCallbackMask {
  Probability = 1 << 0,
  ProductionCargoArrival = 1 << 1,
  Production256Ticks = 1 << 2,
  Location = 1 << 3,
  ProductionChange = 1 << 4,
  MonthlyProdChange = 1 << 5,
  CargoSuffix = 1 << 6,
  FundMoreText = 1 << 7,
  WindowMoreText = 1 << 8,
  SpecialEffect = 1 << 9,
  RefuseCargo = 1 << 10,
  DecideColour = 1 << 11,
  InputCargoTypes = 1 << 12,
  OutputCargoTypes = 1 << 13,
  ProdChangeBuild = 1 << 14,
}

/**
 * A GRF-local industry spec (`IndustrySpec`) — the Action 0 side. Keyed by
 * the id the GRF itself assigns (0..239, including 0-36 when a GRF
 * redefines an original — spec 83 §1), not merged into
 * `src/sim/data/industries.ts` (spec 83 §10).
 */
export interface GrfIndustrySpec {
  /** Prop 0x08 — the original industry this spec was copied from. */
  substituteId: number;
  /** Prop 0x09 — raw override byte; cross-GRF registry effect deferred. */
  overrideId: number;
  /** Prop 0x0A — multi-tile layouts (spec 83 §3). */
  layouts: IndustryLayoutEntry[];
  /** Prop 0x0B — `IndustryLifeType` bits (spec 83 §7, a bitmask). */
  lifeType: number;
  /** Props 0x0C/0x0D/0x0E — raw string ids, string-table resolution deferred. */
  closureTextId: number;
  productionUpTextId: number;
  productionDownTextId: number;
  /** Prop 0x0F. */
  costMultiplier: number;
  /** Prop 0x10 (classic, first `INDUSTRY_ORIGINAL_NUM_OUTPUTS` slots),
   * 0x25 (variable-length rewrite of the full 16). Raw translation-index
   * bytes; `CargoType` resolution deferred. */
  producedCargo: number[];
  /** Prop 0x11 (classic, first `INDUSTRY_ORIGINAL_NUM_INPUTS` slots), 0x26
   * (variable-length rewrite of the full 16). */
  acceptedCargo: number[];
  /** Props 0x12/0x13 (classic, one byte each, slots 0/1), 0x27
   * (variable-length rewrite of the full 16). */
  productionRate: number[];
  /** Prop 0x14. */
  minimalCargoDistributed: number;
  /** Prop 0x15 — raw sound-effect ids; sound playback deferred. */
  randomSounds: number[];
  /** Prop 0x16 — fixed width 3, not tied to `INDUSTRY_ORIGINAL_NUM_INPUTS`. */
  conflicting: number[];
  /** Props 0x17/0x18 — one slot per climate, landscape-indexed (spec 83 §5). */
  appearCreation: number[];
  appearIngame: number[];
  /** Prop 0x19 — `PixelColour`, stored raw. */
  mapColour: number;
  /** Prop 0x1A — `IndustryBehaviour` bits. */
  behaviour: number;
  /** Prop 0x1B — raw string id, deferred. */
  newIndustryTextId: number;
  /** Props 0x1C/0x1D/0x1E (each writes only columns 0/1 of its input-slot
   * row — spec 83 §6), 0x28 (full 16x16 rewrite, zeroing the rest). Indexed
   * `[inputSlot][outputSlot]`, both 0..15. */
  inputCargoMultiplier: number[][];
  /** Prop 0x1F — raw string id, deferred. */
  nameTextId: number;
  /** Prop 0x20. */
  prospectingChance: number;
  /** Props 0x21 (low byte) + 0x22 (high byte) — `IndustryCallbackMask` bits,
   * one combined 16-bit field. */
  callbackMask: number;
  /** Prop 0x23. */
  removalCostMultiplier: number;
  /** Prop 0x24 — `0` is the explicit `STR_NULL` sentinel, distinct from
   * `null` ("prop never seen") — spec 83 §8. */
  stationNameId: number | null;
  /** Prop 0x29 — badge list; parsed for width only, not stored. */
}

function emptyIndustrySpec(substituteId: number): GrfIndustrySpec {
  return {
    substituteId,
    overrideId: 0,
    layouts: [],
    lifeType: 0,
    closureTextId: 0,
    productionUpTextId: 0,
    productionDownTextId: 0,
    costMultiplier: 0,
    producedCargo: new Array<number>(INDUSTRY_NUM_OUTPUTS).fill(0xff),
    acceptedCargo: new Array<number>(INDUSTRY_NUM_INPUTS).fill(0xff),
    productionRate: new Array<number>(INDUSTRY_NUM_OUTPUTS).fill(0),
    minimalCargoDistributed: 0,
    randomSounds: [],
    conflicting: [0xff, 0xff, 0xff],
    appearCreation: [0, 0, 0, 0],
    appearIngame: [0, 0, 0, 0],
    mapColour: 0,
    behaviour: 0,
    newIndustryTextId: 0,
    inputCargoMultiplier: Array.from({ length: INDUSTRY_NUM_INPUTS }, () => new Array<number>(INDUSTRY_NUM_OUTPUTS).fill(0)),
    nameTextId: 0,
    prospectingChance: 0,
    callbackMask: 0,
    removalCostMultiplier: 0,
    stationNameId: null,
  };
}

/**
 * What the allocator copies from an existing original industry
 * (`IndustrySpec(_origin_industry_specs[subs_id])`, act0_industries.cpp:376)
 * — deliberately decoupled from `src/sim/data/industries.ts`'s shape, the
 * way N4's `HouseSubstituteBase` stays decoupled from `data/houses.ts`. The
 * caller bridges the two.
 */
export interface IndustrySubstituteBase {
  layouts: IndustryLayoutEntry[];
  lifeType: number;
  closureTextId: number;
  productionUpTextId: number;
  productionDownTextId: number;
  costMultiplier: number;
  producedCargo: readonly number[];
  acceptedCargo: readonly number[];
  productionRate: readonly number[];
  minimalCargoDistributed: number;
  randomSounds: readonly number[];
  conflicting: readonly number[];
  appearCreation: readonly number[];
  appearIngame: readonly number[];
  mapColour: number;
  behaviour: number;
  newIndustryTextId: number;
  inputCargoMultiplier: readonly (readonly number[])[];
  nameTextId: number;
  prospectingChance: number;
  callbackMask: number;
  removalCostMultiplier: number;
  stationNameId: number | null;
}

/**
 * The spec registry (`IndustrySpec::Get(id)` post-allocation). A small class
 * rather than a bare `Map`, matching `HouseSpecRegistry`'s shape.
 */
export class IndustrySpecRegistry {
  readonly specs = new Map<number, GrfIndustrySpec>();

  /**
   * Z1: the GRF was disabled by an unknown property (`CIR_UNKNOWN` →
   * `HandleChangeInfoResult` → `DisableGrf`, newgrf_act0.cpp:112-139;
   * newgrf.cpp:135-157). Upstream marks the whole GRF `GCS_DISABLED`, so
   * nothing it defined is used — the specs below are what the scan managed
   * before it stopped, and a caller must not apply them when this is set.
   */
  grfDisabled = false;

  get(id: number): GrfIndustrySpec | null {
    return this.specs.get(id) ?? null;
  }

  /**
   * The *only* place a spec is created (spec 83 §1). Faithful to
   * `if (indsp == nullptr)`: called every time prop 0x08 targets `id`, but
   * only the first call actually does anything — later calls for the same
   * id are no-ops, matching upstream leaving `indsp` untouched on a repeat.
   * `check_proc` is forced to `CHECK_NOTHING` here (act0_industries.cpp:384)
   * — never copied from `base` even though the rest of the record is.
   */
  allocate(id: number, substituteId: number, base: IndustrySubstituteBase): GrfIndustrySpec {
    let s = this.specs.get(id);
    if (s) return s;
    s = emptyIndustrySpec(substituteId);
    s.layouts = base.layouts.map((l) => l);
    s.lifeType = base.lifeType;
    s.closureTextId = base.closureTextId;
    s.productionUpTextId = base.productionUpTextId;
    s.productionDownTextId = base.productionDownTextId;
    s.costMultiplier = base.costMultiplier;
    s.producedCargo = [...base.producedCargo];
    s.acceptedCargo = [...base.acceptedCargo];
    s.productionRate = [...base.productionRate];
    s.minimalCargoDistributed = base.minimalCargoDistributed;
    s.randomSounds = [...base.randomSounds];
    s.conflicting = [...base.conflicting];
    s.appearCreation = [...base.appearCreation];
    s.appearIngame = [...base.appearIngame];
    s.mapColour = base.mapColour;
    s.behaviour = base.behaviour;
    s.newIndustryTextId = base.newIndustryTextId;
    s.inputCargoMultiplier = base.inputCargoMultiplier.map((row) => [...row]);
    s.nameTextId = base.nameTextId;
    s.prospectingChance = base.prospectingChance;
    s.callbackMask = base.callbackMask;
    s.removalCostMultiplier = base.removalCostMultiplier;
    s.stationNameId = base.stationNameId;
    // check_proc intentionally NOT copied from `base` — forced to
    // CHECK_NOTHING on every fresh allocation (spec 83 §1). This spec shape
    // has no `checkProc` field at all since nothing downstream reads it yet
    // (matches the "sits on top" scope limit); the constant above documents
    // the upstream forcing for when a future phase adds the field.
    this.specs.set(id, s);
    return s;
  }
}

/** One tile of a multi-tile layout (`IndustryTileLayoutTile`, industrytype.h). */
export interface IndustryLayoutTile {
  dx: number;
  dy: number;
  /** Tile-graphics id, OR `0xFE` unresolved-new-tile sentinel (spec 83 §3). */
  gfx: number;
  /** Present only when `gfx === 0xFE`: the GRF-local new-tile id, kept
   * unresolved (no cross-GRF tile-id registry in this port — spec 83 §11). */
  newTileLocalId?: number;
}

/** A parsed layout entry — either a concrete tile list, or an unresolved
 * "borrow this layout from an original industry" marker (spec 83 §3). */
export type IndustryLayoutEntry =
  | { borrowed: false; tiles: IndustryLayoutTile[] }
  | { borrowed: true; industryType: number; layoutIndex: number };

/**
 * `ValidateIndustryLayout` (act0_industries.cpp:304-327) — rejects a layout
 * with duplicate tile coordinates, or with no non-watercheck tile at all.
 * Borrowed entries are always valid (upstream never runs this check on
 * them — the borrow branch `break`s out before reaching validation for that
 * layout, spec 83 §3).
 */
export function validateIndustryLayout(entry: IndustryLayoutEntry): boolean {
  if (entry.borrowed) return true;
  const seen = new Set<string>();
  let hasRealTile = false;
  for (const t of entry.tiles) {
    const key = `${t.dx},${t.dy}`;
    if (seen.has(key)) return false;
    seen.add(key);
    if (t.gfx !== GFX_WATERTILE_SPECIALCHECK) hasRealTile = true;
  }
  return hasRealTile;
}

function toSigned8(v: number): number {
  return v >= 0x80 ? v - 0x100 : v;
}

/**
 * Parses one layout entry's tile stream (act0_industries.cpp:409-483):
 * `x` (byte); if `x===0xFE` and this is the first tile, a borrow marker
 * (`type` byte + `laynbr` byte) terminates the whole layout. Otherwise `y`
 * (byte); `x===0 && y===0x80` is the terminator (the tile just started is
 * discarded — `layout.pop_back()`). Otherwise `gfx` (byte): `0xFE` reads an
 * extra word (`local_tile_id`, left unresolved — spec 83 §11); `0xFF`
 * (`GFX_WATERTILE_SPECIALCHECK`) reinterprets `x`/`y` as signed int8 (the
 * pre-v8 legacy y-shift quirk is not modeled — spec 83 §3, §11).
 */
function readIndustryLayoutEntry(r: Reader): IndustryLayoutEntry {
  const tiles: IndustryLayoutTile[] = [];
  for (let k = 0; ; k++) {
    const x = r.u8();
    if (x === 0xfe && k === 0) {
      const industryType = r.u8();
      const layoutIndex = r.u8();
      return { borrowed: true, industryType, layoutIndex };
    }
    const y = r.u8();
    if (x === 0 && y === 0x80) {
      // Terminator: the tile entry just started (x already read) is
      // discarded, matching upstream's `layout.pop_back()`.
      break;
    }
    const gfx = r.u8();
    if (gfx === 0xfe) {
      const newTileLocalId = r.u16();
      tiles.push({ dx: x, dy: y, gfx, newTileLocalId });
    } else if (gfx === GFX_WATERTILE_SPECIALCHECK) {
      tiles.push({ dx: toSigned8(x), dy: toSigned8(y), gfx });
    } else {
      tiles.push({ dx: x, dy: y, gfx });
    }
  }
  return { borrowed: false, tiles };
}

/**
 * Prop 0x0A (act0_industries.cpp:402-496): `num_layouts` (byte) +
 * `definition_size` (dword, consumed but not enforced as a hard limit — this
 * port reads and discards it, matching upstream's warning-only behaviour on
 * overflow, spec 83 §3) + `num_layouts` layout entries, each validated and
 * dropped silently if invalid (not an error).
 */
function readIndustryLayoutsProp(r: Reader): IndustryLayoutEntry[] {
  const numLayouts = r.u8();
  r.u32(); // definition_size — width-only, not enforced (spec 83 §3)
  const layouts: IndustryLayoutEntry[] = [];
  for (let j = 0; j < numLayouts; j++) {
    const entry = readIndustryLayoutEntry(r);
    if (validateIndustryLayout(entry)) layouts.push(entry);
  }
  return layouts;
}

/** `SkipBadgeList` (newgrf_act0.cpp:72-78) — a word count, then that many words. */
function skipBadgeList(r: Reader): void {
  let count = r.u16();
  while (count-- > 0) r.u16();
}

/* ------------------------------------------------------------ property table */

function readIndustryProp(r: Reader, prop: number, spec: GrfIndustrySpec, landscapeIndex: 0 | 1 | 2 | 3): boolean {
  switch (prop) {
    case 0x08: // substitute/new-industry id — allocator-only; already consumed by scanIndustrySpecs
      r.u8();
      return true;
    case 0x09:
      spec.overrideId = r.u8();
      return true;
    case 0x0a:
      spec.layouts = readIndustryLayoutsProp(r);
      return true;
    case 0x0b:
      spec.lifeType = r.u8();
      return true;
    case 0x0c:
      spec.closureTextId = r.u16();
      return true;
    case 0x0d:
      spec.productionUpTextId = r.u16();
      return true;
    case 0x0e:
      spec.productionDownTextId = r.u16();
      return true;
    case 0x0f:
      spec.costMultiplier = r.u8();
      return true;
    case 0x10:
      for (let j = 0; j < INDUSTRY_ORIGINAL_NUM_OUTPUTS; j++) spec.producedCargo[j] = r.u8();
      return true;
    case 0x11:
      for (let j = 0; j < INDUSTRY_ORIGINAL_NUM_INPUTS; j++) spec.acceptedCargo[j] = r.u8();
      r.u8(); // "Unnused, eat it up" (act0_industries.cpp:530)
      return true;
    case 0x12:
    case 0x13:
      spec.productionRate[prop - 0x12] = r.u8();
      return true;
    case 0x14:
      spec.minimalCargoDistributed = r.u8();
      return true;
    case 0x15: {
      const n = r.u8();
      const sounds: number[] = [];
      for (let j = 0; j < n; j++) sounds.push(r.u8());
      spec.randomSounds = sounds;
      return true;
    }
    case 0x16:
      for (let j = 0; j < 3; j++) spec.conflicting[j] = r.u8();
      return true;
    case 0x17: // one slot of a 4-element per-climate array (spec 83 §5)
      spec.appearCreation[landscapeIndex] = r.u8();
      return true;
    case 0x18:
      spec.appearIngame[landscapeIndex] = r.u8();
      return true;
    case 0x19:
      spec.mapColour = r.u8();
      return true;
    case 0x1a:
      spec.behaviour = r.u32();
      return true;
    case 0x1b:
      spec.newIndustryTextId = r.u16();
      return true;
    case 0x1c:
    case 0x1d:
    case 0x1e: {
      // Each writes only columns 0/1 of its input-slot row (spec 83 §6) —
      // NOT the full 16-column row.
      const multiples = r.u32();
      const slot = prop - 0x1c;
      spec.inputCargoMultiplier[slot]![0] = multiples & 0xffff;
      spec.inputCargoMultiplier[slot]![1] = (multiples >>> 16) & 0xffff;
      return true;
    }
    case 0x1f:
      spec.nameTextId = r.u16();
      return true;
    case 0x20:
      spec.prospectingChance = r.u32();
      return true;
    case 0x21:
    case 0x22: {
      const shift = (prop - 0x21) * 8;
      spec.callbackMask = (spec.callbackMask & ~(0xff << shift)) | (r.u8() << shift);
      return true;
    }
    case 0x23:
      spec.removalCostMultiplier = r.u32();
      return true;
    case 0x24: {
      const str = r.u16();
      spec.stationNameId = str; // 0 === STR_NULL, an explicit "no name" (spec 83 §8)
      return true;
    }
    case 0x25: {
      const n = r.u8();
      const cargoes: number[] = [];
      for (let i = 0; i < INDUSTRY_NUM_OUTPUTS; i++) cargoes.push(i < n ? r.u8() : 0xff);
      spec.producedCargo = cargoes;
      return true;
    }
    case 0x26: {
      const n = r.u8();
      const cargoes: number[] = [];
      for (let i = 0; i < INDUSTRY_NUM_INPUTS; i++) cargoes.push(i < n ? r.u8() : 0xff);
      spec.acceptedCargo = cargoes;
      return true;
    }
    case 0x27: {
      const n = r.u8();
      const rates: number[] = [];
      for (let i = 0; i < INDUSTRY_NUM_OUTPUTS; i++) rates.push(i < n ? r.u8() : 0);
      spec.productionRate = rates;
      return true;
    }
    case 0x28: {
      // Always writes the FULL 16x16 grid, zeroing every cell outside the
      // requested (numInputs x numOutputs) sub-rectangle (spec 83 §6) —
      // unlike 0x1C-0x1E, which leave the rest of their row untouched.
      const numInputs = r.u8();
      const numOutputs = r.u8();
      const grid = Array.from({ length: INDUSTRY_NUM_INPUTS }, () => new Array<number>(INDUSTRY_NUM_OUTPUTS).fill(0));
      for (let i = 0; i < INDUSTRY_NUM_INPUTS; i++) {
        for (let j = 0; j < INDUSTRY_NUM_OUTPUTS; j++) {
          if (i < numInputs && j < numOutputs) grid[i]![j] = r.u16();
        }
      }
      spec.inputCargoMultiplier = grid;
      return true;
    }
    case 0x29:
      // Badge list — deferred (spec 83 §11), width-only.
      skipBadgeList(r);
      return true;
    default:
      return false;
  }
}

/* -------------------------------------------------------- ignore-property table */

/**
 * `IgnoreIndustryProperty` (act0_industries.cpp:210-297) — the same
 * property widths as `readIndustryProp`, but consumes without writing. Used
 * when a non-0x08 property names an id that has not been allocated yet.
 */
function ignoreIndustryProperty(r: Reader, prop: number): boolean {
  switch (prop) {
    case 0x09: case 0x0b: case 0x0f: case 0x12: case 0x13: case 0x14:
    case 0x17: case 0x18: case 0x19: case 0x21: case 0x22:
      r.u8();
      return true;
    case 0x0c: case 0x0d: case 0x0e: case 0x10: case 0x1b: case 0x1f: case 0x24:
      r.u16();
      return true;
    case 0x11: case 0x1a: case 0x1c: case 0x1d: case 0x1e: case 0x20: case 0x23:
      r.u32();
      return true;
    case 0x0a: {
      const numTable = r.u8();
      for (let j = 0; j < numTable; j++) {
        for (let k = 0; ; k++) {
          const x = r.u8();
          if (x === 0xfe && k === 0) {
            r.u8();
            r.u8();
            break;
          }
          const y = r.u8();
          if (x === 0 && y === 0x80) break;
          const gfx = r.u8();
          if (gfx === 0xfe) r.u16();
        }
      }
      return true;
    }
    case 0x16:
      for (let j = 0; j < INDUSTRY_ORIGINAL_NUM_INPUTS; j++) r.u8();
      return true;
    case 0x15: case 0x25: case 0x26: case 0x27:
      r.skip(r.u8());
      return true;
    case 0x28: {
      const numInputs = r.u8();
      const numOutputs = r.u8();
      r.skip(numInputs * numOutputs * 2);
      return true;
    }
    case 0x29:
      skipBadgeList(r);
      return true;
    default:
      return false;
  }
}

/** A GRF record, as `readRecords` produces them (matches `HouseScanRecord`). */
export interface IndustryScanRecord {
  data: Uint8Array;
  isRealSprite: boolean;
}

/**
 * Scan a GRF's Action 0 feature-0x0A records into an `IndustrySpecRegistry`.
 *
 * Structurally the same walk as N4's `scanHouseSpecs`/N5's
 * `scanIndustryTileSpecs` — `<00> <feature> <num-props> <num-ids> <first-id
 * (extByte)> <props…>` — with the copy-once allocator (spec 83 §1) AND a
 * `subs_id === 0xFF` "disable original in place" branch (matching houses
 * exactly; industry tiles' own prop 0x08 has no such branch).
 *
 * `landscapeIndex` feeds props 0x17/0x18's single-slot writes (spec 83 §5).
 */
export function scanIndustrySpecs(
  records: readonly IndustryScanRecord[],
  getSubstitute: (subsId: number) => IndustrySubstituteBase | null,
  landscapeIndex: 0 | 1 | 2 | 3,
): IndustrySpecRegistry {
  const registry = new IndustrySpecRegistry();

  for (const rec of records) {
    if (rec.isRealSprite || rec.data.length < 5) continue;
    if (rec.data[0] !== 0x00) continue;
    const r = new Reader(rec.data);
    r.u8(); // action
    if (r.u8() !== GSF_INDUSTRIES) continue;
    const numProps = r.u8();
    const numIds = r.u8();
    const firstId = r.extByte();
    const last = firstId + numIds;

    if (last > NUM_INDUSTRYTYPES_PER_GRF) continue; // CIR_INVALID_ID — malformed range, skip the record

    try {
      for (let p = 0; p < numProps; p++) {
        const prop = r.u8();
        for (let id = firstId; id < last; id++) {
          if (prop === 0x08) {
            const subsId = r.u8();
            if (subsId === 0xff) {
              // Disables an original in place (id < NEW_INDUSTRYOFFSET); a
              // no-op byte-consume for anything else (spec 83 §1). This
              // module has no "enabled" registry to flip, so there is
              // nothing further to do either way — matches houses' 0x08
              // precedent exactly.
              continue;
            }
            if (subsId >= NEW_INDUSTRYOFFSET) continue; // rejected: not an original (act0_industries.cpp:366-370)
            const base = getSubstitute(subsId);
            if (base === null) continue; // caller has no such original — treat as rejected
            registry.allocate(id, subsId, base); // no-op if `id` was already allocated
            continue;
          }
          const existing = registry.get(id);
          if (!existing) {
            if (!ignoreIndustryProperty(r, prop)) { registry.grfDisabled = true; return registry; } // CIR_UNKNOWN → DisableGrf
            continue;
          }
          if (!readIndustryProp(r, prop, existing, landscapeIndex)) { registry.grfDisabled = true; return registry; } // CIR_UNKNOWN → DisableGrf
        }
      }
    } catch {
      // A malformed record contributes what it managed, rather than
      // throwing — the same tolerance N2/N3/N4 walks take.
      return registry;
    }
  }
  return registry;
}

/* -------------------------------------------------------- the variable scope */

const UNAVAILABLE: VarRead = { value: 0xffffffff, available: false };
const ok = (v: number): VarRead => ({ value: v >>> 0, available: true });

/**
 * `GetNearbyTile`'s offset decode (newgrf_commons.cpp:411-425), UNSIGNED
 * form: raw nibbles 0-15, no rebase. Used only by industries' own vars
 * 0x60-0x63 (spec 83 §8) — every other offset variable in every phase,
 * including industries' own 0x65/0x66 and industry tiles' 0x60-0x62, uses
 * the signed form (`decodeOffsetSigned`).
 */
export function decodeOffsetUnsigned(parameter: number): readonly [number, number] {
  const x = parameter & 0x0f;
  const y = (parameter >> 4) & 0x0f;
  return [x, y];
}

/**
 * `GetNearbyTile`'s offset decode, signed nibbles — the form used by
 * industries' 0x65/0x66 (spec 83 §8), matching every prior phase's default.
 */
export function decodeOffsetSigned(parameter: number): readonly [number, number] {
  let x = parameter & 0x0f;
  let y = (parameter >> 4) & 0x0f;
  if (x >= 8) x -= 16;
  if (y >= 8) y -= 16;
  return [x, y];
}

/** Var 0x67/0x68's `GetCountAndDistanceOfClosestInstance` result shape. */
export interface CountAndDistance {
  count: number;
  distance: number;
}

/**
 * `IndustriesScopeResolver::GetVariable` (newgrf_industries.cpp:165-428).
 * Checks a `CBID_INDUSTRY_LOCATION`-only branch first (`isLocationCallback`),
 * covering exactly the 8-variable double-booked block `0x86-0x8B`, `0x8D`,
 * `0x8F` (spec 83 §8) — NOT the wider `0x80-0x8F` range a first read
 * suggests, and not `0x7A`/`0x80`/`0x81`/`0x82` (same value either way).
 */
export interface IndustryQuery {
  /** Gate for the 8-variable double-booked block (spec 83 §8). */
  isLocationCallback: boolean;

  /* -------- location-callback-only meanings (0x86-0x8B, 0x8D, 0x8F) -------- */
  candidateLayoutNumber: number; // 0x86 (location)
  candidateTerrainType: number; // 0x87 (location)
  candidateTownZone: number; // 0x88 (location)
  candidateTownDistanceManhattan: number; // 0x89 (location)
  candidateTileHeight: number; // 0x8A (location)
  candidateWaterDistance: number; // 0x8B (location)
  candidateTownDistanceSquared: number; // 0x8D (location)
  candidateRandomBits: number; // 0x8F (location)

  /* -------------------------------- general fields -------------------------------- */
  /** 0x40/0x41/0x42 gating (spec 83 §8's units/scaling trap). */
  hasProductionCallback: boolean;
  prodMultiHandling: boolean;
  prodLevel: number;
  getAcceptedWaiting(slot: 0 | 1 | 2): number;
  /** 0x43/0x61/0x62/0x63/0x64/0x65/0x66's tile-validity gate. */
  hasTile: boolean;
  /** 0x43. */
  waterDistance: number;
  /** 0x44/0x86 (general). */
  selectedLayout: number;
  /** 0x45. */
  founderId: number;
  founderIsAi: boolean;
  founderColours: number;
  /** 0x46. */
  constructionDateDays: number;
  /** 0x47. */
  ctlFlags: number;
  /** 0x60 — industry id at a nearby (unsigned-decoded) offset. */
  industryIdAtOffset(dx: number, dy: number): number;
  /** 0x61 — random bits at a nearby (unsigned-decoded) offset, if it
   * belongs to this industry, else 0. */
  randomBitsAtOffset(dx: number, dy: number): number;
  /** 0x62 — packed land info of a nearby (unsigned-decoded) offset. */
  nearbyTileInfo(dx: number, dy: number): number;
  /** 0x63 — animation frame at a nearby (unsigned-decoded) offset if it
   * belongs to this industry, else 0xFFFFFFFF. */
  nearbyAnimationFrame(dx: number, dy: number): number;
  /** 0x64 — resolve a GRF-local type against this industry's own GRF, then
   * find the closest instance of that type. */
  resolveOwnIndustryType(localId: number): number | null;
  closestIndustryOfType(type: number): number;
  /** 0x65 — town zone (high word) + Manhattan distance (low word) at a
   * nearby (signed-decoded) offset. */
  townZoneAndDistanceAtOffset(dx: number, dy: number): { zone: number; distance: number };
  /** 0x66 — squared Euclidean distance to town at a nearby (signed-decoded)
   * offset. */
  townDistanceSquaredAtOffset(dx: number, dy: number): number;
  /** 0x67/0x68 — `GetCountAndDistanceOfClosestInstance`. Register 0x100 (a
   * prior `sto`) selects the type search: `0` = `parameter` is already a
   * global type index; `0xFFFFFFFF` = resolve `parameter` as a local id
   * against this industry's OWN grfid (`ownGrfId`); anything else = resolve
   * `parameter` as a local id against that explicit grfid (`resolveIndustryType`). */
  reg100: number;
  ownGrfId: number;
  resolveIndustryType(localId: number, grfId: number): number | null;
  /** Var 0x68 only: register 0x101 — low byte = layout filter, bit 8 = town
   * filter. Ignored for var 0x67 (both always 0/false there). */
  reg101: number;
  /** The actual count+distance computation once `typeIdx` is a resolved
   * global type index (`GetCountAndDistanceOfClosestInstance`'s tail,
   * newgrf_industries.cpp:143-162). Delegate is responsible for
   * reproducing upstream's two formulas: the unfiltered path (`layoutFilter
   * === 0 && !townFilter`) counts ALL registered industries of that type
   * (`Industry::GetIndustryTypeCount`, clamped uint8, includes the current
   * industry itself if same type) and finds the closest OTHER instance;
   * the filtered path counts only matching-filter instances (excluding the
   * current industry) and tracks the closest among those. */
  countAndDistance(typeIdx: number, layoutFilter: number, townFilter: boolean): CountAndDistance;
  /** 0x69-0x71: per-translated-cargo-type produced-cargo detail. */
  getCargoTranslation(param: number): number | null;
  getProduced(cargo: number): { waiting: number; thisMonthProd: number; thisMonthTransported: number; lastMonthProd: number; lastMonthTransported: number; rate: number; lastMonthPct: number } | null;
  /** 0x6E/0x6F: per-translated-cargo-type accepted-cargo detail. */
  getAccepted(cargo: number): { lastAcceptedDays: number; waiting: number } | null;
  /** 0x7C: persistent storage (deferred, returns 0). */
  psaValue(parameter: number): number;
  /** 0x80/0x81/0x82. */
  tile: number;
  townIndex: number;
  /** 0x86/0x87 (general): footprint width/height. */
  locationWidth: number;
  locationHeight: number;
  /** 0x88/0x89 (general): produced cargo type, slots 0/1. */
  getProducedCargoType(slot: 0 | 1): number;
  /** 0x8A/0x8B (general): produced waiting, slot 0, split lo/hi. */
  getProducedWaiting(slot: 0 | 1): number;
  /** 0x8E/0x8F (general): produced rate, slots 0/1. */
  getProducedRate(slot: 0 | 1): number;
  /** 0x90/0x91/0x92: accepted cargo type, slots 0/1/2. */
  getAcceptedCargoType(slot: 0 | 1 | 2): number;
  /** 0x93. */
  prodLevelRaw: number;
  /** 0x94-0xA5: production/transported history, produced slots 0/1. */
  getProducedThisMonthProduction(slot: 0 | 1): number;
  getProducedThisMonthTransported(slot: 0 | 1): number;
  getProducedLastMonthProduction(slot: 0 | 1): number;
  getProducedLastMonthTransported(slot: 0 | 1): number;
  getProducedLastMonthPct(slot: 0 | 1): number;
  /** 0xA6. */
  localId: number;
  /** 0xA7/0xA8/0xA9. */
  founderIdRaw: number;
  randomColour: number;
  lastProdYearOffset: number;
  /** 0xAA/0xAB. */
  counter: number;
  /** 0xAC. */
  wasCargoDelivered: boolean;
  /** 0xB0/0xB3/0xB4. */
  constructionDateSince1920: number;
  constructionType: number;
  latestAcceptedDateSince1920: number;
}

function clampU8(v: number): number {
  return v < 0 ? 0 : v > 0xff ? 0xff : v;
}
function clampU16(v: number): number {
  return v < 0 ? 0 : v > 0xffff ? 0xffff : v;
}

export function industryVariable(q: IndustryQuery, variable: number, parameter: number): VarRead {
  if (q.isLocationCallback) {
    switch (variable) {
      case 0x86: return ok(q.candidateLayoutNumber);
      case 0x87: return ok(q.candidateTerrainType);
      case 0x88: return ok(q.candidateTownZone);
      case 0x89: return ok(q.candidateTownDistanceManhattan);
      case 0x8a: return ok(q.candidateTileHeight);
      case 0x8b: return ok(q.candidateWaterDistance);
      case 0x8d: return ok(q.candidateTownDistanceSquared);
      case 0x8f: return ok(q.candidateRandomBits);
      default:
        break; // falls through to the general table (:206) for everything else
    }
  }

  switch (variable) {
    case 0x40:
    case 0x41:
    case 0x42: {
      if (!q.hasProductionCallback) return ok(0);
      const slot = (variable - 0x40) as 0 | 1 | 2;
      const waiting = q.getAcceptedWaiting(slot);
      if (q.prodMultiHandling) {
        if (q.prodLevel === 0) return ok(0);
        return ok(clampU16(Math.floor(waiting / q.prodLevel)));
      }
      return ok(clampU16(waiting));
    }
    case 0x43:
      if (!q.hasTile) return UNAVAILABLE;
      return ok(q.waterDistance);
    case 0x44:
      return ok(q.selectedLayout);
    case 0x45:
      return ok(((q.founderId | (q.founderIsAi ? 0x10000 : 0) | (q.founderColours << 24)) >>> 0));
    case 0x46:
      return ok(q.constructionDateDays);
    case 0x47:
      return ok(q.ctlFlags);
    case 0x60: { const [dx, dy] = decodeOffsetUnsigned(parameter); return ok(q.industryIdAtOffset(dx, dy)); }
    case 0x61: {
      if (!q.hasTile) return UNAVAILABLE;
      const [dx, dy] = decodeOffsetUnsigned(parameter);
      return ok(q.randomBitsAtOffset(dx, dy));
    }
    case 0x62: {
      if (!q.hasTile) return UNAVAILABLE;
      const [dx, dy] = decodeOffsetUnsigned(parameter);
      return ok(q.nearbyTileInfo(dx, dy));
    }
    case 0x63: {
      if (!q.hasTile) return UNAVAILABLE;
      const [dx, dy] = decodeOffsetUnsigned(parameter);
      return ok(q.nearbyAnimationFrame(dx, dy));
    }
    case 0x64: {
      if (!q.hasTile) return UNAVAILABLE;
      const type = q.resolveOwnIndustryType(parameter);
      if (type === null || type >= NUM_INDUSTRYTYPES) return ok(0xffffffff);
      return ok(q.closestIndustryOfType(type));
    }
    case 0x65: {
      if (!q.hasTile) return UNAVAILABLE;
      const [dx, dy] = decodeOffsetSigned(parameter);
      const r2 = q.townZoneAndDistanceAtOffset(dx, dy);
      return ok(((r2.zone << 16) | clampU16(r2.distance)) >>> 0);
    }
    case 0x66: {
      if (!q.hasTile) return UNAVAILABLE;
      const [dx, dy] = decodeOffsetSigned(parameter);
      return ok(q.townDistanceSquaredAtOffset(dx, dy));
    }
    case 0x67:
    case 0x68: {
      // Register 0x100 drives the type resolution (spec 83 §8); register
      // 0x101 (var 0x68 only) drives the layout/town filter.
      let industryType: number;
      const grfId100 = q.reg100 >>> 0;
      if (grfId100 === 0) {
        industryType = parameter;
      } else {
        const grfId = grfId100 === 0xffffffff ? q.ownGrfId >>> 0 : grfId100;
        // `SetBit(param_set_id, 7)` upstream forces the registry-lookup
        // branch of `MapNewGRFIndustryType`, which always extracts the low
        // 7 bits (`GB(grf_type, 0, 7)`) regardless — net effect is a plain
        // 7-bit local-id mask here (:135-136).
        const resolved = q.resolveIndustryType(parameter & 0x7f, grfId);
        if (resolved === null) return ok(0xffff);
        industryType = resolved;
      }
      if (industryType >= NUM_INDUSTRYTYPES) return ok(0xffff);
      let layoutFilter = 0;
      let townFilter = false;
      if (variable === 0x68) {
        layoutFilter = q.reg101 & 0xff;
        townFilter = (q.reg101 & 0x100) !== 0;
      }
      const r2 = q.countAndDistance(industryType, layoutFilter, townFilter);
      return ok(((r2.count << 16) | clampU16(r2.distance)) >>> 0);
    }
    case 0x69:
    case 0x6a:
    case 0x6b:
    case 0x6c:
    case 0x6d:
    case 0x70:
    case 0x71: {
      const cargo = q.getCargoTranslation(parameter);
      if (cargo === null) return ok(0);
      const p = q.getProduced(cargo);
      if (!p) return ok(0);
      switch (variable) {
        case 0x69: return ok(p.waiting);
        case 0x6a: return ok(p.thisMonthProd);
        case 0x6b: return ok(p.thisMonthTransported);
        case 0x6c: return ok(p.lastMonthProd);
        case 0x6d: return ok(p.lastMonthTransported);
        case 0x70: return ok(p.rate);
        case 0x71: return ok(p.lastMonthPct);
      }
      break;
    }
    case 0x6e:
    case 0x6f: {
      const cargo = q.getCargoTranslation(parameter);
      if (cargo === null) return ok(0);
      const a = q.getAccepted(cargo);
      if (!a) return ok(0);
      return ok(variable === 0x6e ? a.lastAcceptedDays : a.waiting);
    }
    case 0x7a:
      return UNAVAILABLE; // badges — deferred (spec 83 §11)
    case 0x7c:
      return ok(q.psaValue(parameter));
    case 0x80: return ok(q.tile);
    case 0x81: return ok((q.tile >>> 8) & 0xff);
    case 0x82: return ok(q.townIndex);
    case 0x83:
    case 0x84:
    case 0x85:
      return UNAVAILABLE; // "pointer magic", unsupported upstream too
    case 0x86: return ok(q.locationWidth);
    case 0x87: return ok(q.locationHeight);
    case 0x88: return ok(q.getProducedCargoType(0));
    case 0x89: return ok(q.getProducedCargoType(1));
    case 0x8a: return ok(clampU16(q.getProducedWaiting(0)));
    case 0x8b: return ok((clampU16(q.getProducedWaiting(0)) >>> 8) & 0xff);
    case 0x8c: return ok(clampU16(q.getProducedWaiting(1)));
    case 0x8d: return ok((clampU16(q.getProducedWaiting(1)) >>> 8) & 0xff);
    case 0x8e: return ok(q.getProducedRate(0));
    case 0x8f: return ok(q.getProducedRate(1));
    case 0x90: return ok(q.getAcceptedCargoType(0));
    case 0x91: return ok(q.getAcceptedCargoType(1));
    case 0x92: return ok(q.getAcceptedCargoType(2));
    case 0x93: return ok(q.prodLevelRaw);
    case 0x94: return ok(q.getProducedThisMonthProduction(0));
    case 0x95: return ok((q.getProducedThisMonthProduction(0) >>> 8) & 0xff);
    case 0x96: return ok(q.getProducedThisMonthProduction(1));
    case 0x97: return ok((q.getProducedThisMonthProduction(1) >>> 8) & 0xff);
    case 0x98: return ok(q.getProducedThisMonthTransported(0));
    case 0x99: return ok((q.getProducedThisMonthTransported(0) >>> 8) & 0xff);
    case 0x9a: return ok(q.getProducedThisMonthTransported(1));
    case 0x9b: return ok((q.getProducedThisMonthTransported(1) >>> 8) & 0xff);
    case 0x9c: return ok(q.getProducedLastMonthPct(0));
    case 0x9d: return ok(q.getProducedLastMonthPct(1));
    case 0x9e: return ok(q.getProducedLastMonthProduction(0));
    case 0x9f: return ok((q.getProducedLastMonthProduction(0) >>> 8) & 0xff);
    case 0xa0: return ok(q.getProducedLastMonthProduction(1));
    case 0xa1: return ok((q.getProducedLastMonthProduction(1) >>> 8) & 0xff);
    case 0xa2: return ok(q.getProducedLastMonthTransported(0));
    case 0xa3: return ok((q.getProducedLastMonthTransported(0) >>> 8) & 0xff);
    case 0xa4: return ok(q.getProducedLastMonthTransported(1));
    case 0xa5: return ok((q.getProducedLastMonthTransported(1) >>> 8) & 0xff);
    case 0xa6: return ok(q.localId);
    case 0xa7: return ok(q.founderIdRaw);
    case 0xa8: return ok(q.randomColour);
    case 0xa9: return ok(clampU8(q.lastProdYearOffset));
    case 0xaa: return ok(q.counter);
    case 0xab: return ok((q.counter >>> 8) & 0xff);
    case 0xac: return ok(q.wasCargoDelivered ? 1 : 0);
    case 0xb0: return ok(clampU16(q.constructionDateSince1920));
    case 0xb3: return ok(q.constructionType);
    case 0xb4: return ok(clampU16(q.latestAcceptedDateSince1920));
    default:
      return UNAVAILABLE;
  }
  return UNAVAILABLE;
}
