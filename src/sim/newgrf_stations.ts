/**
 * NewGRF station tile layouts — D8, spec 72. Pure, deterministic.
 *
 * D7 (spec 71) ported the general tile-layout format and deferred *drawing* one.
 * Station layouts are the first consumer, and they use their own byte format:
 * terminated rather than length-prefixed, with no flag word and with the
 * action-1 sense inverted for building sprites.
 *
 * Upstream: ref/openttd @ 15.3
 *   src/newgrf/newgrf_act0_stations.cpp:52-62   (prop 08, class id)
 *   src/newgrf/newgrf_act0_stations.cpp:64-112  (prop 09, sprite layouts)
 *   src/newgrf/newgrf_act0_stations.cpp:115-143 (prop 0A, copy layouts)
 *   src/newgrf/newgrf_act0_stations.cpp:145-166 (prop 0E, custom layouts)
 *   src/newgrf/newgrf_act0_stations.cpp:167-180 (prop 0F, copy custom layouts)
 */

import { Reader } from './newgrf';
import {
  readLayoutSprite, parseSpriteLayout,
  type LayoutEntry, type LayoutRegisters, type PalSpriteID,
} from './newgrf_layout';

/** One station tile's layout: a ground sprite plus its building sprites. */
export interface StationTileLayout {
  ground: PalSpriteID;
  seq: LayoutEntry[];
  /** True when this tile said "use the built-in layout" (a zero dword). */
  builtin: boolean;
  /** Which built-in layout, when `builtin` (`t % 8`). */
  builtinIndex: number;
  /**
   * D11 (spec 75): register modifiers, present only for an *advanced* layout
   * (prop 0x1A). Prop 09's format has no flag word, so it never has these.
   */
  registers?: LayoutRegisters[];
}

/** `GrfSpecFeature::GSF_STATIONS` (newgrf.h) — feature 0x04. */
export const GSF_STATIONS = 0x04;

/** A station spec as far as drawing is concerned. */
export interface StationSpec {
  /** Station class id, big-endian in the file (`WAYP`, `DFLT`, …). */
  classId: string;
  /** Tile layouts, alternating X-axis and Y-axis (prop 09). */
  renderdata: StationTileLayout[];
  /** Prop 0E grids, keyed `${platforms}x${length}`. */
  layouts: Map<string, number[]>;
}

/** The terminator that ends a station tile's building-sprite list (:88). */
export const STATION_LAYOUT_TERMINATOR = 0x80;

export function emptyStationSpec(): StationSpec {
  return { classId: '', renderdata: [], layouts: new Map() };
}

const layoutKey = (platforms: number, length: number): string => `${platforms}x${length}`;

/**
 * Prop 09 (act0_stations.cpp:64-112). Its four departures from the general
 * layout format (spec 72 §1) each break the parse if missed:
 *
 * - entries end at a **terminator** (`delta_x == 0x80`), not a count, so a
 *   station layout has no child sprites and every entry reads three extents;
 * - `invert_action1` is **true** for building sprites and false for the ground;
 * - there is no flag word, so no registers;
 * - a zero dword means "use the built-in layout", indexed `t % 8`.
 */
export function parseStationLayouts(r: Reader, tiles: number): StationTileLayout[] {
  const out: StationTileLayout[] = [];
  for (let t = 0; t < tiles; t++) {
    // A zero dword: the GRF is saying "tile t is a normal platform" (:73-80).
    if (r.remaining >= 4 && peekU32(r) === 0) {
      r.u32();
      out.push({ ground: { sprite: 0, pal: 0 }, seq: [], builtin: true, builtinIndex: t % 8 });
      continue;
    }

    const ground = readLayoutSprite(r, false, false, null).image;
    const seq: LayoutEntry[] = [];
    for (;;) {
      if (r.remaining < 1) break;
      const deltaX = r.u8();
      if (deltaX === STATION_LAYOUT_TERMINATOR) break;
      if (r.remaining < 5) break;
      const originY = r.u8();
      const originZ = r.u8();
      const extentX = r.u8();
      const extentY = r.u8();
      const extentZ = r.u8();
      // invert_action1 = true: a *clear* bit 15 selects the GRF's own sprite.
      const image = readLayoutSprite(r, false, true, null).image;
      seq.push({ originX: deltaX, originY, originZ, extentX, extentY, extentZ, image });
    }
    out.push({ ground, seq, builtin: false, builtinIndex: 0 });
  }

  // Layouts alternate X and Y, so an odd count drops its last entry rather
  // than being taken as either axis (:107-111).
  if (out.length % 2 === 1) out.pop();
  return out;
}

