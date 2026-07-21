/**
 * Multiplayer wire protocol — P16b. Spec: docs/spec/19-mp-transport.md.
 */

import type { NetCommand } from '../sim/lockstep';

/** A client's commands for a future frame (receipt = that client's commit). */
export interface FrameMessage {
  kind: 'frame';
  frame: number;
  clientId: number;
  cmds: NetCommand[];
}

/**
 * A client's deterministic state hash at a checkpoint frame. Peers exchange these
 * periodically; mismatching hashes for the same frame prove a desync (the sim
 * streams diverged despite the lockstep command order).
 */
export interface CheckMessage {
  kind: 'check';
  frame: number;
  clientId: number;
  hash: string;
}

export type NetMessage = FrameMessage | CheckMessage;
