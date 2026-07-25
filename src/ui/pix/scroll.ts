/**
 * Pixel widget engine — scrollbar model (UI-I3). A faithful port of OTTD's
 * Scrollbar (widget_type.h / widget.cpp): a list has `count` items, a viewport
 * shows `cap` rows, and `pos` is the top visible item. The maths — clamp,
 * wheel-step, visible range, row-from-click, and thumb geometry — are pure and
 * unit-tested independent of the canvas; window.ts drives the interaction.
 *
 * References: widget.cpp Scrollbar::GetScrolledRowFromWidget (row = click/rowH +
 * pos, INVALID past count) and NWidgetScrollbar thumb sizing (slider size
 * proportional to cap/count, position proportional to pos/max).
 */

/** Minimum thumb length in px so a huge list still leaves a draggable grip. */
export const MIN_THUMB = 8;

export interface ScrollState {
  /** Total number of list items. */
  count: number;
  /** Visible capacity (rows that fit in the viewport). */
  cap: number;
  /** Index of the top visible item. */
  pos: number;
}

/** The largest valid top position (0 when everything fits). */
export function maxScroll(count: number, cap: number): number {
  return Math.max(0, count - cap);
}

/** Clamp a top position into [0, maxScroll]. */
export function clampScroll(pos: number, count: number, cap: number): number {
  return Math.min(Math.max(0, pos), maxScroll(count, cap));
}

/** Advance the top position by `delta` rows, clamped. */
export function scrollByRows(
  pos: number,
  delta: number,
  count: number,
  cap: number,
): number {
  return clampScroll(pos + delta, count, cap);
}

/** A wheel event's row delta: one notch = `step` rows in the scroll direction. */
export function wheelDeltaToRows(deltaY: number, step = 3): number {
  if (deltaY === 0) return 0;
  return deltaY > 0 ? step : -step;
}

/** The half-open range [start, end) of item indices currently visible. */
export function visibleRange(
  pos: number,
  cap: number,
  count: number,
): [number, number] {
  const start = clampScroll(pos, count, cap);
  return [start, Math.min(count, start + cap)];
}

/**
 * The item index under a click at `clickY`, or null if outside the list or past
 * the last item (widget.cpp GetScrolledRowFromWidget: INVALID_ROW past count).
 */
export function rowFromY(
  clickY: number,
  panelTop: number,
  rowH: number,
  pos: number,
  count: number,
): number | null {
  if (rowH <= 0 || clickY < panelTop) return null;
  const row = Math.floor((clickY - panelTop) / rowH) + pos;
  return row >= 0 && row < count ? row : null;
}

/** Thumb (slider) geometry within a track of `trackPx`: top offset + length. */
export function thumbMetrics(
  count: number,
  cap: number,
  pos: number,
  trackPx: number,
): { y: number; h: number } {
  if (count <= cap || count <= 0 || trackPx <= 0) return { y: 0, h: trackPx };
  const h = Math.min(trackPx, Math.max(MIN_THUMB, Math.round((trackPx * cap) / count)));
  const maxY = trackPx - h;
  const max = maxScroll(count, cap);
  const y = max > 0 ? Math.round((maxY * clampScroll(pos, count, cap)) / max) : 0;
  return { y, h };
}

/** Invert a thumb drag: the top position for a thumb dragged to `thumbY` px. */
export function posFromThumbY(
  thumbY: number,
  count: number,
  cap: number,
  trackPx: number,
): number {
  const { h } = thumbMetrics(count, cap, 0, trackPx);
  const maxY = trackPx - h;
  if (maxY <= 0) return 0;
  const frac = Math.min(Math.max(0, thumbY), maxY) / maxY;
  return clampScroll(Math.round(frac * maxScroll(count, cap)), count, cap);
}
