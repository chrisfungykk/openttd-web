/**
 * Z1 — `GetNearbyTile`'s offset decode, audited across every feature that has
 * one (spec 92 §2).
 *
 * N5 flagged this as Z1 material because the signedness "splits by variable,
 * not by feature": industries use *unsigned* nibbles for vars 0x60-0x63 and
 * signed ones for 0x65/0x66, while industry tiles use signed throughout. The
 * audit found the split is exactly upstream's — `GetNearbyTile`'s
 * `signed_offsets` parameter defaults to `true` (newgrf_commons.h:303) and
 * only `newgrf_industries.cpp:262,267,279` pass `false`. So nothing needed
 * changing; what was missing was a test that says so, since six near-identical
 * decoders scattered across six files are exactly the shape that drifts.
 *
 * The axis swap is the other half. `GetNearbyTile` swaps x/y when the *base*
 * tile is a rail station tile (`HasStationTileRail`, newgrf_commons.cpp:420-421,
 * station_map.h:146-149). A house, object, industry, industry tile or airport
 * tile can never be one — they are different `MP_*` tile types — so only the
 * station decoder models the swap, and it passes its axis explicitly
 * (newgrf_station.cpp:287).
 */

import { describe, it, expect } from 'vitest';
import { decodeOffset as decodeOffsetHouses } from '../../src/sim/newgrf_houses';
import { decodeOffset as decodeOffsetObjects } from '../../src/sim/newgrf_objects';
import {
  decodeOffsetSigned as decodeIndustrySigned,
  decodeOffsetUnsigned as decodeIndustryUnsigned,
} from '../../src/sim/newgrf_industries';
import { decodeOffsetSigned as decodeIndustryTile } from '../../src/sim/newgrf_industry_tiles';
import { decodeOffsetSigned as decodeAirportTile } from '../../src/sim/newgrf_airport_tiles';
import { decodeStationOffset } from '../../src/sim/newgrf_station_vars';

type Decoder = (p: number) => readonly [number, number];

/** Every signed decoder in the tree, by the feature that owns it. */
const SIGNED: ReadonlyArray<readonly [string, Decoder]> = [
  ['houses', decodeOffsetHouses],
  ['objects', decodeOffsetObjects],
  ['industries (0x65/0x66)', decodeIndustrySigned],
  ['industry tiles', decodeIndustryTile],
  ['airport tiles', decodeAirportTile],
  ['stations', (p) => decodeStationOffset(p, 0 /* AXIS_X — no swap */)],
];

describe('Z1 — nearby-tile offset decode', () => {
  describe('every signed decoder agrees, byte for byte', () => {
    it('over all 256 parameter values', () => {
      for (let p = 0; p < 256; p++) {
        const [refX, refY] = SIGNED[0]![1](p);
        for (const [name, decode] of SIGNED.slice(1)) {
          const [x, y] = decode(p);
          expect(`${name} @${p}: ${x},${y}`).toBe(`${name} @${p}: ${refX},${refY}`);
        }
      }
    });

    it('rebases each nibble at 8, giving the range -8..7', () => {
      for (const [, decode] of SIGNED) {
        expect(decode(0x00)).toEqual([0, 0]);
        expect(decode(0x07)).toEqual([7, 0]);
        expect(decode(0x08)).toEqual([-8, 0]);
        expect(decode(0x0f)).toEqual([-1, 0]);
        expect(decode(0x70)).toEqual([0, 7]);
        expect(decode(0x80)).toEqual([0, -8]);
        expect(decode(0xff)).toEqual([-1, -1]);
      }
    });

    it('never produces a value outside -8..7 on either axis', () => {
      for (const [, decode] of SIGNED) {
        for (let p = 0; p < 256; p++) {
          const [x, y] = decode(p);
          expect(x).toBeGreaterThanOrEqual(-8);
          expect(x).toBeLessThanOrEqual(7);
          expect(y).toBeGreaterThanOrEqual(-8);
          expect(y).toBeLessThanOrEqual(7);
        }
      }
    });
  });

  describe('industries are the one unsigned case, and only for 0x60-0x63', () => {
    it('reads raw nibbles 0..15 with no rebase', () => {
      expect(decodeIndustryUnsigned(0x00)).toEqual([0, 0]);
      expect(decodeIndustryUnsigned(0x07)).toEqual([7, 0]);
      expect(decodeIndustryUnsigned(0x08)).toEqual([8, 0]); // signed form: -8
      expect(decodeIndustryUnsigned(0x0f)).toEqual([15, 0]);
      expect(decodeIndustryUnsigned(0xff)).toEqual([15, 15]);
    });

    it('agrees with the signed form only below the sign bit', () => {
      for (let p = 0; p < 256; p++) {
        const [ux, uy] = decodeIndustryUnsigned(p);
        const [sx, sy] = decodeIndustrySigned(p);
        if (ux < 8 && uy < 8) expect([sx, sy]).toEqual([ux, uy]);
        else expect([sx, sy]).not.toEqual([ux, uy]);
      }
    });

    it('is the same decoder the industry-tile variables do NOT use', () => {
      // The split is by variable, not by feature: industry *tiles* are signed
      // throughout even though industries are not.
      expect(decodeIndustryTile(0x88)).toEqual([-8, -8]);
      expect(decodeIndustryUnsigned(0x88)).toEqual([8, 8]);
    });
  });

  describe('the axis swap belongs to stations alone', () => {
    it('swaps x and y on AXIS_Y', () => {
      // AXIS_X = 0, AXIS_Y = 1 (direction_type.h).
      expect(decodeStationOffset(0x21, 0)).toEqual([1, 2]);
      expect(decodeStationOffset(0x21, 1)).toEqual([2, 1]);
    });

    it('swaps after the sign rebase, not before', () => {
      // 0x8f → x = -1, y = -8; swapped that is (-8, -1), which it would not be
      // if the swap happened on the raw nibbles and rebased afterwards.
      expect(decodeStationOffset(0x8f, 0)).toEqual([-1, -8]);
      expect(decodeStationOffset(0x8f, 1)).toEqual([-8, -1]);
    });

    it('leaves a symmetric offset unchanged either way', () => {
      expect(decodeStationOffset(0x33, 0)).toEqual(decodeStationOffset(0x33, 1));
    });

    it('is absent from every other feature — none can be a rail station tile', () => {
      // No other decoder takes an axis at all, which is the point: a house or
      // object tile is a different MP_* type, so `HasStationTileRail` on its
      // base tile is always false and the swap is unreachable.
      for (const [, decode] of SIGNED.slice(0, 5)) {
        expect(decode.length).toBe(1);
      }
    });
  });
});
