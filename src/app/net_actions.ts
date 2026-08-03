/**
 * The multiplayer window actions (R6, spec 104) — `win.lobby`, `win.chat`,
 * `win.clients`.
 *
 * A separate module for the same reason `tool_actions.ts` and `view_actions.ts`
 * are: main.ts is at its structure cap, and three openers over one session
 * object read better together than scattered through a 200-line action map.
 */

import { openLobby, openChat, openClientList } from '../ui/pix/window_multiplayer';
import type { PixWindow, PixWindowManager } from '../ui/pix/window';
import type { TextFocus } from '../ui/pix/text_focus';
import type { NetSession } from './net_session';

export interface NetActionDeps {
  mgr: PixWindowManager;
  focus: TextFocus;
  session: NetSession;
  /** `openOnce` — dedupes so a second click focuses rather than stacking. */
  openOnce: (key: string, make: () => PixWindow) => void;
}

export function buildNetActions(d: NetActionDeps): Record<string, () => void> {
  const { mgr, focus, session } = d;
  return {
    'win.lobby': () => d.openOnce('mp-lobby', () => openLobby(mgr, focus, {
      playerName: () => session.playerName,
      setPlayerName: (n) => session.setPlayerName(n),
      servers: () => session.servers.all(),
      forget: (a) => session.servers.forget(a),
      connect: (a) => session.connect(a),
      disconnect: () => session.disconnect(),
      state: () => session.connectionState,
    })),

    'win.chat': () => d.openOnce('mp-chat', () => openChat(mgr, focus, {
      log: () => session.chat,
      send: (t) => session.send(t),
    })),

    'win.clients': () => d.openOnce('mp-clients', () => openClientList(mgr, {
      clients: () => session.clients(),
      self: () => session.clientId,
      isServer: () => session.isServer(),
      kick: (id) => session.kick(id),
      ban: (id) => session.ban(id),
    })),
  };
}
