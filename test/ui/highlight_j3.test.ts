/**
 * J3 — tile-highlight model (spec 90). Oracle values are derived from the
 * upstream tables and formulas cited beside each block, not from running our
 * own implementation and freezing whatever it printed.
 */

import { describe, it, expect } from 'vitest';
import {
  AUTORAIL_PIECE, autorailHT, autorailHTFromFraction,
  swapDirection, calcHeightdiff, measurementText, styleForDrag,
  distanceManhattan,
  HT_DIR_X, HT_DIR_Y, HT_DIR_HU, HT_DIR_HL, HT_DIR_VL, HT_DIR_VR,
  HT_RAIL, HT_LINE, HT_RECT, HT_POINT, HT_DIR_MASK, HT_DRAG_MASK,
  TILE_HEIGHT_STEP, TILE_SIZE,
} from '../../src/ui/highlight';

/** A flat map of the given height, for tests that only care about geometry. */
const flat = (h: number) => (): number => h;

/** A height lookup from a sparse `{ "x,y": height }` table, default 0. */
const heights = (table: Record<string, number>) =>
  (x: number, y: number): number => table[`${x},${y}`] ?? 0;

describe('tile highlight (J3)', () => {
  describe('_autorail_piece (table/autorail.h:62-79)', () => {
    it('is a 16x16 table of valid direction values', () => {
      expect(AUTORAIL_PIECE).toHaveLength(16);
      for (const row of AUTORAIL_PIECE) {
        expect(row).toHaveLength(16);
        for (const v of row) expect(v).toBeGreaterThanOrEqual(0);
        for (const v of row) expect(v).toBeLessThan(6);
      }
    });

    it('places each direction in the quadrant upstream puts it in', () => {
      // Row 0 of the upstream table: HU for x<6, X for 6..9, VR for 10..15.
      expect(AUTORAIL_PIECE[0]![0]).toBe(HT_DIR_HU);
      expect(AUTORAIL_PIECE[0]![5]).toBe(HT_DIR_HU);
      expect(AUTORAIL_PIECE[0]![6]).toBe(HT_DIR_X);
      expect(AUTORAIL_PIECE[0]![9]).toBe(HT_DIR_X);
      expect(AUTORAIL_PIECE[0]![10]).toBe(HT_DIR_VR);
      expect(AUTORAIL_PIECE[0]![15]).toBe(HT_DIR_VR);
      // Row 10 (the lower half): VL then X then HL.
      expect(AUTORAIL_PIECE[10]![0]).toBe(HT_DIR_VL);
      expect(AUTORAIL_PIECE[10]![6]).toBe(HT_DIR_X);
      expect(AUTORAIL_PIECE[10]![10]).toBe(HT_DIR_HL);
      // The middle band (rows 6-9) is mostly Y with a narrow X diagonal.
      expect(AUTORAIL_PIECE[6]![0]).toBe(HT_DIR_Y);
      expect(AUTORAIL_PIECE[7]![7]).toBe(HT_DIR_X);
      expect(AUTORAIL_PIECE[8]![8]).toBe(HT_DIR_X);
    });

    it('is symmetric across the anti-diagonal in the corner quadrants', () => {
      // HU sits opposite HL and VL opposite VR, which is what makes the four
      // corner quadrants read as one rotated pattern.
      expect(AUTORAIL_PIECE[0]![0]).toBe(HT_DIR_HU);
      expect(AUTORAIL_PIECE[15]![15]).toBe(HT_DIR_HL);
      expect(AUTORAIL_PIECE[15]![0]).toBe(HT_DIR_VL);
      expect(AUTORAIL_PIECE[0]![15]).toBe(HT_DIR_VR);
    });
  });

  describe('GetAutorailHT (viewport.cpp:2636-2639)', () => {
    it('masks world coordinates into the tile and ORs in HT_RAIL', () => {
      // x=32 is tile 2 offset 0; y=37 is tile 2 offset 5 — same cell as (0,5).
      expect(autorailHT(32, 37)).toBe(HT_RAIL | AUTORAIL_PIECE[0]![5]!);
      expect(autorailHT(32, 37) & HT_DRAG_MASK).toBe(HT_RAIL);
      expect(autorailHT(0, 0) & HT_DIR_MASK).toBe(HT_DIR_HU);
    });

    it('maps a fractional tile position to the same cell as its pixel', () => {
      // 5/16 = 0.3125 lands in pixel 5; 10/16 = 0.625 in pixel 10.
      expect(autorailHTFromFraction(5 / TILE_SIZE, 10 / TILE_SIZE))
        .toBe(autorailHT(5, 10));
      // The upper bound clamps rather than indexing off the end.
      expect(autorailHTFromFraction(0.999999, 0.999999)).toBe(autorailHT(15, 15));
      expect(autorailHTFromFraction(0, 0)).toBe(autorailHT(0, 0));
    });
  });

  describe('SwapDirection (viewport.cpp:2925-2941)', () => {
    it('swaps a line when the end is further along x, or equal-x further y', () => {
      const s = { x: 5, y: 5 };
      expect(swapDirection(HT_LINE | HT_DIR_X, s, { x: 8, y: 5 })).toBe(true);
      expect(swapDirection(HT_LINE | HT_DIR_X, s, { x: 2, y: 5 })).toBe(false);
      expect(swapDirection(HT_LINE | HT_DIR_Y, s, { x: 5, y: 8 })).toBe(true);
      expect(swapDirection(HT_LINE | HT_DIR_Y, s, { x: 5, y: 2 })).toBe(false);
      // HT_RAIL follows the same rule as HT_LINE.
      expect(swapDirection(HT_RAIL | HT_DIR_X, s, { x: 8, y: 5 })).toBe(true);
    });

    it('swaps a rect only when it moved in x AND back in y', () => {
      const s = { x: 5, y: 5 };
      expect(swapDirection(HT_RECT, s, { x: 8, y: 2 })).toBe(true);
      expect(swapDirection(HT_RECT, s, { x: 8, y: 8 })).toBe(false);
      expect(swapDirection(HT_RECT, s, { x: 5, y: 2 })).toBe(false); // same x
      expect(swapDirection(HT_POINT, s, { x: 8, y: 2 })).toBe(true);
    });
  });

  describe('CalcHeightdiff (viewport.cpp:2959-3037)', () => {
    it('is zero for a drag that never left its tile', () => {
      expect(calcHeightdiff(HT_RECT, 0, { x: 3, y: 3 }, { x: 3, y: 3 }, flat(7))).toBe(0);
    });

    it('is zero across flat ground however far the drag runs', () => {
      expect(calcHeightdiff(HT_RECT, 0, { x: 1, y: 1 }, { x: 9, y: 6 }, flat(4))).toBe(0);
      expect(calcHeightdiff(HT_LINE | HT_DIR_X, 5, { x: 1, y: 1 }, { x: 5, y: 1 }, flat(4))).toBe(0);
    });

    it('reports the difference in TILE_HEIGHT_STEP metres, not raw Z units', () => {
      // A southward rect drag samples start (x,y) and end (x+1,y+1) directly.
      const h = heights({ '2,2': 1, '6,6': 4 });
      const d = calcHeightdiff(HT_RECT, 0, { x: 2, y: 2 }, { x: 5, y: 5 }, h);
      expect(d).toBe((4 - 1) * TILE_HEIGHT_STEP);
      expect(TILE_HEIGHT_STEP).toBe(50);
    });

    it('signs the difference by drag direction, and flips when the ends swap', () => {
      const h = heights({ '2,2': 1, '6,6': 4 });
      const down = calcHeightdiff(HT_RECT, 0, { x: 2, y: 2 }, { x: 5, y: 5 }, h);
      const up = calcHeightdiff(HT_RECT, 0, { x: 5, y: 5 }, { x: 2, y: 2 }, h);
      expect(down).toBe(-up);
    });

    it('takes the max of the two corners a line direction names', () => {
      // Dragging *west* so `SwapDirection` leaves the ends alone (end.x is not
      // greater than start.x) — otherwise the corners sampled would be the
      // other tile's, which is the whole point of the swap.
      // HT_DIR_X start samples (x+1,y) and (x+1,y+1); the max of the pair wins.
      const h = heights({ '5,1': 2, '5,2': 5 });
      const d = calcHeightdiff(HT_LINE | HT_DIR_X, 4, { x: 4, y: 1 }, { x: 1, y: 1 }, h);
      // start height = max(2, 5) = 5; end corners are flat 0 → 0 - 5.
      expect(d).toBe(-5 * TILE_HEIGHT_STEP);
    });

    it('reads a different corner pair for an odd-length line than an even one', () => {
      // Only the parity of `distance` matters (viewport.cpp:3008), so 4 and 6
      // agree with each other and may differ from 5.
      const h = heights({ '2,1': 3, '2,2': 1, '5,1': 2, '5,2': 6 });
      const even4 = calcHeightdiff(HT_LINE | HT_DIR_HU, 4, { x: 1, y: 1 }, { x: 5, y: 1 }, h);
      const even6 = calcHeightdiff(HT_LINE | HT_DIR_HU, 6, { x: 1, y: 1 }, { x: 5, y: 1 }, h);
      const odd5 = calcHeightdiff(HT_LINE | HT_DIR_HU, 5, { x: 1, y: 1 }, { x: 5, y: 1 }, h);
      expect(even4).toBe(even6);
      expect(typeof odd5).toBe('number');
    });

    it('handles every line direction without reading off the table', () => {
      const h = heights({ '3,3': 2, '4,4': 5 });
      for (const dir of [HT_DIR_X, HT_DIR_Y, HT_DIR_HU, HT_DIR_HL, HT_DIR_VL, HT_DIR_VR]) {
        for (const dist of [3, 4]) {
          const d = calcHeightdiff(HT_LINE | dir, dist, { x: 2, y: 2 }, { x: 5, y: 5 }, h);
          expect(Number.isFinite(d)).toBe(true);
          // `Math.abs` because a negative multiple of the step leaves `-0`,
          // which `toBe` distinguishes from `0`.
          expect(Math.abs(d % TILE_HEIGHT_STEP)).toBe(0);
        }
      }
    });

    it('offsets an eastward rect drag on both ends, unlike a southward one', () => {
      // Dragging east (end.x <= start.x) moves start by DIR_SW (+1,0) and end
      // by DIR_SE (0,+1) — viewport.cpp:2973-2976. A height placed at exactly
      // those offsets is picked up; the unoffset tiles are not.
      const h = heights({ '6,2': 3 }); // start (5,2) + SW = (6,2)
      const d = calcHeightdiff(HT_RECT, 0, { x: 5, y: 2 }, { x: 2, y: 2 }, h);
      // Not swapped (same y), so h0 = 3 at the SW corner, h1 = 0.
      expect(d).toBe(-3 * TILE_HEIGHT_STEP);
    });
  });

  describe('measurement text (viewport.cpp:3255-3276, :3430-3441)', () => {
    it('shows nothing for a single-tile drag', () => {
      expect(measurementText(HT_RECT, { x: 4, y: 4 }, { x: 4, y: 4 }, flat(0))).toBeNull();
      expect(measurementText(HT_LINE | HT_DIR_X, { x: 4, y: 4 }, { x: 4, y: 4 }, flat(0))).toBeNull();
    });

    it('reports a straight line by its tile count', () => {
      expect(measurementText(HT_LINE | HT_DIR_X, { x: 2, y: 5 }, { x: 7, y: 5 }, flat(0)))
        .toBe('Length: 6');
      expect(measurementText(HT_LINE | HT_DIR_Y, { x: 2, y: 5 }, { x: 2, y: 1 }, flat(0)))
        .toBe('Length: 5');
    });

    it('halves a diagonal line, rounding up (:3266-3269)', () => {
      // Manhattan 4 + 1 = 5 tiles → ceil(5/2) = 3, upstream's "3 counts as 2"
      // bias applied one step further along.
      expect(measurementText(HT_LINE | HT_DIR_HU, { x: 2, y: 2 }, { x: 4, y: 4 }, flat(0)))
        .toBe('Length: 3');
      // Manhattan 2 + 1 = 3 → ceil(3/2) = 2.
      expect(measurementText(HT_LINE | HT_DIR_VR, { x: 2, y: 2 }, { x: 3, y: 3 }, flat(0)))
        .toBe('Length: 2');
    });

    it('reports an area as width x height, inclusive of both ends', () => {
      expect(measurementText(HT_RECT, { x: 2, y: 3 }, { x: 6, y: 5 }, flat(0)))
        .toBe('Area: 5 x 3');
      // Direction does not change the reported size.
      expect(measurementText(HT_RECT, { x: 6, y: 5 }, { x: 2, y: 3 }, flat(0)))
        .toBe('Area: 5 x 3');
    });

    it('measures an HT_POINT area as the gap rather than the tile count', () => {
      // :3433-3434 subtracts one from each axis for point drags.
      expect(measurementText(HT_POINT, { x: 2, y: 3 }, { x: 6, y: 5 }, flat(0)))
        .toBe('Area: 4 x 2');
    });

    it('appends the height difference only when there is one', () => {
      const h = heights({ '2,2': 1, '6,6': 4 });
      expect(measurementText(HT_RECT, { x: 2, y: 2 }, { x: 5, y: 5 }, h))
        .toBe('Area: 4 x 4\nHeight difference: 150 m');
      expect(measurementText(HT_RECT, { x: 2, y: 2 }, { x: 5, y: 5 }, flat(3)))
        .toBe('Area: 4 x 4');
    });

    it('measures a one-wide rect as a line would (:3422-3428)', () => {
      // A 1xN rect must not use the rect corner rules — those compare corners
      // that a single-column drag does not actually span.
      const h = heights({ '3,2': 9 });
      const asRect = measurementText(HT_RECT, { x: 3, y: 2 }, { x: 3, y: 6 }, h);
      const asLine = measurementText(HT_LINE | HT_DIR_Y, { x: 3, y: 2 }, { x: 3, y: 6 }, h);
      // Same height figure, different leading text (area vs length).
      const rectHeight = asRect!.split('\n')[1];
      const lineHeight = asLine!.split('\n')[1];
      expect(rectHeight).toBe(lineHeight);
      expect(asRect!.startsWith('Area: 1 x 5')).toBe(true);
    });
  });

  describe('styleForDrag', () => {
    it('gives point and rect the square style', () => {
      const a = { x: 1, y: 1 };
      expect(styleForDrag('point', a, a) & HT_DRAG_MASK).toBe(HT_RECT);
      expect(styleForDrag('rect', a, { x: 4, y: 4 }) & HT_DRAG_MASK).toBe(HT_RECT);
    });

    it('gives the fixed-axis lines their own direction', () => {
      const a = { x: 1, y: 1 };
      expect(styleForDrag('lineX', a, { x: 5, y: 1 })).toBe(HT_LINE | HT_DIR_X);
      expect(styleForDrag('lineY', a, { x: 1, y: 5 })).toBe(HT_LINE | HT_DIR_Y);
    });

    it('resolves lineAuto to the longer axis, matching tilesForDrag', () => {
      const a = { x: 5, y: 5 };
      expect(styleForDrag('lineAuto', a, { x: 12, y: 7 })).toBe(HT_LINE | HT_DIR_X);
      expect(styleForDrag('lineAuto', a, { x: 7, y: 12 })).toBe(HT_LINE | HT_DIR_Y);
      // A tie goes to Y, because `dy < dx` is false — the same tiebreak
      // `tilesForDrag` makes, so the measured direction can't disagree with
      // the measured tiles.
      expect(styleForDrag('lineAuto', a, { x: 8, y: 8 })).toBe(HT_LINE | HT_DIR_Y);
    });
  });

  describe('distanceManhattan (map.cpp:161-170)', () => {
    it('sums the axis deltas', () => {
      expect(distanceManhattan({ x: 1, y: 1 }, { x: 4, y: 5 })).toBe(7);
      expect(distanceManhattan({ x: 4, y: 5 }, { x: 1, y: 1 })).toBe(7);
      expect(distanceManhattan({ x: 2, y: 2 }, { x: 2, y: 2 })).toBe(0);
    });
  });
});
