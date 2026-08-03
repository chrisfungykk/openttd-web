/**
 * The multiplayer session (R6, spec 104) — the app-side object the three
 * windows drive.
 *
 * Q9 built the transport, the lockstep client and the UI models, and stopped
 * short of connecting them: nothing in `src/app` had ever constructed a
 * `LockstepClient`. This is that seam — one object holding the connection, the
 * chat log, the server list and the peer list, so the windows have something to
 * read and press against rather than reaching into `src/net` themselves.
 *
 * What it deliberately does **not** do is drive the frame loop. Handing the sim
 * over to lockstep means every tick becomes a network event, which is a change
 * to `loop.ts` and to how commands are submitted everywhere — a phase of its
 * own, recorded in the deferred ledger rather than half-done here. What this
 * gives is a real connection with real chat, a real client list, and working
 * kick/ban, over a sim that is still stepping locally.
 */

import { LockstepClient } from '../net/client';
import { WebSocketTransport } from '../net/transport';
import { ChatLog, ServerList, loadPlayerName, savePlayerName, type ConnectionState } from '../ui/multiplayer';
import type { Simulation } from '../sim';

export class NetSession {
  readonly chat = new ChatLog();
  readonly servers: ServerList;

  private client: LockstepClient | null = null;
  private transport: WebSocketTransport | null = null;
  private state: ConnectionState = 'offline';
  private name: string;
  /** Our client id, once the server has assigned one. */
  private selfId = 0;
  private peers: { id: number; name: string }[] = [];

  /**
   * The frame a pause takes effect at, and what it will do — see
   * `PauseMessage`. Held rather than applied immediately because applying it on
   * arrival is exactly the bug the frame number exists to prevent.
   */
  pendingPause: { frame: number; paused: boolean } | null = null;

  constructor(
    private readonly sim: Simulation,
    storage: Storage | null = null,
    /** Injected so a test can stand one up without a real socket. */
    private readonly makeTransport: (url: string) => WebSocketTransport =
    (url) => new WebSocketTransport(new WebSocket(url)),
    private readonly now: () => number = () => Date.now(),
  ) {
    this.servers = new ServerList(storage);
    this.name = loadPlayerName(storage);
    this.storage = storage;
  }

  private readonly storage: Storage | null;

  get connectionState(): ConnectionState {
    return this.state;
  }

  get playerName(): string {
    return this.name;
  }

  setPlayerName(name: string): void {
    this.name = name.trim() || this.name;
    savePlayerName(this.storage, this.name);
  }

  get clientId(): number {
    return this.selfId;
  }

  clients(): { id: number; name: string }[] {
    return this.peers;
  }

  /**
   * True when we are the authority.
   *
   * The server assigns ids from 1 upward and the first to connect is the one
   * whose snapshot seeds every joiner, so client 1 is the authority — the same
   * "lowest id answers" rule the snapshot handshake already uses (spec 100 §3),
   * rather than a second election with its own failure modes.
   */
  isServer(): boolean {
    return this.selfId === 1;
  }

  connect(address: string): void {
    if (this.state === 'connecting' || this.state === 'connected') return;
    const url = address.trim();
    if (url === '') return;

    this.state = 'connecting';
    this.chat.system(`Connecting to ${url}…`);
    try {
      this.transport = this.makeTransport(url);
    } catch (e) {
      // A malformed address throws synchronously from the WebSocket
      // constructor; that is a user error, not a crash.
      this.state = 'offline';
      this.chat.system(`Could not connect: ${String(e)}`);
      return;
    }

    // The server assigns our id in its `welcome`; until then we are client 0,
    // which is also the id `ChatLog` reserves for system lines — so nothing we
    // send before then can be mistaken for a player message.
    this.client = new LockstepClient(this.sim, 0, [0], this.transport);
    this.wire();
    this.servers.remember(url, this.now());
  }

  disconnect(): void {
    this.transport?.close();
    this.transport = null;
    this.client = null;
    this.peers = [];
    this.selfId = 0;
    this.state = 'offline';
    this.chat.system('Disconnected');
  }

  send(text: string): void {
    if (!this.client || this.state !== 'connected') {
      // Saying so beats silently swallowing it — a chat box that eats messages
      // when offline looks broken rather than disconnected.
      this.chat.system('Not connected');
      return;
    }
    this.transport?.send({ kind: 'chat', clientId: this.selfId, name: this.name, text });
    // Our own line does not come back from the relay, so it is echoed locally.
    this.chat.add({ clientId: this.selfId, name: this.name, text });
  }

  kick(clientId: number): void {
    this.client?.requestAdmin('kick', clientId, 'Kicked by the server');
  }

  ban(clientId: number): void {
    this.client?.requestAdmin('ban', clientId, 'Banned by the server');
  }

  private wire(): void {
    const c = this.client;
    const t = this.transport;
    if (!c || !t) return;

    c.onChat = (m) => this.chat.add(m);
    c.onClients = (list) => {
      // A join or a leave is worth a line: the client list is a window a player
      // may not have open, and a silent arrival is how a game gets confusing.
      for (const p of list) {
        if (!this.peers.some((q) => q.id === p.id)) this.chat.system(`${p.name} joined`);
      }
      for (const p of this.peers) {
        if (!list.some((q) => q.id === p.id)) this.chat.system(`${p.name} left`);
      }
      this.peers = list;
      if (this.state === 'connecting') this.state = 'connected';
    };
    c.onKicked = (reason) => {
      this.chat.system(reason || 'Removed from the server');
      this.disconnect();
    };
    c.onPause = (frame, paused, reason) => {
      this.pendingPause = { frame, paused };
      this.chat.system(paused
        ? `Game paused (${reason === 'join' ? 'client joining' : 'manual'})`
        : 'Game resumed');
    };
    c.onDesync = () => { this.state = 'desynced'; };

    // `welcome` joined the protocol union in R6 — the relay has always sent it
    // and nothing had ever read it, because nothing on the client side had a
    // connection to read it with.
    c.onWelcome = (id) => {
      this.selfId = id;
      this.state = 'connected';
      this.chat.system(`Connected as client ${id}`);
    };
  }
}
