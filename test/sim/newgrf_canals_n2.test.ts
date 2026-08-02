/**
 * N2 (spec 80) — NewGRF canals: the property table, the nine-feature registry,
 * the four variables (dike map included), the sprite-offset callback, and the
 * flat-sprite fallback.
 *
 * Expected values are `newgrf_act0_canals.cpp:25-53` and `newgrf_canal.cpp:55-178`.
 */

import { describe, expect, it } from 'vitest';
import {
  CanalFeature, CanalRegistry, CF_END, GSF_CANALS,
  CANAL_CB_SPRITE_OFFSET, CFF_HAS_FLAT_SPRITE, CALLBACK_FAILED,
  scanCanalRegistry, canalVariable, dikeMap, DIKE_MAP,
  canalSpriteOffset, flatWaterSprite,
  type CanalScanRecord, type CanalTileQuery, type CanalProperties,
} from '../../src/sim/newgrf_canals';

const act0 = (...bytes: number[]): CanalScanRecord =>
  ({ data: new Uint8Array([0x00, GSF_CANALS, ...bytes]), isRealSprite: false });

const baseQuery = (): CanalTileQuery => ({
  height: 0,
  isLockUpperHalf: false,
  terrainType: 0,
  isWaterTile: false,
  randomBits: 0,
  isWatered: () => true,
});

describe('N2 the nine-feature registry (newgrf.h:25-36)', () => {
  it('has exactly nine features, WaterSlope=0 through Buoy=8', () => {
    expect(CanalFeature.WaterSlope).toBe(0);
    expect(CanalFeature.Locks).toBe(1);
    expect(CanalFeature.Dikes).toBe(2);
    expect(CanalFeature.Icon).toBe(3);
    expect(CanalFeature.Docks).toBe(4);
    expect(CanalFeature.RiverSlope).toBe(5);
    expect(CanalFeature.RiverEdge).toBe(6);
    expect(CanalFeature.RiverGui).toBe(7);
    expect(CanalFeature.Buoy).toBe(8);
    expect(CF_END).toBe(9);
  });

  it('feature 0x05 is GSF_CANALS (newgrf.h:69-75)', () => {
    expect(GSF_CANALS).toBe(0x05);
  });

  it('a fresh registry holds one CanalProperties per feature, all zero', () => {
    const reg = new CanalRegistry();
    expect(reg.properties).toHaveLength(CF_END);
    for (let f = 0; f < CF_END; f++) {
      expect(reg.get(f)).toEqual({ callbackMask: 0, flags: 0 });
    }
  });
});

describe('N2 the two properties (act0_canals.cpp:29-49)', () => {
  it('reads prop 0x08 — the callback mask', () => {
    const reg = scanCanalRegistry([act0(1, 1, CanalFeature.Dikes, 0x08, 0x01)]);
    expect(reg.get(CanalFeature.Dikes).callbackMask).toBe(0x01);
  });

  it('reads prop 0x09 — the flags', () => {
    const reg = scanCanalRegistry([act0(1, 1, CanalFeature.WaterSlope, 0x09, 0x01)]);
    expect(reg.get(CanalFeature.WaterSlope).flags).toBe(0x01);
  });

  it('reads both properties for the same feature', () => {
    const reg = scanCanalRegistry([act0(
      2, 1, CanalFeature.Locks,
      0x08, 0x01,
      0x09, 0x01,
    )]);
    expect(reg.get(CanalFeature.Locks)).toEqual({ callbackMask: 0x01, flags: 0x01 });
  });

  it('applies one property across an id run, one byte per id', () => {
    const reg = scanCanalRegistry([act0(
      1, 3, CanalFeature.WaterSlope,
      0x08, 0x01, 0x02, 0x03,
    )]);
    expect(reg.get(0).callbackMask).toBe(0x01);
    expect(reg.get(1).callbackMask).toBe(0x02);
    expect(reg.get(2).callbackMask).toBe(0x03);
  });

  it('tolerates an unknown property rather than mis-parsing the rest', () => {
    // Action 0 is a stream: without a width, an unknown property cannot be
    // skipped, so the record's remaining properties are dropped — but the GRF
    // is not rejected (spec 80 §2), so specs read before it stand.
    const reg = scanCanalRegistry([act0(
      2, 1, CanalFeature.WaterSlope,
      0x08, 0x01,
      0xfe, 0x02,
    )]);
    expect(reg.get(CanalFeature.WaterSlope).callbackMask).toBe(0x01);
  });

  it('ignores records for other features', () => {
    const reg = scanCanalRegistry([
      { data: new Uint8Array([0x00, 0x04, 1, 1, 0, 0x08, 0x01]), isRealSprite: false },
    ]);
    expect(reg.get(CanalFeature.WaterSlope).callbackMask).toBe(0);
  });

  it('ignores real sprites and empty records', () => {
    const reg = scanCanalRegistry([
      { data: new Uint8Array([0]), isRealSprite: true },
      { data: new Uint8Array([]), isRealSprite: false },
    ]);
    expect(reg.get(0)).toEqual({ callbackMask: 0, flags: 0 });
  });
});

