/**
 * UI4 — pix line-chart coordinate model (graph_gui.cpp). Pure integer/float
 * maths, unit-tested independent of the canvas: y-axis interval, grid-line
 * count, rect snapping, value→pixel mapping, and per-series point layout.
 */

import { describe, expect, it } from 'vitest';
import {
  valuesInterval,
  numHoriLinesFor,
  chartLayout,
  datapointY,
  datasetPoints,
  yAxisLabels,
  formatChartValue,
  xAxisLabels,
  formatChartDate,
  type ChartRect,
} from '../../src/ui/pix/chart';

const R: ChartRect = { left: 0, top: 0, right: 240, bottom: 96 };

describe('UI4 chart maths', () => {
  it('numHoriLinesFor: base 8, grows only above 160px', () => {
    expect(numHoriLinesFor(96)).toBe(8);
    expect(numHoriLinesFor(160)).toBe(8);
    expect(numHoriLinesFor(240)).toBe(8 + Math.floor((240 - 160) / 40)); // +2
  });

  it('valuesInterval: empty data → symmetric empty graph', () => {
    const iv = valuesInterval([], 8);
    expect(iv.highest).toBe(4); // numPosGrids = 8/2, gridSize 1
    expect(iv.lowest).toBe(-4);
  });

  it('valuesInterval: all-positive data → lowest 0, highest ≥ max', () => {
    const iv = valuesInterval([[10, 20, 30]], 8);
    expect(iv.lowest).toBe(0);
    expect(iv.highest).toBeGreaterThanOrEqual(30);
  });

  it('valuesInterval: symmetric ± data → zero-centred, spans the data', () => {
    const iv = valuesInterval([[-100, 100]], 8);
    expect(iv.highest).toBe(-iv.lowest); // symmetric
    expect(iv.highest).toBeGreaterThanOrEqual(100);
  });

  it('chartLayout: snaps right/bottom + zero line at graph foot for +only data', () => {
    const iv = valuesInterval([[10, 20, 30]], 8);
    const l = chartLayout(R, 8, 8, iv);
    expect(l.xSep).toBe(30); // 240/8
    expect(l.ySep).toBe(12); // 96/8
    expect(l.right).toBe(240);
    expect(l.bottom).toBe(96);
    // all-positive → zero line sits at the very bottom of the data rect.
    expect(l.xAxisOffset).toBe(96);
  });

  it('datapointY: max→top, min→bottom, zero→zero line (symmetric interval)', () => {
    const iv = valuesInterval([[-100, 100]], 8);
    const l = chartLayout(R, 8, 8, iv);
    expect(datapointY(R, l, iv.highest)).toBe(R.top);
    expect(datapointY(R, l, iv.lowest)).toBe(R.bottom);
    expect(datapointY(R, l, 0)).toBe(R.top + l.xAxisOffset);
  });

  it('datapointY: higher value → smaller y (curve rises upward)', () => {
    const iv = valuesInterval([[0, 50, 100]], 8);
    const l = chartLayout(R, 8, 8, iv);
    expect(datapointY(R, l, 100)).toBeLessThan(datapointY(R, l, 50));
    expect(datapointY(R, l, 50)).toBeLessThan(datapointY(R, l, 0));
  });

  it('datasetPoints: right-aligns a short series and marks gaps null', () => {
    const iv = valuesInterval([[10, 20, 30, 40]], 8);
    const l = chartLayout(R, 8, 8, iv);
    const pts = datasetPoints(R, l, 8, [10, null, 30, 40]);
    expect(pts).toHaveLength(4);
    expect(pts[1]).toBeNull(); // gap preserved
    // first drawn point is pushed right by the empty leading columns.
    expect(pts[0]!.x).toBe(R.left + Math.floor(l.xSep / 2) + (8 - 4) * l.xSep);
    // samples step by exactly one separation.
    expect(pts[2]!.x - pts[0]!.x).toBe(2 * l.xSep);
  });

  it('datasetPoints: a full-width series starts at the first column', () => {
    const iv = valuesInterval([[1, 2, 3, 4, 5, 6, 7, 8]], 8);
    const l = chartLayout(R, 8, 8, iv);
    const pts = datasetPoints(R, l, 8, [1, 2, 3, 4, 5, 6, 7, 8]);
    expect(pts[0]!.x).toBe(R.left + Math.floor(l.xSep / 2));
  });

  it('yAxisLabels: n+1 ticks, highest at top, stepping down to lowest', () => {
    const iv = valuesInterval([[-100, 100]], 8);
    const labels = yAxisLabels(iv, 8);
    expect(labels).toHaveLength(9); // num_hori_lines + 1
    expect(labels[0]).toEqual({ value: iv.highest, row: 0 }); // top = highest
    expect(labels[8]).toEqual({ value: iv.lowest, row: 8 }); // bottom = lowest
    // uniform descending step.
    const step = labels[0]!.value - labels[1]!.value;
    for (let i = 1; i < labels.length; i++) {
      expect(labels[i - 1]!.value - labels[i]!.value).toBe(step);
    }
  });

  it('formatChartValue: compact k / M suffixes', () => {
    expect(formatChartValue(500)).toBe('500');
    expect(formatChartValue(12000)).toBe('12k');
    expect(formatChartValue(-2_000_000)).toBe('-2M');
  });

  it('formatChartDate: "Mon Year", month wraps modulo 12', () => {
    expect(formatChartDate(0, 1950)).toBe('Jan 1950');
    expect(formatChartDate(11, 1950)).toBe('Dec 1950');
    expect(formatChartDate(12, 1950)).toBe('Jan 1950'); // wraps
  });

  it('xAxisLabels: n+1 ticks stepping one quarter, rolling the year over', () => {
    const labs = xAxisLabels(8, 9, 1949, 3); // start Oct 1949, quarterly
    expect(labs).toHaveLength(9); // numVertLines + 1
    expect(labs[0]).toEqual({ col: 0, month: 9, year: 1949 }); // Oct 1949
    expect(labs[1]).toEqual({ col: 1, month: 0, year: 1950 }); // +3 → Jan 1950
    expect(labs[2]).toEqual({ col: 2, month: 3, year: 1950 }); // Apr 1950
    // every step is exactly 3 months of calendar time.
    for (let i = 1; i < labs.length; i++) {
      const prev = labs[i - 1]!.year * 12 + labs[i - 1]!.month;
      const cur = labs[i]!.year * 12 + labs[i]!.month;
      expect(cur - prev).toBe(3);
    }
  });

  it('xAxisLabels: default increment is quarterly (3 months)', () => {
    const labs = xAxisLabels(4, 0, 2000);
    expect(labs.map((l) => l.month)).toEqual([0, 3, 6, 9, 0]);
    expect(labs[4]!.year).toBe(2001); // rolled over after Dec
  });
});
