/**
 * Cheats + console (P17b).
 */

import { describe, expect, it } from 'vitest';
import { Simulation } from '../../src/sim/simulation';
import { Cheats, MONEY_CHEAT_AMOUNT } from '../../src/sim/cheats';
import { Console, registerBuiltinConsole, type ConsoleContext } from '../../src/sim/console';

describe('money_cheat command', () => {
  it('raises the balance deterministically through the command system', () => {
    const sim = new Simulation(0x1);
    const before = sim.state.money;
    sim.commands.submit({ tick: 0, type: 'money_cheat', payload: { amount: 5000 } });
    sim.run(1);
    expect(sim.state.money).toBe(before + 5000);
  });

  it('defaults to the money cheat amount', () => {
    const sim = new Simulation(0x1);
    const before = sim.state.money;
    sim.commands.submit({ tick: 0, type: 'money_cheat', payload: {} });
    sim.run(1);
    expect(sim.state.money).toBe(before + MONEY_CHEAT_AMOUNT);
  });
});

describe('Cheats flags', () => {
  it('toggles and records beenUsed', () => {
    const c = new Cheats();
    expect(c.get('magicBulldozer')).toBe(false);
    expect(c.toggle('magicBulldozer')).toBe(true);
    expect(c.get('magicBulldozer')).toBe(true);
    c.set('noJetcrash', true);
    expect(c.beenUsed.has('magicBulldozer')).toBe(true);
    expect(c.beenUsed.has('noJetcrash')).toBe(true);
    expect(c.beenUsed.has('setupProd')).toBe(false);
  });
});

describe('console', () => {
  const ctx = (): ConsoleContext => ({ state: { money: 100 }, cheats: new Cheats() });
  function make(): Console {
    const c = new Console();
    registerBuiltinConsole(c);
    return c;
  }

  it('lists commands, echoes, reports unknown commands', () => {
    const c = make();
    expect(c.exec('help', ctx())).toEqual(['Commands: cheat, echo, help, money']);
    expect(c.exec('echo hello world', ctx())).toEqual(['hello world']);
    expect(c.exec('nope', ctx())).toEqual(['Unknown command: nope']);
    expect(c.exec('', ctx())).toEqual([]);
  });

  it('queries and applies the money cheat', () => {
    const c = make();
    const x = ctx();
    expect(c.exec('money', x)).toEqual(['money: 100']);
    expect(c.exec('money 250', x)).toEqual(['money: 350']);
    expect(x.state.money).toBe(350);
  });

  it('toggles and sets cheat flags', () => {
    const c = make();
    const x = ctx();
    expect(c.exec('cheat magicBulldozer', x)).toEqual(['magicBulldozer: on']);
    expect(x.cheats.get('magicBulldozer')).toBe(true);
    expect(c.exec('cheat magicBulldozer off', x)).toEqual(['magicBulldozer: off']);
    expect(c.exec('cheat bogus', x)).toEqual(['unknown cheat: bogus']);
  });
});
