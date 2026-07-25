/**
 * Pixel line-chart widget (UI4 follow-on) — the plotted-curve graph the OTTD
 * finance/economy windows draw (income / operating-profit / company-value over
 * the last N quarters). The coordinate model is a faithful port of
 * ref/openttd @ 15.3 src/graph_gui.cpp:
 *   GetValuesInterval  :272-340  → valuesInterval  (y-axis range from the data)
 *   DrawGraph          :390-393  → numHoriLinesFor (grid-line count from height)
 *   DrawGraph          :405-419  → chartLayout     (xSep/ySep/xAxisOffset snap)
 *   DrawGraph          :560-564  → datasetPoints   (x start + right-align)
 *   DrawGraph          :592      → datapointY      (value → pixel y)
 *
 * The math is pure integer/float (no DOM) so it is vitest-tested independent of
 * the canvas; `drawChart` is the browser-tier renderer. Presentation-only — no
 * src/sim imports (the app passes plain number series). A `null` sample is an
 * INVALID_DATAPOINT gap (graph_gui.cpp INVALID_DATAPOINT), breaking the line.
 *
 * Simplifications vs upstream (documented, presentation-only):
 *  - the y-label-width / date-label rect insets (:384-403) are the caller's job;
 *    `drawChart` reserves a fixed left gutter instead.
 *  - the int64 `reduce_range` overflow split (:583-591) is dropped — JS numbers
 *    are exact to 2^53 and our series are quarter-net money (ADR-0003, ≤2^53).
 */

/** graph_gui.cpp:189 MIN_GRID_PIXEL_SIZE (scale 1). */
const MIN_GRID_PIXEL_SIZE = 20;

export interface ChartRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** graph_gui.cpp:160-163 ValuesInterval (highest ≥ 0, lowest ≤ 0). */
export interface ChartInterval {
  highest: number;
  lowest: number;
}

export interface ChartLayout {
  xSep: number;
  ySep: number;
  /** right/bottom snapped to integer separation multiples (:410-415). */
  right: number;
  bottom: number;
  /** distance from the data-rect top down to the zero line (:419). */
  xAxisOffset: number;
  /** highest + |lowest| (:417). */
  intervalSize: number;
}

/** A plotted series: aligned samples (null = gap) + a stroke colour + legend label. */
export interface ChartSeries {
  values: (number | null)[];
  colour: string;
  /** Legend/company name (graph_gui.cpp GraphLegendWindow name); optional. */
  label?: string;
}

/** Integer ceil-division a/b for a ≥ 0, b > 0 (upstream `(a+b-1)/b`). */
function ceilDiv(a: number, b: number): number {
  return Math.floor((a + b - 1) / b);
}

/**
 * The y-axis interval that contains every sample, padded 10% so points never
 * touch the frame, snapped to a whole number of grid rows. graph_gui.cpp:272-340.
 */
export function valuesInterval(
  datasets: readonly (readonly (number | null)[])[],
  numHoriLines: number,
): ChartInterval {
  let highest = -Infinity;
  let lowest = Infinity;
  for (const ds of datasets) {
    for (const dp of ds) {
      if (dp === null) continue;
      if (dp > highest) highest = dp;
      if (dp < lowest) lowest = dp;
    }
  }
  // :298-299 — clamp to the sign-relevant magnitude (no data → both 0 below).
  let absLower = lowest > 0 ? 0 : Math.abs(lowest);
  let absHigher = highest < 0 ? 0 : highest;
  // :302-303 — keep values off the graph limits.
  absHigher = (11 * absHigher) / 10;
  absLower = (11 * absLower) / 10;

  let numPosGrids: number;
  let gridSize: number;
  if (absLower !== 0 || absHigher !== 0) {
    // :310-314 — split the rows between the positive and negative halves.
    numPosGrids = Math.floor(0.5 + (numHoriLines * absHigher) / (absHigher + absLower));
    if (numPosGrids === 0 && absHigher !== 0) numPosGrids++;
    if (numPosGrids === numHoriLines && absLower !== 0) numPosGrids--;
    // :316-330 — per-half grid size (int64 cast = trunc), use the larger.
    const gh = absHigher > 0 ? ceilDiv(Math.trunc(absHigher), numPosGrids) : 0;
    const gl =
      absLower > 0 ? ceilDiv(Math.trunc(absLower), numHoriLines - numPosGrids) : 0;
    gridSize = Math.max(gh, gl);
  } else {
    // :331-335 — both zero → empty graph centred on zero.
    numPosGrids = Math.floor(numHoriLines / 2);
    gridSize = 1;
  }
  // `nz` folds the -0 that `-(0)*g` yields to +0 (all-positive data → lowest 0).
  const nz = (x: number): number => (x === 0 ? 0 : x);
  return {
    highest: nz(numPosGrids * gridSize),
    lowest: nz(-(numHoriLines - numPosGrids) * gridSize),
  };
}

