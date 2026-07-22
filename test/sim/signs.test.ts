/**
 * B6 oracles: signs + land purchase. Spec docs/spec/31-build-tools.md (B6).
 */
import { describe, it, expect } from 'vitest';
import { Simulation } from '../../src/sim';
import { SignManager, LandManager } from '../../src/sim/signs';

function run(sim: Simulation, type: string, payload: Record<string, number | string>): void {
  sim.commands.submit({ tick: sim.state.tick, type, payload });
  sim.commands.runTick(sim.state, sim.state.tick);
}

describe('SignManager', () => {
  it('places, renames, removes, and lists signs', () => {
    const sm = new SignManager();
    const a = sm.place(100, 'Alpha');
    const b = sm.place(200, 'Beta');
    expect(a.id).not.toBe(b.id);
    expect(sm.list().map((s) => s.text)).toEqual(['Alpha', 'Beta']);
    expect(sm.rename(a.id, 'Alpha2')).toBe(true);
    expect(sm.signs.get(a.id)!.text).toBe('Alpha2');
    expect(sm.remove(b.id)).toBe(true);
    expect(sm.list()).toHaveLength(1);
    expect(sm.rename(999, 'x')).toBe(false);
  });
});

describe('LandManager', () => {
  it('purchases, blocks double-purchase, and sells by owner', () => {
    const lm = new LandManager();
    expect(lm.purchase(50, 1)).toBe(true);
    expect(lm.isOwned(50)).toBe(true);
    expect(lm.purchase(50, 1)).toBe(false); // already owned
    expect(lm.sell(50, 2)).toBe(false); // wrong owner
    expect(lm.sell(50, 1)).toBe(true);
    expect(lm.isOwned(50)).toBe(false);
    expect(lm.count).toBe(0);
  });
});

describe('sign + land commands', () => {
  it('place_sign records a sign', () => {
    const sim = new Simulation(1);
    run(sim, 'place_sign', { tile: 42, text: 'Depot here' });
    expect(sim.state.signs.list()).toHaveLength(1);
    expect(sim.state.signs.list()[0]!.text).toBe('Depot here');
  });

  it('buy_land charges the company and marks the tile owned', () => {
    const sim = new Simulation(1);
    sim.state.money = 100000;
    const before = sim.state.money;
    run(sim, 'buy_land', { tile: 7 });
    expect(sim.state.land.isOwned(7)).toBe(true);
    expect(sim.state.money).toBeLessThan(before);
  });

  it('sell_land refunds and clears ownership', () => {
    const sim = new Simulation(1);
    run(sim, 'buy_land', { tile: 8 });
    const afterBuy = sim.state.money;
    run(sim, 'sell_land', { tile: 8 });
    expect(sim.state.land.isOwned(8)).toBe(false);
    expect(sim.state.money).toBeGreaterThan(afterBuy);
  });
});
