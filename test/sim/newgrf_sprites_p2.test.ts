/**
 * P2 (spec 62) — Action 5 sprite blocks, the offset sanitiser, and the walk
 * that keeps the sprite-id counter in step with the file.
 */

import { describe, expect, it } from 'vitest';
import {
  ACTION5_TYPES, A5Block, action5Type, sanitizeSpriteOffset, parseAction5,
  action1SpriteCount, scanSpriteBlocks, mergeOverrides, ActionReader,
  type ScanRecord,
} from '../../src/sim/newgrf_act5';
import { readRecords } from '../../src/sim/newgrf';

const real = (): ScanRecord => ({ data: new Uint8Array([0]), isRealSprite: true });
const pseudo = (...bytes: number[]): ScanRecord =>
  ({ data: new Uint8Array(bytes), isRealSprite: false });
/** Action 5 pseudo-sprite: `<05> <type> <num> [<offset>]`. */
const act5 = (type: number, num: number, offset?: number): ScanRecord =>
  pseudo(0x05, offset === undefined ? type : type | 0x80, num,
    ...(offset === undefined ? [] : [offset]));
/** Action 1: `<01> <feature> <num-sets> <num-ents>`. */
const act1 = (feature: number, sets: number, ents: number): ScanRecord =>
  pseudo(0x01, feature, sets, ents);

describe('P2 _action5_types (newgrf_act5.cpp:51-82)', () => {
  it('has an entry for every type up to 0x16', () => {
    expect(ACTION5_TYPES).toHaveLength(0x17);
  });

  it('resolves the SPR_*_BASE chain', () => {
    // The chain from SPR_OPENTTD_BASE = 4896, OPENTTD_SPRITE_COUNT = 192.
    expect(action5Type(0x15)!.base).toBe(4896); // OpenTTD GUI
    expect(action5Type(0x04)!.base).toBe(5088); // signals = 4896 + 192
    expect(action5Type(0x08)!.base).toBe(5328); // canals = 5088 + 240
    expect(action5Type(0x12)!.base).toBe(5393); // aqueduct = 5328 + 65
    expect(action5Type(0x0f)!.base).toBe(5401); // sloped track = 5393 + 8
    expect(action5Type(0x06)!.base).toBe(5413); // foundations = 5401 + 12
    expect(action5Type(0x13)!.base).toBe(5577); // autorail
    expect(action5Type(0x05)!.base).toBe(5632); // catenary = 5577 + 55
    expect(action5Type(0x0a)!.base).toBe(5680); // 2CC = 5632 + 48
    expect(action5Type(0x0d)!.base).toBe(5936); // shore = 5680 + 256
    expect(action5Type(0x10)!.base).toBe(5954); // airport = 5936 + 18
    expect(action5Type(0x16)!.base).toBe(5969); // airport preview
    expect(action5Type(0x11)!.base).toBe(5978); // road stop = 5969 + 9
    expect(action5Type(0x0b)!.base).toBe(5986); // tramway = 5978 + 8
    expect(action5Type(0x09)!.base).toBe(6105); // one-way = 5986 + 119
  });

  it('marks the unimplemented types invalid', () => {
    for (const t of [0x00, 0x01, 0x02, 0x03, 0x07, 0x0c, 0x0e, 0x14]) {
      expect(ACTION5_TYPES[t]!.block).toBe(A5Block.Invalid);
      expect(action5Type(t)).toBeNull();
    }
  });

  it('marks the shore block fixed with a minimum of 16', () => {
    const shore = action5Type(0x0d)!;
    expect(shore.block).toBe(A5Block.Fixed);
    expect(shore.minSprites).toBe(16);
    expect(shore.maxSprites).toBe(18);
  });

  it('returns null past the end of the table', () => {
    expect(action5Type(0x99)).toBeNull();
  });
});

describe('P2 SanitizeSpriteOffset (:30-48)', () => {
  it('loads everything when it fits', () => {
    expect(sanitizeSpriteOffset(10, 0, 20)).toEqual({ load: 10, skip: 0 });
    expect(sanitizeSpriteOffset(10, 10, 20)).toEqual({ load: 10, skip: 0 });
  });

  it('loads nothing when the offset is past the block', () => {
    expect(sanitizeSpriteOffset(10, 20, 20)).toEqual({ load: 0, skip: 10 });
    expect(sanitizeSpriteOffset(10, 99, 20)).toEqual({ load: 0, skip: 10 });
  });

  it('truncates an overflow rather than writing past the block', () => {
    expect(sanitizeSpriteOffset(10, 15, 20)).toEqual({ load: 5, skip: 5 });
  });
});

