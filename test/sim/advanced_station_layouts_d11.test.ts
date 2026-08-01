/**
 * D11 (spec 75) — advanced station sprite layouts (prop 0x1A), which use D7's
 * general format rather than prop 09's own.
 *
 * Expected values are `newgrf_act0_stations.cpp:251-268` plus D7's
 * `ReadSpriteLayout` (newgrf_act2.cpp:174-262).
 */

import { describe, expect, it } from 'vitest';
import {
  parseAdvancedStationLayouts, scanStationSpecs, stationTileLayout,
  STATION_LAYOUT_TERMINATOR, type StationScanRecord,
} from '../../src/sim/newgrf_stations';
import { TLF, SPRITE_MODIFIER_CUSTOM_SPRITE, isParentSprite } from '../../src/sim/newgrf_layout';
import { Reader } from '../../src/sim/newgrf';

const reader = (...b: number[]): Reader => new Reader(new Uint8Array(b));
const u16 = (v: number): number[] => [v & 0xff, (v >> 8) & 0xff];

/** An advanced tile: `[u8 numBuildingSprites]` then a D7 layout. */
const advTile = (numSprites: number, ...body: number[]): number[] => [numSprites, ...body];
/** A D7 sprite reference with no flag word. */
const spriteRef = (sprite: number, pal = 0): number[] => [...u16(sprite), ...u16(pal)];

describe('D11 parseAdvancedStationLayouts (act0_stations.cpp:251-268)', () => {
  it('reads a length-prefixed tile rather than a terminated one', () => {
    const l = parseAdvancedStationLayouts(reader(
      ...advTile(1, ...spriteRef(1012), ...spriteRef(2000), 1, 2, 3, 4, 5, 6),
      ...advTile(0, ...spriteRef(1011)),
    ), 2);
    expect(l).toHaveLength(2);
    expect(l[0]!.ground.sprite).toBe(1012);
    expect(l[0]!.seq).toHaveLength(1);
    expect(l[1]!.seq).toHaveLength(0);
  });

  it('reads a parent sprite with its bounding box', () => {
    const l = parseAdvancedStationLayouts(reader(
      ...advTile(1, ...spriteRef(1012), ...spriteRef(2000), 3, 4, 5, 6, 7, 8),
      ...advTile(0, ...spriteRef(1011)),
    ), 2);
    expect(l[0]!.seq[0]).toMatchObject({
      originX: 3, originY: 4, originZ: 5, extentX: 6, extentY: 7, extentZ: 8,
    });
  });

  it('supports child sprites, which prop 09 cannot express at all', () => {
    // originZ 0x80 marks a child; it reads no extents.
    const l = parseAdvancedStationLayouts(reader(
      ...advTile(2,
        ...spriteRef(1012),
        ...spriteRef(2000), 1, 2, 3, 4, 5, 6,
        ...spriteRef(2001), 7, 8, 0x80),
      ...advTile(0, ...spriteRef(1011)),
    ), 2);
    expect(l[0]!.seq).toHaveLength(2);
    expect(isParentSprite(l[0]!.seq[0]!.originZ)).toBe(true);
    expect(isParentSprite(l[0]!.seq[1]!.originZ)).toBe(false);
    expect(l[0]!.seq[1]!.extentX).toBe(0);
  });

  it('carries registers when a layout uses drawing flags', () => {
    // Bit 6 of the sprite count says a flag word follows each sprite.
    const l = parseAdvancedStationLayouts(reader(
      ...advTile(1 | 0x40,
        ...spriteRef(1012), ...u16(TLF.Nothing),
        ...spriteRef(2000), ...u16(TLF.DoDraw), 1, 2, 3, 4, 5, 6, /* dodraw reg */ 9),
      ...advTile(0 | 0x40, ...spriteRef(1011), ...u16(TLF.Nothing)),
    ), 2);
    expect(l[0]!.registers).toBeDefined();
    expect(l[0]!.registers![1]!.dodraw).toBe(9);
  });

  it('has no registers when nothing uses drawing flags', () => {
    const l = parseAdvancedStationLayouts(reader(
      ...advTile(0, ...spriteRef(1012)),
      ...advTile(0, ...spriteRef(1011)),
    ), 2);
    expect(l[0]!.registers).toBeUndefined();
  });

  it('keeps a custom sprite as a set index — the sets are not known yet', () => {
    // `use_cur_spritesets` is false at :260, so bit 15 of the palette marks it
    // custom and the sprite word keeps its 14-bit index.
    const l = parseAdvancedStationLayouts(reader(
      ...advTile(0, ...spriteRef(3, 0x8000)),
      ...advTile(0, ...spriteRef(4, 0x8000)),
    ), 2);
    const s = l[0]!.ground.sprite;
    expect((s & SPRITE_MODIFIER_CUSTOM_SPRITE) !== 0).toBe(true);
    expect(s & ~SPRITE_MODIFIER_CUSTOM_SPRITE).toBe(3);
  });

  it('drops the last layout when the count is odd', () => {
    const l = parseAdvancedStationLayouts(reader(
      ...advTile(0, ...spriteRef(1)),
      ...advTile(0, ...spriteRef(2)),
      ...advTile(0, ...spriteRef(3)),
    ), 3);
    expect(l).toHaveLength(2);
  });

  it('yields nothing when a layout uses an unknown flag', () => {
    // An unknown flag disables the GRF (spec 71 §2), so the property yields
    // nothing rather than a half-read layout.
    const l = parseAdvancedStationLayouts(reader(
      ...advTile(0 | 0x40, ...spriteRef(1012), ...u16(TLF.BbXYOffset)),
      ...advTile(0, ...spriteRef(1011)),
    ), 2);
    expect(l).toEqual([]);
  });

  it('stops cleanly at the end of the data', () => {
    expect(() => parseAdvancedStationLayouts(reader(1), 4)).not.toThrow();
  });
});

