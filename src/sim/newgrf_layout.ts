/**
 * NewGRF sprite layouts — D7, spec 71. Pure, deterministic, integer-only.
 *
 * D1's last deferral: features other than the four vehicle ones carry tile
 * *layouts* rather than plain sprite sets. A vehicle is one sprite picked by
 * direction; a station tile is a ground sprite plus a stack of building sprites,
 * each with its own position and 3D bounding box, some of them children of the
 * one before. That structure is what this module parses and processes.
 *
 * Upstream: ref/openttd @ 15.3
 *   src/newgrf_commons.h:33-66            (TileLayoutFlags)
 *   src/newgrf_commons.h:80-100           (TileLayoutRegisters)
 *   src/sprite.h:33-60                    (DrawTileSeqStruct / IsParentSprite)
 *   src/newgrf/newgrf_act2.cpp:63-111     (ReadSpriteLayoutSprite)
 *   src/newgrf/newgrf_act2.cpp:120-172    (ReadSpriteLayoutRegisters)
 *   src/newgrf/newgrf_act2.cpp:174-262    (ReadSpriteLayout)
 *   src/newgrf_commons.cpp:603-657        (SpriteLayoutProcessor)
 *   src/newgrf_commons.cpp:665-729        (ProcessRegisters)
 */

import { Reader } from './newgrf';
import type { SpriteRange } from './newgrf_vehicle_sprites';

/** `TileLayoutFlags` (newgrf_commons.h:33-66). */
export enum TLF {
  Nothing = 0x00,
  DoDraw = 0x01,
  Sprite = 0x02,
  Palette = 0x04,
  CustomPalette = 0x08,
  /** Parent: bounding-box X/Y offset. **Same bit** as ChildXOffset. */
  BbXYOffset = 0x10,
  /** Parent: bounding-box Z offset. **Same bit** as ChildYOffset. */
  BbZOffset = 0x20,
  ChildXOffset = 0x10,
  ChildYOffset = 0x20,
  SpriteVar10 = 0x40,
  PaletteVar10 = 0x80,
  KnownFlags = 0xff,
}

/** Flags still needed after loading (`TLF_DRAWING_FLAGS`, :60). */
export const TLF_DRAWING_FLAGS = TLF.KnownFlags & ~TLF.CustomPalette;
/** Flags a *ground* sprite may not use — it has no bounding box (:63). */
export const TLF_NON_GROUND_FLAGS =
  TLF.BbXYOffset | TLF.BbZOffset | TLF.ChildXOffset | TLF.ChildYOffset;
/** Flags that use several action-1-2-3 chains (:66). */
export const TLF_VAR10_FLAGS = TLF.SpriteVar10 | TLF.PaletteVar10;
/** Flags needing the sprite chain resolved even for a non-action-1 sprite (:69). */
export const TLF_SPRITE_REG_FLAGS =
  TLF.DoDraw | TLF.Sprite | TLF.BbXYOffset | TLF.BbZOffset | TLF.ChildXOffset | TLF.ChildYOffset;
/** Same, for the palette (:72). */
export const TLF_PALETTE_REG_FLAGS = TLF.Palette;

/** `TLR_MAX_VAR10` — the highest var10 a layout may name. */
export const TLR_MAX_VAR10 = 7;

/** Upstream's "this is one of the GRF's own sprites" marker bit. */
export const SPRITE_MODIFIER_CUSTOM_SPRITE = 1 << 31;
/** `SPR_IMG_QUERY` — the question-mark sprite an unresolvable reference gets. */
export const SPR_IMG_QUERY = 792;

/** One sprite reference: an id (possibly custom-marked) plus a palette. */
export interface PalSpriteID {
  sprite: number;
  pal: number;
}

/** `TileLayoutRegisters` (newgrf_commons.h:80-100). */
export interface LayoutRegisters {
  flags: number;
  dodraw: number;
  sprite: number;
  palette: number;
  maxSpriteOffset: number;
  maxPaletteOffset: number;
  /** Parent bounding-box registers (x, y, z) — parents only. */
  parent: [number, number, number];
  /** Child position registers (x, y) — children only. */
  child: [number, number];
  spriteVar10: number;
  paletteVar10: number;
}

