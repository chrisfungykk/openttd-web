/**
 * Lockstep multiplayer client — P16b. Wraps a Simulation + LockstepBuffer over a
 * Transport so peers execute an identical command sequence per tick and stay
 * byte-identical. Spec: docs/spec/19-mp-transport.md.
 */

import { LockstepBuffer, type NetCommand } from '../sim/lockstep';
import type { Simulation } from '../sim/simulation';
import type { Transport } from './transport';
import type { NetMessage } from './protocol';

export class LockstepClient {
  private readonly buffer: LockstepBuffer;
  private seq = 0;
  private pending: NetCommand[] = [];

  constructor(
    private readonly sim: Simulation,
    readonly clientId: number,
    private readonly participants: number[],
    private readonly transport: Transport,
    private readonly delay = 3,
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
    if (m.kind !== 'frame') return;
    for (const c of m.cmds) this.buffer.enqueue(m.frame, c);
    this.buffer.commit(m.frame, m.clientId);
  }

  /** True once every participant has committed the current frame. */
  canAdvance(): boolean {
    return this.buffer.isReady(this.tick, this.participants);
  }

  /** Execute the current frame's commands (canonical order) and tick the sim once. */
  advance(): void {
    for (const cmd of this.buffer.drain(this.tick)) this.sim.commands.submit(cmd);
    this.sim.tick();
  }
}
