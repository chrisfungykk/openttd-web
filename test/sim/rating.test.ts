/**
 * Company performance rating + value (P12b): oracle fixtures hand-computed from
 * the exact upstream _score_info table + accumulation (economy.cpp).
 */

import { describe, expect, it } from 'vitest';
import {
  companyAssetValue,
  companyValue,
  performanceRating,
  type ScoreStats,
} from '../../src/sim/rating';

const ZERO: ScoreStats = {
  vehicles: 0, stations: 0, minProfit: 0, minIncome: 0, maxIncome: 0,
  delivered: 0, cargoTypes: 0, money: 0, loan: 0,
};

describe('performanceRating', () => {
  it('zero stats with no loan still scores the 50 loan points (no debt)', () => {
    const r = performanceRating(ZERO);
    expect(r.parts.loan).toBe(50); // needed-loan = 250000 → full
    expect(r.total).toBe(50);
  });

  it('a maxed company scores the full 1000', () => {
    const r = performanceRating({
      vehicles: 120, stations: 80, minProfit: 10000, minIncome: 50000, maxIncome: 100000,
      delivered: 40000, cargoTypes: 8, money: 10_000_000, loan: 0,
    });
    expect(r.total).toBe(1000);
    expect(r.parts.delivered).toBe(400);
  });

  it('half-way inputs score half the points per component', () => {
    const r = performanceRating({
      vehicles: 60, stations: 40, minProfit: 5000, minIncome: 25000, maxIncome: 50000,
      delivered: 20000, cargoTypes: 4, money: 5_000_000, loan: 125000,
    });
    expect(r.parts).toEqual({
      vehicles: 50, stations: 50, minProfit: 50, minIncome: 25, maxIncome: 50,
      delivered: 200, cargo: 25, money: 25, loan: 25,
    });
    expect(r.total).toBe(500);
  });

  it('clamps each component to its cap; over-loan scores zero', () => {
    const r = performanceRating({ ...ZERO, vehicles: 1000, loan: 300000 });
    expect(r.parts.vehicles).toBe(100); // capped at score
    expect(r.parts.loan).toBe(0); // needed-loan negative → clamp 0
  });
});

describe('company value', () => {
  it('asset value = stations×price×25 + Σ(vehicle×3>>1)', () => {
    expect(companyAssetValue(2, 100, [1000, 2001])).toBe(5000 + 1500 + 3001);
  });

  it('company value = assets − loan + money, floored at 1', () => {
    expect(companyValue(9501, 20000, 5000)).toBe(24501);
    expect(companyValue(0, 0, 1000)).toBe(1); // never below 1
  });
});
