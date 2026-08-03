# 100 — Multiplayer completion: resync, join-in-progress, lobby (Q9)

Upstream: `ref/openttd` @ 15.3, commit `14ec60f2` (PROVENANCE.md).

P16 shipped the lockstep client, the wire protocol, a dedicated relay and
desync *detection*. What it left — and ROADMAP has listed since — is what
happens **after** a desync is detected, how a client joins a game already in
progress, and the windows a player needs to do either.

---

## §1 — What P16 has, and what it costs

`LockstepClient` (src/net/client.ts) buffers commands `delay` frames ahead,
exchanges a state hash every `checkInterval` frames, and sets `desynced` plus
fires `onDesync` when a peer's hash disagrees. That is real detection and it
stops there: the flag is set and the game keeps running, diverged.

`server/index.mjs` is **stateless** — 36 lines that assign a client id and
rebroadcast every message. A stateless relay cannot answer "what is the world
right now", which is exactly what a joining client needs, so §3 gives the
server the one piece of state it cannot avoid holding.

---

## §2 — Resync from snapshot

Upstream's answer to a desync is to re-download the map (`network_client.cpp`'s
`SendMapRequest` / `ClientNetworkGameSocketHandler::Receive_SERVER_MAP_*`).
Ours is the same shape and much cheaper, because our save *is* the snapshot:
`saveGame(sim)` already produces a deterministic byte image that `loadGame`
restores hash-identically — the save round-trip test has asserted that since
P13b.

So a resync is:

1. the desynced client asks for a snapshot;
2. some authority — the server, holding the most recent one — sends it;
3. the client loads it, adopts the frame it was taken at, and resumes.

**The frame the snapshot was taken at is the part that must not be guessed.**
A snapshot restored at the wrong frame desyncs immediately and permanently:
the client would execute commands for frames the snapshot already contains.
So a snapshot is a `{ frame, bytes }` pair, always, and the client's tick is
set from the pair rather than assumed.

**Commands buffered for frames before the snapshot must be dropped.** They are
already in it. Keeping them would apply each twice, which is a desync that
looks like a resync failure and is not.

---

## §3 — Join in progress

A joining client needs the same thing a resyncing one does — the world, and
the frame it belongs to. The difference is only that it has no prior state to
discard.

That makes the server's job the same in both cases: hold the most recent
snapshot and hand it over on request. The relay therefore keeps **one**
snapshot, replaced whenever a client offers a newer one, plus the frame it
belongs to. It does not simulate; it stores bytes and a number.

Which client offers the snapshot is a policy decision, and the honest one for a
peer-to-peer lockstep model is: **the lowest-numbered connected client**, on a
fixed interval. It is deterministic (every peer computes the same answer), it
needs no election, and if that client leaves the next-lowest takes over
automatically at the next interval.

---

## §4 — The protocol additions

Four messages, each carrying exactly what its handler needs:

| Message | From | Carries |
|---|---|---|
| `snapshot` | a client | `{ frame, data }` — the world, offered to the server |
| `request_snapshot` | a client | nothing — "I need the world" |
| `chat` | a client | `{ clientId, text }` |
| `clients` | the server | `{ clients: [{ id, name }] }` |

`snapshot.data` is base64 rather than binary because the transport is JSON
text — a `Uint8Array` does not survive `JSON.stringify` intact, and discovering
that at runtime would look like a corrupt save rather than a wire bug.

---

## §5 — The lobby, chat and client list

Three windows, all thin over models that are testable without a socket:

- **Server browser / direct connect** — an address, a name, a connect button.
  There is no master-server list to browse (that is Openttd.org infrastructure
  we neither run nor should pretend to), so "browser" here is a saved list of
  addresses the player has used.
- **Chat** — a scrollback and a text field, which Q6's `Textbuf` already
  provides.
- **Client list** — who is connected, from the server's `clients` broadcast.

---

## §6 — Determinism

None of this touches the tick. A resync *replaces* state wholesale rather than
advancing it, and the snapshot is a save — the same bytes, the same loader, the
same hash guarantee the save round-trip test already enforces. The replay
corpus is untouched because none of these messages exist in it.