/** Horizontal grid-line count for a data-area of `height` px. graph_gui.cpp:390-393. */
export function numHoriLinesFor(height: number): number {
  let n = Math.floor(160 / MIN_GRID_PIXEL_SIZE); // base 8
  const resize = Math.floor((height - 160) / (2 * MIN_GRID_PIXEL_SIZE));
  if (resize > 0) n += resize;
  return n;
}

/** Snap the data rect to integer separations + locate the zero line. graph_gui.cpp:405-419. */
export function chartLayout(
  r: ChartRect,
  numVertLines: number,
  numHoriLines: number,
  interval: ChartInterval,
): ChartLayout {
  const xSep = Math.floor((r.right - r.left) / Math.max(1, numVertLines));
  const ySep = Math.floor((r.bottom - r.top) / Math.max(1, numHoriLines));
  const right = r.left + xSep * numVertLines;
  const bottom = r.top + ySep * numHoriLines;
  const intervalSize = interval.highest + Math.abs(interval.lowest);
  // :419 — float division so a zero/near-flat interval still lands on-graph.
  const xAxisOffset =
    intervalSize === 0
      ? 0
      : Math.trunc(((bottom - r.top) * interval.highest) / intervalSize);
  return { xSep, ySep, right, bottom, xAxisOffset, intervalSize };
}

/** Pixel y for a sample value (measured down from the zero line). graph_gui.cpp:592. */
export function datapointY(r: ChartRect, layout: ChartLayout, datapoint: number): number {
  if (layout.intervalSize === 0) return r.top + layout.xAxisOffset;
  return (
    r.top +
    layout.xAxisOffset -
    Math.trunc(((layout.bottom - r.top) * datapoint) / layout.intervalSize)
  );
}

/** Screen position of a plotted sample (null = gap). */
export interface ChartPoint {
  x: number;
  y: number;
}

/**
 * The pixel points for one series, dots centred between grid lines and
 * right-aligned when the series is shorter than the vertical-line count.
 * graph_gui.cpp:556-608.
 */
export function datasetPoints(
  r: ChartRect,
  layout: ChartLayout,
  numVertLines: number,
  values: readonly (number | null)[],
): (ChartPoint | null)[] {
  let x = r.left + Math.floor(layout.xSep / 2);
  // :564 — align to the right if there are not enough datapoints to fill.
  x += (numVertLines - values.length) * layout.xSep;
  const out: (ChartPoint | null)[] = [];
  for (const dp of values) {
    out.push(dp === null ? null : { x, y: datapointY(r, layout, dp) });
    x += layout.xSep;
  }
  return out;
}

/** A y-axis tick: its value and the grid row it sits on (row 0 = top). */
export interface ChartYLabel {
  value: number;
  row: number;
}

/**
 * The y-axis tick values, top (highest) to bottom (lowest), stepping down by
 * one grid row each. graph_gui.cpp:471-489 (y_label starts at interval.highest,
 * decremented by (highest−lowest)/num_hori_lines per line). There are
 * num_hori_lines + 1 labels (one per grid line, inclusive of both ends).
 */
export function yAxisLabels(
  interval: ChartInterval,
  numHoriLines: number,
): ChartYLabel[] {
  const sep = Math.trunc((interval.highest - interval.lowest) / numHoriLines);
  const out: ChartYLabel[] = [];
  for (let i = 0; i <= numHoriLines; i++) {
    out.push({ value: interval.highest - sep * i, row: i });
  }
  return out;
}

/** A x-axis tick: the vertical-line column it sits under + its calendar date. */
export interface ChartXLabel {
  col: number;
  month: number; // 0-11
  year: number;
}

/** Short month names (STR_MONTH_ABBREV_JAN…, date_gui order). */
export const MONTH_ABBR = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
] as const;

/** A compact "Mon Year" x-axis date label (e.g. {month:0,year:1950} → "Jan 1950"). */
export function formatChartDate(month: number, year: number): string {
  return `${MONTH_ABBR[((month % 12) + 12) % 12]} ${year}`;
}

/**
 * The x-axis date ticks, left→right, one per vertical grid column, stepping the
 * calendar forward by `increment` months (default 3 = one quarter) each column.
 * graph_gui.cpp:498-521 (BaseGraphWindow::DrawGraph date loop): month/year start
 * at the members computed in UpdateStatistics (:866-882), and after each column
 * `month += month_increment; if (month >= 12) { month -= 12; year++; }`. The
 * finance graphs use month_increment = 3 (:219). There are numVertLines + 1
 * ticks (both ends inclusive), matching the horizontal grid columns.
 */
