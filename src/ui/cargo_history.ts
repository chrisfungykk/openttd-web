/**
 * R7 (spec 106 §3): the produced/transported series pair the two history
 * graphs draw — town cargo supply and industry production.
 *
 * Upstream's `TownCargoGraphWindow` and `IndustryProductionGraphWindow`
 * (graph_gui.cpp:1926-1949) build the same shape from the same `HistoryData`:
 * **two `DataSet`s per cargo**, sharing a colour and an exclude bit, differing
 * only in `range_bit` — one for what was produced, one for what a station
 * actually took. The gap between the pair is the window's whole content, which
 * is why neither is drawn alone.
 *
 * Pure and sim-free: the caller hands over the history rows it read.
 */

import { CARGO_COLOUR } from './payment_rates';
import type { ChartSeries } from './pix/chart';

/** One month of one cargo, as both sim histories store it. */
export interface HistoryPoint {
  production: number;
  transported: number;
}

/**
 * Build the two series for one cargo.
 *
 * `history` arrives **newest-first** (both sims `unshift`), and the chart's
 * x-axis runs forward in time, so it is reversed here — once, in the one place
 * both callers share, rather than at each call site where one of them would
 * eventually forget.
 *
 * The transported series is dimmed rather than given its own hue: upstream
 * gives the pair one `legend_colour` and distinguishes them by range, so two
 * unrelated colours would read as two unrelated cargoes.
 */
export function cargoHistorySeries(
  cargo: string,
  history: readonly HistoryPoint[],
): ChartSeries[] {
  const colour = CARGO_COLOUR[cargo] ?? '#8aa0b4';
  const oldestFirst = history.slice().reverse();
  return [
    {
      values: oldestFirst.map((h) => h.production),
      colour,
      label: `${cargo} produced`,
    },
    {
      values: oldestFirst.map((h) => h.transported),
      colour: dim(colour),
      label: `${cargo} transported`,
    },
  ];
}

/**
 * The x-axis origin for a history of `months` entries ending at the current
 * month — the same "count back from now" both graph openers need.
 *
 * Returns `undefined` for an empty history so the caller can spread it into the
 * optional `xLabels` field without a conditional of its own.
 */
export function historyXLabels(
  year: number,
  month: number,
  months: number,
): { month: number; year: number } | undefined {
  if (months === 0) return undefined;
  const startMonths = year * 12 + month - months;
  const startYear = Math.floor(startMonths / 12);
  return { month: startMonths - startYear * 12, year: startYear };
}

/** Halve a `#rrggbb` toward black — the "same cargo, other range" shade. */
function dim(hex: string): string {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m) return hex;
  const n = parseInt(m[1]!, 16);
  const half = (v: number): number => Math.floor(v * 0.55);
  const r = half((n >> 16) & 0xff);
  const g = half((n >> 8) & 0xff);
  const b = half(n & 0xff);
  return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, '0')}`;
}
