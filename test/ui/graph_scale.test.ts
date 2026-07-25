/**
 * pU — graph timeframe scales (GAP_SCREENS v2 backlog row 4,
 * `WID_GRAPH_SCALE_MATRIX` / `RANGE_MATRIX`). Pure resampling ⇒ no sim touch.
 */

import { describe, expect, it } from 'vitest';
import {
  GraphScale, GRAPH_NUM_MONTHS, GRAPH_SCALE_MONTHS_PER_POINT, GRAPH_SCALE_NAMES,
  rescaleSeries, scaleAvailable, xLabelIncrement,
} from '../../src/ui/graph_scale';

describe('pU graph scales (graph_gui.cpp:204-208, history_type.hpp:34-37)', () => {
  it('has the three calendar scales at 24 points each', () => {
    expect(GRAPH_NUM_MONTHS).toBe(24); // graph_gui.cpp:178
    expect(GRAPH_SCALE_NAMES).toEqual(['Last 24 months', 'Last 24 quarters', 'Last 24 years']);
    // HISTORY_MONTH{24}, HISTORY_QUARTER{month,3}, HISTORY_YEAR{quarter,4}
    expect(GRAPH_SCALE_MONTHS_PER_POINT).toEqual([1, 3, 12]);
  });

  it('the month scale is the raw series, capped to the newest 24 points', () => {
    const v = Array.from({ length: 40 }, (_, i) => i);
    const out = rescaleSeries(v, GraphScale.Months);
    expect(out).toHaveLength(24);
    expect(out[0]).toBe(16); // 40 − 24
    expect(out[23]).toBe(39); // newest kept
  });

  it('a shorter series passes through untouched on the month scale', () => {
    expect(rescaleSeries([1, 2, 3], GraphScale.Months)).toEqual([1, 2, 3]);
  });

  it('the quarter scale averages 3 months per point, newest-aligned', () => {
    // 6 months → 2 quarters: mean(1,2,3)=2, mean(4,5,6)=5.
    expect(rescaleSeries([1, 2, 3, 4, 5, 6], GraphScale.Quarters)).toEqual([2, 5]);
  });

  it('the year scale averages 12 months per point', () => {
    const year1 = Array(12).fill(10);
    const year2 = Array(12).fill(40);
    expect(rescaleSeries([...year1, ...year2], GraphScale.Years)).toEqual([10, 40]);
  });

  it('a partial oldest bucket averages only the months present', () => {
    // 4 months on the quarter scale: newest 3 form a bucket, the leftover 1 its own.
    expect(rescaleSeries([100, 1, 2, 3], GraphScale.Quarters)).toEqual([100, 2]);
  });

  it('averages truncate toward zero (integer discipline)', () => {
    expect(rescaleSeries([1, 1, 2], GraphScale.Quarters)).toEqual([1]); // 4/3 → 1
  });

  it('gaps (null) are excluded from the average; an all-gap bucket stays a gap', () => {
    expect(rescaleSeries([null, 2, 4], GraphScale.Quarters)).toEqual([3]); // (2+4)/2
    expect(rescaleSeries([null, null, null], GraphScale.Quarters)).toEqual([null]);
  });

  it('caps the output at 24 points on every scale', () => {
    const v = Array.from({ length: 500 }, () => 7);
    expect(rescaleSeries(v, GraphScale.Quarters)).toHaveLength(24);
    expect(rescaleSeries(v, GraphScale.Years)).toHaveLength(24);
  });

  it('the x-label increment is at least a quarter (month_increment, :219)', () => {
    expect(xLabelIncrement(GraphScale.Months)).toBe(3);
    expect(xLabelIncrement(GraphScale.Quarters)).toBe(3);
    expect(xLabelIncrement(GraphScale.Years)).toBe(12);
  });

  it('a scale is masked until there is enough history to fill one point (:712)', () => {
    expect(scaleAvailable(1, GraphScale.Months)).toBe(true);
    expect(scaleAvailable(2, GraphScale.Quarters)).toBe(false);
    expect(scaleAvailable(3, GraphScale.Quarters)).toBe(true);
    expect(scaleAvailable(11, GraphScale.Years)).toBe(false);
    expect(scaleAvailable(12, GraphScale.Years)).toBe(true);
  });
});
