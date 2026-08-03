/**
 * Company stats / league window (UI4) — performance rating, company value, and
 * the current-quarter economy figures (graph_gui.cpp), now topped by the UI4
 * line-chart: the plotted operating-profit / income curves the OTTD finance
 * window draws. Pure presentation — the app computes both the text rows and the
 * plotted series (from the company ledger); the chart maths live in `chart.ts`.
 */

import { str } from '../lang/strings';
import { PixWindow, type PixWindowManager } from './window';
import { vbox, label, panel } from './widget';
import { drawChart, type ChartSeries, type ChartRect } from './chart';
import type { NWidgetPart } from './types';

const CHART_ID = 900;
const CHART_W = 260;
const CHART_H = 120;

export interface CompanyStatsData {
  rows: string[];
  series?: ChartSeries[];
  xLabels?: { month: number; year: number; increment?: number };
}

type DrawPass = (ctx: CanvasRenderingContext2D, win: PixWindow) => void;

export function openCompanyStats(
  mgr: PixWindowManager,
  provider: () => CompanyStatsData,
): PixWindow {
  const build = (): { root: NWidgetPart; postDraw?: DrawPass } => {
    const { rows, series = [], xLabels } = provider();
    const hasData = series.some((s) => s.values.length > 0);
    const body = rows.map((s) => label(s, { minWidth: CHART_W, minHeight: 14 }));
    const children = [label(str('STR_COMPANY_LEAGUE'), { minWidth: CHART_W, minHeight: 16 })];
    if (hasData) {
      children.push(panel({ id: CHART_ID, minWidth: CHART_W, minHeight: CHART_H }));
    }
    children.push(...body);
    const root = vbox(children, { space: 2, pad: [3, 3, 3, 3] });
    if (!hasData) return { root };
    const postDraw: DrawPass = (ctx, w): void => {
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
        legend: series.some((s) => !!s.label),
      });
    };
    return { root, postDraw };
  };

  const first = build();
  const win = new PixWindow(first.root, { title: str('STR_COMPANY'), x: 210, y: 80 });
  win.postDraw = first.postDraw;
  win.refresh = (): void => {
    const b = build();
    win.applyContent(b.root, b.postDraw);
  };
  mgr.add(win);
  return win;
}