/** `DrawTileSeqStruct` (sprite.h:33-60). */
export interface LayoutEntry {
  originX: number;
  originY: number;
  originZ: number;
  extentX: number;
  extentY: number;
  extentZ: number;
  image: PalSpriteID;
}

export interface SpriteLayout {
  ground: PalSpriteID;
  seq: LayoutEntry[];
  /** One per entry, ground first — empty when no entry used drawing flags. */
  registers: LayoutRegisters[];
  /**
   * The shared entry count when every referenced set has the same one, else 0
   * — in which case the per-entry `maxSpriteOffset` is what range-checks apply
   * against (act2.cpp:227-247).
   */
  consistentMaxOffset: number;
  /** True when the GRF should be disabled: an unknown flag, or a bad var10. */
  invalid: boolean;
}

const emptyRegisters = (): LayoutRegisters => ({
  flags: 0, dodraw: 0, sprite: 0, palette: 0,
  maxSpriteOffset: 0, maxPaletteOffset: 0,
  parent: [0, 0, 0], child: [0, 0], spriteVar10: 0, paletteVar10: 0,
});

/**
 * `IsParentSprite` (sprite.h:44): `(uint8)origin.z != 0x80`. That one sentinel
 * is the whole parent/child distinction — a parent carries a bounding box and
 * reads three extent bytes; a child is placed relative to the previous parent
 * and reads none.
 */
export function isParentSprite(originZ: number): boolean {
  return (originZ & 0xff) !== 0x80;
}

/** How a layout resolves an Action 1 set index to its sprite range. */
export interface LayoutSets {
  /** The set's base sprite index, or null when the set is unknown/empty. */
  get(index: number): SpriteRange | null;
}

/**
 * `ReadSpriteLayoutSprite` (act2.cpp:63-111).
 *
 * **Bit 15 of the *palette* selects an Action 1 sprite**, and the *sprite* word
 * then holds a 14-bit **set index** rather than a sprite id. Reading it as an id
 * is the failure mode that draws arbitrary base-set art.
 */
export function readLayoutSprite(
  r: Reader, readFlags: boolean, invertAction1: boolean, sets: LayoutSets | null,
): { image: PalSpriteID; flags: number; maxSpriteOffset: number; maxPaletteOffset: number } {
  const image: PalSpriteID = { sprite: r.u16(), pal: r.u16() };
  const flags = readFlags ? r.u16() : TLF.Nothing;
  let maxSpriteOffset = 0;
  let maxPaletteOffset = 0;

  const customSprite = ((image.pal & 0x8000) !== 0) !== invertAction1;
  image.pal &= ~0x8000;

  if (customSprite) {
    const index = image.sprite & 0x3fff;
    const range = sets ? sets.get(index) : null;
    if (sets && (!range || range.count === 0)) {
      // An unknown or empty set degrades to the question-mark sprite rather
      // than failing the GRF; only an unknown *flag* disables it (:57).
      image.sprite = SPR_IMG_QUERY;
      image.pal = 0;
    } else {
      image.sprite = ((range ? range.first : index) | SPRITE_MODIFIER_CUSTOM_SPRITE) >>> 0;
      maxSpriteOffset = range ? range.count : 0xffff;
    }
  }

  if ((flags & TLF.CustomPalette) !== 0) {
    const index = image.pal & 0x3fff;
    const range = sets ? sets.get(index) : null;
    if (sets && (!range || range.count === 0)) {
      image.pal = 0;
    } else {
      image.pal = ((range ? range.first : index) | SPRITE_MODIFIER_CUSTOM_SPRITE) >>> 0;
      maxPaletteOffset = range ? range.count : 0xffff;
    }
  }

  return { image, flags, maxSpriteOffset, maxPaletteOffset };
}

/**
 * `ReadSpriteLayoutRegisters` (act2.cpp:120-172).
 *
 * `TLF_BB_XY_OFFSET` and `TLF_CHILD_X_OFFSET` are **the same bit**, as are
 * `TLF_BB_Z_OFFSET` and `TLF_CHILD_Y_OFFSET`: the meaning follows from whether
 * the entry is a parent. Misjudging parenthood therefore does not merely
 * misplace a sprite — it desynchronises the byte stream for everything after.
 */
