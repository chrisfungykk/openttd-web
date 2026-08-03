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
    // R6: flush anything queued while the socket was still connecting.
    ws.addEventListener('open', () => {
      const queued = this.queue;
      this.queue = [];
      for (const m of queued) this.send(m);
    });
  }

  send(msg: NetMessage): void {
    // R6: a message sent before the socket opens is silently dropped by the
    // browser with an exception, which reads as a crash rather than as "not
    // connected yet". Queue it instead.
    if (this.ws.readyState === WebSocket.CONNECTING) {
      this.queue.push(msg);
      return;
    }
    if (this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(JSON.stringify(msg));
  }

  onMessage(handler: (msg: NetMessage) => void): void {
    this.handler = handler;
  }

  /** R6: close the socket. A session that cannot disconnect leaks one per try. */
  close(): void {
    this.queue = [];
    if (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING) {
      this.ws.close();
    }
  }

  private queue: NetMessage[] = [];
}
