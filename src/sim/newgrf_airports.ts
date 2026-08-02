/**
 * NewGRF airports — N6, spec 85 (feature 0x0D). Pure, deterministic.
 *
 * Parses feature 0x0D's Action 0 property stream into a GRF-local spec
 * registry, and answers feature 0x0D's variable scope. Does not merge specs
 * into `src/sim/data/airports.ts`'s `AIRPORT_SPECS`, and does not derive an
 * FTA graph from the parsed layout — `src/sim/airport_fta_move.ts` remains
 * the only source of aircraft-movement state machines, matching upstream's
 * own behaviour exactly (spec 85 §5.1: `AirportSpec::fsm` is only ever
 * copied from the substitute on allocation, never written by prop 0x0A).
 *
 * Upstream: ref/openttd @ 15.3
 *   src/newgrf/newgrf_act0_airports.cpp:28-174  (AirportChangeInfo: props 08-12)
 *   src/newgrf/newgrf_act0.cpp:95-138           (HandleChangeInfoResult — CIR_* -> DisableGrf)
 *   src/airport.h                                (id-space constants)
 *   src/newgrf_airport.h:1-213                   (AirportSpec, AirportTileTable)
 *   src/newgrf_airport.cpp:161-183               (AirportScopeResolver::GetVariable)
 *   src/table/airport_defaults.h:379-390         (_origin_airport_specs[] — 10 originals)
 *   src/direction_type.h                         (Direction — rotation values)
 *   src/map_type.h:31-34                         (TileIndexDiffC — int16_t x/y)
 */

import type { VarRead } from './newgrf_var2';
import { Reader } from './newgrf';

/** `GrfSpecFeature::GSF_AIRPORTS` (newgrf.h) — feature 0x0D. */
export const GSF_AIRPORTS = 0x0d;

/** `NEW_AIRPORT_OFFSET` (airport.h) — original airports occupy 0..9 (10
 * entries, `_origin_airport_specs[]`); GRF-defined airports start here, and
 * prop 0x08's `subs_id` must stay below this (spec 85 §1.1). */
export const NEW_AIRPORT_OFFSET = 10;

/** `NUM_AIRPORTS_PER_GRF` (airport.h) — id-range bound for scanning. */
export const NUM_AIRPORTS_PER_GRF = 128;

/** `NUM_AIRPORTS` (airport.h) — total airport id space. */
export const NUM_AIRPORTS = 128;

/** `AT_INVALID` (airport.h) — not consumed by Action 0 parsing itself;
 * kept for completeness (spec 85 §3). */
export const AT_INVALID = 254;

/** `DIR_E`/`DIR_W` (direction_type.h) — the two rotations whose footprint
 * accumulation swaps x/y (spec 85 §5). */
const DIR_E = 2;
const DIR_W = 6;

/**
 * A GRF layout tile (`AirportTileTable`, newgrf_airport.h). `gfx === 0xfe`
 * carries a `newTileLocalId` (a reference into this GRF's own new-tile id
 * space, resolution deferred — spec 85 §5). `gfx === 0xff` is the
 * watertile/special-check sentinel: `x`/`y` are re-read as signed int8
 * (map_type.h's `TileIndexDiffC` is `int16_t`, so this reinterpretation is
 * meaningful, not a no-op).
 */
export interface AirportLayoutTile {
  x: number;
  y: number;
  gfx: number;
  newTileLocalId?: number;
}

export interface AirportLayout {
  /** `2 * rotation_raw` — always `DIR_N=0|DIR_E=2|DIR_S=4|DIR_W=6` for a
   * well-formed GRF byte, but not masked/range-checked (spec 85 §5). */
  rotation: number;
  tiles: AirportLayoutTile[];
}

/** A GRF-local airport spec (`AirportSpec`). Keyed by the id the GRF itself
 * assigns (0..127, including 0-9 when a GRF redefines an original), not
 * merged into `AIRPORT_SPECS` (spec 85 §0). */
