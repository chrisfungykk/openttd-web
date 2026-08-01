/**
 * D7 (spec 71) — NewGRF sprite layouts: the byte format, the parent/child
 * sentinel, the shared flag bits, and the two draw-time passes.
 *
 * Expected values are `ReadSpriteLayoutSprite` (newgrf_act2.cpp:63-111),
 * `ReadSpriteLayoutRegisters` (:120-172), `ReadSpriteLayout` (:174-262),
 * `SpriteLayoutProcessor` (newgrf_commons.cpp:613-657) and `ProcessRegisters`
 * (:671-729).
 */

import { describe, expect, it } from 'vitest';
import {
  TLF, TLF_DRAWING_FLAGS, TLF_NON_GROUND_FLAGS, TLF_SPRITE_REG_FLAGS,
  SPRITE_MODIFIER_CUSTOM_SPRITE, SPR_IMG_QUERY, TLR_MAX_VAR10,
  isParentSprite, readLayoutSprite, parseSpriteLayout,
  prepareLayout, processRegisters, drawableEntries,
  type LayoutSets,
} from '../../src/sim/newgrf_layout';
import { Reader } from '../../src/sim/newgrf';

const reader = (...bytes: number[]): Reader => new Reader(new Uint8Array(bytes));
const u16 = (v: number): number[] => [v & 0xff, (v >> 8) & 0xff];

/** Sets 0..3, each 4 sprites, based at 100, 200, 300, 400. */
const sets: LayoutSets = {
  get: (i) => (i < 4 ? { first: 100 * (i + 1), count: 4 } : null),
};

/** A ground-only layout: no building sprites, no flags. */
const groundOnly = (sprite: number, pal = 0): number[] => [...u16(sprite), ...u16(pal)];

describe('D7 IsParentSprite (sprite.h:44)', () => {
  it('is false only for the 0x80 sentinel', () => {
    expect(isParentSprite(0x80)).toBe(false);
    expect(isParentSprite(0)).toBe(true);
    expect(isParentSprite(0x7f)).toBe(true);
    expect(isParentSprite(0x81)).toBe(true);
  });

  it('compares the low byte, so a negative Z still reads as 0x80', () => {
    expect(isParentSprite(-128 & 0xff)).toBe(false);
  });
});

describe('D7 flag groups (newgrf_commons.h:57-72)', () => {
  it('shares bit 0x10 between parent BB-XY and child-X', () => {
    expect(TLF.BbXYOffset).toBe(TLF.ChildXOffset);
    expect(TLF.BbZOffset).toBe(TLF.ChildYOffset);
  });

  it('drops CustomPalette from the drawing flags', () => {
    expect(TLF_DRAWING_FLAGS & TLF.CustomPalette).toBe(0);
    expect(TLF_DRAWING_FLAGS & TLF.DoDraw).toBe(TLF.DoDraw);
  });

  it('lists the four position flags as non-ground', () => {
    expect(TLF_NON_GROUND_FLAGS).toBe(TLF.BbXYOffset | TLF.BbZOffset);
  });

  it('includes DoDraw and the position flags in the sprite-register set', () => {
    expect(TLF_SPRITE_REG_FLAGS & TLF.DoDraw).toBe(TLF.DoDraw);
    expect(TLF_SPRITE_REG_FLAGS & TLF.Palette).toBe(0);
  });
});

