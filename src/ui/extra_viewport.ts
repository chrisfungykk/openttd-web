/**
 * Extra-viewport model (U6, spec 52 §1) — pure.
 *
 * `ExtraViewportWindow` (viewport_gui.cpp:36-110, widgets
 * `viewport_widget.h:14-21`) is a second viewport with its own scroll position
 * and zoom, plus two buttons that move a location between it and the main view.
 *
 * Ours draws the minimap rather than a second 3D render (spec 52 §4), but the
 * state and the transfer semantics are upstream's.
 */

export interface ViewportState {
  /** Tile the view is centred on. */
  cx: number;
  cy: number;
  /** Tiles across the window's width. Smaller = zoomed in. */
  zoom: number;
}

/** Zoom bounds: at most the whole map, at least an 8-tile window. */
export const MIN_ZOOM_TILES = 8;

export function defaultViewport(mapSize: number): ViewportState {
  return { cx: mapSize >> 1, cy: mapSize >> 1, zoom: mapSize };
}

/**
 * `DoZoomInOutWindow` (viewport_gui.cpp:79-80) — one step is a factor of two.
 * `dir` is `-1` in, `+1` out, matching our camera's `zoomStep`.
 */
export function zoomStep(v: ViewportState, dir: -1 | 1, mapSize: number): ViewportState {
  const zoom = dir < 0 ? v.zoom / 2 : v.zoom * 2;
  return { ...v, zoom: Math.min(Math.max(Math.round(zoom), MIN_ZOOM_TILES), mapSize) };
}

/** Whether each zoom button is disabled at this zoom (viewport_gui.cpp:61). */
export function zoomDisabled(
  v: ViewportState, mapSize: number,
): { in: boolean; out: boolean } {
  return { in: v.zoom <= MIN_ZOOM_TILES, out: v.zoom >= mapSize };
}

/** Re-centre, clamped to the map. */
export function scrollTo(
  v: ViewportState, cx: number, cy: number, mapSize: number,
): ViewportState {
  return {
    ...v,
    cx: Math.min(Math.max(Math.round(cx), 0), mapSize - 1),
    cy: Math.min(Math.max(Math.round(cy), 0), mapSize - 1),
  };
}

/**
 * The tile rect this viewport covers, clamped to the map — what the minimap
 * blit samples and what the view box is drawn from.
 */
export function viewRect(
  v: ViewportState, mapSize: number,
): { left: number; top: number; right: number; bottom: number } {
  const half = v.zoom / 2;
  return {
    left: Math.max(0, Math.round(v.cx - half)),
    top: Math.max(0, Math.round(v.cy - half)),
    right: Math.min(mapSize - 1, Math.round(v.cx + half)),
    bottom: Math.min(mapSize - 1, Math.round(v.cy + half)),
  };
}

/**
 * A click at `(px, py)` within a `w × h` window body → the tile under it.
 * The inverse of the blit's own mapping, so click-to-scroll lands where the
 * user pointed.
 */
export function tileAt(
  v: ViewportState, px: number, py: number, w: number, h: number, mapSize: number,
): { x: number; y: number } {
  const r = viewRect(v, mapSize);
  const spanX = Math.max(1, r.right - r.left);
  const spanY = Math.max(1, r.bottom - r.top);
  return {
    x: Math.min(Math.max(Math.round(r.left + (px / Math.max(1, w)) * spanX), 0), mapSize - 1),
    y: Math.min(Math.max(Math.round(r.top + (py / Math.max(1, h)) * spanY), 0), mapSize - 1),
  };
}

/** Caption — `STR_EXTRA_VIEWPORT_TITLE` is 1-based (viewport_gui.cpp:69). */
export function viewportTitle(index: number): string {
  return `Viewport ${index + 1}`;
}