export interface GrfAirportSpec {
  /** Prop 0x08 — the original airport this spec was copied from, or -1 for
   * the shared 0xFF-disabled dummy (spec 85 §1.1). */
  substituteId: number;
  enabled: boolean;
  layouts: AirportLayout[];
  sizeX: number;
  sizeY: number;
  /** Prop 0x0C — two full words under one property number (spec 85 §4.1). */
  minYear: number;
  maxYear: number;
  /** Prop 0x0D — raw original-airport-type enum value, not cross-checked. */
  ttdAirportType: number;
  /** Prop 0x0E — clamped [1, MAX_CATCHMENT] (10). */
  catchment: number;
  /** Prop 0x0F — unclamped. */
  noiseLevel: number;
  /** Prop 0x10 — raw GRF StringID. */
  name: number;
  /** Prop 0x11 — unclamped. */
  maintenanceCost: number;
}

function emptyAirportSpec(substituteId: number): GrfAirportSpec {
  return {
    substituteId,
    enabled: true,
    layouts: [],
    sizeX: 0,
    sizeY: 0,
    minYear: 0,
    maxYear: 0,
    ttdAirportType: 0,
    catchment: 1,
    noiseLevel: 0,
    name: 0,
    maintenanceCost: 0,
  };
}

/**
 * What the allocator copies from an existing original airport
 * (`AirportSpec(*AirportSpec::GetWithoutOverride(subs_id))`,
 * act0_airports.cpp:~58). Decoupled from any S6 default table — the caller
 * bridges whatever original-airport data it has into this shape (mirrors
 * `IndustrySubstituteBase`, spec 83 §1).
 */
export interface AirportSubstituteBase {
  layouts: AirportLayout[];
  sizeX: number;
  sizeY: number;
  minYear: number;
  maxYear: number;
  ttdAirportType: number;
  catchment: number;
  noiseLevel: number;
  name: number;
  maintenanceCost: number;
}

/**
 * The spec registry (`AirportSpec::Get(id)` post-allocation). Small class
 * rather than a bare `Map`, matching `IndustrySpecRegistry`/`HouseSpecRegistry`.
 */
export class AirportSpecRegistry {
  readonly specs = new Map<number, GrfAirportSpec>();
  /**
   * Z1: the GRF was disabled by an unknown property (`CIR_UNKNOWN` →
   * `HandleChangeInfoResult` → `DisableGrf`, newgrf_act0.cpp:112-139;
   * newgrf.cpp:135-157). Upstream marks the whole GRF `GCS_DISABLED`, so
   * nothing it defined is used — the specs below are what the scan managed
   * before it stopped, and a caller must not apply them when this is set.
   * Distinct from the per-airport `dummy` below, which is one *disabled
   * airport* inside a perfectly valid GRF.
   */
  grfDisabled = false;
  /** Shared disabled dummy every `subsId === 0xff` id 0x08 aliases
   * (`AirportSpec::dummy`, spec 85 §1.1) — a single object, not one per id. */
  private dummy: GrfAirportSpec | null = null;

  get(id: number): GrfAirportSpec | null {
    return this.specs.get(id) ?? null;
  }

