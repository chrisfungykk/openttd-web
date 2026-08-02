/**
 * J3: the tile-highlight model — `HighLightStyle` and the drag measurement
 * upstream shows while you hold the mouse down (`viewport.cpp`). Pure and
 * DOM-free: everything here is integer arithmetic over tile coordinates and a
 * caller-supplied height lookup, so it is testable without a renderer.
 *
 * Ported from ref/openttd @ 15.3 (14ec60f2):
 *  - `HighLightStyle` — tilehighlight_type.h:19-41
 *  - `_autorail_piece` 16x16 pixel→direction table — table/autorail.h:62-79
 *  - `GetAutorailHT` — viewport.cpp:2636-2639
 *  - `SwapDirection` — viewport.cpp:2925-2941
 *  - `CalcHeightdiff` — viewport.cpp:2959-3037
 *  - the measurement strings and their bias rules — viewport.cpp:3255-3276
 *    (length), :3430-3441 (area); `STR_MEASURE_*`, lang/english.txt:322-325
 *
 * Spec: docs/spec/90-tile-highlight.md.
 */

/** `HighLightStyle` (tilehighlight_type.h:19-41). Values are upstream's. */
export const HT_NONE = 0x000;
export const HT_LINE = 0x008;
export const HT_RECT = 0x010;
export const HT_POINT = 0x020;
export const HT_SPECIAL = 0x030;
export const HT_DRAG = 0x040;
export const HT_RAIL = 0x080;
export const HT_VEHICLE = 0x100;
export const HT_DIAGONAL = 0x200;
/** Mask selecting the drag *type* bits (tilehighlight_type.h). */
export const HT_DRAG_MASK = 0x0f8;
/** Mask selecting the direction bits packed into the low nibble. */
export const HT_DIR_MASK = 0x7;

/** Direction sub-values, packed into a style's low bits. */
export const HT_DIR_X = 0;
export const HT_DIR_Y = 1;
export const HT_DIR_HU = 2;
export const HT_DIR_HL = 3;
export const HT_DIR_VL = 4;
export const HT_DIR_VR = 5;
export const HT_DIR_END = 6;

export type HighLightStyle = number;

/** Tile size in world units — `TILE_SIZE` (tile_type.h:15). */
export const TILE_SIZE = 16;
/** `TILE_UNIT_MASK` (tile_type.h:16) — masks the inner-tile coordinate. */
export const TILE_UNIT_MASK = TILE_SIZE - 1;
/** `TILE_HEIGHT_STEP` (viewport_func.h:21) — one Z unit displays as 50 m. */
export const TILE_HEIGHT_STEP = 50;

const X = HT_DIR_X, Y = HT_DIR_Y, HU = HT_DIR_HU;
const HL = HT_DIR_HL, VL = HT_DIR_VL, VR = HT_DIR_VR;

/**
 * `_autorail_piece` (table/autorail.h:62-79) — maps each pixel of a 16x16 tile
 * to the autorail direction that pixel selects. (0,0) is the tile's top
 * corner, (16,16) the bottom. Rows are x, columns y, matching upstream's
 * `_autorail_piece[x & MASK][y & MASK]` indexing order at viewport.cpp:2638.
 */