export function xAxisLabels(
  numVertLines: number,
  startMonth: number,
  startYear: number,
  increment = 3,
): ChartXLabel[] {
  let month = ((startMonth % 12) + 12) % 12;
  let year = startYear;
  const out: ChartXLabel[] = [];
  for (let i = 0; i <= numVertLines; i++) {
    out.push({ col: i, month, year });
    month += increment;
    while (month >= 12) {
      month -= 12;
      year++;
    }
  }
  return out;
}

export interface ChartTheme {
  base: string; // graph background (GRAPH_BASE_COLOUR)
  grid: string; // grid lines (GRAPH_GRID_COLOUR)
  axis: string; // y/left axis (GRAPH_AXIS_LINE_COLOUR)
  zero: string; // x/zero line (GRAPH_ZERO_LINE_COLOUR)
}

const DEFAULT_THEME: ChartTheme = {
  base: '#151c25',
  grid: '#28323e',
  axis: '#465566',
  zero: '#7d8ea0',
};

/** Compact axis-label value (e.g. 12000 → "12k", -1500000 → "-2M"). */
export function formatChartValue(v: number): string {
  const a = Math.abs(v);
  if (a >= 1_000_000) return `${Math.round(v / 1_000_000)}M`;
  if (a >= 1_000) return `${Math.round(v / 1_000)}k`;
  return `${Math.round(v)}`;
}

/** Left gutter reserved for y-axis labels when they are enabled. */
const LABEL_GUTTER = 34;
/** Bottom gutter reserved for the x-axis date labels when enabled. */
const XLABEL_GUTTER = 12;
/** Row height of a single legend entry (swatch + name). */
const LEGEND_ROW_H = 12;

export interface ChartOpts {
  numVertLines?: number;
  theme?: Partial<ChartTheme>;
  labels?: boolean;
  format?: (v: number) => string;
  /** X-axis date ticks: the leftmost column's date + months/column (default 3). */
  xLabels?: { month: number; year: number; increment?: number };
  /** Draw a colour-swatch + label legend row per named series below the graph. */
  legend?: boolean;
  /** Series labels to hide: excluded from the plot + axis range, struck in the legend. */
  hidden?: ReadonlySet<string>;
}