  /**
   * The *only* place a spec is created (spec 85 §1.1). Faithful to
   * `*this->specs[airport] == nullptr`: called every time prop 0x08 targets
   * `id`, but only the first call does anything for a real substitute id —
   * later calls for the same id are no-ops. `subsId === 0xff` routes `id`
   * to a single shared disabled dummy instead of allocating a per-id spec.
   */
  allocate(id: number, subsId: number, base: AirportSubstituteBase | null): GrfAirportSpec {
    if (subsId === 0xff) {
      if (!this.dummy) {
        this.dummy = emptyAirportSpec(-1);
        this.dummy.enabled = false;
      }
      this.specs.set(id, this.dummy);
      return this.dummy;
    }
    let s = this.specs.get(id);
    if (s) return s;
    s = emptyAirportSpec(subsId);
    if (base) {
      s.layouts = base.layouts.map((l) => ({ rotation: l.rotation, tiles: l.tiles.map((t) => ({ ...t })) }));
      s.sizeX = base.sizeX;
      s.sizeY = base.sizeY;
      s.minYear = base.minYear;
      s.maxYear = base.maxYear;
      s.ttdAirportType = base.ttdAirportType;
      s.catchment = base.catchment;
      s.noiseLevel = base.noiseLevel;
      s.name = base.name;
      s.maintenanceCost = base.maintenanceCost;
    }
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

/** `MAX_CATCHMENT` (station_type.h) — prop 0x0E's clamp ceiling. */
const MAX_CATCHMENT = 10;

/**
 * Prop 0x0A's layout list (`AirportChangeInfo` case 0x0A,
 * act0_airports.cpp:78-135). Reads the count byte and the "total size of
 * definition" dword (discarded, matching upstream's own comment), then each
 * layout: a rotation byte, then tiles until one of the two terminator forms
 * (spec 85 §5). Footprint (`sizeX`/`sizeY`) accumulates as a running max
 * across every tile of every layout in this property, not per layout.
 */
function readAirportLayoutsProp(r: Reader): { layouts: AirportLayout[]; sizeX: number; sizeY: number } {
  const numLayouts = r.u8();
  r.u32(); // total size of definition — unneeded (upstream's own comment)
  const layouts: AirportLayout[] = [];
  let sizeX = 0;
  let sizeY = 0;

  for (let j = 0; j < numLayouts; j++) {
    const rotation = 2 * r.u8();
    const tiles: AirportLayoutTile[] = [];
    for (;;) {
      const x = r.u8();
      const y = r.u8();
      if ((x === 0 && y === 0x80) || (x === 0x80 && y === 0)) {
        // Both wire forms terminate the layout; no gfx byte follows either.
        break;
      }
      const gfx = r.u8();
      const tile: AirportLayoutTile = { x, y, gfx };
      if (gfx === 0xfe) {
        tile.newTileLocalId = r.u16();
      } else if (gfx === 0xff) {
        tile.x = x >= 0x80 ? x - 0x100 : x;
        tile.y = y >= 0x80 ? y - 0x100 : y;
      }
      tiles.push(tile);
      if (rotation === DIR_E || rotation === DIR_W) {
        sizeX = Math.max(sizeX, tile.y + 1);
        sizeY = Math.max(sizeY, tile.x + 1);
      } else {
        sizeX = Math.max(sizeX, tile.x + 1);
        sizeY = Math.max(sizeY, tile.y + 1);
      }
    }
    layouts.push({ rotation, tiles });
  }
  return { layouts, sizeX, sizeY };
}

/**
 * One property, applied to an already-allocated spec (`AirportChangeInfo`,
 * act0_airports.cpp:49-169). Returns false for an unknown property (and for
 * prop 0x09, which has no case — spec 85 §2.1), ending the record's
 * remaining properties (spec 85 §7).
 */
function readAirportProp(r: Reader, prop: number, spec: GrfAirportSpec): boolean {
  switch (prop) {
    case 0x0a: {
      const { layouts, sizeX, sizeY } = readAirportLayoutsProp(r);
      spec.layouts = layouts;
      spec.sizeX = sizeX;
      spec.sizeY = sizeY;
      return true;
    }
    case 0x0c: // two full words under one property number (spec 85 §4.1)
      spec.minYear = r.u16();
      spec.maxYear = r.u16();
      return true;
    case 0x0d: spec.ttdAirportType = r.u8(); return true;
    case 0x0e: spec.catchment = Math.min(Math.max(r.u8(), 1), MAX_CATCHMENT); return true;
    case 0x0f: spec.noiseLevel = r.u8(); return true;
    case 0x10: spec.name = r.u16(); return true;
    case 0x11: spec.maintenanceCost = r.u16(); return true;
    case 0x12:
      // Badge list (ReadBadgeList upstream) — deferred (spec 85 §0); consume
      // the word-count-prefixed list so the reader stays aligned.
      skipBadgeList(r);
      return true;
    default:
      return false;
  }
}

/** A GRF record, as `readRecords` produces them (matches `IndustryScanRecord`). */
export interface AirportScanRecord {
  data: Uint8Array;
  isRealSprite: boolean;
}

/**
 * Scan a GRF's Action 0 feature-0x0D records into an `AirportSpecRegistry`.
 *
 * There is no `IgnoreAirportProperty` table upstream (spec 85 §2) — the
 * inline guard `as == nullptr && prop != 0x08 && prop != 0x09` returns
 * `CIR_INVALID_ID` (which disables the whole GRF, act0.cpp:112-127) for
 * *any* other property targeting an unallocated id. This port models that
 * by bailing the whole scan immediately in the same situation, rather than
 * silently skipping (there is nothing upstream itself silently skips).
 * Prop 0x09 is not special-cased here (spec 85 §2.1) — it has no handler
 * either way, so `readAirportProp` returning false already produces the
 * same observable "bail" outcome.
 */
export function scanAirportSpecs(
  records: readonly AirportScanRecord[],
  getSubstitute: (subsId: number) => AirportSubstituteBase | null,
): AirportSpecRegistry {
  const registry = new AirportSpecRegistry();

  for (const rec of records) {
    if (rec.isRealSprite || rec.data.length < 5) continue;
    if (rec.data[0] !== 0x00) continue;
    const r = new Reader(rec.data);
    r.u8(); // action
    if (r.u8() !== GSF_AIRPORTS) continue;
    const numProps = r.u8();
    const numIds = r.u8();
    const firstId = r.extByte();
    const last = firstId + numIds;

    if (last > NUM_AIRPORTS_PER_GRF) continue; // CIR_INVALID_ID — malformed range, skip the record

    try {
      for (let p = 0; p < numProps; p++) {
        const prop = r.u8();
        for (let id = firstId; id < last; id++) {
          if (prop === 0x08) {
            const subsId = r.u8();
            if (subsId === 0xff) {
              registry.allocate(id, subsId, null);
              continue;
            }
            if (subsId >= NEW_AIRPORT_OFFSET) continue; // silent ignore, no write (spec 85 §1.1)
            const base = getSubstitute(subsId);
            if (base === null) continue;
            registry.allocate(id, subsId, base); // no-op if `id` was already allocated
            continue;
          }
          const existing = registry.get(id);
          if (!existing) return registry; // no ignore table — bail (spec 85 §2, §7)
          if (!readAirportProp(r, prop, existing)) { registry.grfDisabled = true; return registry; } // CIR_UNKNOWN → DisableGrf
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
 * `AirportScopeResolver::GetVariable` (newgrf_airport.cpp:161-183). Vars
 * 0x40 and 0x7A are answered *before* the station-null check — unlike every
 * other airport variable, and unlike airport tiles' own resolver, which
 * asserts a station always exists (spec 85 §8).
 */
export interface AirportQuery {
  /** Var 0x40 — index of the layout used to build this station's airport. */
  layout: number;
  /** Whether a station backs this scope (gates everything but 0x40/0x7A). */
  hasStation: boolean;
  /** Var 0x7C — persistent storage value at `parameter`; 0 if no PSA
   * allocated yet. Only consulted when `hasStation`. */
  psaValue(parameter: number): number;
  /** Var 0xF0 — `facilities` bitmask. Only consulted when `hasStation`. */
  facilities: number;
  /** Var 0xFA — days since `DAYS_TILL_ORIGINAL_BASE_YEAR`, clamped to
   * uint16. Only consulted when `hasStation`. */
  buildDaysSinceOriginalBaseYear: number;
}

export function airportVariable(q: AirportQuery, variable: number, parameter: number): VarRead {
  switch (variable) {
    case 0x40: return ok(q.layout);
    case 0x7a: // badges — deferred (spec 85 §0)
      return UNAVAILABLE;
  }
  if (!q.hasStation) return UNAVAILABLE;
  switch (variable) {
    case 0x7c: return ok(q.psaValue(parameter));
    case 0xf0: return ok(q.facilities);
    case 0xfa: return ok(Math.min(Math.max(q.buildDaysSinceOriginalBaseYear, 0), 0xffff));
    default:
      // Delegates to Station::GetNewGRFVariable upstream (station-generic
      // vars, out of this feature's own scope) — not chased in this phase,
      // matching houses' var-0x64 town-delegate precedent (spec 82).
      return UNAVAILABLE;
  }
}
