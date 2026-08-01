/**
 * NewGRF sprite blocks (P2, spec 62) — pure.
 *
 * `_action5_types` (newgrf_act5.cpp:51-82), `SanitizeSpriteOffset` (:30-48) and
 * `GraphicsNew`'s framing (:94-160), plus the walk that keeps the sprite-id
 * counter in step with the file. Action 1's own parse is P14's
 * (`newgrf_groups.ts`); only its sprite *count* matters here.
 *
 * The counter is the point: real sprites are positional, so an action we do not
 * *handle* still has to advance the id by however many sprites it declared, or
 * every id after it is wrong.
 */

import { parseAction1 } from './newgrf_groups';

/** `Action5BlockType` (newgrf_act5.cpp:20-28). */
export enum A5Block { Invalid = 0, Fixed, AllowOffset }

export interface Action5Type {
  block: A5Block;
  /** Built-in sprite id this block replaces from. */
  base: number;
  minSprites: number;
  maxSprites: number;
  name: string;
}

const INVALID = (name: string, min = 0): Action5Type =>
  ({ block: A5Block.Invalid, base: 0, minSprites: min, maxSprites: 0, name });
const OFFSET = (base: number, max: number, name: string): Action5Type =>
  ({ block: A5Block.AllowOffset, base, minSprites: 1, maxSprites: max, name });

/**
 * `_action5_types` (newgrf_act5.cpp:51-82). The bases are the `SPR_*_BASE`
 * chain from `sprites.h:56-300`, each `previous + previous_COUNT` starting at
 * `SPR_OPENTTD_BASE = 4896` (`OPENTTD_SPRITE_COUNT = 192`), resolved here
 * because we do not carry the whole sprite table.
 */
export const ACTION5_TYPES: readonly Action5Type[] = [
  /* 0x00 */ INVALID('Type 0x00'),
  /* 0x01 */ INVALID('Type 0x01'),
  /* 0x02 */ INVALID('Type 0x02'),
  /* 0x03 */ INVALID('Type 0x03'),
  /* 0x04 */ OFFSET(5088, 240, 'Signal graphics'),
  /* 0x05 */ OFFSET(5632, 48, 'Rail catenary graphics'),
  /* 0x06 */ OFFSET(5413, 90, 'Foundation graphics'),
  /* 0x07 */ INVALID('TTDP GUI graphics', 75),
  /* 0x08 */ OFFSET(5328, 65, 'Canal graphics'),
  /* 0x09 */ OFFSET(6105, 18, 'One way road graphics'),
  /* 0x0A */ OFFSET(5680, 256, '2CC colour maps'),
  /* 0x0B */ OFFSET(5986, 119, 'Tramway graphics'),
  /* 0x0C */ INVALID('Snowy temperate tree', 133),
  /* 0x0D */ { block: A5Block.Fixed, base: 5936, minSprites: 16, maxSprites: 18, name: 'Shore graphics' },
  /* 0x0E */ INVALID('New Signals graphics'),
  /* 0x0F */ OFFSET(5401, 12, 'Sloped rail track'),
  /* 0x10 */ OFFSET(5954, 15, 'Airport graphics'),
  /* 0x11 */ OFFSET(5978, 8, 'Road stop graphics'),
  /* 0x12 */ OFFSET(5393, 8, 'Aqueduct graphics'),
  /* 0x13 */ OFFSET(5577, 55, 'Autorail graphics'),
  /* 0x14 */ INVALID('Flag graphics', 1),
  /* 0x15 */ OFFSET(4896, 192, 'OpenTTD GUI graphics'),
  /* 0x16 */ OFFSET(5969, 9, 'Airport preview graphics'),
];

export function action5Type(type: number): Action5Type | null {
  const t = ACTION5_TYPES[type];
  return t && t.block !== A5Block.Invalid ? t : null;
}

/**
 * `SanitizeSpriteOffset` (:30-48). Returns the *loadable* count and how many to
 * skip, so a GRF can never write past the end of the block it claimed however
 * wrong its own numbers are.
 */
export function sanitizeSpriteOffset(
  num: number, offset: number, maxSprites: number,
): { load: number; skip: number } {
  if (offset >= maxSprites) return { load: 0, skip: num };
  if (offset + num > maxSprites) {
    const load = Math.max(maxSprites - offset, 0);
    return { load, skip: num - load };
  }
  return { load: num, skip: 0 };
}

/** A reader over a pseudo-sprite payload, with the extended-byte encoding. */
export class ActionReader {
  pos = 0;
  constructor(readonly b: Uint8Array) {}
  get done(): boolean { return this.pos >= this.b.length; }
  u8(): number { return this.pos < this.b.length ? this.b[this.pos++]! : 0; }
  u16(): number { return this.u8() | (this.u8() << 8); }
  /** `ReadExtendedByte` — a byte, or 0xff then a little-endian word (:57-60). */
  ext(): number {
    const v = this.u8();
    return v === 0xff ? this.u16() : v;
  }
  hasData(n: number): boolean { return this.pos + n <= this.b.length; }
}

/** One sprite block found while walking a GRF. */
export interface SpriteBlock {
  kind: 'action5' | 'action1';
  /** Action 5's type id, or the Action 1 feature. */
  id: number;
  name: string;
  /** First global sprite id this block writes; -1 for an Action 1 set. */
  firstSprite: number;
  /** Index of the first real sprite of this block within the file. */
  firstIndex: number;
  /** How many sprites the block actually loads (after sanitising). */
  count: number;
  /** Sprites declared but skipped — an unimplemented type, or an overflow. */
  skipped: number;
}

