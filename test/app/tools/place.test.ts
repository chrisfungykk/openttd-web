/**
 * Viewport place-method oracles (spec docs/spec/31-build-tools.md §1).
 * Tile-coordinate geometry mirrors VpSelectTilesWithMethod + OrthogonalTileIterator.
 */
import { describe, it, expect } from 'vitest';
import { tilesForDrag } from '../../../src/app/tools/place';

const xs = (t: { x: number; y: number }[]) => t.map((p) => `${p.x},${p.y}`);

describe('tilesForDrag', () => {
  it('point = single start tile', () => {
    expect(tilesForDrag('point', 3, 4, 9, 9)).toEqual([{ x: 3, y: 4 }]);
  });

  it('lineX varies x, y fixed = y0, inclusive', () => {
    expect(xs(tilesForDrag('lineX', 2, 5, 6, 5))).toEqual([
      '2,5', '3,5', '4,5', '5,5', '6,5',
    ]);
  });

  it('lineY varies y, x fixed = x0', () => {
    expect(xs(tilesForDrag('lineY', 2, 5, 2, 8))).toEqual(['2,5', '2,6', '2,7', '2,8']);
  });

  it('reversed line drags enumerate from the start', () => {
    expect(xs(tilesForDrag('lineX', 6, 5, 2, 5))).toEqual([
      '6,5', '5,5', '4,5', '3,5', '2,5',
    ]);
  });

  it('lineAuto picks the longer axis (dx>dy → lineX)', () => {
    expect(xs(tilesForDrag('lineAuto', 2, 5, 6, 7))).toEqual([
      '2,5', '3,5', '4,5', '5,5', '6,5',
    ]);
  });

  it('lineAuto tie prefers Y (upstream `<`)', () => {
    expect(xs(tilesForDrag('lineAuto', 2, 5, 5, 8))).toEqual(['2,5', '2,6', '2,7', '2,8']);
  });

  it('rect = inclusive W×H box, row-major', () => {
    expect(xs(tilesForDrag('rect', 1, 1, 2, 3))).toEqual([
      '1,1', '2,1', '1,2', '2,2', '1,3', '2,3',
    ]);
  });

  it('rect normalises reversed corners', () => {
    expect(tilesForDrag('rect', 2, 3, 1, 1)).toHaveLength(6);
    expect(xs(tilesForDrag('rect', 2, 3, 1, 1))).toEqual(xs(tilesForDrag('rect', 1, 1, 2, 3)));
  });
});
