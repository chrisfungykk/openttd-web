/**
 * Pure viewport place-method tile geometry (integer-only, no DOM/render/sim).
 * Ports ViewportPlaceMethod / VpSelectTilesWithMethod (viewport.cpp:3291-3450)
 * + OrthogonalTileIterator (tilearea_type.h:168-215). Spec docs/spec/31-build-tools.md §1.
 * Works in tile coordinates (the app's TilePicker yields whole tiles).
 */

export type PlaceMethod = 'point' | 'lineX' | 'lineY' | 'lineAuto' | 'rect';

export interface Tile {
  x: number;
  y: number;
}

/** Inclusive integer line from a to b (either direction). */
function lineTiles(a: number, b: number, make: (v: number) => Tile): Tile[] {
  const step = b >= a ? 1 : -1;
  const out: Tile[] = [];
  for (let v = a; ; v += step) {
    out.push(make(v));
    if (v === b) break;
  }
  return out;
}

/**
 * Tiles covered by a drag from (x0,y0) to (x1,y1) under a place method.
 * - point: the start tile only.
 * - lineX: vary x over [x0..x1], y fixed = y0.
 * - lineY: vary y over [y0..y1], x fixed = x0.
 * - lineAuto: pick the longer axis (|dy| < |dx| → lineX, else lineY).
 * - rect: inclusive W×H box, row-major (y outer, x inner).
 */
export function tilesForDrag(
  method: PlaceMethod,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
): Tile[] {
  switch (method) {
    case 'point':
      return [{ x: x0, y: y0 }];
    case 'lineX':
      return lineTiles(x0, x1, (x) => ({ x, y: y0 }));
    case 'lineY':
      return lineTiles(y0, y1, (y) => ({ x: x0, y }));
    case 'lineAuto': {
      const dx = Math.abs(x1 - x0);
      const dy = Math.abs(y1 - y0);
      return dy < dx
        ? tilesForDrag('lineX', x0, y0, x1, y1)
        : tilesForDrag('lineY', x0, y0, x1, y1);
    }
    case 'rect': {
      const minX = Math.min(x0, x1);
      const maxX = Math.max(x0, x1);
      const minY = Math.min(y0, y1);
      const maxY = Math.max(y0, y1);
      const out: Tile[] = [];
      for (let y = minY; y <= maxY; y++) {
        for (let x = minX; x <= maxX; x++) out.push({ x, y });
      }
      return out;
    }
    default: {
      const never: never = method;
      throw new Error(`unknown place method ${String(never)}`);
    }
  }
}