export const AUTORAIL_PIECE: readonly (readonly number[])[] = [
  [HU, HU, HU, HU, HU, HU, X, X, X, X, VR, VR, VR, VR, VR, VR],
  [HU, HU, HU, HU, HU, HU, X, X, X, X, VR, VR, VR, VR, VR, VR],
  [HU, HU, HU, HU, HU, HU, X, X, X, X, VR, VR, VR, VR, VR, VR],
  [HU, HU, HU, HU, HU, HU, X, X, X, X, VR, VR, VR, VR, VR, VR],
  [HU, HU, HU, HU, HU, HU, X, X, X, X, VR, VR, VR, VR, VR, VR],
  [HU, HU, HU, HU, HU, HU, X, X, X, X, VR, VR, VR, VR, VR, VR],
  [Y, Y, Y, Y, Y, Y, X, X, X, Y, Y, Y, Y, Y, Y, Y],
  [Y, Y, Y, Y, Y, Y, Y, X, Y, Y, Y, Y, Y, Y, Y, Y],
  [Y, Y, Y, Y, Y, Y, Y, Y, X, Y, Y, Y, Y, Y, Y, Y],
  [Y, Y, Y, Y, Y, Y, Y, X, X, X, Y, Y, Y, Y, Y, Y],
  [VL, VL, VL, VL, VL, VL, X, X, X, X, HL, HL, HL, HL, HL, HL],
  [VL, VL, VL, VL, VL, VL, X, X, X, X, HL, HL, HL, HL, HL, HL],
  [VL, VL, VL, VL, VL, VL, X, X, X, X, HL, HL, HL, HL, HL, HL],
  [VL, VL, VL, VL, VL, VL, X, X, X, X, HL, HL, HL, HL, HL, HL],
  [VL, VL, VL, VL, VL, VL, X, X, X, X, HL, HL, HL, HL, HL, HL],
  [VL, VL, VL, VL, VL, VL, X, X, X, X, HL, HL, HL, HL, HL, HL],
];

/**
 * `GetAutorailHT` (viewport.cpp:2636-2639): the autorail highlight for a world
 * position, from the sub-tile pixel it lands on. `x`/`y` are world units
 * (tile * TILE_SIZE + offset), exactly as upstream passes them.
 */
export function autorailHT(x: number, y: number): HighLightStyle {
  return HT_RAIL | AUTORAIL_PIECE[x & TILE_UNIT_MASK]![y & TILE_UNIT_MASK]!;
}

/**
 * The same thing from a *fractional* tile position, which is what a 3D
 * raycast produces: `fx`/`fy` in [0,1) within the tile. Upstream never needs
 * this because its viewport hands it pixels; ours converts at the boundary so
 * the table itself stays untouched.
 */
export function autorailHTFromFraction(fx: number, fy: number): HighLightStyle {
  const px = Math.min(TILE_UNIT_MASK, Math.max(0, Math.floor(fx * TILE_SIZE)));
  const py = Math.min(TILE_UNIT_MASK, Math.max(0, Math.floor(fy * TILE_SIZE)));
  return HT_RAIL | AUTORAIL_PIECE[px]![py]!;
}

export interface TileXY { x: number; y: number }

/**
 * `SwapDirection` (viewport.cpp:2925-2941). Dragging a rectangle south-to-north
 * is the same shape as north-to-south with the ends swapped, so the height
 * lookup below only ever has to handle one orientation per style.
 */
export function swapDirection(style: HighLightStyle, start: TileXY, end: TileXY): boolean {
  switch (style & HT_DRAG_MASK) {
    case HT_RAIL:
    case HT_LINE:
      return end.x > start.x || (end.x === start.x && end.y > start.y);
    case HT_RECT:
    case HT_POINT:
      return end.x !== start.x && end.y < start.y;
    default:
      return false;
  }
}

/** `flip_style_direction` (viewport.cpp:2984-2986). */
const FLIP_STYLE_DIRECTION: readonly number[] = [
  HT_DIR_X, HT_DIR_Y, HT_DIR_HL, HT_DIR_HU, HT_DIR_VR, HT_DIR_VL,
];

/** `start_heightdiff_line_by_dir` (viewport.cpp:2987-2994), as [dx,dy] pairs. */
const START_HEIGHTDIFF: readonly (readonly [TileXY, TileXY])[] = [
  [{ x: 1, y: 0 }, { x: 1, y: 1 }], // HT_DIR_X
  [{ x: 0, y: 1 }, { x: 1, y: 1 }], // HT_DIR_Y
  [{ x: 1, y: 0 }, { x: 0, y: 0 }], // HT_DIR_HU
  [{ x: 1, y: 0 }, { x: 1, y: 1 }], // HT_DIR_HL
  [{ x: 1, y: 0 }, { x: 1, y: 1 }], // HT_DIR_VL
  [{ x: 0, y: 1 }, { x: 1, y: 1 }], // HT_DIR_VR
];

