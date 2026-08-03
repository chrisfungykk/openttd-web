/**
 * R6 (spec 104) — the multiplayer session, admin messages and pause-on-join.
 *
 * Q9 built the models and the transport and stopped: nothing in `src/app` had
 * ever constructed a `LockstepClient`, so the chat log had no chat in it and
 * the client list had no clients. These tests drive the seam that closes that —
 * `NetSession` — over an in-process transport, and check the two rules the
 * server has to enforce because a UI guard cannot.
 */

import { describe, expect, it } from 'vitest';
import { Simulation } from '../../src/sim/simulation';
import { NetSession } from '../../src/app/net_session';
import type { NetMessage } from '../../src/net/protocol';
import type { WebSocketTransport } from '../../src/net/transport';

/**
 * A transport that records what was sent and lets a test push messages back,
 * standing in for the socket. Typed as the real class because `NetSession`
 * takes a factory rather than an interface — it owns a concrete socket.
 */
class FakeTransport {
  sent: NetMessage[] = [];
  closed = false;
  private handler: ((m: NetMessage) => void) | null = null;

  send(m: NetMessage): void { this.sent.push(m); }
  onMessage(h: (m: NetMessage) => void): void { this.handler = h; }
  close(): void { this.closed = true; }
  /** Deliver a message as if it had arrived from the server. */
  deliver(m: NetMessage): void { this.handler?.(m); }
}

function session(): { s: NetSession; t: FakeTransport } {
  const t = new FakeTransport();
  const s = new NetSession(
    new Simulation(1, { mapSizeX: 64, mapSizeY: 64 }),
    null,
    () => t as unknown as WebSocketTransport,
    () => 1000,
  );
  return { s, t };
}

describe('NetSession — connecting', () => {
  it('starts offline and reports it', () => {
    const { s } = session();
    expect(s.connectionState).toBe('offline');
    expect(s.clients()).toEqual([]);
  });

  it('takes its id from the server welcome', () => {
    // `welcome` has been on the wire since P16b and nothing read it, because
    // nothing on the client side had a connection to read it with.
    const { s, t } = session();
    s.connect('ws://localhost:7777');
    expect(s.connectionState).toBe('connecting');
    t.deliver({ kind: 'welcome', clientId: 3 });
    expect(s.clientId).toBe(3);
    expect(s.connectionState).toBe('connected');
  });

  it('remembers the address it connected to', () => {
    const { s } = session();
    s.connect('ws://example:7777');
    expect(s.servers.all().map((e) => e.address)).toContain('ws://example:7777');
  });

  it('ignores a second connect while already connecting', () => {
    const { s } = session();
    s.connect('ws://a:1');
    s.connect('ws://b:2');
    // The second address is not remembered, because the connect was refused
    // rather than silently replacing a live socket.
    expect(s.servers.all().map((e) => e.address)).not.toContain('ws://b:2');
  });

  it('survives a malformed address rather than throwing', () => {
    const s = new NetSession(
      new Simulation(1, { mapSizeX: 64, mapSizeY: 64 }),
      null,
      () => { throw new Error('bad url'); },
    );
    expect(() => s.connect('not a url')).not.toThrow();
    expect(s.connectionState).toBe('offline');
  });

  it('closes the socket on disconnect', () => {
    // A session that cannot disconnect leaks a socket per attempt.
    const { s, t } = session();
    s.connect('ws://localhost:7777');
    t.deliver({ kind: 'welcome', clientId: 1 });
    s.disconnect();
    expect(t.closed).toBe(true);
    expect(s.connectionState).toBe('offline');
    expect(s.clientId).toBe(0);
  });
});

describe('NetSession — chat', () => {
  it('echoes our own line locally, because the relay does not send it back', () => {
    const { s, t } = session();
    s.connect('ws://x:1');
    t.deliver({ kind: 'welcome', clientId: 2 });
    s.setPlayerName('Ada');
    s.send('hello');
    expect(t.sent.some((m) => m.kind === 'chat' && m.text === 'hello')).toBe(true);
    expect(s.chat.lines.some((l) => l.text === 'hello' && l.clientId === 2)).toBe(true);
  });

  it('says so rather than swallowing a message sent while offline', () => {
    // A chat box that eats messages when disconnected looks broken rather than
    // disconnected.
    const { s, t } = session();
    s.send('hello');
    expect(t.sent).toEqual([]);
    expect(s.chat.lines.at(-1)?.text).toBe('Not connected');
  });

  it('records a peer line', () => {
    const { s, t } = session();
    s.connect('ws://x:1');
    t.deliver({ kind: 'welcome', clientId: 1 });
    t.deliver({ kind: 'chat', clientId: 2, name: 'Bob', text: 'hi' });
    expect(s.chat.lines.some((l) => l.name === 'Bob' && l.text === 'hi')).toBe(true);
  });

  it('narrates joins and leaves', () => {
    // The client list is a window a player may not have open, and a silent
    // arrival is how a multiplayer game gets confusing.
    const { s, t } = session();
    s.connect('ws://x:1');
    t.deliver({ kind: 'welcome', clientId: 1 });
    t.deliver({ kind: 'clients', clients: [{ id: 1, name: 'A' }, { id: 2, name: 'B' }] });
    expect(s.chat.lines.some((l) => l.text === 'B joined')).toBe(true);
    t.deliver({ kind: 'clients', clients: [{ id: 1, name: 'A' }] });
    expect(s.chat.lines.some((l) => l.text === 'B left')).toBe(true);
  });
});

