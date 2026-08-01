/**
 * Link-graph overlay model (S2, spec 56) — pure.
 *
 * Ports `LinkGraphOverlay` (linkgraph_gui.cpp): the twelve-bucket colour scale
 * (`:297-301`), the 90°-offset line geometry (`:302-315`) and the station-dot
 * radius (`:322-345`).
 *
 * Geometry is produced in **tile** coordinates; the smallmap window maps them
 * to canvas pixels with the same transform it uses for tiles, so the overlay
 * follows its zoom for free and the maths stay testable.
 */

/** `LINK_COLOURS` (linkgraph_gui.cpp:33-80) as DOS palette indices. */
export const LINK_COLOUR_INDICES: readonly (readonly number[])[] = [
  [0x0f, 0xd1, 0xd0, 0x57, 0x55, 0x53, 0xbf, 0xbd, 0xba, 0xb9, 0xb7, 0xb5],
  [0x0f, 0xd1, 0xd0, 0x57, 0x55, 0x53, 0x96, 0x95, 0x94, 0x93, 0x92, 0x91],
  [0x0f, 0x0b, 0x09, 0x07, 0x05, 0x03, 0xbf, 0xbd, 0xba, 0xb9, 0xb7, 0xb5],
  [0x0f, 0x0b, 0x0a, 0x09, 0x08, 0x07, 0x06, 0x05, 0x04, 0x03, 0x02, 0x01],
];

/** Number of buckets — `lengthof(LINK_COLOURS[0])`. */
export const NUM_LINK_BUCKETS = 12;

/**
 * `DrawContent`'s bucket arithmetic (linkgraph_gui.cpp:299-300):
 *
 * ```
 * usage_or_plan = min(capacity * 2 + 1, usage)
 * index         = usage_or_plan * 12 / (capacity * 2 + 2)
 * ```
 *
 * The `capacity * 2` denominator is why a link only reaches the top bucket at
 * *twice* its capacity, and the `+2` is what makes a zero-capacity link safe to
 * divide by.
 */
export function linkColourIndex(capacity: number, usage: number): number {
  const cap = Math.max(0, Math.trunc(capacity));
  const usageOrPlan = Math.min(cap * 2 + 1, Math.max(0, Math.trunc(usage)));
  const idx = Math.trunc((usageOrPlan * NUM_LINK_BUCKETS) / (cap * 2 + 2));
  return Math.min(idx, NUM_LINK_BUCKETS - 1);
}

/** `Usage()` (linkgraph_gui.h:27) — `planned` is always 0 for us (spec 56 §5). */
export function linkUsage(usage: number, planned = 0): number {
  return Math.max(usage, planned);
}

/** The palette index for a link, given the chosen `gui.linkgraph_colours`. */
export function linkColour(
  capacity: number, usage: number, palette = 0,
): number {
  const table = LINK_COLOUR_INDICES[palette] ?? LINK_COLOUR_INDICES[0]!;
  return table[linkColourIndex(capacity, usage)]!;
}

/**
 * The 90° offset that keeps the two directions of a link from hiding each other
 * (linkgraph_gui.cpp:305-313). `side` is upstream's road-side setting; ours is
 * fixed left-hand (-1), matching our single road-side model.
 */
export function linkOffset(
  ax: number, ay: number, bx: number, by: number, width: number, side = -1,
): { dx: number; dy: number } {
  if (Math.abs(ax - bx) < Math.abs(ay - by)) {
    return { dx: (ay > by ? 1 : -1) * side * width, dy: 0 };
  }
  return { dx: 0, dy: (ax < bx ? 1 : -1) * side * width };
}

/**
 * Station dot radius (linkgraph_gui.cpp:331):
 * `width*2 + width*2 * min(200, supply) / 200` — grows with what the station
 * produces, saturating at 200 units.
 */
export function stationDotRadius(width: number, supply: number): number {
  return width * 2 + Math.trunc((width * 2 * Math.min(200, Math.max(0, supply))) / 200);
}

/** One drawable link, in tile coordinates. */
export interface OverlayLine {
  ax: number;
  ay: number;
  bx: number;
  by: number;
  /** DOS palette index for the coloured line. */
  colour: number;
  /** Dashed when the link carries more than one cargo (`:303`). */
  dashed: boolean;
}

