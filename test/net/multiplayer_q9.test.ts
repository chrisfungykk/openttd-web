/**
 * Q9 (spec 100) — resync from snapshot, join-in-progress, and the lobby models.
 *
 * P16 detected a desync and stopped there. These drive what happens next, over
 * the in-process `Hub` transport rather than a socket, so the whole exchange is
 * deterministic and a failure points at the protocol rather than the network.
 */

import { describe, expect, it } from 'vitest';
import { Simulation } from '../../src/sim';
import { saveGame, loadGame } from '../../src/sim/save';
import { LockstepClient, base64ToBytes, bytesToBase64 } from '../../src/net/client';
import { Hub } from '../../src/net/transport';
import { LockstepBuffer } from '../../src/sim/lockstep';
import {
  CONNECTION_TEXT, ChatLog, ServerList, clientListRows, loadPlayerName, savePlayerName,
} from '../../src/ui/multiplayer';

/** A client whose snapshot codec swaps the whole simulation, as the app's does. */
function makeClient(hub: Hub, id: number, participants: number[]): {
  client: LockstepClient;
  sim: () => Simulation;
} {
  let sim = new Simulation(id === 1 ? 5 : 5);
  const client = new LockstepClient(sim, id, participants, hub.connect(), 3, 4);
  client.snapshotCodec = {
    save: () => saveGame(sim),
    load: (bytes) => { sim = loadGame(bytes); },
  };
  return { client, sim: () => sim };
}

describe('§2 base64 on the wire', () => {
  it('round-trips arbitrary bytes', () => {
    const bytes = new Uint8Array(Array.from({ length: 512 }, (_, i) => (i * 7) & 0xff));
    expect(base64ToBytes(bytesToBase64(bytes))).toEqual(bytes);
  });

  it('is needed because a typed array does not survive JSON', () => {
    // The reason the protocol carries base64 rather than the array: this is
    // what the naive version produces, and it fails much later looking like a
    // corrupt save.
    const bytes = new Uint8Array([1, 2, 3]);
    const naive = JSON.parse(JSON.stringify(bytes)) as unknown;
    expect(Array.isArray(naive)).toBe(false);
    expect(naive).toEqual({ 0: 1, 1: 2, 2: 3 });
  });

  it('handles an empty buffer', () => {
    expect(base64ToBytes(bytesToBase64(new Uint8Array()))).toEqual(new Uint8Array());
  });
});

describe('§2 dropBefore', () => {
  it('discards frames a snapshot already contains', () => {
    const buf = new LockstepBuffer(3);
    buf.enqueue(1, { type: 'x', payload: {}, clientId: 1, seq: 1, tick: 0 });
    buf.enqueue(5, { type: 'y', payload: {}, clientId: 1, seq: 2, tick: 0 });
    buf.commit(1, 1);
    buf.commit(5, 1);
    buf.dropBefore(5);
    // Frame 1 is gone; frame 5 survives.
    expect(buf.drain(1)).toEqual([]);
    expect(buf.drain(5)).toHaveLength(1);
  });

  it('keeps the snapshot frame itself', () => {
    const buf = new LockstepBuffer(3);
    buf.enqueue(4, { type: 'x', payload: {}, clientId: 1, seq: 1, tick: 0 });
    buf.dropBefore(4);
    expect(buf.drain(4)).toHaveLength(1);
  });
});