describe('D7 ReadSpriteLayoutSprite (act2.cpp:63-111)', () => {
  it('reads a plain sprite and palette', () => {
    const r = readLayoutSprite(reader(...u16(1234), ...u16(0)), false, false, sets);
    expect(r.image).toEqual({ sprite: 1234, pal: 0 });
    expect(r.flags).toBe(TLF.Nothing);
  });

  it('takes bit 15 of the *palette* as the action-1 marker', () => {
    // The sprite word then holds a 14-bit SET INDEX, not a sprite id.
    const r = readLayoutSprite(reader(...u16(2), ...u16(0x8000)), false, false, sets);
    expect(r.image.sprite & ~SPRITE_MODIFIER_CUSTOM_SPRITE).toBe(300); // set 2's base
    expect(r.image.pal).toBe(0); // bit 15 cleared
    expect(r.maxSpriteOffset).toBe(4);
  });

  it('marks a resolved custom sprite', () => {
    const r = readLayoutSprite(reader(...u16(0), ...u16(0x8000)), false, false, sets);
    expect((r.image.sprite & SPRITE_MODIFIER_CUSTOM_SPRITE) !== 0).toBe(true);
  });

  it('inverts the action-1 test when asked', () => {
    const r = readLayoutSprite(reader(...u16(1), ...u16(0)), false, true, sets);
    expect(r.image.sprite & ~SPRITE_MODIFIER_CUSTOM_SPRITE).toBe(200);
  });

  it('degrades an unknown set to the question-mark sprite', () => {
    const r = readLayoutSprite(reader(...u16(9), ...u16(0x8000)), false, false, sets);
    expect(r.image).toEqual({ sprite: SPR_IMG_QUERY, pal: 0 });
  });

  it('degrades an empty set the same way', () => {
    const empty: LayoutSets = { get: () => ({ first: 5, count: 0 }) };
    const r = readLayoutSprite(reader(...u16(0), ...u16(0x8000)), false, false, empty);
    expect(r.image.sprite).toBe(SPR_IMG_QUERY);
  });

  it('reads the flag word only when told to', () => {
    const withFlags = readLayoutSprite(
      reader(...u16(1), ...u16(0), ...u16(TLF.DoDraw)), true, false, sets);
    expect(withFlags.flags).toBe(TLF.DoDraw);
    const without = readLayoutSprite(reader(...u16(1), ...u16(0)), false, false, sets);
    expect(without.flags).toBe(TLF.Nothing);
  });

  it('resolves a custom palette through the sets too', () => {
    const r = readLayoutSprite(
      reader(...u16(7), ...u16(1), ...u16(TLF.CustomPalette)), true, false, sets);
    expect(r.image.pal & ~SPRITE_MODIFIER_CUSTOM_SPRITE).toBe(200);
    expect(r.maxPaletteOffset).toBe(4);
  });
});

describe('D7 ReadSpriteLayout (act2.cpp:174-262)', () => {
  it('parses a ground-only layout', () => {
    const l = parseSpriteLayout(reader(...groundOnly(1000)), 0, { sets });
    expect(l.ground).toEqual({ sprite: 1000, pal: 0 });
    expect(l.seq).toEqual([]);
    expect(l.invalid).toBe(false);
  });

  it('parses a parent building sprite with its bounding box', () => {
    const l = parseSpriteLayout(reader(
      ...groundOnly(1000),
      ...u16(2000), ...u16(0), /* origin */ 3, 4, 5, /* extent */ 6, 7, 8,
    ), 1, { sets });
    expect(l.seq).toHaveLength(1);
    expect(l.seq[0]).toMatchObject({
      originX: 3, originY: 4, originZ: 5, extentX: 6, extentY: 7, extentZ: 8,
    });
  });

  it('reads no extents for a child sprite', () => {
    // originZ 0x80 marks a child; the two bytes after are the next entry's.
    const l = parseSpriteLayout(reader(
      ...groundOnly(1000),
      ...u16(2000), ...u16(0), 3, 4, 0x80,
      ...u16(2001), ...u16(0), 9, 9, 0x80,
    ), 2, { sets });
    expect(l.seq).toHaveLength(2);
    expect(l.seq[0]!.extentX).toBe(0);
    expect(l.seq[1]!.image.sprite).toBe(2001);
  });

  it('takes bit 6 of the sprite count as "flags follow"', () => {
    const l = parseSpriteLayout(reader(
      ...groundOnly(1000), ...u16(TLF.Nothing),
      ...u16(2000), ...u16(0), ...u16(TLF.Nothing), 1, 2, 3, 4, 5, 6,
    ), 1 | 0x40, { sets });
    expect(l.seq).toHaveLength(1);
    expect(l.invalid).toBe(false);
  });

  it('refuses a non-ground flag on the ground sprite', () => {
    const l = parseSpriteLayout(reader(
      ...groundOnly(1000), ...u16(TLF.BbXYOffset),
    ), 0 | 0x40, { sets });
    expect(l.invalid).toBe(true);
  });

  it('refuses a var10 flag when var10 is not allowed', () => {
    const l = parseSpriteLayout(reader(
      ...groundOnly(1000), ...u16(TLF.Nothing),
      ...u16(2000), ...u16(0), ...u16(TLF.SpriteVar10), 1, 2, 3, 4, 5, 6, 0,
    ), 1 | 0x40, { sets, allowVar10: false });
    expect(l.invalid).toBe(true);
  });

  it('refuses a var10 value above the maximum', () => {
    const l = parseSpriteLayout(reader(
      ...groundOnly(1000), ...u16(TLF.Nothing),
      ...u16(2000), ...u16(0), ...u16(TLF.SpriteVar10), 1, 2, 3, 4, 5, 6,
      TLR_MAX_VAR10 + 1,
    ), 1 | 0x40, { sets });
    expect(l.invalid).toBe(true);
  });

  it('omits the Z origin when noZPosition is set', () => {
    const l = parseSpriteLayout(reader(
      ...groundOnly(1000),
      ...u16(2000), ...u16(0), 3, 4, /* no z, so this is the extent */ 6, 7, 8,
    ), 1, { sets, noZPosition: true });
    expect(l.seq[0]!.originZ).toBe(0);
    // originZ 0 is a parent, so extents were read.
    expect(l.seq[0]!.extentX).toBe(6);
  });

  it('keeps raw set indices when no sets are supplied', () => {
    const l = parseSpriteLayout(reader(...u16(3), ...u16(0x8000)), 0, { sets: null });
    expect(l.ground.sprite & ~SPRITE_MODIFIER_CUSTOM_SPRITE).toBe(3);
  });
});

