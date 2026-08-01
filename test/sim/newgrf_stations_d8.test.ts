/**
 * D8 (spec 72) — NewGRF station tile layouts: prop 09's own byte format, the
 * custom-layout grids, layout selection, and the Action 0 walk.
 *
 * Expected values are `newgrf_act0_stations.cpp:52-180`.
 */

import { describe, expect, it } from 'vitest';
import {
  parseStationLayouts, parseCustomLayouts, scanStationSpecs,
  stationLayoutIndex, stationTileLayout, emptyStationSpec,
  STATION_LAYOUT_TERMINATOR, type StationScanRecord,
} from '../../src/sim/newgrf_stations';
import { SPRITE_MODIFIER_CUSTOM_SPRITE } from '../../src/sim/newgrf_layout';
import { Reader } from '../../src/sim/newgrf';

const reader = (...b: number[]): Reader => new Reader(new Uint8Array(b));
const u16 = (v: number): number[] => [v & 0xff, (v >> 8) & 0xff];
const u32z = (): number[] => [0, 0, 0, 0];

/** One building sprite entry: origin(3) + extent(3) + sprite/palette. */
const entry = (
  ox: number, oy: number, oz: number, sprite: number, pal = 0,
): number[] => [ox, oy, oz, 16, 16, 16, ...u16(sprite), ...u16(pal)];

const custom = (sprite: number): number => sprite; // clear bit15 pal = GRF's own

describe('D8 prop 09 — the terminated format (act0_stations.cpp:64-112)', () => {
  it('reads a ground sprite and one building sprite', () => {
    const l = parseStationLayouts(reader(
      ...u16(1012), ...u16(0),               // ground
      ...entry(0, 0, 0, 2000, 0x8000),       // building (bit15 set = base-set)
      STATION_LAYOUT_TERMINATOR,
      ...u16(1011), ...u16(0), STATION_LAYOUT_TERMINATOR, // the Y-axis twin
    ), 2);
    expect(l).toHaveLength(2);
    expect(l[0]!.ground).toEqual({ sprite: 1012, pal: 0 });
    expect(l[0]!.seq).toHaveLength(1);
    expect(l[0]!.seq[0]).toMatchObject({ originX: 0, originY: 0, originZ: 0 });
  });

  it('ends a tile at the 0x80 terminator, not at a count', () => {
    const l = parseStationLayouts(reader(
      ...u16(1012), ...u16(0),
      ...entry(1, 1, 1, 2000, 0x8000),
      ...entry(2, 2, 2, 2001, 0x8000),
      STATION_LAYOUT_TERMINATOR,
      ...u16(1011), ...u16(0), STATION_LAYOUT_TERMINATOR,
    ), 2);
    expect(l[0]!.seq).toHaveLength(2);
    expect(l[1]!.seq).toHaveLength(0);
  });

  it('reads three extent bytes for every entry — no child sprites here', () => {
    const l = parseStationLayouts(reader(
      ...u16(1012), ...u16(0),
      ...entry(1, 2, 3, 2000, 0x8000), STATION_LAYOUT_TERMINATOR,
      ...u16(1011), ...u16(0), STATION_LAYOUT_TERMINATOR,
    ), 2);
    expect(l[0]!.seq[0]).toMatchObject({ extentX: 16, extentY: 16, extentZ: 16 });
  });

  it('inverts the action-1 sense for building sprites', () => {
    // A *clear* bit 15 selects the GRF's own sprite here (:100).
    const l = parseStationLayouts(reader(
      ...u16(1012), ...u16(0),
      ...entry(0, 0, 0, custom(7), 0), STATION_LAYOUT_TERMINATOR,
      ...u16(1011), ...u16(0), STATION_LAYOUT_TERMINATOR,
    ), 2);
    const s = l[0]!.seq[0]!.image.sprite;
    expect((s & SPRITE_MODIFIER_CUSTOM_SPRITE) !== 0).toBe(true);
    expect(s & ~SPRITE_MODIFIER_CUSTOM_SPRITE).toBe(7);
  });

  it('does not invert it for the ground sprite', () => {
    const l = parseStationLayouts(reader(
      ...u16(1012), ...u16(0), STATION_LAYOUT_TERMINATOR,
      ...u16(1011), ...u16(0), STATION_LAYOUT_TERMINATOR,
    ), 2);
    expect(l[0]!.ground.sprite & SPRITE_MODIFIER_CUSTOM_SPRITE).toBe(0);
  });

  it('takes a zero dword as "use the built-in layout"', () => {
    const l = parseStationLayouts(reader(
      ...u32z(),
      ...u32z(),
    ), 2);
    expect(l[0]).toMatchObject({ builtin: true, builtinIndex: 0 });
    expect(l[1]).toMatchObject({ builtin: true, builtinIndex: 1 });
  });

  it('indexes the built-in layout by t % 8', () => {
    const l = parseStationLayouts(reader(...Array.from({ length: 10 }, () => u32z()).flat()), 10);
    expect(l[8]!.builtinIndex).toBe(0);
    expect(l[9]!.builtinIndex).toBe(1);
  });

  it('drops the last layout when the count is odd', () => {
    // Layouts alternate X and Y, so an odd one belongs to neither axis.
    const l = parseStationLayouts(reader(...u32z(), ...u32z(), ...u32z()), 3);
    expect(l).toHaveLength(2);
  });

  it('stops cleanly at the end of the data', () => {
    expect(() => parseStationLayouts(reader(...u16(1012)), 4)).not.toThrow();
  });
});