describe('P2 extended bytes', () => {
  it('reads a plain byte', () => {
    expect(new ActionReader(new Uint8Array([7])).ext()).toBe(7);
  });

  it('reads 0xff as a following little-endian word', () => {
    expect(new ActionReader(new Uint8Array([0xff, 0x34, 0x12])).ext()).toBe(0x1234);
  });
});

describe('P2 GraphicsNew framing (:94-160)', () => {
  const parse = (...bytes: number[]) => parseAction5(new Uint8Array(bytes));

  it('reads a plain block at its base', () => {
    // Type 0x04 (signals), 8 sprites, no offset.
    expect(parse(0x04, 8)).toMatchObject({ type: 4, base: 5088, offset: 0, load: 8, skip: 0 });
  });

  it('reads an offset when bit 7 of the type says one follows', () => {
    const r = parse(0x04 | 0x80, 8, 16);
    expect(r).toMatchObject({ type: 4, offset: 16, load: 8 });
  });

  it('skips an unimplemented type by its own count', () => {
    expect(parse(0x07, 12)).toMatchObject({ load: 0, skip: 12 });
    expect(parse(0x99, 5)).toMatchObject({ load: 0, skip: 5 });
  });

  it('ignores an offset on a block that does not allow one', () => {
    // Shore is FIXED, so its offset is dropped (`:138-141`).
    expect(parse(0x0d | 0x80, 18, 4)).toMatchObject({ offset: 0, load: 18 });
  });

  it('drops a fixed block that is too short, rather than applying part of it', () => {
    expect(parse(0x0d, 10)).toMatchObject({ load: 0, skip: 10 });
    expect(parse(0x0d, 16)).toMatchObject({ load: 16, skip: 0 });
  });

  it('truncates a block that would overflow its type', () => {
    // Road stops hold 8; asking for 12 loads 8 and skips 4.
    expect(parse(0x11, 12)).toMatchObject({ load: 8, skip: 4 });
  });

  it('reads an extended count', () => {
    expect(parse(0x0a, 0xff, 0x00, 0x01)).toMatchObject({ load: 256, skip: 0 });
  });
});

describe('P2 Action 1 sprite count', () => {
  it('is sets × entries', () => {
    expect(action1SpriteCount({ numSets: 3, numEnts: 8 })).toBe(24);
    expect(action1SpriteCount({ numSets: 0, numEnts: 8 })).toBe(0);
  });
});

describe('P2 the sprite-id walk (spec 62 §4)', () => {
  it('maps an Action 5 block onto consecutive global ids', () => {
    const scan = scanSpriteBlocks([act5(0x04, 3), real(), real(), real()]);
    expect(scan.overrides.map((o) => o.global)).toEqual([5088, 5089, 5090]);
    expect(scan.overrides.map((o) => o.index)).toEqual([0, 1, 2]);
    expect(scan.realSprites).toBe(3);
  });

  it('honours the offset', () => {
    const scan = scanSpriteBlocks([act5(0x04, 2, 10), real(), real()]);
    expect(scan.overrides.map((o) => o.global)).toEqual([5098, 5099]);
  });

  it('consumes an unimplemented block’s sprites, keeping later ids right', () => {
    // Without the skip, the two signal sprites would be numbered from the
    // unknown block's sprites — the alignment property spec 62 §4 calls out.
    const scan = scanSpriteBlocks([
      act5(0x07, 2), real(), real(),      // unimplemented: consumed, not mapped
      act5(0x04, 2), real(), real(),      // signals: must still start at 5088
    ]);
    expect(scan.overrides.map((o) => o.global)).toEqual([5088, 5089]);
    expect(scan.overrides.map((o) => o.index)).toEqual([2, 3]);
    expect(scan.realSprites).toBe(4);
  });

  it('consumes an Action 1 block’s sprites without recording overrides', () => {
    const scan = scanSpriteBlocks([
      act1(0x00, 1, 2), real(), real(),
      act5(0x04, 1), real(),
    ]);
    expect(scan.overrides).toHaveLength(1);
    expect(scan.overrides[0]).toMatchObject({ global: 5088, index: 2 });
    expect(scan.blocks.map((b) => b.kind)).toEqual(['action1', 'action5']);
    expect(scan.blocks[0]!.count).toBe(2);
  });

  it('records what each block claimed, including the skipped tail', () => {
    const scan = scanSpriteBlocks([act5(0x11, 12), ...Array.from({ length: 12 }, real)]);
    expect(scan.blocks[0]).toMatchObject({
      kind: 'action5', id: 0x11, name: 'Road stop graphics',
      firstSprite: 5978, firstIndex: 0, count: 8, skipped: 4,
    });
    expect(scan.overrides).toHaveLength(8);
    expect(scan.realSprites).toBe(12);
  });

  it('stops overriding when a block runs out of sprites', () => {
    // Only two real sprites follow a block claiming three.
    const scan = scanSpriteBlocks([act5(0x04, 3), real(), real()]);
    expect(scan.overrides).toHaveLength(2);
  });

  it('ignores real sprites outside any block', () => {
    const scan = scanSpriteBlocks([real(), real(), act5(0x04, 1), real()]);
    expect(scan.overrides).toHaveLength(1);
    expect(scan.overrides[0]!.index).toBe(2);
  });

  it('ignores empty and unrelated pseudo-sprites', () => {
    const scan = scanSpriteBlocks([
      pseudo(), pseudo(0x08, 8, 1, 2, 3, 4), act5(0x04, 1), real(),
    ]);
    expect(scan.overrides).toHaveLength(1);
  });
});

