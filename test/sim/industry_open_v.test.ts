/**
 * Dynamic industry opening (opt-in) — a monthly roll on a dedicated RNG (off the
 * shared stream) occasionally founds a new industry + fires the onOpen news hook.
 * Off by default ⇒ the determinism corpus is byte-identical.
 */

import { describe, expect, it } from 'vitest';
import { GameMap } from '../../src/sim/map';
import { ClearGround, makeClear } from '../../src/sim/clear';
import { IndustryManager } from '../../src/sim/industry';
import { Randomizer } from '../../src/sim/random';

function clearMap(): GameMap {
  const m = new GameMap(64, 64);
  m.height.fill(1);
  for (let t = 0; t < m.size; t++) makeClear(m, t, ClearGround.Grass, 0);
  return m;
}

function manager(map: GameMap): IndustryManager {
  return new IndustryManager(map, new Randomizer());
}

describe('dynamic industry opening', () => {
  it('opens industries over time when enabled + fires onOpen', () => {
    const im = manager(clearMap());
    let opened = 0;
    im.onOpen = () => opened++;
    im.enableDynamicOpen(1234);
    for (let i = 0; i < 300; i++) im.monthlyOpen();
    expect(im.industries.size).toBeGreaterThan(0);
    expect(opened).toBe(im.industries.size); // every open fired the hook
  });

  it('opens nothing when disabled (default off)', () => {
    const im = manager(clearMap());
    for (let i = 0; i < 300; i++) im.monthlyOpen();
    expect(im.industries.size).toBe(0);
  });

  it('is deterministic for a given seed', () => {
    const run = (): number => {
      const im = manager(clearMap());
      im.enableDynamicOpen(777);
      for (let i = 0; i < 200; i++) im.monthlyOpen();
      return im.industries.size;
    };
    const a = run();
    const b = run();
    expect(b).toBe(a);
    expect(a).toBeGreaterThan(0);
  });
});
