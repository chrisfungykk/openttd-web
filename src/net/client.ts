/**
 * Lockstep multiplayer client — P16b. Wraps a Simulation + LockstepBuffer over a
 * Transport so peers execute an identical command sequence per tick and stay
 * byte-identical. Spec: docs/spec/19-mp-transport.md.
 */

import { LockstepBuffer, type NetCommand } from '../sim/lockstep';
import type { Simulation } from '../sim/simulation';
import type { Transport } from './transport';
import type { NetMessage } from './protocol';

export interface DesyncInfo {
  frame: number;
  peer: number;
  ownHash: string;
  peerHash: string;
}

/** How many checkpoints to retain for late-arriving peer hashes. */
const HASH_HISTORY = 64;

export class LockstepClient {
  private readonly buffer: LockstepBuffer;
  private seq = 0;
  private pending: NetCommand[] = [];

  /** Our state hash at each checkpoint frame (bounded history). */
  private myHashes = new Map<number, string>();
  /** Peer hashes by frame → clientId → hash (bounded history). */
  private peerHashes = new Map<number, Map<number, string>>();
  /** Set once any peer's checkpoint hash disagrees with ours. */
  desynced = false;
  /** Fired once per (frame, peer) mismatch. */
  onDesync: ((info: DesyncInfo) => void) | null = null;

  constructor(
    private readonly sim: Simulation,
    readonly clientId: number,
    private readonly participants: number[],
    private readonly transport: Transport,
    private readonly delay = 3,
    /** Exchange + compare a state hash every `checkInterval` frames (0 = off). */
    private readonly checkInterval = 0,
  ) {
    this.buffer = new LockstepBuffer(delay);
    // Pre-seed the first `delay` frames as committed-empty so the sim can start
    // before any peer data has arrived.
    for (let f = 0; f < delay; f++) {
      for (const p of participants) this.buffer.commit(f, p);
    }
    transport.onMessage((m) => this.onMessage(m));
  }

  get tick(): number {
    return this.sim.state.tick;
  }

  /** Queue a local command; it executes on frame `tick + delay` across all peers. */
  issue(type: string, payload: Record<string, number | string>): void {
    const frame = this.buffer.targetFrame(this.tick);
    this.pending.push({ tick: frame, type, payload, clientId: this.clientId, seq: this.seq++ });
  }

  /** Broadcast this tick's queued commands (call exactly once per tick). */
  sendFrame(): void {
    const frame = this.buffer.targetFrame(this.tick);
    const cmds = this.pending;
    this.pending = [];
    this.transport.send({ kind: 'frame', frame, clientId: this.clientId, cmds });
  }

  private onMessage(m: NetMessage): void {
    // Q9 (spec 100): the messages that are not frame data.
    if (m.kind === 'snapshot') {
      this.applySnapshot(m.frame, m.data);
      return;
    }
    if (m.kind === 'request_snapshot') {
      // Only the lowest-numbered connected client answers (spec 100 §3): it is
      // deterministic, needs no election, and the next-lowest takes over on
      // its own if that client leaves.
      if (this.clientId === Math.min(...this.participants)) this.offerSnapshot();
      return;
    }
    if (m.kind === 'chat') {
      this.onChat?.({ clientId: m.clientId, name: m.name, text: m.text });
      return;
    }
    if (m.kind === 'clients') {
      this.peers = m.clients;
      this.onClients?.(m.clients);
      return;
    }
    if (m.kind === 'check') {
      let byPeer = this.peerHashes.get(m.frame);
      if (!byPeer) {
        byPeer = new Map();
        this.peerHashes.set(m.frame, byPeer);
      }
      byPeer.set(m.clientId, m.hash);
      this.compareFrame(m.frame);
      return;
    }
    /* --------------------------------------------------- R6 (spec 104) */
    if (m.kind === 'kicked') {
      this.onKicked?.(m.reason);
      return;
    }
    if (m.kind === 'pause') {
      // The frame is the point (spec 104 §3): every peer applies the pause at
      // the *same* frame, so the game stops together rather than each client
      // stopping when its own socket happened to deliver the message.
      this.onPause?.(m.frame, m.paused, m.reason);
      return;
    }
    if (m.kind === 'welcome') {
      this.onWelcome?.(m.clientId);
      return;
    }
    if (m.kind === 'admin') return; // server-side only; a peer ignores it
    for (const c of m.cmds) this.buffer.enqueue(m.frame, c);
    this.buffer.commit(m.frame, m.clientId);
  }

  /* ------------------------------------------------------ R6 (spec 104) */

  /** This client has been removed by the server. */
  onKicked: ((reason: string) => void) | null = null;
  /** The game pauses or resumes at `frame`. */
  onPause: ((frame: number, paused: boolean, reason: 'join' | 'manual') => void) | null = null;
  /**
   * The server has assigned our client id.
   *
   * The relay has sent `welcome` since P16b and nothing read it, because
   * nothing on the client side had a connection to read it with. It decides who
   * is the authority (client 1), so R6 needs it.
   */
  onWelcome: ((clientId: number) => void) | null = null;

