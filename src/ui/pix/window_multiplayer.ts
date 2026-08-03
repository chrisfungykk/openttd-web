/**
 * Multiplayer windows (R6, spec 104 §1) — lobby, chat, client list.
 *
 * Q9 built and tested the *models* (`src/ui/multiplayer.ts`: the server list,
 * the chat scrollback, the connection state, the client-list rows) and stopped
 * there, because a window is browser-tier work. These are the windows: each one
 * projects a model and owns no state of its own.
 *
 * The chat entry reuses `Textbuf` + `TextFocus` (Q6), the same input the rename
 * dialogs use, so there is one text-entry implementation rather than two.
 */

import { str } from '../lang/strings';
import { PixWindow, type PixWindowManager } from './window';
import { vbox, hbox, label, textBtn, inset } from './widget';
import { Textbuf, KeyPressResult } from '../textbuf';
import { renderEditText } from './window_query';
import type { TextFocus } from './text_focus';
import {
  ChatLog, CONNECTION_TEXT, clientListRows,
  type ChatLine, type ConnectionState, type ServerEntry,
} from '../multiplayer';

/* --------------------------------------------------------------- lobby */

const WID_NAME = 1;
const WID_ADDRESS = 2;
const WID_CONNECT = 3;
const WID_DISCONNECT = 4;
/** Remembered-address rows start here; +1000 is that row's forget button. */
const WID_SERVER_BASE = 100;
const WID_FORGET_BASE = 1100;

export interface LobbyHooks {
  playerName: () => string;
  setPlayerName: (name: string) => void;
  servers: () => ServerEntry[];
  forget: (address: string) => void;
  connect: (address: string) => void;
  disconnect: () => void;
  state: () => ConnectionState;
}

/**
 * The lobby.
 *
 * Upstream's `WC_NETWORK_LOBBY` is a server *browser*, fed by openttd.org's
 * master server. We do not run that infrastructure and should not pretend to —
 * `ServerList`'s own comment says as much — so this lists the addresses the
 * player has actually connected to, most recent first. Calling it a browser
 * would promise a directory that does not exist.
 */
export function openLobby(
  mgr: PixWindowManager, focus: TextFocus, hooks: LobbyHooks,
): PixWindow {
  const name = new Textbuf(24, 96, undefined, hooks.playerName());
  const address = new Textbuf(64, 256, undefined, 'ws://localhost:7777');
  /** Which field has the keyboard, or null. */
  let editing: 'name' | 'address' | null = null;

  const build = (): ReturnType<typeof vbox> => {
    const servers = hooks.servers();
    const rows = servers.length > 0
      ? servers.map((s, i) => hbox([
        textBtn(WID_SERVER_BASE + i, s.address, { minWidth: 220, minHeight: 16 }),
        textBtn(WID_FORGET_BASE + i, str('STR_BUTTON_DELETE'), { minWidth: 60, minHeight: 16 }),
      ], { space: 3 }))
      : [label(str('STR_MP_NO_SERVERS'), { minWidth: 286, minHeight: 14 })];

    return vbox([
      label(str('STR_MP_PLAYER_NAME'), { minWidth: 286, minHeight: 14 }),
      inset(renderEditText(name.value, name.caretPos, editing === 'name'), {
        id: WID_NAME, minWidth: 286, minHeight: 18,
      }),
      label(str('STR_MP_SERVER_ADDRESS'), { minHeight: 14 }),
      inset(renderEditText(address.value, address.caretPos, editing === 'address'), {
        id: WID_ADDRESS, minWidth: 286, minHeight: 18,
      }),
      hbox([
        textBtn(WID_CONNECT, str('STR_MP_CONNECT'), { minWidth: 90, minHeight: 18 }),
        textBtn(WID_DISCONNECT, str('STR_MP_DISCONNECT'), { minWidth: 90, minHeight: 18 }),
      ], { space: 4 }),
      label(CONNECTION_TEXT[hooks.state()], { minWidth: 286, minHeight: 14 }),
      label(str('STR_MP_RECENT_SERVERS'), { minHeight: 14 }),
      ...rows,
    ], { space: 3, pad: [4, 4, 4, 4] });
  };

  const win = new PixWindow(build(), { title: str('STR_MP_LOBBY'), x: 140, y: 110 });

  const rebuild = (): void => {
    win.applyContent(build());
    wire();
  };

  function wire(): void {
    win.onClick(WID_NAME, () => { editing = 'name'; rebuild(); });
    win.onClick(WID_ADDRESS, () => { editing = 'address'; rebuild(); });
    win.onClick(WID_CONNECT, () => {
      hooks.setPlayerName(name.value);
      hooks.connect(address.value);
      rebuild();
    });
    win.onClick(WID_DISCONNECT, () => { hooks.disconnect(); rebuild(); });
    hooks.servers().forEach((s, i) => {
      win.onClick(WID_SERVER_BASE + i, () => {
        address.assign(s.address);
        rebuild();
      });
      win.onClick(WID_FORGET_BASE + i, () => { hooks.forget(s.address); rebuild(); });
    });
  }

  const target = {
    handleKey: (key: string, mods: { ctrl?: boolean; shift?: boolean }): boolean => {
      if (editing === null) return false;
      const buf = editing === 'name' ? name : address;
      const r = buf.handleKeyPress(key, mods);
      if (r === KeyPressResult.NotHandled) return false;
      if (r === KeyPressResult.Confirm || r === KeyPressResult.Cancel) editing = null;
      rebuild();
      return true;
    },
    isClosed: () => win.closed,
  };

  wire();
  focus.claim(target);
  win.refresh = rebuild;
  mgr.add(win);
  return win;
}