describe('D8 prop 0E — custom layout grids (act0_stations.cpp:145-166)', () => {
  it('reads a grid keyed by (platforms, length)', () => {
    const m = parseCustomLayouts(reader(
      /* length */ 2, /* number */ 3, 0, 2, 4, 6, 8, 10,
      0, 0,
    ));
    expect(m.get('3x2')).toEqual([0, 2, 4, 6, 8, 10]);
  });

  it('forces bit 0 of every byte to zero — the axis is not the layout\'s', () => {
    const m = parseCustomLayouts(reader(1, 1, 0x07, 0, 0));
    expect(m.get('1x1')).toEqual([0x06]);
  });

  it('reads several grids in one property', () => {
    const m = parseCustomLayouts(reader(
      1, 1, 2,
      2, 1, 4, 6,
      0, 0,
    ));
    expect(m.get('1x1')).toEqual([2]);
    expect(m.get('1x2')).toEqual([4, 6]);
  });

  it('stops at a zero length or number', () => {
    const m = parseCustomLayouts(reader(0, 3, 9, 9, 9));
    expect(m.size).toBe(0);
  });

  it('stops rather than over-reading a truncated grid', () => {
    const m = parseCustomLayouts(reader(4, 4, 1, 2));
    expect(m.size).toBe(0);
  });
});

describe('D8 layout selection (spec 72 §3)', () => {
  const spec = (): ReturnType<typeof emptyStationSpec> => {
    const s = emptyStationSpec();
    s.renderdata = parseStationLayouts(reader(
      ...u16(1000), ...u16(0), STATION_LAYOUT_TERMINATOR, // 0: type 0, X
      ...u16(1001), ...u16(0), STATION_LAYOUT_TERMINATOR, // 1: type 0, Y
      ...u16(1002), ...u16(0), STATION_LAYOUT_TERMINATOR, // 2: type 1, X
      ...u16(1003), ...u16(0), STATION_LAYOUT_TERMINATOR, // 3: type 1, Y
    ), 4);
    // A 1×2 station whose second tile uses layout type 1.
    s.layouts.set('1x2', [0, 2]);
    return s;
  };

  it('alternates X and Y by the axis bit', () => {
    const s = spec();
    expect(stationLayoutIndex(s, 1, 2, 0, 0, 0)).toBe(0);
    expect(stationLayoutIndex(s, 1, 2, 0, 0, 1)).toBe(1);
  });

  it('reads the tile type out of the grid', () => {
    const s = spec();
    // grid[1] is 2, so index = 2*2 + axis.
    expect(stationLayoutIndex(s, 1, 2, 0, 1, 0)).toBe(4);
  });

  it('falls back to layout 0 for a size with no grid', () => {
    const s = spec();
    expect(stationLayoutIndex(s, 5, 5, 2, 2, 0)).toBe(0);
  });

  it('returns the layout for a tile', () => {
    const s = spec();
    expect(stationTileLayout(s, 1, 2, 0, 0, 0)!.ground.sprite).toBe(1000);
    expect(stationTileLayout(s, 1, 2, 0, 0, 1)!.ground.sprite).toBe(1001);
  });

  it('returns null past the end of renderdata, so the built-in art draws', () => {
    const s = spec();
    s.layouts.set('1x2', [0, 40]);
    expect(stationTileLayout(s, 1, 2, 0, 1, 0)).toBeNull();
  });

  it('returns null for a tile the GRF marked built-in', () => {
    const s = emptyStationSpec();
    s.renderdata = parseStationLayouts(reader(...u32z(), ...u32z()), 2);
    expect(stationTileLayout(s, 1, 1, 0, 0, 0)).toBeNull();
  });

  it('returns null for no spec at all', () => {
    expect(stationTileLayout(null, 1, 1, 0, 0, 0)).toBeNull();
  });
});

