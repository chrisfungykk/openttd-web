/**
 * Multiplayer transport — P16b. A symmetric message channel: an in-process Hub for
 * tests/single-process play, and a WebSocket adapter for real networking.
 * Spec: docs/spec/19-mp-transport.md.
 */

import type { NetMessage } from './protocol';

export interface Transport {
  send(msg: NetMessage): void;
  onMessage(handler: (msg: NetMessage) => void): void;
}

/** In-process broadcast: a `send` reaches every connected endpoint (including sender). */
export class Hub {
  private readonly receivers: Array<(m: NetMessage) => void> = [];

  connect(): Transport {
    let handler: ((m: NetMessage) => void) | null = null;
    this.receivers.push((m) => handler?.(m));
    return {
      send: (msg) => {
        for (const r of this.receivers) r(msg);
      },
      onMessage: (h) => {
        handler = h;
      },
    };
  }
}

/** Thin adapter over a WebSocket (browser / Node ≥21). JSON-encoded messages. */
export class WebSocketTransport implements Transport {
  private handler: ((m: NetMessage) => void) | null = null;

  constructor(private readonly ws: WebSocket) {
    ws.addEventListener('message', (ev: MessageEvent) => {
      if (typeof ev.data !== 'string') return;
      this.handler?.(JSON.parse(ev.data) as NetMessage);
    });
  }

  send(msg: NetMessage): void {
    this.ws.send(JSON.stringify(msg));
  }

  onMessage(handler: (msg: NetMessage) => void): void {
    this.handler = handler;
  }
}
