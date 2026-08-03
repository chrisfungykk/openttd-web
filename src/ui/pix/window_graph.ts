/**
 * Generic economy-graph window (UI4) — the standalone graph windows OTTD's
 * "Graphs" menu opens (Operating Profit, Delivered Cargo, …). Each is the same
 * plotted-curve widget (graph_gui.cpp BaseGraphWindow) over a different ledger
 * series, so this one window serves them all: the app picks the title + series.
 * Pure presentation — the chart maths live in `chart.ts`; the app builds the
 * series + x-axis dates from the company ledger.
 */

import { str } from '../lang/strings';

import { PixWindow, type PixWindowManager } from './window';
import { vbox, label, panel, textBtn } from './widget';
import {
  drawChart, legendRects, type ChartSeries, type ChartRect, type LegendRect, type ChartOpts,
} from './chart';
import type { NWidgetPart } from './types';
import {
  GraphScale, GRAPH_SCALE_NAMES, rescaleSeries, scaleAvailable, xLabelIncrement,
} from '../graph_scale';

const CHART_ID = 910;
/** pU: the timeframe-scale button (`WID_GRAPH_SCALE_MATRIX`). */
const SCALE_ID = 911;
const CHART_W = 260;
const CHART_H = 132;

export interface GraphData {
  series: ChartSeries[];
  xLabels?: { month: number; year: number; increment?: number };
}

type DrawPass = (ctx: CanvasRenderingContext2D, win: PixWindow) => void;

export function openGraph(
  mgr: PixWindowManager,
  title: string,
  provider: () => GraphData,
  format?: (v: number) => string,
): PixWindow {
  // UI-I / pD1: a set of legend labels the player has clicked to hide. Persists
  // across live-refresh (captured in the opener closure). The last-drawn legend
  // rects (widget-local) are captured for the click hit-test.
  const hidden = new Set<string>();
  let legendBoxes: LegendRect[] = [];
  // pU (GAP_SCREENS row 4): the timeframe picker (`WID_GRAPH_SCALE_MATRIX`,
  // graph_gui.cpp:732-782). Cycles months → quarters → years, resampling the
  // existing series; unavailable scales (too little history) are skipped.
  let scale = GraphScale.Months;

  const build = (): { root: NWidgetPart; postDraw?: DrawPass } => {
    const raw = provider();
    const months = Math.max(...raw.series.map((s) => s.values.length), 0);
    if (!scaleAvailable(months, scale)) scale = GraphScale.Months;
    const series: ChartSeries[] = raw.series.map((s) => ({
      ...s,
      values: rescaleSeries(s.values, scale),
    }));
    const xLabels = raw.xLabels
      ? { ...raw.xLabels, increment: xLabelIncrement(scale) }
      : undefined;
    const hasData = series.some((s) => s.values.length > 0);
    const children = [
      label(title, { minWidth: CHART_W, minHeight: 16 }),
      textBtn(SCALE_ID, GRAPH_SCALE_NAMES[scale]!, { minWidth: CHART_W, minHeight: 16 }),
    ];
    if (hasData) {
      children.push(panel({ id: CHART_ID, minWidth: CHART_W, minHeight: CHART_H }));
    } else {
      children.push(label(str('STR_NO_DATA_YET'), { minWidth: CHART_W, minHeight: 14 }));
    }
    const root = vbox(children, { space: 2, pad: [3, 3, 3, 3] });
    if (!hasData) { legendBoxes = []; return { root }; }
    const chartOpts = (): ChartOpts => ({
      labels: true,
      ...(xLabels ? { xLabels } : {}),
      ...(format ? { format } : {}),
      legend: series.some((s) => !!s.label),
      hidden,
    });
    const postDraw: DrawPass = (ctx, w): void => {
      const box = w.widgetRect(CHART_ID);
      if (!box) return;
      const r: ChartRect = {
        left: box.x + 3,
        top: box.y + 3,
        right: box.x + box.w - 3,
        bottom: box.y + box.h - 3,
      };
      drawChart(ctx, r, series, chartOpts());
      // Capture legend rects in widget-local coords (matches onClickAt coords).
      legendBoxes = legendRects(
        { left: 3, top: 3, right: box.w - 3, bottom: box.h - 3 },
        series,
        chartOpts(),
      );
    };
    return { root, postDraw };
  };

  const first = build();
  const win = new PixWindow(first.root, { title, x: 230, y: 110 });
  win.postDraw = first.postDraw;
  // pD1: click a legend row to hide/show its series (rescales the axis on refresh).
  win.onClickAt(CHART_ID, (lx, ly) => {
    const hit = legendBoxes.find(
      (b) => lx >= b.x && lx < b.x + b.w && ly >= b.y && ly < b.y + b.h,
    );
    if (!hit) return;
    if (hidden.has(hit.label)) hidden.delete(hit.label);
    else hidden.add(hit.label);
    win.refresh?.();
  });
  // pU: cycle the timeframe (months → quarters → years), skipping scales the
  // available history cannot fill (graph_gui.cpp:769-778 masked ranges).
  win.onClick(SCALE_ID, () => {
    const months = Math.max(...provider().series.map((s) => s.values.length), 0);
    for (let i = 1; i <= GRAPH_SCALE_NAMES.length; i++) {
      const next = (scale + i) % GRAPH_SCALE_NAMES.length;
      if (scaleAvailable(months, next)) { scale = next; break; }
    }
    win.refresh?.();
  });
  win.refresh = (): void => {
    const b = build();
    win.applyContent(b.root, b.postDraw);
  };
  mgr.add(win);
  return win;
}
