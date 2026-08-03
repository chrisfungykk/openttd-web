// Server-side administration and pause-on-join rules (R6, spec 104).
//
// Extracted from `index.mjs` so they can be tested. The rules are the whole
// value of the module: both are ones a UI cannot enforce, because a
// hand-crafted message never goes near the UI.
//
// Plain JS with no `ws` import, so a vitest file can import it directly the way
// `tools/qa_parse.mjs` is imported by `test/tools/qa_h2.test.ts`.

/**
 * Decide what an `admin` request should do.
 *
 * `NetworkServerKickClient` (network_server.cpp:2029) refuses
 * `client_id == CLIENT_ID_SERVER` outright — kicking the authority ends the
 * game for everyone. Our authority is client 1, the first to connect.
 *
 * A **ban is by address, not by client id** (`NetworkServerKickOrBanIP`,
 * :2041): the id is assigned per connection and would be free again on the next
 * reconnect, so a ban by id is a kick with extra steps.
 *
 * @param clients array of `{ id, address }`
 * @param msg the admin request
 * @returns `{ kick: id | null, ban: address | null, reason }`
 */
export function resolveAdmin(clients, msg) {
  const none = { kick: null, ban: null, reason: '' };
  if (!msg || (msg.action !== 'kick' && msg.action !== 'ban')) return none;

  const target = clients.find((c) => c.id === msg.clientId);
  if (!target) return none;
  // The authority cannot remove itself.
  if (target.id === 1) return none;

  return {
    kick: target.id,
    ban: msg.action === 'ban' ? (target.address || null) : null,
    reason: typeof msg.reason === 'string' ? msg.reason : '',
  };
}

/**
 * Decide whether the pause state should change, and at which frame.
 *
 * `CheckPauseOnJoin` (network.cpp:458) pauses while any client sits between
 * connected and active — `NetworkHasJoiningClient` — and unpauses when the last
 * one finishes.
 *
 * The frame is not decoration. Our sim advances by frames driven by the
 * lockstep client, and every peer must execute the same frames in the same
 * order; a client that simply stops stepping when the message lands has not
 * paused the game, it has fallen behind it. Naming a frame two ahead of the
 * latest seen is far enough that every peer receives it before that frame comes
 * up, and close enough that the pause is not visibly late.
 *
 * @returns `null` when nothing changes, else the `pause` message to broadcast.
 */
export function resolvePauseOnJoin({ pauseOnJoin, joiningCount, currentlyPaused, latestFrame }) {
  if (!pauseOnJoin) return null;
  const shouldPause = joiningCount > 0;
  if (shouldPause === currentlyPaused) return null;
  return {
    kind: 'pause',
    frame: latestFrame + 2,
    paused: shouldPause,
    reason: 'join',
  };
}