/** A clickable legend row (widget-local coords when `r` is local). */
export interface LegendRect {
  label: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface ChartGeometry {
  dr: ChartRect;
  layout: ChartLayout;
  numVertLines: number;
  numHoriLines: number;
  interval: ChartInterval;
}

const isHidden = (s: ChartSeries, hidden?: ReadonlySet<string>): boolean =>
  !!s.label && !!hidden?.has(s.label);

/**
 * Shared chart geometry (data rect + layout + interval). Pure — used by both
 * {@link drawChart} and {@link legendRects}. The y-axis interval is computed
 * from the *visible* series only, so hiding a series rescales the axis.
 */
export function chartGeometry(
  r: ChartRect,
  series: readonly ChartSeries[],
  opts: ChartOpts = {},
): ChartGeometry {
  const gutter = opts.labels ? LABEL_GUTTER : 0;
  const legendRows = opts.legend ? series.filter((s) => s.label).length : 0;
  const bottomGutter = (opts.xLabels ? XLABEL_GUTTER : 0) + legendRows * LEGEND_ROW_H;
  const dr: ChartRect = { ...r, left: r.left + gutter, bottom: r.bottom - bottomGutter };
  const numVertLines = Math.max(
    1,
    opts.numVertLines ?? series.reduce((m, s) => Math.max(m, s.values.length), 1),
  );
  const numHoriLines = numHoriLinesFor(dr.bottom - dr.top);
  const visible = series.filter((s) => !isHidden(s, opts.hidden));
  const interval = valuesInterval(
    (visible.length ? visible : series).map((s) => s.values),
    numHoriLines,
  );
  const layout = chartLayout(dr, numVertLines, numHoriLines, interval);
  return { dr, layout, numVertLines, numHoriLines, interval };
}

/**
 * The clickable legend-row rects, top→bottom, one per *named* series (hidden
 * included, so a struck row can be toggled back on). Coordinates match
 * {@link drawChart}'s legend layout; pass a widget-local `r` to get local rects.
 */
export function legendRects(
  r: ChartRect,
  series: readonly ChartSeries[],
  opts: ChartOpts = {},
): LegendRect[] {
  if (!opts.legend) return [];
  const { dr, layout } = chartGeometry(r, series, opts);
  const out: LegendRect[] = [];
  let ly = layout.bottom + (opts.xLabels ? XLABEL_GUTTER : 0);
  for (const s of series) {
    if (!s.label) continue;
    out.push({ label: s.label, x: dr.left, y: ly, w: Math.max(1, r.right - dr.left), h: LEGEND_ROW_H });
    ly += LEGEND_ROW_H;
  }
  return out;
}

/**
 * Draw the grid, zero line, y-axis labels (optional), and each series'
 * polyline+dots into the data rect. Browser-tier (CDP smoke only) — the
 * coordinate math above is what's unit-tested.
 */
export function drawChart(
  ctx: CanvasRenderingContext2D,
  r: ChartRect,
  series: readonly ChartSeries[],
  opts: ChartOpts = {},
): void {
  const theme = { ...DEFAULT_THEME, ...(opts.theme ?? {}) };
  const { dr, layout, numVertLines, numHoriLines, interval } = chartGeometry(r, series, opts);

  // Background.
  ctx.fillStyle = theme.base;
  ctx.fillRect(dr.left, dr.top, layout.right - dr.left, layout.bottom - dr.top);

  // Vertical grid lines (skip the first — that is the y axis).
  ctx.fillStyle = theme.grid;
  for (let i = 1; i <= numVertLines; i++) {
    const x = dr.left + i * layout.xSep;
    ctx.fillRect(x, dr.top, 1, layout.bottom - dr.top);
  }
  // Horizontal grid lines.
  for (let i = 0; i <= numHoriLines; i++) {
    const y = layout.bottom - i * layout.ySep;
    ctx.fillRect(dr.left, y, layout.right - dr.left + 1, 1);
  }
  // Y axis (left) + zero (x) line.
  ctx.fillStyle = theme.axis;
  ctx.fillRect(dr.left, dr.top, 1, layout.bottom - dr.top + 1);
  ctx.fillStyle = theme.zero;
  ctx.fillRect(dr.left, dr.top + layout.xAxisOffset, layout.right - dr.left + 1, 1);

  // Y-axis value labels in the gutter (graph_gui.cpp:471-489).
  if (opts.labels) {
    const fmt = opts.format ?? formatChartValue;
    ctx.save();
    ctx.font = "9px 'IBM Plex Mono', ui-monospace, monospace";
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = theme.zero;
    for (const lab of yAxisLabels(interval, numHoriLines)) {
      const y = dr.top + lab.row * layout.ySep;
      ctx.fillText(fmt(lab.value), dr.left - 3, y);
    }
    ctx.restore();
  }

  // Series polylines + dots (hidden series are skipped).
  for (const s of series) {
    if (isHidden(s, opts.hidden)) continue;
    const pts = datasetPoints(dr, layout, numVertLines, s.values);
    ctx.strokeStyle = s.colour;
    ctx.fillStyle = s.colour;
    ctx.lineWidth = 1.5;
    let prev: ChartPoint | null = null;
    for (const p of pts) {
      if (p !== null) {
        ctx.fillRect(p.x - 1, p.y - 1, 3, 3);
        if (prev !== null) {
          ctx.beginPath();
          ctx.moveTo(prev.x, prev.y);
          ctx.lineTo(p.x, p.y);
          ctx.stroke();
        }
      }
      prev = p;
    }
  }

  // X-axis date labels under each vertical grid column (graph_gui.cpp:498-521).
  if (opts.xLabels) {
    ctx.save();
    ctx.font = "8px 'IBM Plex Mono', ui-monospace, monospace";
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillStyle = theme.zero;
    const labs = xAxisLabels(
      numVertLines,
      opts.xLabels.month,
      opts.xLabels.year,
      opts.xLabels.increment ?? 3,
    );
    // Thin the labels so they don't collide: draw at most ~one per 48px.
    const step = Math.max(1, Math.ceil((numVertLines * 48) / Math.max(1, layout.right - dr.left)));
    for (const lab of labs) {
      if (lab.col % step !== 0) continue;
      const x = dr.left + lab.col * layout.xSep;
      ctx.fillText(formatChartDate(lab.month, lab.year), x, layout.bottom + 2);
    }
    ctx.restore();
  }

  // Legend: a colour swatch + series name per named series (graph_gui.cpp:66-82).
  if (opts.legend) {
    ctx.save();
    ctx.font = "9px 'IBM Plex Sans', ui-sans-serif, sans-serif";
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    let ly = layout.bottom + (opts.xLabels ? XLABEL_GUTTER : 0) + LEGEND_ROW_H / 2;
    for (const s of series) {
      if (!s.label) continue;
      const hidden = isHidden(s, opts.hidden);
      ctx.fillStyle = hidden ? '#4a5560' : s.colour;
      ctx.fillRect(dr.left, ly - 4, 8, 8);
      ctx.fillStyle = hidden ? '#6b7684' : '#c7d2de';
      ctx.fillText(s.label, dr.left + 12, ly);
      if (hidden) {
        const tw = ctx.measureText(s.label).width;
        ctx.fillRect(dr.left + 12, ly, tw, 1); // strike-through
      }
      ly += LEGEND_ROW_H;
    }
    ctx.restore();
  }
}
