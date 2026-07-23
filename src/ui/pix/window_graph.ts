/**
 * Generic economy-graph window (UI4) — the standalone graph windows OTTD's
 * "Graphs" menu opens (Operating Profit, Delivered Cargo, …). Each is the same
 * plotted-curve widget (graph_gui.cpp BaseGraphWindow) over a different ledger
 * series, so this one window serves them all: the app picks the title + series.
 * Pure presentation — the chart maths live in `chart.ts`; the app builds the
 * series + x-axis dates from the company ledger.
 */

import { PixWindow, type PixWindowManager } from './window';
import { vbox, label, panel } from './widget';
import { drawChart, type ChartSeries, type ChartRect } from './chart';

const CHART_ID = 910;
const CHART_W = 260;
const CHART_H = 132;

export function openGraph(
  mgr: PixWindowManager,
  title: string,
  series: ChartSeries[],
  xLabels?: { month: number; year: number; increment?: number },
  format?: (v: number) => string,
): PixWindow {
  const hasData = series.some((s) => s.values.length > 0);
  const children = [label(title, { minWidth: CHART_W, minHeight: 16 })];
  if (hasData) {
    children.push(panel({ id: CHART_ID, minWidth: CHART_W, minHeight: CHART_H }));
  } else {
    children.push(label('(no data yet)', { minWidth: CHART_W, minHeight: 14 }));
  }
  const root = vbox(children, { space: 2, pad: [3, 3, 3, 3] });
  const win = new PixWindow(root, { title, x: 230, y: 110 });

  if (hasData) {
    win.postDraw = (ctx, w): void => {
      const box = w.widgetRect(CHART_ID);
      if (!box) return;
      const r: ChartRect = {
        left: box.x + 3,
        top: box.y + 3,
        right: box.x + box.w - 3,
        bottom: box.y + box.h - 3,
      };
      drawChart(ctx, r, series, {
        labels: true,
        ...(xLabels ? { xLabels } : {}),
        ...(format ? { format } : {}),
        legend: series.some((s) => !!s.label),
      });
    };
  }

  mgr.add(win);
  return win;
}