  /** Ask the server to remove a client, optionally banning its address. */
  requestAdmin(action: 'kick' | 'ban', clientId: number, reason = ''): void {
    this.transport.send({ kind: 'admin', action, clientId, reason });
  }

  /* ----------------------------------------------------- Q9 (spec 100) */

  /** Who is connected, from the server's last `clients` broadcast. */
  peers: { id: number; name: string }[] = [];
  onChat: ((m: { clientId: number; name: string; text: string }) => void) | null = null;
  onClients: ((c: { id: number; name: string }[]) => void) | null = null;
  /** Fired after a snapshot is adopted, so a caller can rebuild its views. */
  onResync: ((frame: number) => void) | null = null;

  /** How to serialise and restore the world. Injected so `src/net` does not
   *  depend on the save module, and so a test can use cheap stand-ins. */
  snapshotCodec: {
    save: () => Uint8Array;
    load: (bytes: Uint8Array) => void;
  } | null = null;

  /** Our display name, sent with chat. */
  name = '';

  /** Send a chat line. */
  chat(text: string): void {
    if (text.trim() === '') return;
    this.transport.send({ kind: 'chat', clientId: this.clientId, name: this.name, text });
  }

  /** Ask whoever has the world for a copy — a join, or a desync recovery. */
  requestSnapshot(): void {
    this.transport.send({ kind: 'request_snapshot', clientId: this.clientId });
  }

  /** Offer our world to the server, which holds the newest for joiners. */
  offerSnapshot(): void {
    if (!this.snapshotCodec) return;
    const bytes = this.snapshotCodec.save();
    this.transport.send({
      kind: 'snapshot',
      frame: this.tick,
      clientId: this.clientId,
      data: bytesToBase64(bytes),
    });
  }

  /**
   * Adopt a snapshot: load it, take its frame, and discard everything buffered
   * for frames it already contains.
   *
   * That last step is the one that is easy to miss and fatal to skip — those
   * commands are *in* the snapshot, so replaying them applies each twice, which
   * looks like a failed resync and is actually a fresh desync.
   */
  private applySnapshot(frame: number, data: string): void {
    if (!this.snapshotCodec) return;
    try {
      this.snapshotCodec.load(base64ToBytes(data));
    } catch {
      return; // a corrupt snapshot leaves us where we were, still desynced
    }
    this.buffer.dropBefore(frame);
    // Every participant is treated as committed up to the snapshot frame:
    // their commands for those frames are already applied.
    for (let f = 0; f < frame + this.delay; f++) {
      for (const p of this.participants) this.buffer.commit(f, p);
    }
    this.desynced = false;
    this.myHashes.clear();
    this.peerHashes.clear();
    this.onResync?.(frame);
  }

  /** Compare our hash against all peer hashes recorded for `frame`. */
  private compareFrame(frame: number): void {
    const mine = this.myHashes.get(frame);
    if (mine === undefined) return;
    const byPeer = this.peerHashes.get(frame);
    if (!byPeer) return;
    for (const [peer, hash] of byPeer) {
      if (hash !== mine) {
        this.desynced = true;
        this.onDesync?.({ frame, peer, ownHash: mine, peerHash: hash });
      }
    }
  }

  private prune(map: Map<number, unknown>): void {
    if (map.size <= HASH_HISTORY) return;
    const cutoff = this.tick - HASH_HISTORY;
    for (const k of map.keys()) if (k < cutoff) map.delete(k);
  }

  /** True once every participant has committed the current frame. */
  canAdvance(): boolean {
    return this.buffer.isReady(this.tick, this.participants);
  }

  /** Execute the current frame's commands (canonical order) and tick the sim once. */
  advance(): void {
    for (const cmd of this.buffer.drain(this.tick)) this.sim.commands.submit(cmd);
    this.sim.tick();
    // Checkpoint: the frame we just executed is (tick - 1) after the increment.
    if (this.checkInterval > 0) {
      const executed = this.tick - 1;
      if (executed % this.checkInterval === 0) this.checkpoint(executed);
    }
  }

  /** Record + broadcast our hash for `frame`, then compare against any peer hashes. */
  private checkpoint(frame: number): void {
    const hash = this.sim.hash();
    this.myHashes.set(frame, hash);
    this.transport.send({ kind: 'check', frame, clientId: this.clientId, hash });
    this.compareFrame(frame);
    this.prune(this.myHashes);
    this.prune(this.peerHashes);
  }
}


/* --------------------------------------------------------- Q9 (spec 100) */

/**
 * Base64, because the transport is JSON text and a `Uint8Array` does not
 * survive `JSON.stringify` intact — it becomes `{"0":12,"1":34,...}`, which
 * parses back as an object and fails much later, looking like a corrupt save.
 */
export function bytesToBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 8192) {
    s += String.fromCharCode(...bytes.subarray(i, i + 8192));
  }
  return btoa(s);
}

export function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