/** One drawable station dot, in tile coordinates. */
export interface OverlayDot {
  x: number;
  y: number;
  /** Radius in the same units `stationDotRadius` was given. */
  r: number;
}

/** The overlay's input: one entry per recorded directed link. */
export interface OverlayLink {
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  capacity: number;
  usage: number;
  /**
   * D4 (spec 68 §3): what cargodist *plans* to move over this link. `Usage()`
   * is `max(usage, planned)`, so a route the solver has chosen shows as busy
   * before any vehicle has run it. Zero (the default) degenerates to `usage`,
   * which is what S2 had.
   */
  planned?: number;
  /** True when several cargoes share this station pair. */
  shared: boolean;
}

export interface OverlayStation {
  x: number;
  y: number;
  supply: number;
}

/**
 * Build the overlay geometry. Links with no capacity *and* no usage are
 * dropped — upstream never adds them to its cache in the first place
 * (`AddLinks`, :213-260).
 */
export function linkOverlayLines(
  links: readonly OverlayLink[], palette = 0,
): OverlayLine[] {
  const out: OverlayLine[] = [];
  for (const l of links) {
    if (l.capacity <= 0 && l.usage <= 0) continue;
    out.push({
      ax: l.fromX,
      ay: l.fromY,
      bx: l.toX,
      by: l.toY,
      colour: linkColour(l.capacity, linkUsage(l.usage, l.planned ?? 0), palette),
      dashed: l.shared,
    });
  }
  return out;
}

/** A world position projected to screen; `visible` is false behind the camera. */
export interface ProjectedPoint {
  sx: number;
  sy: number;
  visible: boolean;
}

/**
 * D4 (spec 68 §1-§2): the same links, projected onto the main viewport.
 *
 * `project` maps a *tile* position to screen pixels — the app supplies
 * `projectToScreen` (spec 43) with the tile's terrain height, so a line follows
 * the ground rather than floating at y=0. Keeping it a callback keeps this
 * function pure and three.js-free.
 *
 * A link is drawn only when **both** endpoints are in front of the camera: an
 * endpoint behind it projects to a mirrored point, which would draw a line
 * across the screen in the wrong direction. An endpoint merely off the *side*
 * still draws, because that line crossing the viewport edge is correct.
 */
export function viewportLinkLines(
  links: readonly OverlayLink[],
  project: (tileX: number, tileY: number) => ProjectedPoint,
  palette = 0,
): OverlayLine[] {
  const out: OverlayLine[] = [];
  for (const l of links) {
    if (l.capacity <= 0 && l.usage <= 0) continue;
    const a = project(l.fromX, l.fromY);
    if (!a.visible) continue;
    const b = project(l.toX, l.toY);
    if (!b.visible) continue;
    out.push({
      ax: a.sx, ay: a.sy, bx: b.sx, by: b.sy,
      colour: linkColour(l.capacity, linkUsage(l.usage, l.planned ?? 0), palette),
      dashed: l.shared,
    });
  }
  return out;
}

/**
 * D4 (spec 68 §4): the cargo filter (`AddLinks`, linkgraph_gui.cpp:213-260).
 *
 * Upstream skips a cargo its `cargo_mask` does not select. Ours is a set of
 * cargo ids, and an **empty set means "all"** — that keeps the pre-D4 default of
 * drawing the union rather than drawing nothing.
 *
 * The filter applies at aggregation, not at draw: a pair carrying three cargoes
 * of which one is selected is drawn with *that cargo's* numbers, and is no
 * longer `shared` — the dash marks several cargoes on one line, so with a single
 * cargo selected there is nothing to mark.
 */
export function cargoSelected(cargo: string, filter: ReadonlySet<string>): boolean {
  return filter.size === 0 || filter.has(cargo);
}

/** Station dots, at a given line width. */
export function linkOverlayDots(
  stations: readonly OverlayStation[], width = 1,
): OverlayDot[] {
  return stations.map((s) => ({ x: s.x, y: s.y, r: stationDotRadius(width, s.supply) }));
}
