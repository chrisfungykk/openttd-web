/**
 * UI4 follow-on — company-value + performance history rings on the ledger. Each
 * quarter snapshots the company value + rating (observational, unhashed) so the
 * value/performance graph windows have a series. Capped at MAX_HISTORY_QUARTERS.
 */

import { describe, expect, it } from 'vitest';
import { CompanyLedger, MAX_HISTORY_QUARTERS } from '../../src/sim/ledger';

describe('UI4 ledger history rings', () => {
  it('newQuarter snapshots value + performance, most-recent first', () => {
    const l = new CompanyLedger();
    l.newQuarter(100, 500);
    l.newQuarter(200, 600);
    expect(l.valueHistory[0]).toBe(200); // most recent
    expect(l.valueHistory[1]).toBe(100);
    expect(l.perfHistory[0]).toBe(600);
    expect(l.perfHistory[1]).toBe(500);
  });

  it('caps each ring at MAX_HISTORY_QUARTERS', () => {
    const l = new CompanyLedger();
    for (let i = 0; i < MAX_HISTORY_QUARTERS + 8; i++) l.newQuarter(i, i);
    expect(l.valueHistory.length).toBe(MAX_HISTORY_QUARTERS);
    expect(l.perfHistory.length).toBe(MAX_HISTORY_QUARTERS);
    // newest is the last pushed
    expect(l.valueHistory[0]).toBe(MAX_HISTORY_QUARTERS + 7);
  });

  it('defaults to empty (no history before the first quarter)', () => {
    const l = new CompanyLedger();
    expect(l.valueHistory).toEqual([]);
    expect(l.perfHistory).toEqual([]);
  });
});