describe('N2 the id-range bound quirk (act0_canals.cpp:29,34)', () => {
  it('accepts last == CF_END: "features 0 through 9" writes ids 0-8', () => {
    // numIds = 9, first = 0 -> last = 9 = CF_END, admitted; loop id < 9 writes 0..8.
    const reg = scanCanalRegistry([act0(1, 9, 0, 0x08, 1, 2, 3, 4, 5, 6, 7, 8, 9)]);
    for (let id = 0; id < 9; id++) expect(reg.get(id).callbackMask).toBe(id + 1);
  });

  it('rejects last > CF_END outright, applying nothing from the record', () => {
    // numIds = 10, first = 0 -> last = 10 > CF_END: CIR_INVALID_ID, whole record skipped.
    const reg = scanCanalRegistry([act0(1, 10, 0, 0x08, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10)]);
    for (let id = 0; id < CF_END; id++) expect(reg.get(id).callbackMask).toBe(0);
  });

  it('a run entirely inside range is unaffected by the CF_END cap', () => {
    const reg = scanCanalRegistry([act0(1, 1, CanalFeature.Buoy, 0x08, 0x42)]);
    expect(reg.get(CanalFeature.Buoy).callbackMask).toBe(0x42);
  });
});

describe('N2 the four variables (newgrf_canal.cpp:61-106)', () => {
  it('0x80 reports the tile height', () => {
    const q = { ...baseQuery(), height: 5 };
    expect(canalVariable(q, 0x80)).toEqual({ value: 5, available: true });
  });

  it('0x80 reports one lower on the upper half of a lock', () => {
    const q = { ...baseQuery(), height: 5, isLockUpperHalf: true };
    expect(canalVariable(q, 0x80)).toEqual({ value: 4, available: true });
  });

  it('0x81 reports the terrain type', () => {
    const q = { ...baseQuery(), terrainType: 2 };
    expect(canalVariable(q, 0x81)).toEqual({ value: 2, available: true });
  });

  it('0x82 reports the dike map (see below for its own describe block)', () => {
    const q = { ...baseQuery(), isWatered: () => false };
    expect(canalVariable(q, 0x82)).toEqual({ value: 0xff, available: true });
  });

  it('0x83 reports random bits on a water tile', () => {
    const q = { ...baseQuery(), isWaterTile: true, randomBits: 0x2a };
    expect(canalVariable(q, 0x83)).toEqual({ value: 0x2a, available: true });
  });

  it('0x83 reports zero off a water tile — a dock (a station) included', () => {
    const q = { ...baseQuery(), isWaterTile: false, randomBits: 0x2a };
    expect(canalVariable(q, 0x83)).toEqual({ value: 0, available: true });
  });

  it('an unhandled variable is unavailable and reads UINT_MAX', () => {
    expect(canalVariable(baseQuery(), 0x84)).toEqual({ value: 0xffffffff, available: false });
  });
});

