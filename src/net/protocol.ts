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

/* ------------------------------------------------------- Q9 (spec 100) */

/**
 * A world snapshot, offered by a client or replayed by the server to one that
 * needs it.
 *
 * **`frame` is not optional and must not be inferred.** A snapshot restored at
 * the wrong frame desyncs immediately and permanently — the client would
 * execute commands for frames the snapshot already contains — so the frame it
 * was taken at travels with it, always.
 *
 * `data` is base64 rather than a `Uint8Array` because the transport is JSON
 * text: a typed array does not survive `JSON.stringify` intact, and finding
 * that out at runtime looks like a corrupt save rather than a wire bug.
 */
export interface SnapshotMessage {
  kind: 'snapshot';
  frame: number;
  clientId: number;
  /** base64 of `saveGame(sim)`. */
  data: string;
}

/** "I need the world" — sent by a joining or desynced client. */
export interface RequestSnapshotMessage {
  kind: 'request_snapshot';
  clientId: number;
}

/** An in-game chat line. */
export interface ChatMessage {
  kind: 'chat';
  clientId: number;
  name: string;
  text: string;
}

/** The server's view of who is connected, broadcast on every change. */
export interface ClientListMessage {
  kind: 'clients';
  clients: { id: number; name: string }[];
}

export type NetMessage =
  | FrameMessage
  | CheckMessage
  | SnapshotMessage
  | RequestSnapshotMessage
  | ChatMessage
  | ClientListMessage;