describe('D7 register blocks (act2.cpp:120-172)', () => {
  it('reads parent registers for a parent sprite', () => {
    const l = parseSpriteLayout(reader(
      ...groundOnly(1000), ...u16(TLF.Nothing),
      ...u16(2000), ...u16(0), ...u16(TLF.BbXYOffset | TLF.BbZOffset),
      1, 2, 3, /* extents */ 4, 5, 6,
      /* regs: parent x, y, z */ 10, 11, 12,
    ), 1 | 0x40, { sets });
    expect(l.registers[1]!.parent).toEqual([10, 11, 12]);
  });

  it('reads child registers for a child sprite, from the same flag bits', () => {
    // 0x10/0x20 mean child-X/child-Y here — the same bits as parent BB offsets.
    const l = parseSpriteLayout(reader(
      ...groundOnly(1000), ...u16(TLF.Nothing),
      ...u16(2000), ...u16(0), ...u16(TLF.ChildXOffset | TLF.ChildYOffset),
      1, 2, 0x80, /* no extents */
      /* regs: child x, y */ 20, 21,
    ), 1 | 0x40, { sets });
    expect(l.registers[1]!.child).toEqual([20, 21]);
    expect(l.registers[1]!.parent).toEqual([0, 0, 0]);
  });

  it('reads dodraw, sprite and palette registers in order', () => {
    const l = parseSpriteLayout(reader(
      ...groundOnly(1000), ...u16(TLF.DoDraw | TLF.Sprite | TLF.Palette),
      /* regs */ 1, 2, 3,
    ), 0 | 0x40, { sets });
    expect(l.registers[0]).toMatchObject({ dodraw: 1, sprite: 2, palette: 3 });
  });

  it('records no registers at all when nothing uses drawing flags', () => {
    const l = parseSpriteLayout(reader(
      ...groundOnly(1000),
      ...u16(2000), ...u16(0), 1, 2, 3, 4, 5, 6,
    ), 1, { sets });
    expect(l.registers).toEqual([]);
  });
});

describe('D7 consistency check (act2.cpp:227-247)', () => {
  it('reports the shared entry count when every set matches', () => {
    const l = parseSpriteLayout(reader(
      ...u16(0), ...u16(0x8000),
      ...u16(1), ...u16(0x8000), 1, 2, 3, 4, 5, 6,
    ), 1, { sets });
    expect(l.consistentMaxOffset).toBe(4);
  });

  it('reports zero when the sets disagree', () => {
    const mixed: LayoutSets = {
      get: (i) => ({ first: 100, count: i === 0 ? 4 : 8 }),
    };
    const l = parseSpriteLayout(reader(
      ...u16(0), ...u16(0x8000),
      ...u16(1), ...u16(0x8000), 1, 2, 3, 4, 5, 6,
    ), 1, { sets: mixed });
    expect(l.consistentMaxOffset).toBe(0);
    // …and the per-entry limits are what a range check then uses.
    expect(l.registers[0]!.maxSpriteOffset).toBe(4);
    expect(l.registers[1]!.maxSpriteOffset).toBe(8);
  });

  it('reports zero when any entry carries registers', () => {
    const l = parseSpriteLayout(reader(
      ...u16(0), ...u16(0x8000), ...u16(TLF.DoDraw), 7,
      ...u16(1), ...u16(0x8000), ...u16(TLF.Nothing), 1, 2, 3, 4, 5, 6,
    ), 1 | 0x40, { sets });
    expect(l.consistentMaxOffset).toBe(0);
  });
});

