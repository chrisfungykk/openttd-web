/**
 * Lockstep networking core — P16a. Original protocol layer over the deterministic
 * sim (spec docs/spec/16-lockstep.md). Concept mirrors upstream network command
 * framing (src/network/network_command.cpp, network.cpp _frame_counter): a command
 * issued at frame F executes at F+delay on every peer, in an identical order.
 *
 * Pure + deterministic: serialization is canonical and ordering is a strict total
 * order, so all peers derive the same command sequence per tick regardless of the
 * order packets arrive. The actual transport lives in src/net (deferred).
 */

import type { Command } from './command';

/** A command plus its routing metadata (origin client + per-client sequence). */
export interface NetCommand extends Command {
  clientId: number;
  seq: number;
}

/** Canonical serialization: fixed field order + sorted payload keys (peer-stable). */
export function serializeCommand(cmd: Command): string {
  const payload: Record<string, number | string> = {};
  for (const k of Object.keys(cmd.payload).sort()) payload[k] = cmd.payload[k]!;
  return JSON.stringify({ tick: cmd.tick, type: cmd.type, payload });
}

/** Inverse of {@link serializeCommand}. */
export function deserializeCommand(s: string): Command {
  const o = JSON.parse(s) as Command;
  return { tick: o.tick, type: o.type, payload: o.payload };
}

/** Strict total order: tick, then clientId, then seq. `(clientId, seq)` is unique. */
export function compareNetCommands(a: NetCommand, b: NetCommand): number {
  if (a.tick !== b.tick) return a.tick - b.tick;
  if (a.clientId !== b.clientId) return a.clientId - b.clientId;
  return a.seq - b.seq;
}

/** Per-frame command buffer with a lockstep barrier. */
export class LockstepBuffer {
  private frames = new Map<number, NetCommand[]>();
  private committed = new Map<number, Set<number>>();

  constructor(readonly delay: number) {}

  /** Execution frame for a command issued during `currentFrame`. */
  targetFrame(currentFrame: number): number {
    return currentFrame + this.delay;
  }

  /** Buffer a command for its execution frame. */
  enqueue(frame: number, cmd: NetCommand): void {
    let arr = this.frames.get(frame);
    if (!arr) this.frames.set(frame, (arr = []));
    arr.push(cmd);
  }

  /**
   * Q9 (spec 100 §2): discard everything buffered for frames before `frame`.
   *
   * Used when adopting a snapshot: those commands are already *in* it, and
   * replaying them would apply each twice — a fresh desync that looks like a
   * failed resync.
   */
  dropBefore(frame: number): void {
    for (const f of [...this.frames.keys()]) if (f < frame) this.frames.delete(f);
    for (const f of [...this.committed.keys()]) if (f < frame) this.committed.delete(f);
  }

  /** A client signals it has sent all its commands for `frame` (empty commit is normal). */
  commit(frame: number, clientId: number): void {
    let s = this.committed.get(frame);
    if (!s) this.committed.set(frame, (s = new Set()));
    s.add(clientId);
  }

  /** True once every participating client has committed the frame. */
  isReady(frame: number, clients: readonly number[]): boolean {
    const s = this.committed.get(frame);
    if (!s) return clients.length === 0;
    return clients.every((c) => s.has(c));
  }

  /** Remove and return the frame's commands in canonical execution order. */
  drain(frame: number): NetCommand[] {
    const arr = this.frames.get(frame) ?? [];
    this.frames.delete(frame);
    this.committed.delete(frame);
    return [...arr].sort(compareNetCommands);
  }
}