describe('D11 the Action 0 walk reads prop 0x1A', () => {
  const act0 = (...bytes: number[]): StationScanRecord =>
    ({ data: new Uint8Array([0x00, 0x04, ...bytes]), isRealSprite: false });

  it('reads advanced layouts into renderdata', () => {
    const specs = scanStationSpecs([act0(
      1, 1, 0,
      0x1a, 2,
      ...advTile(1, ...spriteRef(1012), ...spriteRef(2000), 1, 2, 3, 4, 5, 6),
      ...advTile(0, ...spriteRef(1011)),
    )]);
    const s = specs.get(0)!;
    expect(s.renderdata).toHaveLength(2);
    expect(s.renderdata[0]!.seq).toHaveLength(1);
  });

  it('lets prop 0x1A replace prop 09 — both clear renderdata first', () => {
    const specs = scanStationSpecs([
      act0(1, 1, 0, 0x09, 2,
        ...spriteRef(1000), STATION_LAYOUT_TERMINATOR,
        ...spriteRef(1001), STATION_LAYOUT_TERMINATOR),
      act0(1, 1, 0, 0x1a, 2, ...advTile(0, ...spriteRef(2000)), ...advTile(0, ...spriteRef(2001))),
    ]);
    expect(specs.get(0)!.renderdata[0]!.ground.sprite).toBe(2000);
  });

  it('lets prop 09 replace prop 0x1A the other way round', () => {
    const specs = scanStationSpecs([
      act0(1, 1, 0, 0x1a, 2, ...advTile(0, ...spriteRef(2000)), ...advTile(0, ...spriteRef(2001))),
      act0(1, 1, 0, 0x09, 2,
        ...spriteRef(1000), STATION_LAYOUT_TERMINATOR,
        ...spriteRef(1001), STATION_LAYOUT_TERMINATOR),
    ]);
    expect(specs.get(0)!.renderdata[0]!.ground.sprite).toBe(1000);
  });

  it('selects an advanced layout by the same rule as prop 09', () => {
    const specs = scanStationSpecs([act0(
      1, 1, 0, 0x1a, 4,
      ...advTile(0, ...spriteRef(1000)), ...advTile(0, ...spriteRef(1001)),
      ...advTile(0, ...spriteRef(1002)), ...advTile(0, ...spriteRef(1003)),
    )]);
    const s = specs.get(0)!;
    expect(stationTileLayout(s, 1, 1, 0, 0, 0)!.ground.sprite).toBe(1000);
    expect(stationTileLayout(s, 1, 1, 0, 0, 1)!.ground.sprite).toBe(1001);
  });
});