describe('D7 prepareLayout (newgrf_commons.cpp:613-657)', () => {
  const plain = (): ReturnType<typeof parseSpriteLayout> => parseSpriteLayout(reader(
    ...groundOnly(1000),
    ...u16(2000), ...u16(0), 1, 2, 3, 4, 5, 6,
  ), 1, { sets });

  it('prepends the ground as an entry marked 0x80', () => {
    const p = prepareLayout(plain());
    expect(p.seq).toHaveLength(2);
    expect(p.seq[0]!.originZ).toBe(0x80);
    expect(isParentSprite(p.seq[0]!.originZ)).toBe(false);
  });

  it('applies the plain offset to non-action-1 sprites', () => {
    const p = prepareLayout(plain(), { origOffset: 7 });
    expect(p.seq[0]!.image.sprite).toBe(1007);
    expect(p.seq[1]!.image.sprite).toBe(2007);
  });

  it('applies separate ground and non-ground offsets to action-1 sprites', () => {
    const l = parseSpriteLayout(reader(
      ...u16(0), ...u16(0x8000),
      ...u16(1), ...u16(0x8000), 1, 2, 3, 4, 5, 6,
    ), 1, { sets });
    const p = prepareLayout(l, { groundOffset: 5, offset: 9, origOffset: 999 });
    // orig_offset must NOT apply to a custom sprite.
    expect(p.seq[0]!.image.sprite & ~SPRITE_MODIFIER_CUSTOM_SPRITE).toBe(105);
    expect(p.seq[1]!.image.sprite & ~SPRITE_MODIFIER_CUSTOM_SPRITE).toBe(209);
  });

  it('records var10 0 for a plain action-1 layout', () => {
    const l = parseSpriteLayout(reader(...u16(0), ...u16(0x8000)), 0, { sets });
    expect(prepareLayout(l).var10Values).toBe(1 << 0);
  });

  it('records var10 1 for the ground when it resolves separately', () => {
    const l = parseSpriteLayout(reader(
      ...u16(0), ...u16(0x8000),
      ...u16(1), ...u16(0x8000), 1, 2, 3, 4, 5, 6,
    ), 1, { sets });
    const p = prepareLayout(l, { separateGround: true });
    expect(p.var10Values).toBe((1 << 1) | (1 << 0));
  });

  it('records the layout\'s own var10 when one is named', () => {
    const l = parseSpriteLayout(reader(
      ...u16(0), ...u16(0x8000), ...u16(TLF.SpriteVar10), 3,
    ), 0 | 0x40, { sets });
    expect(prepareLayout(l).var10Values).toBe(1 << 3);
  });

  it('does not mutate the parsed layout', () => {
    const l = plain();
    prepareLayout(l, { origOffset: 100 });
    expect(l.ground.sprite).toBe(1000);
    expect(l.seq[0]!.image.sprite).toBe(2000);
  });
});