/** `end_heightdiff_line_by_dir` (viewport.cpp:2995-3002). */
const END_HEIGHTDIFF: readonly (readonly [TileXY, TileXY])[] = [
  [{ x: 0, y: 1 }, { x: 0, y: 0 }], // HT_DIR_X
  [{ x: 1, y: 0 }, { x: 0, y: 0 }], // HT_DIR_Y
  [{ x: 0, y: 1 }, { x: 0, y: 0 }], // HT_DIR_HU
  [{ x: 1, y: 1 }, { x: 0, y: 1 }], // HT_DIR_HL
  [{ x: 1, y: 0 }, { x: 0, y: 0 }], // HT_DIR_VL
  [{ x: 0, y: 0 }, { x: 0, y: 1 }], // HT_DIR_VR
];

/** A tile-height lookup, clamped by the caller to its own map bounds. */
export type HeightAt = (x: number, y: number) => number;

/**
 * `CalcHeightdiff` (viewport.cpp:2959-3037), in metres (`TILE_HEIGHT_STEP`).
 *
 * The lookup tables exist because "the height difference of a drag" depends on
 * *which corners* the drag's ends touch, and that differs per direction: a
 * horizontal autorail from a tile's bottom to another's top compares the SW/S
 * corners against the SE/N ones. `distance` matters only for line styles, and
 * only for its parity — an odd-length line ends on the opposite side of its
 * tile from an even one, which is what the second `flip_style_direction`
 * application corrects.
 */
export function calcHeightdiff(
  style: HighLightStyle,
  distance: number,
  start: TileXY,
  end: TileXY,
  heightAt: HeightAt,
): number {
  if (start.x === end.x && start.y === end.y) return 0;
  const swap = swapDirection(style, start, end);
  let s = swap ? end : start;
  let e = swap ? start : end;

  let h0: number;
  let h1: number;
  const drag = style & HT_DRAG_MASK;
  if (drag === HT_RECT || drag === HT_POINT) {
    if (drag === HT_RECT) {
      // Which way the rectangle was dragged is readable from the X ordering
      // (viewport.cpp:2968-2977): south leaves the start alone, east moves both.
      if (e.x > s.x) {
        e = { x: e.x + 1, y: e.y + 1 }; // DIR_S
      } else {
        s = { x: s.x + 1, y: s.y }; // DIR_SW
        e = { x: e.x, y: e.y + 1 }; // DIR_SE
      }
    }
    h0 = heightAt(s.x, s.y);
    h1 = heightAt(e.x, e.y);
  } else {
    let dir = style & HT_DIR_MASK;
    const parity = distance % 2;
    if (swap && parity === 0) dir = FLIP_STYLE_DIRECTION[dir]!;

    const cornerMax = (t: TileXY, pair: readonly [TileXY, TileXY]): number =>
      Math.max(heightAt(t.x + pair[0].x, t.y + pair[0].y), heightAt(t.x + pair[1].x, t.y + pair[1].y));

    h0 = cornerMax(s, START_HEIGHTDIFF[dir]!);
    if (parity === 0) dir = FLIP_STYLE_DIRECTION[dir]!;
    h1 = cornerMax(e, END_HEIGHTDIFF[dir]!);
  }

  if (swap) { const t = h0; h0 = h1; h1 = t; }
  return (h1 - h0) * TILE_HEIGHT_STEP;
}

/** Manhattan tile distance (`DistanceManhattan`, map.cpp:161-170). */
export function distanceManhattan(a: TileXY, b: TileXY): number {
  return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
}

