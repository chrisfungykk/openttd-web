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

const broadcast = (text, except = null) => {
  for (const c of clients.keys()) {
    if (c !== except && c.readyState === c.OPEN) c.send(text);
  }
};

const sendClientList = () => {
  const list = [...clients.values()].map((c) => ({ id: c.id, name: c.name }));
  broadcast(JSON.stringify({ kind: 'clients', clients: list }));
};

wss.on('connection', (ws) => {
  const clientId = nextClientId++;
  clients.set(ws, { id: clientId, name: `Player ${clientId}` });
  ws.send(JSON.stringify({ kind: 'welcome', clientId }));
  sendClientList();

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

    // Everything else — frames, checks, chat — is relayed unchanged.
    broadcast(text);
  });

  ws.on('close', () => {
    clients.delete(ws);
    sendClientList();
  });
});

// eslint-disable-next-line no-console
console.log(`openttd-web relay listening on ws://localhost:${port}`);