export function readLayoutRegisters(
  r: Reader, flags: number, isParent: boolean,
): { regs: LayoutRegisters; invalid: boolean } {
  const regs = emptyRegisters();
  if ((flags & TLF_DRAWING_FLAGS) === 0) return { regs, invalid: false };
  regs.flags = flags & TLF_DRAWING_FLAGS;

  if (flags & TLF.DoDraw) regs.dodraw = r.u8();
  if (flags & TLF.Sprite) regs.sprite = r.u8();
  if (flags & TLF.Palette) regs.palette = r.u8();

  if (isParent) {
    if (flags & TLF.BbXYOffset) {
      regs.parent[0] = r.u8();
      regs.parent[1] = r.u8();
    }
    if (flags & TLF.BbZOffset) regs.parent[2] = r.u8();
  } else {
    if (flags & TLF.ChildXOffset) regs.child[0] = r.u8();
    if (flags & TLF.ChildYOffset) regs.child[1] = r.u8();
  }

  if (flags & TLF.SpriteVar10) {
    regs.spriteVar10 = r.u8();
    if (regs.spriteVar10 > TLR_MAX_VAR10) return { regs, invalid: true };
  }
  if (flags & TLF.PaletteVar10) {
    regs.paletteVar10 = r.u8();
    if (regs.paletteVar10 > TLR_MAX_VAR10) return { regs, invalid: true };
  }
  return { regs, invalid: false };
}

export interface LayoutParseOptions {
  /** Action 1 sets to resolve custom sprites against; null = keep raw indices. */
  sets?: LayoutSets | null;
  /** Whether var10 flags are permitted (`allow_var10`). */
  allowVar10?: boolean;
  /** Whether entries omit their Z origin (`no_z_position`). */
  noZPosition?: boolean;
}

/**
 * `ReadSpriteLayout` (act2.cpp:174-262).
 *
 * `numBuildingSprites` carries "flags follow" in **bit 6**, which is why a
 * layout can never have 64 or more building sprites: the field is six bits.
 */
export function parseSpriteLayout(
  r: Reader, numBuildingSprites: number, opts: LayoutParseOptions = {},
): SpriteLayout {
  const hasFlags = (numBuildingSprites & 0x40) !== 0;
  const count = numBuildingSprites & ~0x40;
  const sets = opts.sets ?? null;
  let validFlags = TLF.KnownFlags;
  if (opts.allowVar10 === false) validFlags &= ~TLF_VAR10_FLAGS;

  const layout: SpriteLayout = {
    ground: { sprite: 0, pal: 0 }, seq: [], registers: [],
    consistentMaxOffset: 0, invalid: false,
  };

  const maxSprite: number[] = [];
  const maxPalette: number[] = [];
  const regsList: LayoutRegisters[] = [];
  let anyRegisters = false;

  // Ground sprite. It has no bounding box, so the non-ground flags are refused.
  const g = readLayoutSprite(r, hasFlags, false, sets);
  layout.ground = g.image;
  maxSprite.push(g.maxSpriteOffset);
  maxPalette.push(g.maxPaletteOffset);
  if ((g.flags & ~(validFlags & ~TLF_NON_GROUND_FLAGS)) !== 0) {
    layout.invalid = true;
    return layout;
  }
  const gr = readLayoutRegisters(r, g.flags, false);
  if (gr.invalid) layout.invalid = true;
  if ((g.flags & TLF_DRAWING_FLAGS) !== 0) anyRegisters = true;
  regsList.push(gr.regs);

  for (let i = 0; i < count; i++) {
    const s = readLayoutSprite(r, hasFlags, false, sets);
    if ((s.flags & ~validFlags) !== 0) {
      layout.invalid = true;
      return layout;
    }
    const originX = r.u8();
    const originY = r.u8();
    const originZ = opts.noZPosition === true ? 0 : r.u8();
    const parent = isParentSprite(originZ);
    const entry: LayoutEntry = {
      originX, originY, originZ,
      extentX: 0, extentY: 0, extentZ: 0,
      image: s.image,
    };
    if (parent) {
      entry.extentX = r.u8();
      entry.extentY = r.u8();
      entry.extentZ = r.u8();
    }
    layout.seq.push(entry);
    maxSprite.push(s.maxSpriteOffset);
    maxPalette.push(s.maxPaletteOffset);

    const rr = readLayoutRegisters(r, s.flags, parent);
    if (rr.invalid) layout.invalid = true;
    if ((s.flags & TLF_DRAWING_FLAGS) !== 0) anyRegisters = true;
    regsList.push(rr.regs);
  }

  // Consistency (act2.cpp:227-247): one shared entry count, or per-entry limits.
  let consistent = true;
  let shared = 0;
  for (let i = 0; i <= count && consistent; i++) {
    for (const v of [maxSprite[i] ?? 0, maxPalette[i] ?? 0]) {
      if (v <= 0) continue;
      if (shared === 0) shared = v;
      else if (shared !== v) { consistent = false; break; }
    }
  }
  layout.consistentMaxOffset = consistent ? shared : 0;

  if (!consistent || anyRegisters) {
    layout.consistentMaxOffset = 0;
    for (let i = 0; i <= count; i++) {
      const regs = regsList[i]!;
      regs.maxSpriteOffset = maxSprite[i] ?? 0;
      regs.maxPaletteOffset = maxPalette[i] ?? 0;
    }
    layout.registers = regsList;
  }

  return layout;
}