describe('D8 the Action 0 walk', () => {
  const act0 = (...bytes: number[]): StationScanRecord =>
    ({ data: new Uint8Array([0x00, 0x04, ...bytes]), isRealSprite: false });

  it('reads a class id, byte order preserved', () => {
    // The file holds it big-endian, so it reads as `DFLT`.
    const specs = scanStationSpecs([act0(
      1 /* props */, 1 /* ids */, 0 /* first */,
      0x08, 0x44, 0x46, 0x4c, 0x54,
    )]);
    expect(specs.get(0)!.classId).toBe('DFLT');
  });

  it('reads sprite layouts through prop 09', () => {
    const specs = scanStationSpecs([act0(
      1, 1, 0,
      0x09, 2, ...u16(1012), ...u16(0), STATION_LAYOUT_TERMINATOR,
      ...u16(1011), ...u16(0), STATION_LAYOUT_TERMINATOR,
    )]);
    expect(specs.get(0)!.renderdata).toHaveLength(2);
  });

  it('applies one property across an id run', () => {
    const specs = scanStationSpecs([act0(
      1, 2, 5,
      // The property byte appears once; its data repeats per id.
      0x08, 0x41, 0x42, 0x43, 0x44, 0x41, 0x42, 0x43, 0x44,
    )]);
    expect(specs.get(5)!.classId).toBe('ABCD');
    expect(specs.get(6)!.classId).toBe('ABCD');
  });

  it('copies layouts between stations of the same GRF (prop 0A)', () => {
    const specs = scanStationSpecs([
      act0(1, 1, 0, 0x09, 2, ...u16(1012), ...u16(0), STATION_LAYOUT_TERMINATOR,
        ...u16(1011), ...u16(0), STATION_LAYOUT_TERMINATOR),
      act0(1, 1, 1, 0x0a, 0),
    ]);
    expect(specs.get(1)!.renderdata).toHaveLength(2);
    expect(specs.get(1)!.renderdata[0]!.ground.sprite).toBe(1012);
  });

  it('copies custom layouts too (prop 0F)', () => {
    const specs = scanStationSpecs([
      act0(1, 1, 0, 0x0e, 1, 1, 2, 0, 0),
      act0(1, 1, 1, 0x0f, 0),
    ]);
    expect(specs.get(1)!.layouts.get('1x1')).toEqual([2]);
  });

  it('ignores records for other features', () => {
    const specs = scanStationSpecs([
      { data: new Uint8Array([0x00, 0x00, 1, 1, 0, 0x08, 1, 2, 3, 4]), isRealSprite: false },
    ]);
    expect(specs.size).toBe(0);
  });

  it('ignores real sprites and empty records', () => {
    const specs = scanStationSpecs([
      { data: new Uint8Array([0]), isRealSprite: true },
      { data: new Uint8Array([]), isRealSprite: false },
    ]);
    expect(specs.size).toBe(0);
  });

  it('stops at an unknown property rather than mis-parsing the rest', () => {
    // Action 0 is a stream: without a width, an unknown property cannot be
    // skipped, so everything after it would be garbage.
    const specs = scanStationSpecs([act0(
      2, 1, 0,
      0xfe, 9,
      0x08, 0x41, 0x42, 0x43, 0x44,
    )]);
    expect(specs.get(0)!.classId).toBe('');
  });

  it('keeps what it parsed when a record runs out mid-property', () => {
    const specs = scanStationSpecs([act0(
      2, 1, 0,
      0x08, 0x41, 0x42, 0x43, 0x44,
      0x09, 4,
    )]);
    expect(specs.get(0)!.classId).toBe('ABCD');
  });
});