describe('N2 the dike map — inverted sense (newgrf_canal.cpp:85-96)', () => {
  it('is all zero when every neighbour is watered', () => {
    expect(dikeMap(() => true)).toBe(0);
  });

  it('is all ones when no neighbour is watered — the inverted "needs a dike" sense', () => {
    expect(dikeMap(() => false)).toBe(0xff);
  });
});

describe('N2 the dike map — bit order is 4 edges then 4 corners, not the compass', () => {
  it('has the exact eight offsets from the upstream diagram, in bit order', () => {
    expect(DIKE_MAP.map((e) => [e.bit, e.dx, e.dy])).toEqual([
      [0, -1, 0], // NE
      [1, 0, 1], // SE
      [2, 1, 0], // SW
      [3, 0, -1], // NW
      [4, -1, 1], // E
      [5, 1, 1], // S
      [6, 1, -1], // W
      [7, -1, -1], // N
    ]);
  });

  for (const entry of DIKE_MAP) {
    it(`bit ${entry.bit} (${entry.dir}, offset ${entry.dx},${entry.dy}) is independent of the other seven`, () => {
      // Every neighbour watered except the one at this entry's own offset —
      // only this entry's bit should be set.
      const bits = dikeMap((dx, dy) => !(dx === entry.dx && dy === entry.dy));
      expect(bits).toBe(1 << entry.bit);
    });
  }

  it('queries exactly the offset table, nothing else', () => {
    const seen: [number, number][] = [];
    dikeMap((dx, dy) => {
      seen.push([dx, dy]);
      return true;
    });
    expect(seen).toEqual(DIKE_MAP.map((e) => [e.dx, e.dy]));
  });
});

describe('N2 the sprite-offset callback — add and fallback (newgrf_canal.cpp:171-178)', () => {
  const withMask = (mask: number): CanalProperties => ({ callbackMask: mask, flags: 0 });

  it('adds the callback result to the current offset when the mask bit is set', () => {
    expect(canalSpriteOffset(withMask(CANAL_CB_SPRITE_OFFSET), 10, 3)).toBe(13);
  });

  it('leaves the offset alone on CALLBACK_FAILED, even with the mask set', () => {
    expect(canalSpriteOffset(withMask(CANAL_CB_SPRITE_OFFSET), 10, CALLBACK_FAILED)).toBe(10);
  });

  it('never asks — leaves the offset alone — when the mask bit is clear', () => {
    // A non-failed callback value would change the result if the mask were
    // consulted; since it is not set, the offset must be unchanged regardless.
    expect(canalSpriteOffset(withMask(0), 10, 3)).toBe(10);
  });

  it('adding can wrap past 32 bits and is masked back to a uint32', () => {
    expect(canalSpriteOffset(withMask(CANAL_CB_SPRITE_OFFSET), 0xfffffffe, 4)).toBe(2);
  });
});

describe('N2 the flat-sprite fallback — two independent levels (water_cmd.cpp:802-814)', () => {
  const withFlag = (flags: number): CanalProperties => ({ callbackMask: 0, flags });

  it('uses the built-in sprite when CFF_HAS_FLAT_SPRITE is unset, even if the GRF has one', () => {
    expect(flatWaterSprite(1000, withFlag(0), 2000)).toBe(1000);
  });

  it('uses the GRF sprite when the flag is set and the GRF returned one', () => {
    expect(flatWaterSprite(1000, withFlag(CFF_HAS_FLAT_SPRITE), 2000)).toBe(2000);
  });

  it('falls back to the built-in sprite when the flag is set but the GRF returned 0', () => {
    // "0" is GetCanalSprite's own fallback for a missing/empty group — a
    // second, independent fallback layered on top of the flag check.
    expect(flatWaterSprite(1000, withFlag(CFF_HAS_FLAT_SPRITE), 0)).toBe(1000);
  });
});