function peekU32(r: Reader): number {
  const save = r.pos;
  const v = r.u32();
  r.pos = save;
  return v;
}

/**
 * Prop 0x1A (act0_stations.cpp:251-268) — D11, spec 75: **advanced** sprite
 * layouts, which use D7's general format rather than prop 09's own.
 *
 * ```
 * tiles = ExtendedByte
 * per tile: num_building_sprites u8, then ReadSpriteLayout(...)
 * ```
 *
 * So each tile is length-prefixed here where prop 09 is terminated, and it
 * gains the whole flag/register machinery: `TLF_DODRAW` to hide a sprite,
 * `TLF_SPRITE` to offset it from a register, child sprites, var10 chains. That
 * is what modern station sets use — prop 09 cannot express any of it.
 *
 * `allow_var10` is true and `no_z_position` false (:260), matching upstream.
 */
export function parseAdvancedStationLayouts(r: Reader, tiles: number): StationTileLayout[] {
  const out: StationTileLayout[] = [];
  for (let t = 0; t < tiles; t++) {
    if (r.remaining < 1) break;
    const numBuildingSprites = r.u8();
    const layout = parseSpriteLayout(r, numBuildingSprites, {
      sets: null, allowVar10: true, noZPosition: false,
    });
    if (layout.invalid) return []; // an unknown flag disables the GRF (spec 71 §2)
    const tile: StationTileLayout = {
      ground: layout.ground, seq: layout.seq, builtin: false, builtinIndex: 0,
    };
    if (layout.registers.length > 0) tile.registers = layout.registers;
    out.push(tile);
  }
  // The same even-count rule as prop 09 (:263-267).
  if (out.length % 2 === 1) out.pop();
  return out;
}

/**
 * Prop 0E (act0_stations.cpp:145-166) — which tile layout each position of an
 * `N × M` station uses. Confusingly named "custom layout": prop 09 defines what
 * a *tile* looks like, this defines the arrangement.
 */
export function parseCustomLayouts(r: Reader): Map<string, number[]> {
  const out = new Map<string, number[]>();
  while (r.remaining >= 2) {
    const length = r.u8();
    const number = r.u8();
    if (length === 0 || number === 0) break;
    const size = length * number;
    if (r.remaining < size) break;
    const grid: number[] = [];
    for (let i = 0; i < size; i++) {
      // Bit 0 is the axis, and upstream forces it to zero at load: the axis
      // comes from the station's orientation, not from the layout (:158-163).
      grid.push(r.u8() & ~1);
    }
    out.set(layoutKey(number, length), grid);
  }
  return out;
}

/**
 * The tile-layout index for position `(platform, tile)` of a station
 * (spec 72 §3). A size with no grid falls back to layout 0, and `× 2 + axis` is
 * prop 09's X/Y alternation.
 */
export function stationLayoutIndex(
  spec: StationSpec, platforms: number, length: number,
  platform: number, tile: number, axis: number,
): number {
  const grid = spec.layouts.get(layoutKey(platforms, length));
  const base = grid ? (grid[platform * length + tile] ?? 0) : 0;
  return base * 2 + (axis & 1);
}

/**
 * The layout for a station tile, or null to fall back to the built-in art —
 * which covers a missing spec, an index past the end, and a tile the GRF
 * explicitly marked `builtin`.
 */
export function stationTileLayout(
  spec: StationSpec | null, platforms: number, length: number,
  platform: number, tile: number, axis: number,
): StationTileLayout | null {
  if (!spec || spec.renderdata.length === 0) return null;
  const idx = stationLayoutIndex(spec, platforms, length, platform, tile, axis);
  const layout = spec.renderdata[idx];
  if (!layout || layout.builtin) return null;
  return layout;
}

/* ------------------------------------------------- the Action 0 walk */

/** A GRF record, as `readRecords` produces them. */
export interface StationScanRecord {
  data: Uint8Array;
  isRealSprite: boolean;
}

/**
 * Scan a GRF's Action 0 feature-04 records into station specs, by station id.
 *
 * Action 0 is `<00> <feature> <num-props> <num-ids> <first-id> <props…>`, and
 * each property applies to every id in the run. Prop 08 is where a station is
 * *allocated* upstream (:53-56), so a spec appears the first time any property
 * mentions its id — matching that keeps a GRF that sets 09 before 08 working.
 */
