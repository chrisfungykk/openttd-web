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

export type NetMessage = FrameMessage;
