/**
 * Lockstep networking core tests (P16a). Includes an end-to-end determinism
 * fixture: canonical command order makes two peers converge byte-for-byte even
 * for an order-dependent command; raw arrival order diverges. Spec 16.
 */

import { describe, expect, it } from 'vitest';
import {
  LockstepBuffer,
  compareNetCommands,
  deserializeCommand,
  serializeCommand,
  type NetCommand,
} from '../../src/sim/lockstep';
import { Simulation } from '../../src/sim/simulation';
import { registerCommand } from '../../src/sim/command';

// Order-DEPENDENT command mutating hashed state: money = money*3 + n.
registerCommand('test:lockstep', (state, cmd) => {
  const n = Number(cmd.payload['n'] ?? 0);
  state.money = (Math.imul(state.money, 3) + n) >>> 0;
});

describe('command serialization', () => {
  it('is canonical: independent of payload key insertion order', () => {
    const a = serializeCommand({ tick: 5, type: 't', payload: { b: 2, a: 1 } });
    const b = serializeCommand({ tick: 5, type: 't', payload: { a: 1, b: 2 } });
    expect(a).toBe(b);
  });

  it('round-trips through deserialize', () => {
    const cmd = { tick: 42, type: 'build_rail', payload: { tile: 100, track: 3 } };
    expect(deserializeCommand(serializeCommand(cmd))).toEqual(cmd);
  });
});

describe('total order', () => {
  const mk = (clientId: number, seq: number, tick = 5): NetCommand => ({ tick, type: 't', payload: {}, clientId, seq });
  it('orders by tick, then clientId, then seq', () => {
    expect(compareNetCommands(mk(2, 0), mk(1, 9))).toBeGreaterThan(0); // client 2 after 1
    expect(compareNetCommands(mk(1, 0), mk(1, 1))).toBeLessThan(0); // same client, seq order
    expect(compareNetCommands(mk(1, 0, 4), mk(2, 0, 5))).toBeLessThan(0); // earlier tick first
  });
});

describe('LockstepBuffer', () => {
  it('drains in canonical order regardless of enqueue order', () => {
    const c1: NetCommand = { tick: 7, type: 't', payload: {}, clientId: 1, seq: 0 };
    const c2: NetCommand = { tick: 7, type: 't', payload: {}, clientId: 2, seq: 0 };
    const a = new LockstepBuffer(2);
    const b = new LockstepBuffer(2);
    a.enqueue(7, c1);
    a.enqueue(7, c2);
    b.enqueue(7, c2);
    b.enqueue(7, c1);
    expect(a.drain(7)).toEqual(b.drain(7));
    expect(a.drain(7)).toEqual([]); // drained frame is cleared
  });

  it('targetFrame applies the delay', () => {
    expect(new LockstepBuffer(3).targetFrame(10)).toBe(13);
  });

  it('barrier: ready only once every client has committed', () => {
    const buf = new LockstepBuffer(1);
    expect(buf.isReady(5, [1, 2])).toBe(false);
    buf.commit(5, 1);
    expect(buf.isReady(5, [1, 2])).toBe(false);
    buf.commit(5, 2);
    expect(buf.isReady(5, [1, 2])).toBe(true);
  });
});

describe('end-to-end lockstep determinism', () => {
  const T = 5;
  const c1: NetCommand = { tick: T, type: 'test:lockstep', payload: { n: 5 }, clientId: 1, seq: 0 };
  const c2: NetCommand = { tick: T, type: 'test:lockstep', payload: { n: 9 }, clientId: 2, seq: 0 };

  function runOrdered(cmds: NetCommand[]): string {
    const sim = new Simulation(0x1234);
    for (const c of cmds) sim.commands.submit(c);
    sim.run(T + 1);
    return sim.hash();
  }

  it('opposite arrival orders converge after canonical drain', () => {
    const a = new LockstepBuffer(2);
    const b = new LockstepBuffer(2);
    a.enqueue(T, c1);
    a.enqueue(T, c2);
    b.enqueue(T, c2);
    b.enqueue(T, c1);
    expect(runOrdered(a.drain(T))).toBe(runOrdered(b.drain(T)));
  });

  it('raw arrival order can diverge (so canonical order matters)', () => {
    expect(runOrdered([c1, c2])).not.toBe(runOrdered([c2, c1]));
  });
});
