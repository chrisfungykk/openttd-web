/**
 * HOUSE_BY_ID lookup (R1.6) — must be a drop-in for the O(110) HOUSE_SPECS.find
 * it replaces on the render + town hot paths, so its result is identical for
 * every id (determinism-safe).
 */

import { describe, expect, it } from 'vitest';
import { HOUSE_SPECS, HOUSE_BY_ID } from '../../src/sim/data/houses';

describe('HOUSE_BY_ID', () => {
  it('has one entry per unique id and agrees with .find for every id', () => {
    const uniqueIds = new Set(HOUSE_SPECS.map((h) => h.id));
    expect(HOUSE_BY_ID.size).toBe(uniqueIds.size);
    for (const id of uniqueIds) {
      expect(HOUSE_BY_ID.get(id)).toBe(HOUSE_SPECS.find((h) => h.id === id));
    }
  });

  it('covers the full 0..0x6D house id range (110 default houses)', () => {
    expect(HOUSE_SPECS.length).toBe(110);
    for (let id = 0; id <= 0x6d; id++) expect(HOUSE_BY_ID.has(id)).toBe(true);
  });
});
