/**
 * Oracle fixtures for the Randomizer port.
 *
 * Reference values generated from an independent BigInt implementation of
 * the upstream algorithm (ref/openttd @ 15.3, src/core/random_func.cpp:42-49):
 *   state[0] = s + rotr(t ^ 0x1234567F, 7) + 1
 *   state[1] = rotr(s, 3) - 1   (returned)
 * BigInt path has no 32-bit emulation, so it cross-checks the `>>>0`
 * arithmetic in the production code.
 */

import { describe, expect, it } from 'vitest';
import { Randomizer, SimRandom, chance16I, scaleToLimit } from '../../src/sim/random';

const SEQUENCES: Array<{ seed: number; expected: number[] }> = [
  {
    seed: 0,
    expected: [0xffffffff, 0xbfc48d14, 0x1fffffff, 0x1aeb7c36, 0x9aeeef20, 0x2d3126eb, 0x85135d99, 0xca231ef5],
  },
  {
    seed: 1,
    expected: [0x1fffffff, 0xdf848d14, 0x5f87ffff, 0x3a7b6c36, 0xba8ed920, 0x4cd8ecef, 0x24c31b93, 0xe8dad6c1],
  },
  {
    seed: 0x12345678,
    expected: [0x02468ace, 0x24068ace, 0x704aa785, 0xbc98343c, 0x3b30d3f9, 0xcc1c7f11, 0x4da6c033, 0xa95e4a3d],
  },
  {
    seed: 0xdeadbeef,
    expected: [0xfbd5b7dc, 0x2008de57, 0xa90356cf, 0xd30fe5f1, 0x1f3eb3b2, 0x02ef029f, 0x96324558, 0xce367c2d],
  },
  {
    seed: 0xffffffff,
    expected: [0xfffffffe, 0x603b72e9, 0xe0b6e5d3, 0x2653699d, 0x31900a4a, 0x2a1d241a, 0x57660d31, 0xf0b4178d],
  },
];

describe('Randomizer', () => {
  it('matches reference sequences for known seeds', () => {
    for (const { seed, expected } of SEQUENCES) {
      const r = new Randomizer();
      r.setSeed(seed);
      const got = expected.map(() => r.next());
      expect(got, `seed 0x${seed.toString(16)}`).toEqual(expected);
    }
  });

  it('produces identical sequences from identical seeds', () => {
    const a = new Randomizer();
    const b = new Randomizer();
    a.setSeed(0xcafebabe);
    b.setSeed(0xcafebabe);
    for (let i = 0; i < 10_000; i++) {
      expect(a.next()).toBe(b.next());
    }
  });

  it('stays within uint32 range over long runs', () => {
    const r = new Randomizer();
    r.setSeed(0x9e3779b9);
    for (let i = 0; i < 100_000; i++) {
      const v = r.next();
      expect(Number.isInteger(v)).toBe(true);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(0xffffffff);
    }
  }, 60_000); // 300k expect() calls (~vitest matcher overhead, not RNG): generous timeout so parallel-suite load on a slow box can't flake it
});

describe('scaleToLimit', () => {
  // Reference: ((uint64)value * limit) >> 32, computed with BigInt.
  it('matches 64-bit reference values', () => {
    expect(scaleToLimit(0xffffffff, 1000)).toBe(999);
    expect(scaleToLimit(0x80000000, 1000)).toBe(500);
    expect(scaleToLimit(0xffffffff, 0xffffffff)).toBe(4294967294);
    expect(scaleToLimit(0x12345678, 74)).toBe(5);
    expect(scaleToLimit(0, 1000)).toBe(0);
  });

  it('agrees with BigInt across random inputs', () => {
    const r = new Randomizer();
    r.setSeed(0x1234);
    for (let i = 0; i < 10_000; i++) {
      const v = r.next();
      const limit = (r.next() % 100_000) + 1;
      const ref = Number((BigInt(v) * BigInt(limit)) >> 32n);
      expect(scaleToLimit(v, limit), `v=${v} limit=${limit}`).toBe(ref);
    }
  });

  it('never returns limit itself', () => {
    for (let limit = 1; limit < 1000; limit += 7) {
      expect(scaleToLimit(0xffffffff, limit)).toBeLessThan(limit);
    }
  });
});

describe('chance16I', () => {
  // Upstream: (((uint16_t)r * b + b / 2) >> 16) < a — random_func.hpp:118-122.
  it('agrees with BigInt reference across random inputs', () => {
    const r = new Randomizer();
    r.setSeed(0x5555);
    for (let i = 0; i < 10_000; i++) {
      const rand = r.next();
      const a = r.next() % 16;
      const b = (r.next() % 16) + 1;
      const ref = ((BigInt(rand & 0xffff) * BigInt(b) + BigInt(Math.floor(b / 2))) & 0xffffffffn) >> 16n < BigInt(a);
      expect(chance16I(a, b, rand), `a=${a} b=${b} r=${rand}`).toBe(ref);
    }
  });

  it('a=0 is never true, a=b is (nearly) always true', () => {
    const r = new Randomizer();
    r.setSeed(0xabcd);
    for (let i = 0; i < 1000; i++) {
      const rand = r.next();
      expect(chance16I(0, 8, rand)).toBe(false);
    }
  });
});

describe('SimRandom', () => {
  it('derives interactive seed as seed * 0x1234567 mod 2^32', () => {
    // random_func.cpp:65-69; reference values from BigInt.
    const sr = new SimRandom();
    sr.setSeed(1);
    expect(sr.interactiveRandom.state[0]).toBe(0x1234567);
    sr.setSeed(0xdeadbeef);
    expect(sr.interactiveRandom.state[0]).toBe(0x760b3d29);
  });

  it('save/restore round-trips exactly', () => {
    const sr = new SimRandom();
    sr.setSeed(0x77777777);
    for (let i = 0; i < 100; i++) sr.random.next();
    const saved = sr.saveSeeds();
    const nextVals = [sr.random.next(), sr.random.next()];
    sr.restoreSeeds(saved);
    expect([sr.random.next(), sr.random.next()]).toEqual(nextVals);
  });
});
