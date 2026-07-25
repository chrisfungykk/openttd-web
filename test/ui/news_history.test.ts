import { describe, it, expect } from 'vitest';
import { newsHistoryRows, newsItemText } from '../../src/ui/news_history';

describe('news history (pD3)', () => {
  it('formats newest-first rows with tick + summary', () => {
    const rows = newsHistoryRows([
      { tick: 1480, text: 'Coaltown Power grows', type: 3 },
      { tick: 90, type: 7 }, // no text → falls back to type
    ]);
    expect(rows[0]).toBe('[1480] Coaltown Power grows');
    expect(rows[1]).toBe('[90] News #7');
  });

  it('empty archive → single empty-state row', () => {
    expect(newsHistoryRows([])).toEqual(['(no news yet)']);
  });

  it('newsItemText matches the reopen-popup text', () => {
    expect(newsItemText({ tick: 1, text: 'Bridge open', type: 2 })).toBe('Bridge open');
    expect(newsItemText({ tick: 1, type: 2 })).toBe('News #2');
  });
});