/* ---------------------------------------------------------- draw-time */

export interface PreparedLayout {
  /** The ground prepended as an entry with `originZ = 0x80` (commons.cpp:620). */
  seq: LayoutEntry[];
  registers: LayoutRegisters[];
  /** Bitmask of the var10 values whose action-1-2-3 chain must be resolved. */
  var10Values: number;
  separateGround: boolean;
}

export interface PrepareOptions {
  /** Offset for non-action-1 sprites. */
  origOffset?: number;
  /** Offset for action-1 *ground* sprites. */
  groundOffset?: number;
  /** Offset for action-1 non-ground sprites. */
  offset?: number;
  /** Whether the ground resolves through its own chain by default. */
  separateGround?: boolean;
}

/**
 * `SpriteLayoutProcessor`'s constructor (newgrf_commons.cpp:613-657).
 *
 * Copies the layout, prepends the ground as an entry marked `originZ = 0x80`
 * so one loop walks ground and buildings alike, records which var10 values need
 * resolving, and applies the default offsets.
 */
export function prepareLayout(
  layout: SpriteLayout, opts: PrepareOptions = {},
): PreparedLayout {
  const origOffset = opts.origOffset ?? 0;
  const groundOffset = opts.groundOffset ?? 0;
  const offset = opts.offset ?? 0;
  const separateGround = opts.separateGround ?? false;

  const seq: LayoutEntry[] = [{
    originX: 0, originY: 0, originZ: 0x80,
    extentX: 0, extentY: 0, extentZ: 0,
    image: { ...layout.ground },
  }];
  for (const e of layout.seq) seq.push({ ...e, image: { ...e.image } });

  let var10Values = 0;
  for (let i = 0; i < seq.length; i++) {
    const result = seq[i]!;
    const regs = layout.registers[i];
    const flags = regs?.flags ?? TLF.Nothing;
    const ground = i === 0;
    const custom = (result.image.sprite & SPRITE_MODIFIER_CUSTOM_SPRITE) !== 0;

    if (custom || (flags & TLF_SPRITE_REG_FLAGS) !== 0) {
      const var10 = (flags & TLF.SpriteVar10) !== 0
        ? (regs?.spriteVar10 ?? 0)
        : (ground && separateGround ? 1 : 0);
      var10Values |= 1 << var10;
    }

    if ((flags & TLF.Sprite) === 0) {
      if (custom) {
        result.image.sprite = (result.image.sprite + (ground ? groundOffset : offset)) >>> 0;
      } else {
        result.image.sprite = (result.image.sprite + origOffset) >>> 0;
      }
    }

    const customPal = (result.image.pal & SPRITE_MODIFIER_CUSTOM_SPRITE) !== 0;
    if (customPal || (flags & TLF_PALETTE_REG_FLAGS) !== 0) {
      const var10 = (flags & TLF.PaletteVar10) !== 0
        ? (regs?.paletteVar10 ?? 0)
        : (ground && separateGround ? 1 : 0);
      var10Values |= 1 << var10;
    }
  }

  return { seq, registers: layout.registers, var10Values, separateGround };
}

