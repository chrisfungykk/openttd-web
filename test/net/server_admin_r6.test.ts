/**
 * R6 (spec 104 §2, §3) — the two server-side rules.
 *
 * Both live on the server rather than in the UI, and the reason is the same for
 * each: a hand-crafted message never goes near the UI. Hiding a kick button is
 * a courtesy; refusing the kick is the rule.
 *
 * `server/admin.mjs` exists so these are testable — the relay itself needs a
 * socket, and the interesting part of it does not.
 */

import { describe, expect, it } from 'vitest';
// @ts-expect-error — plain-JS server module, no types by design
import { resolveAdmin, resolvePauseOnJoin } from '../../server/admin.mjs';

interface Verdict { kick: number | null; ban: string | null; reason: string }

const CLIENTS = [
  { id: 1, address: '10.0.0.1' }, // the authority
  { id: 2, address: '10.0.0.2' },
  { id: 3, address: '10.0.0.2' }, // same address as 2 — two tabs, one machine
];

describe('resolveAdmin (spec 104 §2)', () => {
  it('kicks the named client', () => {
    const v = resolveAdmin(CLIENTS, { action: 'kick', clientId: 2, reason: 'spam' }) as Verdict;
    expect(v).toEqual({ kick: 2, ban: null, reason: 'spam' });
  });

  it('bans by address, not by client id', () => {
    // The id is assigned per connection and would be free again on the next
    // reconnect, so a ban by id is a kick with extra steps
    // (NetworkServerKickOrBanIP, network_server.cpp:2041).
    const v = resolveAdmin(CLIENTS, { action: 'ban', clientId: 2, reason: '' }) as Verdict;
    expect(v.kick).toBe(2);
    expect(v.ban).toBe('10.0.0.2');
  });

  it('refuses to remove the authority', () => {
    // `NetworkServerKickClient` returns early on CLIENT_ID_SERVER
    // (network_server.cpp:2031): kicking the authority ends the game for
    // everyone, including whoever pressed the button.
    expect(resolveAdmin(CLIENTS, { action: 'kick', clientId: 1, reason: '' }))
      .toMatchObject({ kick: null });
    expect(resolveAdmin(CLIENTS, { action: 'ban', clientId: 1, reason: '' }))
      .toMatchObject({ kick: null, ban: null });
  });

  it('ignores an unknown client', () => {
    expect(resolveAdmin(CLIENTS, { action: 'kick', clientId: 99, reason: '' }))
      .toMatchObject({ kick: null });
  });

  it('ignores an unknown action, however it was crafted', () => {
    for (const action of ['delete', '', undefined, 'KICK']) {
      expect(resolveAdmin(CLIENTS, { action, clientId: 2, reason: '' }))
        .toMatchObject({ kick: null });
    }
    expect(resolveAdmin(CLIENTS, null)).toMatchObject({ kick: null });
  });

  it('does not trust a non-string reason', () => {
    const v = resolveAdmin(CLIENTS, { action: 'kick', clientId: 2, reason: { evil: 1 } }) as Verdict;
    expect(v.reason).toBe('');
  });

  it('bans nothing when the client has no address', () => {
    const v = resolveAdmin([{ id: 1, address: 'a' }, { id: 2, address: '' }],
      { action: 'ban', clientId: 2, reason: '' }) as Verdict;
    expect(v.kick).toBe(2);
    expect(v.ban).toBeNull(); // still kicked; nothing to add to the ban list
  });
});

describe('resolvePauseOnJoin (spec 104 §3)', () => {
  const base = { pauseOnJoin: true, joiningCount: 0, currentlyPaused: false, latestFrame: 100 };

  it('pauses when a client starts joining', () => {
    const m = resolvePauseOnJoin({ ...base, joiningCount: 1 });
    expect(m).toMatchObject({ kind: 'pause', paused: true, reason: 'join' });
  });

  it('names a frame ahead of the latest, not the latest', () => {
    // A pause at a frame already executed would be executed by nobody. Two
    // ahead is far enough that every peer has it before that frame comes up,
    // and close enough that the pause is not visibly late.
    const m = resolvePauseOnJoin({ ...base, joiningCount: 1 }) as { frame: number };
    expect(m.frame).toBeGreaterThan(base.latestFrame);
  });

  it('resumes when the last joiner finishes', () => {
    const m = resolvePauseOnJoin({ ...base, joiningCount: 0, currentlyPaused: true });
    expect(m).toMatchObject({ paused: false });
  });

  it('says nothing when the state has not changed', () => {
    // Re-broadcasting a pause every time a client sends a frame would flood the
    // wire and re-pause an already-paused game at a newer frame.
    expect(resolvePauseOnJoin({ ...base, joiningCount: 1, currentlyPaused: true })).toBeNull();
    expect(resolvePauseOnJoin({ ...base, joiningCount: 0, currentlyPaused: false })).toBeNull();
  });

  it('does nothing at all when the setting is off', () => {
    // `pause_on_join` is a *server* setting; a client cannot turn it off for
    // everyone else, and with it off a joiner never stops the game.
    expect(resolvePauseOnJoin({ ...base, pauseOnJoin: false, joiningCount: 3 })).toBeNull();
    expect(resolvePauseOnJoin({
      ...base, pauseOnJoin: false, joiningCount: 0, currentlyPaused: true,
    })).toBeNull();
  });

  it('stays paused while several clients are still joining', () => {
    expect(resolvePauseOnJoin({ ...base, joiningCount: 3, currentlyPaused: true })).toBeNull();
    // ...and only resumes once the count reaches zero.
    expect(resolvePauseOnJoin({ ...base, joiningCount: 0, currentlyPaused: true }))
      .toMatchObject({ paused: false });
  });
});