describe('NetSession — administration (spec 104 §2)', () => {
  it('client 1 is the authority', () => {
    // The same "lowest id" rule the snapshot handshake already uses, rather
    // than a second election with its own failure modes.
    const { s, t } = session();
    s.connect('ws://x:1');
    t.deliver({ kind: 'welcome', clientId: 1 });
    expect(s.isServer()).toBe(true);
  });

  it('a later client is not', () => {
    const { s, t } = session();
    s.connect('ws://x:1');
    t.deliver({ kind: 'welcome', clientId: 4 });
    expect(s.isServer()).toBe(false);
  });

  it('sends kick and ban as admin requests', () => {
    const { s, t } = session();
    s.connect('ws://x:1');
    t.deliver({ kind: 'welcome', clientId: 1 });
    s.kick(2);
    s.ban(3);
    const admin = t.sent.filter((m) => m.kind === 'admin');
    expect(admin).toHaveLength(2);
    expect(admin[0]).toMatchObject({ action: 'kick', clientId: 2 });
    expect(admin[1]).toMatchObject({ action: 'ban', clientId: 3 });
  });

  it('being kicked disconnects and says why', () => {
    const { s, t } = session();
    s.connect('ws://x:1');
    t.deliver({ kind: 'welcome', clientId: 2 });
    t.deliver({ kind: 'kicked', reason: 'Banned by the server' });
    expect(s.connectionState).toBe('offline');
    expect(s.chat.lines.some((l) => l.text === 'Banned by the server')).toBe(true);
    expect(t.closed).toBe(true);
  });
});

describe('NetSession — pause on join (spec 104 §3)', () => {
  it('holds the pause against its frame rather than applying it on arrival', () => {
    // This is the whole point of the frame number. Our sim advances by frames
    // driven by the lockstep client, and every peer must execute the same
    // frames in the same order — a client that simply stops stepping when the
    // message lands has not paused the game, it has fallen behind it.
    const { s, t } = session();
    s.connect('ws://x:1');
    t.deliver({ kind: 'welcome', clientId: 1 });
    expect(s.pendingPause).toBeNull();

    t.deliver({ kind: 'pause', frame: 120, paused: true, reason: 'join' });
    expect(s.pendingPause).toEqual({ frame: 120, paused: true });

    t.deliver({ kind: 'pause', frame: 200, paused: false, reason: 'join' });
    expect(s.pendingPause).toEqual({ frame: 200, paused: false });
  });

  it('narrates the reason', () => {
    const { s, t } = session();
    s.connect('ws://x:1');
    t.deliver({ kind: 'welcome', clientId: 1 });
    t.deliver({ kind: 'pause', frame: 10, paused: true, reason: 'join' });
    expect(s.chat.lines.at(-1)?.text).toMatch(/client joining/);
    t.deliver({ kind: 'pause', frame: 20, paused: false, reason: 'join' });
    expect(s.chat.lines.at(-1)?.text).toBe('Game resumed');
  });
});

describe('NetSession — player name', () => {
  it('keeps the old name rather than accepting an empty one', () => {
    const { s } = session();
    const before = s.playerName;
    s.setPlayerName('   ');
    expect(s.playerName).toBe(before);
    s.setPlayerName('Grace');
    expect(s.playerName).toBe('Grace');
  });

  it('persists through the storage it was given', () => {
    const store = new Map<string, string>();
    const storage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => { store.set(k, v); },
    } as unknown as Storage;
    const s = new NetSession(new Simulation(1, { mapSizeX: 64, mapSizeY: 64 }), storage);
    s.setPlayerName('Hopper');
    const again = new NetSession(new Simulation(1, { mapSizeX: 64, mapSizeY: 64 }), storage);
    expect(again.playerName).toBe('Hopper');
  });
});

describe('the transport queues rather than throwing (R6)', () => {
  it('holds a message sent before the socket opens', async () => {
    // The browser throws from `send` on a CONNECTING socket, which reads as a
    // crash rather than as "not connected yet".
    const { WebSocketTransport } = await import('../../src/net/transport');
    const listeners = new Map<string, () => void>();
    const fakeWs = {
      readyState: 0, // CONNECTING
      sent: [] as string[],
      addEventListener(ev: string, fn: () => void) { listeners.set(ev, fn); },
      send(s: string) { this.sent.push(s); },
      close() { /* noop */ },
    };
    const t = new WebSocketTransport(fakeWs as unknown as WebSocket);
    t.send({ kind: 'chat', clientId: 1, name: 'A', text: 'early' });
    expect(fakeWs.sent).toHaveLength(0);

    fakeWs.readyState = 1; // OPEN
    listeners.get('open')?.();
    expect(fakeWs.sent).toHaveLength(1);
    expect(fakeWs.sent[0]).toContain('early');
  });
});
