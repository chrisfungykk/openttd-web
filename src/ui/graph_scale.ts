/**
 * Graph timeframe scales (pU) — GAP_SCREENS v2 backlog row 4
 * (`WID_GRAPH_SCALE_MATRIX` / `WID_GRAPH_RANGE_MATRIX`).
 *
 * Upstream: ref/openttd @ 15.3 (`14ec60f2`)
 *   src/graph_gui.cpp:178          GRAPH_NUM_MONTHS = 24 (points on the x axis)
 *   src/graph_gui.cpp:191-208      GraphScale + MONTHLY_SCALE_CALENDAR
 *   src/misc/history_type.hpp:34-37 HISTORY_PERIODS 24, HISTORY_MONTH{24},
 *                                  HISTORY_QUARTER{month, 3, 24}, HISTORY_YEAR{quarter, 4, 24}
 *   src/graph_gui.cpp:709-782      range/scale matrix draw + click handling
 *
 * The three calendar scales all show 24 points; they differ in how many source
 * months each point aggregates: month = 1, quarter = 3, year = 12 (3 × 4, the
 * nested HistoryRange divisions). Pure — a plain resample over a value series.
 */

/** Points plotted on the x axis, every scale (graph_gui.cpp:178). */
export const GRAPH_NUM_MONTHS = 24;

/** MONTHLY_SCALE_CALENDAR (graph_gui.cpp:204-208). */
export enum GraphScale {
  Months = 0,
  Quarters = 1,
  Years = 2,
}

/** STR_GRAPH_LAST_24_{MONTHS,QUARTERS,YEARS} (graph_gui.cpp:205-207). */
export const GRAPH_SCALE_NAMES: readonly string[] = ['Last 24 months', 'Last 24 quarters', 'Last 24 years'];

/**
 * Months aggregated per plotted point. Derived from the nested HistoryRange
 * divisions (history_type.hpp:35-37): month 1, quarter 1×3, year 1×3×4.
 */
export const GRAPH_SCALE_MONTHS_PER_POINT: readonly number[] = [1, 3, 12];

/**
 * Reslice a month-granular series (oldest → newest) onto a scale. Each output
 * point averages the `monthsPerPoint` source months it covers, and the result
 * is capped to the newest `GRAPH_NUM_MONTHS` points — which is exactly what the
 * upstream history ring holds per range.
 *
 * A partial trailing bucket is kept (averaged over the months present), so a
 * young company still plots something on the year scale. `null` entries are
 * chart gaps (no data that month): they are excluded from the average, and a
 * bucket with nothing but gaps stays a gap.
 */
export function rescaleSeries(
  values: readonly (number | null)[],
  scale: GraphScale,
): (number | null)[] {
  const per = GRAPH_SCALE_MONTHS_PER_POINT[scale] ?? 1;
  if (per === 1) return values.slice(-GRAPH_NUM_MONTHS);

  const out: (number | null)[] = [];
  // Bucket from the newest end so the most recent months always form a full
  // bucket boundary (upstream's history ring is written newest-first).
  for (let end = values.length; end > 0; end -= per) {
    const start = Math.max(0, end - per);
    let sum = 0;
    let n = 0;
    for (let i = start; i < end; i++) {
      const v = values[i];
      if (v === null || v === undefined) continue;
      sum += v;
      n++;
    }
    out.push(n === 0 ? null : Math.trunc(sum / n));
    if (out.length >= GRAPH_NUM_MONTHS) break;
  }
  return out.reverse();
}

/**
 * The x-axis increment for a scale: how many months each label step advances
 * (`month_increment`, graph_gui.cpp:219 + :512). The month scale steps by 3 —
 * upstream labels quarters even on the month scale — so the label increment is
 * `max(3, monthsPerPoint)` months per plotted point.
 */
export function xLabelIncrement(scale: GraphScale): number {
  return Math.max(3, GRAPH_SCALE_MONTHS_PER_POINT[scale] ?? 1);
}

/**
 * `WID_GRAPH_RANGE_MATRIX` masking (graph_gui.cpp:712): a range is unavailable
 * when there is not enough history to fill even one of its points.
 */
export function scaleAvailable(numMonths: number, scale: GraphScale): boolean {
  return numMonths >= (GRAPH_SCALE_MONTHS_PER_POINT[scale] ?? 1);
}
