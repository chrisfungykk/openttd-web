/**
 * Subsidies (P9c): offer generation, award on delivery, payment multiplier,
 * expiry, and determinism.
 */

import { describe, expect, it } from 'vitest';
import { Simulation } from '../../src/sim/simulation';
import { ClearGround, makeClear } from '../../src/sim/clear';
import {
  SUBSIDY_AWARD_MONTHS,
  SUBSIDY_MULTIPLIER,
  SubsidyManager,
  type SubsidyIndustry,
} from '../../src/sim/subsidy';

const INDS: SubsidyIndustry[] = [
  { id: 1, tile: 0, produces: ['coal'], accepts: [] },
  { id: 2, tile: 5, produces: [], accepts: ['coal'] },
];
const dist1d = (a: number, b: number): number => Math.abs(a - b);

describe('SubsidyManager', () => {
  it('awards an open subsidy on a matching delivery and pays the multiplier', () => {
    const m = new SubsidyManager(1);
    m.subsidies.push({ cargo: 'coal', srcIndustry: 1, dstIndustry: 2, awarded: false, remaining: 12 });
    expect(m.onDelivery('wood', () => true, () => true)).toBe(1); // wrong cargo
    expect(m.onDelivery('coal', () => false, () => true)).toBe(1); // wrong source catchment
    expect(m.onDelivery('coal', (id) => id === 1, (id) => id === 2)).toBe(SUBSIDY_MULTIPLIER);
    expect(m.subsidies[0]!.awarded).toBe(true);
    expect(m.subsidies[0]!.remaining).toBe(SUBSIDY_AWARD_MONTHS);
  });

  it('expires an unclaimed offer after its remaining months', () => {
    const m = new SubsidyManager(1);
    m.subsidies.push({ cargo: 'coal', srcIndustry: 1, dstIndustry: 2, awarded: false, remaining: 1 });
    m.monthlyLoop([], () => 0); // 1 → 0 → dropped (no industries → no new offer)
    expect(m.subsidies.length).toBe(0);
  });

  it('generates a valid industry cargo offer, deterministically', () => {
    const firstOffer = (seed: number) => {
      const m = new SubsidyManager(seed);
      for (let mo = 0; mo < 160; mo++) {
        m.monthlyLoop(INDS, dist1d);
        const off = m.subsidies.find((s) => !s.awarded);
        if (off) return { ...off };
      }
      return null;
    };
    const a = firstOffer(0x1234);
    expect(a).not.toBeNull();
    expect(a).toMatchObject({ cargo: 'coal', srcIndustry: 1, dstIndustry: 2, awarded: false });
    expect(firstOffer(0x1234)).toEqual(a); // same seed → identical
  });

  it('never offers a route beyond the max distance', () => {
    const far: SubsidyIndustry[] = [
      { id: 1, tile: 0, produces: ['coal'], accepts: [] },
      { id: 2, tile: 100, produces: [], accepts: ['coal'] }, // distance 100 > 70
    ];
    const m = new SubsidyManager(0x1234);
    for (let mo = 0; mo < 200; mo++) m.monthlyLoop(far, dist1d);
    expect(m.subsidies.length).toBe(0);
  });
});

describe('subsidies wired into the sim', () => {
  it('enabling subsidies stays replay-deterministic', () => {
    const run = (): string => {
      const sim = new Simulation(0xbeef, { mapSizeX: 64, mapSizeY: 64 });
      const s = sim.state;
      s.map.height.fill(2);
      for (let t = 0; t < s.map.size; t++) makeClear(s.map, t, ClearGround.Grass, 0);
      s.industryManager.generate(8);
      s.enableSubsidies();
      sim.run(74 * 30 * 12 * 2); // 2 game years of monthly offers
      return sim.hash();
    };
    expect(run()).toBe(run());
  });
});