describe('§2 resync from a snapshot', () => {
  it('adopts the sender\'s world and clears the desync flag', () => {
    const hub = new Hub();
    const a = makeClient(hub, 1, [1, 2]);
    const b = makeClient(hub, 2, [1, 2]);

    // Diverge b deliberately: this is the state a desync leaves behind.
    b.sim().state.money = 999;
    b.client.desynced = true;
    a.sim().state.money = 424242;

    // b asks; a (the lowest id) answers.
    b.client.requestSnapshot();

    expect(b.client.desynced).toBe(false);
    expect(b.sim().state.money).toBe(424242);
  });

  it('only the lowest-numbered client answers a request', () => {
    // Deterministic, needs no election, and the next-lowest takes over if that
    // client leaves — spec 100 §3.
    const hub = new Hub();
    const a = makeClient(hub, 1, [1, 2, 3]);
    const b = makeClient(hub, 2, [1, 2, 3]);
    const c = makeClient(hub, 3, [1, 2, 3]);
    let offers = 0;
    for (const cl of [a, b, c]) {
      const orig = cl.client.snapshotCodec!.save;
      cl.client.snapshotCodec = {
        save: () => { offers++; return orig(); },
        load: cl.client.snapshotCodec!.load,
      };
    }
    c.client.requestSnapshot();
    expect(offers).toBe(1);
  });

  it('a corrupt snapshot leaves the client where it was', () => {
    const hub = new Hub();
    const a = makeClient(hub, 1, [1, 2]);
    const b = makeClient(hub, 2, [1, 2]);
    b.sim().state.money = 777;
    b.client.desynced = true;

    // Hand b garbage directly, as a broken peer would.
    hub.connect().send({ kind: 'snapshot', frame: 10, clientId: 1, data: 'not-base64!!' });

    expect(b.sim().state.money).toBe(777);
    expect(b.client.desynced).toBe(true); // still broken, and still says so
    void a;
  });

  it('fires onResync with the frame the snapshot was taken at', () => {
    // The frame must travel with the snapshot: restoring at the wrong one
    // desyncs immediately and permanently.
    const hub = new Hub();
    const a = makeClient(hub, 1, [1, 2]);
    const b = makeClient(hub, 2, [1, 2]);
    for (let i = 0; i < 8; i++) a.sim().tick();
    let seen = -1;
    b.client.onResync = (f) => { seen = f; };
    b.client.requestSnapshot();
    expect(seen).toBe(a.sim().state.tick);
  });

  it('a client with no codec ignores a snapshot rather than throwing', () => {
    const hub = new Hub();
    const sim = new Simulation(1);
    // Constructed for its side effect: it subscribes to the transport.
    new LockstepClient(sim, 2, [1, 2], hub.connect(), 3, 4);
    expect(() => {
      hub.connect().send({ kind: 'snapshot', frame: 1, clientId: 1, data: bytesToBase64(saveGame(sim)) });
    }).not.toThrow();
  });
});

describe('§5 chat', () => {
  it('attributes a line to its sender', () => {
    const hub = new Hub();
    const a = makeClient(hub, 1, [1, 2]);
    const b = makeClient(hub, 2, [1, 2]);
    a.client.name = 'Alice';
    const seen: string[] = [];
    b.client.onChat = (m) => seen.push(`${m.name}: ${m.text}`);
    a.client.chat('hello');
    expect(seen).toEqual(['Alice: hello']);
  });

  it('refuses an empty line', () => {
    const hub = new Hub();
    const a = makeClient(hub, 1, [1, 2]);
    const b = makeClient(hub, 2, [1, 2]);
    let n = 0;
    b.client.onChat = () => n++;
    a.client.chat('   ');
    expect(n).toBe(0);
  });

  it('the log is bounded, because an unbounded one is a slow leak', () => {
    const log = new ChatLog(5);
    for (let i = 0; i < 20; i++) log.add({ clientId: 1, name: 'A', text: `line ${i}` });
    expect(log.lines).toHaveLength(5);
    expect(log.lines[4]!.text).toBe('line 19');
  });

  it('a system line has no sender prefix', () => {
    const log = new ChatLog();
    log.system('Player 2 joined');
    expect(ChatLog.format(log.lines[0]!)).toBe('* Player 2 joined');
    expect(ChatLog.format({ clientId: 3, name: 'Bob', text: 'hi' })).toBe('<Bob> hi');
  });

  it('recent() is the newest lines, oldest first', () => {
    const log = new ChatLog();
    for (let i = 0; i < 10; i++) log.add({ clientId: 1, name: 'A', text: String(i) });
    expect(log.recent(3).map((l) => l.text)).toEqual(['7', '8', '9']);
  });
});

describe('§5 the server list', () => {
  const storage = (): Storage => {
    const map = new Map<string, string>();
    return {
      getItem: (k) => map.get(k) ?? null,
      setItem: (k, v) => { map.set(k, v); },
      removeItem: (k) => { map.delete(k); },
      clear: () => map.clear(),
      key: () => null,
      length: 0,
    } as Storage;
  };

  it('remembers addresses, most recent first', () => {
    const list = new ServerList(storage());
    list.remember('ws://a', 1);
    list.remember('ws://b', 2);
    expect(list.all().map((e) => e.address)).toEqual(['ws://b', 'ws://a']);
  });

  it('moves a repeat connection to the top rather than duplicating it', () => {
    const list = new ServerList(storage());
    list.remember('ws://a', 1);
    list.remember('ws://b', 2);
    list.remember('ws://a', 3);
    expect(list.all().map((e) => e.address)).toEqual(['ws://a', 'ws://b']);
  });

  it('ignores an empty address', () => {
    const list = new ServerList(storage());
    list.remember('   ', 1);
    expect(list.all()).toEqual([]);
  });

  it('forgets on request', () => {
    const list = new ServerList(storage());
    list.remember('ws://a', 1);
    list.forget('ws://a');
    expect(list.all()).toEqual([]);
  });

  it('survives corrupt storage rather than failing a boot', () => {
    const s = storage();
    s.setItem('ottd-servers', 'not json');
    expect(() => new ServerList(s)).not.toThrow();
    expect(new ServerList(s).all()).toEqual([]);
  });

  it('persists the player name', () => {
    const s = storage();
    savePlayerName(s, 'Alice');
    expect(loadPlayerName(s)).toBe('Alice');
    expect(loadPlayerName(null)).toBe('');
  });
});