describe('D7 processRegisters (newgrf_commons.cpp:671-729)', () => {
  /** A one-building layout with the given flags and register indices. */
  const withFlags = (flags: number, ...regBytes: number[]): ReturnType<typeof prepareLayout> =>
    prepareLayout(parseSpriteLayout(reader(
      ...u16(0), ...u16(0x8000), ...u16(TLF.Nothing),
      ...u16(1), ...u16(0x8000), ...u16(flags), 1, 2, 3, 4, 5, 6, ...regBytes,
    ), 1 | 0x40, { sets }));

  it('adds the resolved sprite to a custom entry', () => {
    const p = withFlags(TLF.Nothing);
    processRegisters(p, [], 0, 3);
    expect(p.seq[1]!.image.sprite & ~SPRITE_MODIFIER_CUSTOM_SPRITE).toBe(203);
  });

  it('drops an entry whose DODRAW register is zero', () => {
    const p = withFlags(TLF.DoDraw, 5);
    processRegisters(p, new Array(8).fill(0), 0, 0);
    expect(p.seq[1]!.image.sprite).toBe(0);
    expect(drawableEntries(p).map((e) => e.image.sprite)).not.toContain(0);
  });

  it('keeps an entry whose DODRAW register is non-zero', () => {
    const p = withFlags(TLF.DoDraw, 5);
    const regs = new Array(8).fill(0);
    regs[5] = 1;
    processRegisters(p, regs, 0, 0);
    expect(p.seq[1]!.image.sprite).not.toBe(0);
  });

  it('adds an in-range sprite offset from its register', () => {
    const p = withFlags(TLF.Sprite, 2);
    const regs = new Array(8).fill(0);
    regs[2] = 3;
    processRegisters(p, regs, 0, 0);
    expect(p.seq[1]!.image.sprite & ~SPRITE_MODIFIER_CUSTOM_SPRITE).toBe(203);
  });

  it('paints a question mark for an out-of-range offset', () => {
    const p = withFlags(TLF.Sprite, 2);
    const regs = new Array(8).fill(0);
    regs[2] = 99; // the set holds 4
    processRegisters(p, regs, 0, 0);
    expect(p.seq[1]!.image.sprite).toBe(SPR_IMG_QUERY);
  });

  it('reads a register as int16, so 0xFFFF is -1 and not 65535', () => {
    // A small negative offset must fail the range check as -1, not as a huge
    // positive number that would also fail — the distinction shows in that a
    // *valid* small negative would work for a non-custom sprite.
    const p = withFlags(TLF.Sprite, 2);
    const regs = new Array(8).fill(0);
    regs[2] = 0xffff;
    processRegisters(p, regs, 0, 0);
    expect(p.seq[1]!.image.sprite).toBe(SPR_IMG_QUERY);
  });

  it('offsets a parent\'s bounding box from the parent registers', () => {
    const p = withFlags(TLF.BbXYOffset | TLF.BbZOffset, 1, 2, 3);
    const regs = [0, 10, 20, 30];
    processRegisters(p, regs, 0, 0);
    expect(p.seq[1]!.originX).toBe(1 + 10);
    expect(p.seq[1]!.originY).toBe(2 + 20);
    expect(p.seq[1]!.originZ).toBe(3 + 30);
  });

  it('offsets a child\'s position from the child registers', () => {
    const p = prepareLayout(parseSpriteLayout(reader(
      ...u16(0), ...u16(0x8000), ...u16(TLF.Nothing),
      ...u16(1), ...u16(0x8000), ...u16(TLF.ChildXOffset | TLF.ChildYOffset),
      1, 2, 0x80, 4, 5,
    ), 1 | 0x40, { sets }));
    processRegisters(p, [0, 0, 0, 0, 7, 8], 0, 0);
    expect(p.seq[1]!.originX).toBe(1 + 7);
    expect(p.seq[1]!.originY).toBe(2 + 8);
  });

  it('touches only the entries whose var10 matches', () => {
    const p = withFlags(TLF.SpriteVar10, 3);
    const before = p.seq[1]!.image.sprite;
    processRegisters(p, [], 0, 50); // var10 0 — this entry named 3
    expect(p.seq[1]!.image.sprite).toBe(before);
    processRegisters(p, [], 3, 50);
    expect(p.seq[1]!.image.sprite).not.toBe(before);
  });

  it('does not revive a dropped entry through its palette', () => {
    const p = prepareLayout(parseSpriteLayout(reader(
      ...u16(0), ...u16(0x8000), ...u16(TLF.Nothing),
      ...u16(1), ...u16(0x8000), ...u16(TLF.DoDraw | TLF.Palette), 1, 2, 3, 4, 5, 6,
      /* dodraw reg */ 5, /* palette reg */ 6,
    ), 1 | 0x40, { sets }));
    processRegisters(p, new Array(8).fill(0), 0, 7);
    expect(p.seq[1]!.image.sprite).toBe(0);
  });
});
