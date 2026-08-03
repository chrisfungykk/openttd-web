/**
 * openttd-web dedicated lockstep relay server (P16b, extended Q9).
 *
 * Still a relay: the simulation runs on each client, and identical command
 * streams yield identical state because the sim is deterministic. The server
 * assigns client ids and rebroadcasts frames.
 *
 * Q9 (spec 100 §3) gives it the one piece of state it cannot avoid holding —
 * **the most recent world snapshot** — because a joining client needs to know
 * what the world is, and a stateless relay cannot answer that. It still does
 * not simulate: it stores bytes and a frame number.
 *
 * Lives outside src/ and test/ — not bundled by vite, not part of the
 * typecheck/lint gate. Run with: `npm run server` (requires `ws`).
 */

import { WebSocketServer } from 'ws';
// R6 (spec 104): the two rules a UI cannot enforce, in a file a test can import.
import { resolveAdmin, resolvePauseOnJoin } from './admin.mjs';

const port = process.env.PORT ? Number(process.env.PORT) : 7777;
const wss = new WebSocketServer({ port });

let nextClientId = 1;
/** ws -> { id, name } */
const clients = new Map();

/**
 * The newest snapshot any client has offered: `{ frame, data, clientId }`.
 *
 * Replaced only by a *newer* frame. Out-of-order arrival is normal — two
 * clients can offer within the same interval and the network reorders them —
 * and taking the older one would hand a joiner a world further behind than the
 * one already held.
 */
let snapshot = null;

/**
 * R6 (spec 104 §2): banned remote addresses.
 *
 * **A ban is by address, not by client id** — upstream's
 * `NetworkServerKickOrBanIP` (network_server.cpp:2041) bans the IP and then
 * kicks, because the id is assigned per connection and would be free again on
 * the next reconnect. A ban by id is a kick with extra steps.
 */
const banned = new Set();

/**
 * R6 (spec 104 §3): the current frame, and whether a joiner has paused the game.
 *
 * `latestFrame` is the highest frame any client has sent, so a pause can be
 * scheduled *ahead* of it — a pause at a frame already executed would be
 * executed by nobody.
 */
let latestFrame = 0;
let pausedForJoin = false;
/** Clients that have connected but not yet reported themselves active. */
const joining = new Set();
/** `pause_on_join` — a server-side setting; a client cannot turn it off. */
const pauseOnJoin = process.env.PAUSE_ON_JOIN !== '0';

const broadcast = (text, except = null) => {
  for (const c of clients.keys()) {
    if (c !== except && c.readyState === c.OPEN) c.send(text);
  }
};

const sendClientList = () => {
  const list = [...clients.values()].map((c) => ({ id: c.id, name: c.name }));
  broadcast(JSON.stringify({ kind: 'clients', clients: list }));
};

/**
 * `CheckPauseOnJoin` (network.cpp:458). Pause while any client is between
 * connected and active; unpause when the last one finishes.
 *
 * The pause goes out as a *message carrying a frame*, not as a server-local
 * flag, so every peer stops at the same frame. A client that merely stopped
 * stepping would fall behind rather than pause (spec 104 §3).
 */
const checkPauseOnJoin = () => {
  const msg = resolvePauseOnJoin({
    pauseOnJoin,
    joiningCount: joining.size,
    currentlyPaused: pausedForJoin,
    latestFrame,
  });
  if (!msg) return;
  pausedForJoin = msg.paused;
  broadcast(JSON.stringify(msg));
};

wss.on('connection', (ws, req) => {
  const address = req?.socket?.remoteAddress ?? '';
  if (banned.has(address)) {
    // Refuse at accept time — the point of a ban is that the connection never
    // becomes a client.
    ws.send(JSON.stringify({ kind: 'kicked', reason: 'Banned from this server' }));
    ws.close();
    return;
  }

  const clientId = nextClientId++;
  clients.set(ws, { id: clientId, name: `Player ${clientId}`, address });
  ws.send(JSON.stringify({ kind: 'welcome', clientId }));
  sendClientList();
  // A fresh client is joining until it says otherwise — it has not got the
  // world yet, which is exactly what `NetworkHasJoiningClient` tests.
  joining.add(ws);
  checkPauseOnJoin();

  ws.on('message', (data) => {
    const text = data.toString();

    let msg = null;
    try {
      msg = JSON.parse(text);
    } catch {
      return; // not our protocol; drop rather than relay garbage
    }

    if (msg.kind === 'snapshot') {
      // Newer only — see the note on `snapshot` above.
      if (!snapshot || msg.frame > snapshot.frame) {
        snapshot = { frame: msg.frame, data: msg.data, clientId: msg.clientId };
      }
      return; // a snapshot is for the server, not for every peer
    }

    if (msg.kind === 'request_snapshot') {
      if (snapshot) {
        // Answer directly rather than relaying: only the asker needs it, and
        // it is the largest message on the wire.
        ws.send(JSON.stringify({
          kind: 'snapshot',
          frame: snapshot.frame,
          clientId: snapshot.clientId,
          data: snapshot.data,
        }));
      } else {
        // Nobody has offered one yet: relay the request so a peer produces it.
        broadcast(text, ws);
      }
      return;
    }

    if (msg.kind === 'admin') {
      // R6 (spec 104 §2). Both guards live here rather than in the UI: a UI
      // guard is a courtesy, and these have to hold against a hand-crafted
      // message.
      const verdict = resolveAdmin([...clients.values()], msg);
      if (verdict.kick === null) return;
      if (verdict.ban) banned.add(verdict.ban);
      const entry = [...clients.entries()].find(([, c]) => c.id === verdict.kick);
      if (entry) {
        entry[0].send(JSON.stringify({ kind: 'kicked', reason: verdict.reason }));
        entry[0].close();
      }
      return; // an admin request is for the server, not for every peer
    }

    if (msg.kind === 'frame' && typeof msg.frame === 'number' && msg.frame > latestFrame) {
      latestFrame = msg.frame;
    }

    if (msg.kind === 'check') {
      // A client sending state checks has the world and is running it — that
      // is `STATUS_ACTIVE`, and it is what ends the join pause.
      if (joining.delete(ws)) checkPauseOnJoin();
    }

    // Everything else — frames, checks, chat — is relayed unchanged.
    broadcast(text);
  });

  ws.on('close', () => {
    clients.delete(ws);
    joining.delete(ws);
    sendClientList();
    checkPauseOnJoin();
  });
});

// eslint-disable-next-line no-console
console.log(`openttd-web relay listening on ws://localhost:${port}`);