describe('§5 the client list and connection state', () => {
  it('marks the local player', () => {
    const rows = clientListRows([{ id: 1, name: 'A' }, { id: 2, name: 'B' }], 2);
    expect(rows[0]).toBe('  A');
    expect(rows[1]).toBe('> B');
  });

  it('says so when nobody is connected', () => {
    expect(clientListRows([], 1)).toEqual(['(nobody connected)']);
  });

  it('names desynced separately from connected', () => {
    // A desynced client is still connected and still receiving — a player has
    // to be told the difference to know that resyncing will help.
    expect(CONNECTION_TEXT.desynced).not.toBe(CONNECTION_TEXT.connected);
    expect(CONNECTION_TEXT.desynced).toContain('Desynced');
  });

  it('updates from the server broadcast', () => {
    const hub = new Hub();
    const a = makeClient(hub, 1, [1, 2]);
    hub.connect().send({ kind: 'clients', clients: [{ id: 1, name: 'A' }, { id: 2, name: 'B' }] });
    expect(a.client.peers).toHaveLength(2);
  });
});

describe('§6 the two-client soak', () => {
  it('two clients issuing commands stay hash-identical', () => {
    // The property lockstep exists for: identical command streams, identical
    // state. This is the baseline the resync test below breaks deliberately.
    const hub = new Hub();
    const a = makeClient(hub, 1, [1, 2]);
    const b = makeClient(hub, 2, [1, 2]);

    for (let i = 0; i < 60; i++) {
      if (i % 7 === 0) a.client.issue('set_setting', { key: 'fences', value: 1 });
      if (i % 11 === 0) b.client.issue('set_setting', { key: 'fences', value: 0 });
      a.client.sendFrame();
      b.client.sendFrame();
      while (a.client.canAdvance() && a.sim().state.tick < i) a.client.advance();
      while (b.client.canAdvance() && b.sim().state.tick < i) b.client.advance();
    }

    expect(a.sim().state.tick).toBe(b.sim().state.tick);
    expect(a.sim().hash()).toBe(b.sim().hash());
    expect(a.client.desynced).toBe(false);
    expect(b.client.desynced).toBe(false);
  });

  it('a diverged client recovers to the other\'s exact state', () => {
    // The whole point of Q9: P16 could detect this and not fix it.
    const hub = new Hub();
    const a = makeClient(hub, 1, [1, 2]);
    const b = makeClient(hub, 2, [1, 2]);

    for (let i = 0; i < 20; i++) {
      a.client.sendFrame();
      b.client.sendFrame();
      while (a.client.canAdvance() && a.sim().state.tick < i) a.client.advance();
      while (b.client.canAdvance() && b.sim().state.tick < i) b.client.advance();
    }

    // Force a divergence no command could cause, so the hashes must differ.
    b.sim().state.money += 5000;
    expect(a.sim().hash()).not.toBe(b.sim().hash());

    b.client.requestSnapshot();
    expect(b.sim().hash()).toBe(a.sim().hash());
    expect(b.client.desynced).toBe(false);
  });

  it('a joining client adopts the world at the frame it was taken', () => {
    // Join-in-progress is the same exchange as a resync, minus prior state.
    const hub = new Hub();
    const a = makeClient(hub, 1, [1, 2]);
    for (let i = 0; i < 30; i++) {
      a.client.sendFrame();
      while (a.client.canAdvance() && a.sim().state.tick < i) a.client.advance();
    }
    a.sim().state.money = 987654;

    const joiner = makeClient(hub, 2, [1, 2]);
    expect(joiner.sim().state.tick).toBe(0);
    joiner.client.requestSnapshot();

    expect(joiner.sim().state.tick).toBe(a.sim().state.tick);
    expect(joiner.sim().state.money).toBe(987654);
    expect(joiner.sim().hash()).toBe(a.sim().hash());
  });
});
