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
    for (const c of m.cmds) this.buffer.enqueue(m.frame, c);
    this.buffer.commit(m.frame, m.clientId);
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