/**
 * Z1: which scan results came from a GRF that an unknown property disabled
 * (`CIR_UNKNOWN` → `HandleChangeInfoResult` → `DisableGrf`,
 * newgrf_act0.cpp:112-139; newgrf.cpp:135-157). Upstream marks the whole GRF
 * `GCS_DISABLED` and uses nothing it defined.
 *
 * Kept beside the map rather than on it because `scanStationSpecs` returns a
 * plain `Map` — the other seven features return a registry *class* with a
 * `grfDisabled` field, and changing this one's return type would churn every
 * call site to carry a flag none of them reads yet. A `WeakSet` says the same
 * thing without the churn, and disappears with the map it describes.
 */
const grfDisabledStations = new WeakSet<Map<number, StationSpec>>();

/** Whether `scanStationSpecs`' result came from a disabled GRF (Z1). */
export function stationScanDisabledGrf(specs: Map<number, StationSpec>): boolean {
  return grfDisabledStations.has(specs);
}

export function scanStationSpecs(
  records: readonly StationScanRecord[],
): Map<number, StationSpec> {
  const specs = new Map<number, StationSpec>();
  grfDisabledStations.delete(specs);
  const specFor = (id: number): StationSpec => {
    let s = specs.get(id);
    if (!s) specs.set(id, (s = emptyStationSpec()));
    return s;
  };

  for (const rec of records) {
    if (rec.isRealSprite || rec.data.length < 5) continue;
    if (rec.data[0] !== 0x00) continue;
    const r = new Reader(rec.data);
    r.u8(); // action
    if (r.u8() !== GSF_STATIONS) continue;
    const numProps = r.u8();
    const numIds = r.u8();
    const firstId = r.extByte();

    try {
      for (let p = 0; p < numProps; p++) {
        const prop = r.u8();
        for (let i = 0; i < numIds; i++) {
          const spec = specFor(firstId + i);
          // Z1: CIR_UNKNOWN → DisableGrf (newgrf_act0.cpp:112-139). D8 read
          // this as "bail the record"; upstream disables the whole GRF.
          if (!readStationProp(r, prop, spec, specs)) {
            grfDisabledStations.add(specs);
            return specs;
          }
        }
      }
    } catch {
      // A malformed record contributes what it managed, rather than throwing —
      // the same tolerance the Action 14 and vehicle-sprite walks take.
      return specs;
    }
  }
  return specs;
}

/**
 * One station property. Returns false for a property whose length we cannot
 * know, which ends the record: Action 0 is a stream, so skipping an unknown
 * property is not possible without its size.
 */
function readStationProp(
  r: Reader, prop: number, spec: StationSpec, all: Map<number, StationSpec>,
): boolean {
  switch (prop) {
    case 0x08: { // class id — big-endian in the file, hence `WAYP` / `DFLT`
      const b = [r.u8(), r.u8(), r.u8(), r.u8()];
      spec.classId = String.fromCharCode(...b);
      return true;
    }
    case 0x09: { // define sprite layout
      spec.renderdata = parseStationLayouts(r, r.extByte());
      return true;
    }
    case 0x0a: { // copy sprite layout from another station of this GRF
      const src = all.get(r.extByte());
      spec.renderdata = src ? src.renderdata.map((l) => ({ ...l, seq: [...l.seq] })) : [];
      return true;
    }
    case 0x0e: // define custom layout — consumes the rest of the record
      spec.layouts = parseCustomLayouts(r);
      return true;
    case 0x1a: // D11 (spec 75): advanced sprite layout
      spec.renderdata = parseAdvancedStationLayouts(r, r.extByte());
      return true;
    case 0x0f: { // copy custom layout
      const src = all.get(r.extByte());
      spec.layouts = src ? new Map(src.layouts) : new Map();
      return true;
    }
    // Fixed-size properties we do not model, skipped by their known width so
    // the ones after them still parse.
    case 0x0b: case 0x0c: case 0x0d: case 0x11: case 0x14: case 0x15:
      r.u8();
      return true;
    case 0x10: case 0x12: case 0x16:
      r.u16();
      return true;
    case 0x13: case 0x17:
      r.u32();
      return true;
    default:
      return false; // unknown width — the rest of this record is unreadable
  }
}
