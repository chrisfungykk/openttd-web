/**
 * Multiplayer lockstep client (P16b): two clients over an in-process Hub execute
 * an identical per-tick command sequence and stay byte-identical, even for
 * order-dependent commands issued from different peers.
 */

import { describe, expect, it } from 'vitest';
import { Simulation } from '../../src/sim/simulation';
import { registerCommand } from '../../src/sim/command';
import { Hub } from '../../src/net/transport';
import { LockstepClient } from '../../src/net/client';

// Order-dependent command mutating hashed state.
registerCommand('test:net', (state, cmd) => {
  const n = Number(cmd.payload['n'] ?? 0);
  state.money = (Math.imul(state.money, 3) + n) >>> 0;
});

function pair(checkInterval = 0): { c1: LockstepClient; c2: LockstepClient; s1: Simulation; s2: Simulation } {
  const s1 = new Simulation(0x1);
  const s2 = new Simulation(0x1);
  const hub = new Hub();
  const c1 = new LockstepClient(s1, 1, [1, 2], hub.connect(), 3, checkInterval);
  const c2 = new LockstepClient(s2, 2, [1, 2], hub.connect(), 3, checkInterval);
  return { c1, c2, s1, s2 };
}

describe('lockstep client', () => {
  it('two peers stay hash-identical with order-dependent commands from both', () => {
    const { c1, c2, s1, s2 } = pair();
    for (let t = 0; t < 30; t++) {
      if (t === 5) {
        c1.issue('test:net', { n: 5 });
        c2.issue('test:net', { n: 9 }); // same frame, both peers
      }
      if (t === 12) c1.issue('test:net', { n: 3 });
      c1.sendFrame();
      c2.sendFrame();
      expect(c1.canAdvance()).toBe(true);
      expect(c2.canAdvance()).toBe(true);
      c1.advance();
      c2.advance();
      expect(s1.hash()).toBe(s2.hash());
    }
    // A command actually ran (money diverged from the initial value on both).
    expect(s1.state.money).not.toBe(new Simulation(0x1).state.money);
  });

  it('a command from one peer applies identically on both', () => {
    const { c1, c2, s1, s2 } = pair();
    for (let t = 0; t < 12; t++) {
      if (t === 2) c1.issue('test:net', { n: 7 });
      c1.sendFrame();
      c2.sendFrame();
      c1.advance();
      c2.advance();
    }
    expect(s1.state.money).toBe(s2.state.money);
    expect(s1.hash()).toBe(s2.hash());
  });

  it('desync detection: in-sync peers never flag a desync', () => {
    const { c1, c2 } = pair(4);
    let fired = 0;
    c1.onDesync = () => fired++;
    c2.onDesync = () => fired++;
    for (let t = 0; t < 20; t++) {
      if (t === 6) c1.issue('test:net', { n: 4 }); // identical command stream on both
      c1.sendFrame();
      c2.sendFrame();
      c1.advance();
      c2.advance();
    }
    expect(c1.desynced).toBe(false);
    expect(c2.desynced).toBe(false);
    expect(fired).toBe(0);
  });

  it('desync detection: a diverged sim is flagged at the next checkpoint', () => {
    const { c1, c2, s1 } = pair(4);
    const seen: number[] = [];
    c1.onDesync = (info) => seen.push(info.frame);
    for (let t = 0; t < 12; t++) {
      // Inject an out-of-band divergence into peer 1 only (a desync bug).
      if (t === 2) s1.state.money = (s1.state.money + 1) >>> 0;
      c1.sendFrame();
      c2.sendFrame();
      c1.advance();
      c2.advance();
    }
    expect(c1.desynced).toBe(true);
    expect(c2.desynced).toBe(true);
    expect(seen[0]).toBe(4); // first checkpoint after the frame-2 divergence
  });

  it('barrier: a peer cannot advance a frame a participant has not committed', () => {
    const s1 = new Simulation(0x1);
    const s2 = new Simulation(0x1);
    const hub = new Hub();
    const c1 = new LockstepClient(s1, 1, [1, 2], hub.connect(), 3);
    new LockstepClient(s2, 2, [1, 2], hub.connect(), 3); // c2 never sends
    // c1 advances the pre-seeded frames 0,1,2, then stalls waiting on c2 at frame 3.
    for (let t = 0; t < 3; t++) {
      c1.sendFrame();
      expect(c1.canAdvance()).toBe(true);
      c1.advance();
    }
    expect(c1.tick).toBe(3);
    c1.sendFrame();
    expect(c1.canAdvance()).toBe(false); // frame 3 missing client 2's commit
  });
});
