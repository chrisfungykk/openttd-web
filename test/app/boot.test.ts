/**
 * H1 (Roadmap v5): the autostart URL parser, lifted out of `main.ts`.
 *
 * The QA screenshot harness reproduces every benchmark scene through this URL,
 * so its fallbacks are load-bearing: a garbage value must land on the landing
 * screen's own default rather than producing an invalid world.
 */

import { describe, it, expect } from 'vitest';
import { autostartConfig } from '../../src/app/boot';

describe('autostartConfig', () => {
  it('returns null without autostart=1, so the landing screen shows', () => {
    expect(autostartConfig('')).toBeNull();
    expect(autostartConfig('?seed=5&size=128')).toBeNull();
    expect(autostartConfig('?autostart=0')).toBeNull();
  });

  it('defaults every field when only autostart is given', () => {
    const cfg = autostartConfig('?autostart=1');
    expect(cfg).toMatchObject({
      mode: 'new',
      // An absent seed is `Number(null)` → 0, which is finite, so it takes the
      // parsed value rather than the literal fallback. Only a non-numeric seed
      // reaches the 1. Pinned because the QA harness relies on `?autostart=1`
      // alone being one reproducible world.
      seed: 0,
      size: 256,
      landscape: 'temperate',
      visualTier: 'retro',
      terrainType: 1,
      seaLevel: 0,
      smoothness: 1,
    });
  });

  it('reads seed, size, landscape and tier', () => {
    const cfg = autostartConfig('?autostart=1&seed=7&size=128&landscape=arctic&tier=modern');
    expect(cfg).toMatchObject({
      seed: 7, size: 128, landscape: 'arctic', visualTier: 'modern',
    });
  });

  it('falls back on a size that is not one of the offered ones', () => {
    expect(autostartConfig('?autostart=1&size=200')?.size).toBe(256);
    expect(autostartConfig('?autostart=1&size=nonsense')?.size).toBe(256);
  });

  it('falls back on an unknown landscape', () => {
    expect(autostartConfig('?autostart=1&landscape=martian')?.landscape).toBe('temperate');
  });

  it('coerces the seed to uint32, and falls back only on a non-numeric one', () => {
    expect(autostartConfig('?autostart=1&seed=-1')?.seed).toBe(0xffffffff);
    expect(autostartConfig('?autostart=1&seed=abc')?.seed).toBe(1);
    expect(autostartConfig('?autostart=1&seed=0')?.seed).toBe(0);
  });

  it('accepts every offered map size and landscape', () => {
    for (const size of [64, 128, 256, 512]) {
      expect(autostartConfig(`?autostart=1&size=${size}`)?.size).toBe(size);
    }
    for (const l of ['temperate', 'arctic', 'tropic', 'toyland']) {
      expect(autostartConfig(`?autostart=1&landscape=${l}`)?.landscape).toBe(l);
    }
  });

  it('treats any tier but "modern" as retro', () => {
    expect(autostartConfig('?autostart=1&tier=modern')?.visualTier).toBe('modern');
    expect(autostartConfig('?autostart=1&tier=retro')?.visualTier).toBe('retro');
    expect(autostartConfig('?autostart=1&tier=wat')?.visualTier).toBe('retro');
  });

  it('reads the TGP knobs, including a zero that is not a missing value', () => {
    const cfg = autostartConfig('?autostart=1&terrain=0&sea=3&smoothness=0');
    expect(cfg).toMatchObject({ terrainType: 0, seaLevel: 3, smoothness: 0 });
  });
});