/**
 * `ProcessRegisters` (newgrf_commons.cpp:671-729): fold one resolved
 * action-1-2-3 result into the prepared layout. Called once per var10 value
 * the layout asked for, and touches only the entries that named it.
 */
export function processRegisters(
  prepared: PreparedLayout, registers: readonly number[],
  resolvedVar10: number, resolvedSprite: number,
): void {
  for (let i = 0; i < prepared.seq.length; i++) {
    const result = prepared.seq[i]!;
    const regs = prepared.registers[i];
    const flags = regs?.flags ?? TLF.Nothing;
    const ground = i === 0;
    const reg = (idx: number): number => registers[idx] ?? 0;

    const custom = (result.image.sprite & SPRITE_MODIFIER_CUSTOM_SPRITE) !== 0;
    if (custom || (flags & TLF_SPRITE_REG_FLAGS) !== 0) {
      const var10 = (flags & TLF.SpriteVar10) !== 0
        ? (regs?.spriteVar10 ?? 0)
        : (ground && prepared.separateGround ? 1 : 0);
      if (var10 === resolvedVar10) {
        if ((flags & TLF.DoDraw) !== 0 && reg(regs!.dodraw) === 0) {
          // A zero sprite is skipped at draw — this is how DODRAW drops an entry.
          result.image.sprite = 0;
        } else {
          if (custom) result.image.sprite = (result.image.sprite + resolvedSprite) >>> 0;
          if ((flags & TLF.Sprite) !== 0) {
            // Masked to int16 first: a register holding 0xFFFF is -1, not 65535.
            const off = (reg(regs!.sprite) << 16) >> 16;
            if (!custom || (off >= 0 && off < regs!.maxSpriteOffset)) {
              result.image.sprite = (result.image.sprite + off) >>> 0;
            } else {
              result.image.sprite = SPR_IMG_QUERY;
            }
          }
          if (isParentSprite(result.originZ)) {
            if ((flags & TLF.BbXYOffset) !== 0) {
              result.originX += reg(regs!.parent[0]);
              result.originY += reg(regs!.parent[1]);
            }
            if ((flags & TLF.BbZOffset) !== 0) result.originZ += reg(regs!.parent[2]);
          } else {
            if ((flags & TLF.ChildXOffset) !== 0) result.originX += reg(regs!.child[0]);
            if ((flags & TLF.ChildYOffset) !== 0) result.originY += reg(regs!.child[1]);
          }
        }
      }
    }

    // A dropped entry cannot be revived by its palette (commons.cpp:715).
    const customPal = (result.image.pal & SPRITE_MODIFIER_CUSTOM_SPRITE) !== 0;
    if (result.image.sprite !== 0 && (customPal || (flags & TLF_PALETTE_REG_FLAGS) !== 0)) {
      const var10 = (flags & TLF.PaletteVar10) !== 0
        ? (regs?.paletteVar10 ?? 0)
        : (ground && prepared.separateGround ? 1 : 0);
      if (var10 === resolvedVar10) {
        if (customPal) result.image.pal = (result.image.pal + resolvedSprite) >>> 0;
        if ((flags & TLF.Palette) !== 0) {
          const off = (reg(regs!.palette) << 16) >> 16;
          if (!customPal || (off >= 0 && off < regs!.maxPaletteOffset)) {
            result.image.pal = (result.image.pal + off) >>> 0;
          } else {
            result.image.sprite = SPR_IMG_QUERY;
            result.image.pal = 0;
          }
        }
      }
    }
  }
}

/** Entries a prepared layout actually draws — a zero sprite is dropped. */
export function drawableEntries(prepared: PreparedLayout): LayoutEntry[] {
  return prepared.seq.filter((e) => e.image.sprite !== 0);
}
