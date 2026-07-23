import { describe, it, expect } from 'vitest';
import { paymentRateValues, paymentRateSeries, PAYMENT_RATE_STEPS } from '../../src/ui/payment_rates';
import { CARGO_SPECS } from '../../src/sim/data/cargo';

describe('payment-rates graph (pD4)', () => {
  // Hand-computed against GetTransportedGoodsIncome(10, 20, j*4+4, passengers):
  //   j=0 → periods 4  → tf=251 → floor(20*251*10*3185 / 2^21) = 76
  //   j=5 → periods 24 → tf=231 → floor(20*231*10*3185 / 2^21) = 70
  it('passengers curve matches hand-computed formula points', () => {
    const v = paymentRateValues(CARGO_SPECS['passengers']!);
    expect(v).toHaveLength(PAYMENT_RATE_STEPS);
    expect(v[0]).toBe(76);
    expect(v[5]).toBe(70);
  });

  it('income decreases (or holds) as transit time grows', () => {
    const v = paymentRateValues(CARGO_SPECS['coal']!);
    for (let i = 1; i < v.length; i++) expect(v[i]).toBeLessThanOrEqual(v[i - 1]!);
  });

  it('one labelled+coloured series per default cargo', () => {
    const series = paymentRateSeries();
    expect(series).toHaveLength(Object.keys(CARGO_SPECS).length);
    for (const s of series) {
      expect(s.label).toBeTruthy();
      expect(s.colour).toMatch(/^#/);
      expect(s.values).toHaveLength(PAYMENT_RATE_STEPS);
    }
  });
});