describe('P2 merging overrides across GRFs', () => {
  it('lets a later GRF win the same id, as the roster fold does', () => {
    const a = scanSpriteBlocks([act5(0x04, 2), real(), real()]);
    const b = scanSpriteBlocks([act5(0x04, 1), real()]);
    const merged = mergeOverrides([{ grf: 0, scan: a }, { grf: 1, scan: b }]);
    expect(merged.get(5088)).toMatchObject({ grf: 1, index: 0 });
    // The id only the first GRF replaced is still its.
    expect(merged.get(5089)).toMatchObject({ grf: 0, index: 1 });
  });

  it('is empty when nothing overrides anything', () => {
    expect(mergeOverrides([]).size).toBe(0);
    expect(mergeOverrides([{ grf: 0, scan: scanSpriteBlocks([real()]) }]).size).toBe(0);
  });
});

describe('P2 container-v2 framing (newgrf.cpp:1317-1340)', () => {
  const u32 = (v: number): number[] => [v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff];

  /**
   * A v2 container carries a compression byte after the sprite-section offset,
   * and then a 4-byte sentinel "first sprite" upstream skips outright. Our v2
   * reader skipped neither until P2 needed real v2 records — every existing
   * fixture was v1, so nothing caught it.
   */
  function v2(...records: { bytes: number[]; real?: boolean }[]): Uint8Array {
    const body = records.flatMap((r) => [...u32(r.bytes.length), r.real ? 0xfd : 0xff, ...r.bytes]);
    return new Uint8Array([
      0, 0, 0x47, 0x52, 0x46, 0x82, 0x0d, 0x0a, 0x1a, 0x0a,
      ...u32(0),          // sprite section offset
      0,                  // compression
      ...u32(4), 0xff, 0, 0, 0, 0, // the sentinel first sprite
      ...body,
      ...u32(0),          // terminator
    ]);
  }

  it('reads a pseudo-sprite past the compression byte and the sentinel', () => {
    const { version, records } = readRecords(v2({ bytes: [0x05, 0x04, 2] }));
    expect(version).toBe(2);
    expect(records).toHaveLength(1);
    expect(records[0]!.isRealSprite).toBe(false);
    expect([...records[0]!.data]).toEqual([0x05, 0x04, 2]);
  });

  it('distinguishes real sprites by their record type', () => {
    const { records } = readRecords(v2(
      { bytes: [0x05, 0x04, 1] },
      { bytes: [1, 0, 0, 0], real: true },
    ));
    expect(records.map((r) => r.isRealSprite)).toEqual([false, true]);
  });

  it('feeds the sprite walk straight from a v2 file', () => {
    const { records } = readRecords(v2(
      { bytes: [0x05, 0x04, 2] },
      { bytes: [1, 0, 0, 0], real: true },
      { bytes: [2, 0, 0, 0], real: true },
    ));
    const scan = scanSpriteBlocks(records);
    expect(scan.overrides.map((o) => o.global)).toEqual([5088, 5089]);
  });
});