/**
 * `GraphicsNew`'s framing (:94-160). Returns what the block loads, given the
 * payload *after* the 0x05 action byte.
 */
export function parseAction5(payload: Uint8Array): {
  type: number; name: string; base: number; offset: number; load: number; skip: number;
} {
  const r = new ActionReader(payload);
  const raw = r.u8();
  const num = r.ext();
  // Bit 7 of the type says an offset follows; it is not part of the type.
  const offsetGiven = (raw & 0x80) !== 0;
  let offset = offsetGiven ? r.ext() : 0;
  const type = raw & 0x7f;

  const spec = action5Type(type);
  if (!spec) {
    // An unimplemented type skips its sprites rather than failing (:127-131).
    return { type, name: ACTION5_TYPES[type]?.name ?? `Type 0x${type.toString(16)}`,
      base: 0, offset: 0, load: 0, skip: num };
  }
  // A block that does not allow an offset ignores one it was given (:138-141).
  if (spec.block !== A5Block.AllowOffset) offset = 0;
  // A fixed block that is too short is dropped whole, not partially applied.
  if (spec.block === A5Block.Fixed && num < spec.minSprites) {
    return { type, name: spec.name, base: spec.base, offset: 0, load: 0, skip: num };
  }

  const { load, skip } = sanitizeSpriteOffset(num, offset, spec.maxSprites);
  return { type, name: spec.name, base: spec.base, offset, load, skip };
}

/**
 * How many sprite ids an Action 1 consumes (`NewSpriteSet`,
 * newgrf_act1.cpp:32-42). The parse itself is P14's (`newgrf_groups.ts`); this
 * is only the count, which is what the id counter needs.
 */
export function action1SpriteCount(set: { numSets: number; numEnts: number }): number {
  return set.numSets * set.numEnts;
}

/** One sprite override: a global id served from a GRF's own real sprites. */
export interface SpriteOverride {
  /** Global sprite id the renderer will ask for. */
  global: number;
  /** Index of the real sprite within the GRF, in file order. */
  index: number;
  /** The block this came from, for the inspector. */
  block: string;
}

export interface SpriteScan {
  blocks: SpriteBlock[];
  overrides: SpriteOverride[];
  /** Real sprites seen in the file, whether or not they were claimed. */
  realSprites: number;
}

/** A GRF record, as `readRecords` produces them. */
export interface ScanRecord {
  data: Uint8Array;
  isRealSprite: boolean;
}

/**
 * Walk a GRF's records, tracking the sprite-id counter the way
 * `LoadNextSprite` does, and record every Action 5 replacement.
 *
 * The counter is why an action we do not handle still consumes its declared
 * sprites: skip that and every id after it is wrong. Same alignment property as
 * Action 14's unknown-node skipping, and it fails the same way when missed.
 */
export function scanSpriteBlocks(records: readonly ScanRecord[]): SpriteScan {
  const blocks: SpriteBlock[] = [];
  const overrides: SpriteOverride[] = [];
  let realIndex = 0;
  /** Sprites still to consume for the block we are in. */
  let pending = 0;
  /** Global id the next consumed sprite replaces, or -1 for "no override". */
  let replace = -1;
  /** Sprites to swallow without recording (an unimplemented or overflowing block). */
  let skipping = 0;
  let blockName = '';

  for (const rec of records) {
    if (rec.isRealSprite) {
      if (pending > 0) {
        if (replace >= 0) {
          overrides.push({ global: replace, index: realIndex, block: blockName });
          replace++;
        }
        pending--;
      } else if (skipping > 0) {
        skipping--;
      }
      realIndex++;
      continue;
    }
    if (rec.data.length === 0) continue;

    // A pseudo-sprite inside a block still counts against it: upstream reads the
    // block's sprites straight from the file, so anything else ends it.
    const action = rec.data[0]!;
    if (action === 0x05) {
      const a5 = parseAction5(rec.data.subarray(1));
      blocks.push({
        kind: 'action5', id: a5.type, name: a5.name,
        firstSprite: a5.load > 0 ? a5.base + a5.offset : -1,
        firstIndex: realIndex, count: a5.load, skipped: a5.skip,
      });
      pending = a5.load;
      skipping = a5.skip;
      replace = a5.load > 0 ? a5.base + a5.offset : -1;
      blockName = a5.name;
    } else if (action === 0x01) {
      const set = parseAction1(rec.data);
      const total = action1SpriteCount(set);
      blocks.push({
        kind: 'action1', id: set.feature,
        name: `Sprite sets (feature 0x${set.feature.toString(16).padStart(2, '0')})`,
        firstSprite: -1, firstIndex: realIndex, count: total, skipped: 0,
      });
      // Action 1 sprites are the GRF's own: they consume ids but override
      // nothing, so the counter advances with no override recorded.
      pending = total;
      skipping = 0;
      replace = -1;
      blockName = '';
    }
  }

  return { blocks, overrides, realSprites: realIndex };
}

/**
 * Fold several GRFs' overrides into one table, in list order — a later GRF
 * replacing the same id wins, consistent with P1's roster folding.
 */
export function mergeOverrides(
  scans: readonly { grf: number; scan: SpriteScan }[],
): Map<number, { grf: number; index: number; block: string }> {
  const out = new Map<number, { grf: number; index: number; block: string }>();
  for (const { grf, scan } of scans) {
    for (const o of scan.overrides) {
      out.set(o.global, { grf, index: o.index, block: o.block });
    }
  }
  return out;
}