/* ---------------------------------------------------------------- chat */

const WID_CHAT_ENTRY = 1;
const WID_CHAT_SEND = 2;
const CHAT_VISIBLE_LINES = 12;

export interface ChatHooks {
  log: () => ChatLog;
  send: (text: string) => void;
}

/**
 * The chat window (`network_chat_gui.cpp`).
 *
 * `ChatLog` is already bounded at 200 lines — Q9's comment explains why an
 * unbounded scrollback is a slow leak rather than a crash — so this renders the
 * newest `CHAT_VISIBLE_LINES` of it and does not scroll. A scrollbar over a
 * feed that auto-follows is a control nobody uses.
 */
export function openChat(
  mgr: PixWindowManager, focus: TextFocus, hooks: ChatHooks,
): PixWindow {
  const entry = new Textbuf(200, 800);
  let typing = false;

  const build = (): ReturnType<typeof vbox> => {
    const lines: ChatLine[] = hooks.log().recent(CHAT_VISIBLE_LINES);
    const rows = lines.length > 0
      ? lines.map((l) => label(ChatLog.format(l), { minWidth: 300, minHeight: 13 }))
      : [label(str('STR_MP_NO_MESSAGES'), { minWidth: 300, minHeight: 13 })];
    return vbox([
      ...rows,
      hbox([
        inset(renderEditText(entry.value, entry.caretPos, typing), {
          id: WID_CHAT_ENTRY, minWidth: 234, minHeight: 18,
        }),
        textBtn(WID_CHAT_SEND, str('STR_MP_SEND'), { minWidth: 60, minHeight: 18 }),
      ], { space: 4 }),
    ], { space: 2, pad: [4, 4, 4, 4] });
  };

  const win = new PixWindow(build(), { title: str('STR_MP_CHAT'), x: 200, y: 260 });

  const rebuild = (): void => {
    win.applyContent(build());
    wire();
  };

  const send = (): void => {
    const text = entry.value.trim();
    if (text !== '') hooks.send(text);
    entry.assign('');
    typing = false;
    rebuild();
  };

  function wire(): void {
    win.onClick(WID_CHAT_ENTRY, () => { typing = true; rebuild(); });
    win.onClick(WID_CHAT_SEND, send);
  }

  const target = {
    handleKey: (key: string, mods: { ctrl?: boolean; shift?: boolean }): boolean => {
      if (!typing) return false;
      const r = entry.handleKeyPress(key, mods);
      if (r === KeyPressResult.NotHandled) return false;
      if (r === KeyPressResult.Confirm) { send(); return true; }
      if (r === KeyPressResult.Cancel) { typing = false; rebuild(); return true; }
      rebuild();
      return true;
    },
    isClosed: () => win.closed,
  };

  wire();
  focus.claim(target);
  // The log grows from the network, so the window re-reads it on every refresh
  // rather than only on a keystroke.
  win.refresh = rebuild;
  mgr.add(win);
  return win;
}

/* --------------------------------------------------------- client list */

const WID_KICK_BASE = 100;
const WID_BAN_BASE = 1100;

export interface ClientListHooks {
  clients: () => { id: number; name: string }[];
  self: () => number;
  /** True when this peer is the server — only then are kick/ban offered. */
  isServer: () => boolean;
  kick: (clientId: number) => void;
  ban: (clientId: number) => void;
}

/**
 * The client list (`network_client_gui.cpp`).
 *
 * Kick and ban appear only for the server, and only against *other* clients:
 * upstream's `NetworkServerKickClient` refuses `CLIENT_ID_SERVER` outright
 * (network_server.cpp:2031), because kicking the authority ends the game for
 * everyone. Hiding the button is the courtesy; the server enforces the rule.
 */
export function openClientList(
  mgr: PixWindowManager, hooks: ClientListHooks,
): PixWindow {
  const build = (): ReturnType<typeof vbox> => {
    const clients = hooks.clients();
    const self = hooks.self();
    const admin = hooks.isServer();
    const rows = clientListRows(clients, self);

    if (!admin || clients.length === 0) {
      return vbox(
        rows.map((r) => label(r, { minWidth: 220, minHeight: 14 })),
        { space: 2, pad: [4, 4, 4, 4] },
      );
    }
    return vbox(clients.map((c, i) => hbox([
      label(rows[i] ?? c.name, { minWidth: 150, minHeight: 16 }),
      // The server is client 1 here (the first to connect); it cannot remove
      // itself, so those two buttons are simply absent rather than disabled.
      ...(c.id === 1 ? [] : [
        textBtn(WID_KICK_BASE + i, str('STR_MP_KICK'), { minWidth: 54, minHeight: 16 }),
        textBtn(WID_BAN_BASE + i, str('STR_MP_BAN'), { minWidth: 54, minHeight: 16 }),
      ]),
    ], { space: 3 })), { space: 2, pad: [4, 4, 4, 4] });
  };

  const win = new PixWindow(build(), { title: str('STR_MP_CLIENT_LIST'), x: 420, y: 110 });

  const rebuild = (): void => {
    win.applyContent(build());
    wire();
  };

  function wire(): void {
    hooks.clients().forEach((c, i) => {
      win.onClick(WID_KICK_BASE + i, () => { hooks.kick(c.id); rebuild(); });
      win.onClick(WID_BAN_BASE + i, () => { hooks.ban(c.id); rebuild(); });
    });
  }

  wire();
  win.refresh = rebuild;
  mgr.add(win);
  return win;
}
