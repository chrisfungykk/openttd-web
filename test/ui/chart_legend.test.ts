import { describe, it, expect } from 'vitest';
import { legendRects, chartGeometry, type ChartSeries, type ChartRect } from '../../src/ui/pix/chart';

const r: ChartRect = { left: 0, top: 0, right: 260, bottom: 132 };
const series: ChartSeries[] = [
  { values: [10, 20, 30], colour: '#f00', label: 'Alpha' },
  { values: [100, 200, 1000], colour: '#0f0', label: 'Beta' },
];

describe('chart legend click-to-exclude (pD1)', () => {
  it('legendRects: one row per named series, stacked, click-hittable', () => {
    const rects = legendRects(r, series, { legend: true, labels: true });
    expect(rects.map((x) => x.label)).toEqual(['Alpha', 'Beta']);
    // rows stack downward by a fixed row height at the same left edge
    expect(rects[1]!.y).toBeGreaterThan(rects[0]!.y);
    expect(rects[0]!.x).toBe(rects[1]!.x);
    expect(rects[0]!.w).toBeGreaterThan(0);
    // a point inside Beta's row hits Beta, not Alpha
    const b = rects[1]!;
    const cx = b.x + 2;
    const cy = b.y + b.h / 2;
    const hit = rects.find((q) => cx >= q.x && cx < q.x + q.w && cy >= q.y && cy < q.y + q.h);
    expect(hit?.label).toBe('Beta');
  });

  it('no legend rects when legend disabled', () => {
    expect(legendRects(r, series, { legend: false })).toEqual([]);
  });

  it('hiding a series rescales the y-axis (excluded from the rebuilt data)', () => {
    const all = chartGeometry(r, series, { legend: true, labels: true });
    const hidBeta = chartGeometry(r, series, {
      legend: true, labels: true, hidden: new Set(['Beta']),
    });
    // Beta carries the 1000 peak; hiding it must shrink the axis top.
    expect(hidBeta.interval.highest).toBeLessThan(all.interval.highest);
  });

  it('hiding every series falls back to the full set (no empty axis)', () => {
    const g = chartGeometry(r, series, {
      legend: true, hidden: new Set(['Alpha', 'Beta']),
    });
    // legend rows still present for both (togglable back on)
    const rects = legendRects(r, series, { legend: true, hidden: new Set(['Alpha', 'Beta']) });
    expect(rects).toHaveLength(2);
    // interval computed from the full set (not empty)
    expect(g.interval.highest).toBeGreaterThan(0);
  });
});
