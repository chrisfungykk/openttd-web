/**
 * openttd-web dedicated lockstep relay server (P16b).
 *
 * A stateless relay: it assigns each connection a client id and rebroadcasts every
 * FrameMessage to all connected clients. The simulation itself runs on each client
 * (the sim is deterministic, so identical command streams yield identical state).
 *
 * Lives outside src/ and test/ — not bundled by vite, not part of the typecheck/lint
 * gate. Run with: `npm run server` (requires the `ws` dev dependency).
 */

import { WebSocketServer } from 'ws';

const port = process.env.PORT ? Number(process.env.PORT) : 7777;
const wss = new WebSocketServer({ port });

let nextClientId = 1;
const clients = new Set();

wss.on('connection', (ws) => {
  const clientId = nextClientId++;
  clients.add(ws);
  ws.send(JSON.stringify({ kind: 'welcome', clientId }));

  ws.on('message', (data) => {
    const text = data.toString();
    for (const c of clients) {
      if (c.readyState === c.OPEN) c.send(text);
    }
  });

  ws.on('close', () => clients.delete(ws));
});

// eslint-disable-next-line no-console
console.log(`openttd-web relay listening on ws://localhost:${port}`);