/** `CeilDiv` (math_func.hpp) — integer division rounding up. */
function ceilDiv(a: number, b: number): number {
  return Math.floor((a + b - 1) / b);
}

/**
 * The measurement tooltip upstream shows during a drag (viewport.cpp:3255-3276
 * for lines, :3430-3441 for areas), or null when there is nothing to say.
 *
 * `STR_MEASURE_LENGTH` / `STR_MEASURE_AREA` and their `_HEIGHTDIFF` variants
 * (lang/english.txt:322-325). Two upstream rules are easy to get wrong and are
 * ported rather than approximated:
 *
 *  - a length of 1 shows **nothing** (:3260-3261) — a one-tile drag has no
 *    measurement worth a tooltip;
 *  - diagonal (non-X/Y) lines halve their tile count, rounding **up**
 *    (:3266-3269): two tiles of a diagonal read as length 1, and upstream's own
 *    comment says counting 3 as 2 "feels more natural".
 */
export function measurementText(
  style: HighLightStyle,
  start: TileXY,
  end: TileXY,
  heightAt: HeightAt,
): string | null {
  const drag = style & HT_DRAG_MASK;

  if (drag === HT_RECT || drag === HT_POINT) {
    const dx = Math.abs(end.x - start.x) + 1;
    const dy = Math.abs(end.y - start.y) + 1;
    if (dx === 1 && dy === 1) return null;
    // A rectangle that is actually a single row or column measures its height
    // as a *line* would (:3422-3428) — the rect corner rules would compare the
    // wrong pair of corners for a 1-wide drag.
    let hstyle = style;
    if (drag === HT_RECT) {
      if (dx === 1) hstyle = HT_LINE | HT_DIR_Y;
      else if (dy === 1) hstyle = HT_LINE | HT_DIR_X;
    }
    const heightdiff = calcHeightdiff(hstyle, 0, start, end, heightAt);
    // HT_POINT drags measure the *gap* rather than the tile count (:3433-3434).
    const w = dx - (drag === HT_POINT ? 1 : 0);
    const h = dy - (drag === HT_POINT ? 1 : 0);
    return heightdiff === 0
      ? `Area: ${w} x ${h}`
      : `Area: ${w} x ${h}\nHeight difference: ${heightdiff} m`;
  }

  let distance = distanceManhattan(start, end) + 1;
  if (distance === 1) return null;
  const heightdiff = calcHeightdiff(style, distance, start, end, heightAt);
  const dir = style & HT_DIR_MASK;
  if (dir !== HT_DIR_X && dir !== HT_DIR_Y) distance = ceilDiv(distance, 2);
  return heightdiff === 0
    ? `Length: ${distance}`
    : `Length: ${distance}\nHeight difference: ${heightdiff} m`;
}

/**
 * The highlight style a drag under one of our place methods produces. Our tool
 * layer works in whole tiles from a 3D raycast rather than upstream's pixel
 * viewport, so the mapping is stated here once instead of being rederived at
 * each call site (spec 31 §1 for the place methods themselves).
 *
 * `lineAuto` is the only interesting one: it resolves to whichever axis the
 * drag is longer along, which is the same choice `tilesForDrag` makes, so the
 * measured direction and the measured tiles cannot disagree.
 */
export function styleForDrag(
  method: 'point' | 'lineX' | 'lineY' | 'lineAuto' | 'rect',
  start: TileXY,
  end: TileXY,
): HighLightStyle {
  switch (method) {
    case 'point':
      return HT_RECT; // a single tile is still drawn as a square
    case 'rect':
      return HT_RECT;
    case 'lineX':
      return HT_LINE | HT_DIR_X;
    case 'lineY':
      return HT_LINE | HT_DIR_Y;
    case 'lineAuto':
      return Math.abs(end.y - start.y) < Math.abs(end.x - start.x)
        ? HT_LINE | HT_DIR_X
        : HT_LINE | HT_DIR_Y;
  }
}
