/**
 * Command pattern skeleton — all game-state mutation flows through commands,
 * mirroring upstream DoCommand (src/command.cpp). This gives replay, save
 * and multiplayer lockstep for free.
 *
 * P0 provides the queue/log plumbing only; real commands arrive with the
 * subsystems that need them (terraform in P2, rail in P3, …).
 */

import type { GameState } from './state';

/** A command captured in the log: what, by whom, at which tick. */
export interface Command {
  /** Tick the command executes on. */
  tick: number;
  /** Command type discriminator (grows per phase). */
  type: string;
  /** Integer-only payload; must be JSON-serializable for replay logs. */
  payload: Record<string, number | string>;
}

export type CommandHandler = (state: GameState, cmd: Command) => void;

const handlers = new Map<string, CommandHandler>();

/** Register the executor for a command type (called once per type at startup). */
export function registerCommand(type: string, handler: CommandHandler): void {
  if (handlers.has(type)) throw new Error(`command already registered: ${type}`);
  handlers.set(type, handler);
}

/**
 * Pending + executed command bookkeeping for one simulation.
 * Commands are queued from the UI/network, executed at their tick in
 * submission order, and appended to the log (the replay record).
 */
export class CommandQueue {
  private pending: Command[] = [];
  readonly log: Command[] = [];

  /** Queue a command for execution on the given tick. */
  submit(cmd: Command): void {
    this.pending.push(cmd);
  }

  /** Execute all commands scheduled for `tick`, in submission order. */
  runTick(state: GameState, tick: number): void {
    const due = this.pending.filter((c) => c.tick <= tick);
    this.pending = this.pending.filter((c) => c.tick > tick);
    for (const cmd of due) {
      const handler = handlers.get(cmd.type);
      if (!handler) throw new Error(`no handler for command: ${cmd.type}`);
      handler(state, cmd);
      this.log.push(cmd);
    }
  }
}
