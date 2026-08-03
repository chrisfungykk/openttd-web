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

/* ------------------------------------------------------- R6 (spec 104) */

/**
 * An administration request: remove a client, optionally banning its address.
 *
 * `NetworkServerKickClient` (network_server.cpp:2029) refuses
 * `client_id == CLIENT_ID_SERVER` — kicking the authority ends the game for
 * everyone — and a **ban is by address, not by client id**
 * (`NetworkServerKickOrBanIP`, :2041), because the id is assigned per
 * connection and a banned id would be free again on the next reconnect.
 *
 * Both rules are enforced *server-side*. A UI guard is a courtesy; the rule has
 * to hold against a hand-crafted message.
 *
 * There is no authentication on this relay and never has been, so "admin" means
 * "any connected client may ask" — fine for a LAN game between people who know
 * each other, not fine on the open internet. Recorded in the deferred ledger
 * rather than half-built: a password field that gates nothing is worse than no
 * password field.
 */
export interface AdminMessage {
  kind: 'admin';
  action: 'kick' | 'ban';
  /** The client to remove. */
  clientId: number;
  reason: string;
}

/** Sent to the one client being removed, before its socket closes. */
export interface KickedMessage {
  kind: 'kicked';
  reason: string;
}

/**
 * The server's first message: your client id.
 *
 * The relay has sent this since P16b and it was never in the union — nothing on
 * the client side read it, because nothing on the client side had a connection.
 * R6 needs it (the id decides who is the authority), so it joins the protocol
 * rather than being parsed out of a raw socket message beside it.
 */
export interface WelcomeMessage {
  kind: 'welcome';
  clientId: number;
}

/**
 * Pause or unpause the game **at a definite frame**.
 *
 * This is the message that makes pause-on-join safe, and the frame number is
 * the whole reason it exists. Our sim advances by frames driven by the lockstep
 * client, and every peer must execute the same frames in the same order — so a
 * client that simply stops stepping has not paused the game, it has fallen
 * behind it, and its commands will land at the wrong tick when it resumes.
 *
 * Carrying the frame makes the pause a synchronised event rather than one whose
 * effect depends on arrival time, which is the one thing that differs between
 * peers (spec 104 §3).
 */
export interface PauseMessage {
  kind: 'pause';
  frame: number;
  paused: boolean;
  /** Why, for the chat notice — 'join' or 'manual'. */
  reason: 'join' | 'manual';
}

export type NetMessage =
  | FrameMessage
  | CheckMessage
  | SnapshotMessage
  | RequestSnapshotMessage
  | ChatMessage
  | ClientListMessage
  | AdminMessage
  | KickedMessage
  | WelcomeMessage
  | PauseMessage;
