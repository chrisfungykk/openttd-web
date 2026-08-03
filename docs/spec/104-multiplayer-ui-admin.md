# Spec 104 — Multiplayer windows and server administration

Upstream pin: OpenTTD 15.3 `14ec60f2` (PROVENANCE.md).
Sources: `src/network/network.cpp`, `src/network/network_server.cpp`,
`src/network/core/tcp_admin.h`, `src/network/network_chat_gui.cpp`,
`src/network/network_client_gui.cpp`.

## 0. What exists and what is missing

Q9 built the multiplayer *models* and tested them — `src/ui/multiplayer.ts` has
the server list, the chat log, the connection state and the client-list rows,
all pure and DOM-free. `src/net/` has the lockstep client, the protocol and the
transport; `server/index.mjs` is a 99-line relay that assigns ids, rebroadcasts
frames and holds one snapshot for joiners.

What is missing is everything a player can see or press:

| gap | state |
|---|---|
| lobby window | model shipped Q9, no window |
| chat window | `ChatLog` shipped Q9, no window; `chat` is already on the wire |
| client-list window | `clientListRows` shipped Q9, no window |
| kick / ban | no protocol message, no server support |
| pause-on-join | no concept anywhere |

The windows are the straightforward half. The admin half needs protocol and
server work, and pause-on-join needs a decision that is easy to get wrong.

## 1. The three windows

All three are pix windows over the Q9 models, following the pattern every other
window uses (`window_list.ts` for the scrolling ones, `PixWindow` directly for
the lobby).

**Lobby** (`WC_NETWORK_LOBBY`, upstream `network_gui.cpp`). Upstream's has a
server browser fed by the master server; ours cannot and should not pretend to —
`ServerList`'s own comment says so. The window is therefore: a name field, an
address field, the remembered-address list with connect/forget, and the
connection state from `CONNECTION_TEXT`.

**Chat** (`WC_NETWORK_CHAT`, `network_chat_gui.cpp`). A scrollback over
`ChatLog.recent()` with `ChatLog.format` per line and a text entry. The entry
reuses `textbuf.ts` + `text_focus.ts` (Q6), so it is the same input the rename
dialogs use.

**Client list** (`WC_CLIENT_LIST`, `network_client_gui.cpp`). `clientListRows`
plus, when we are the server, a kick and a ban button per row.

## 2. Kick and ban (`network_server.cpp:2029`, `:2041`)

```cpp
void NetworkServerKickClient(ClientID client_id, std::string_view reason)
{
	if (client_id == CLIENT_ID_SERVER) return;
	NetworkClientSocket::GetByClientID(client_id)->SendError(NETWORK_ERROR_KICKED, reason);
}
```

Two rules worth stating because both are load-bearing:

1. **The server cannot kick itself** — `client_id == CLIENT_ID_SERVER` returns
   early. A kick-self would disconnect the authority and end the game for
   everyone.
2. **A ban is by IP, not by client id** (`NetworkServerKickOrBanIP`). Kicking a
   client it can rejoin immediately; banning adds the address to
   `_network_ban_list` first and then kicks. Banning by id would be useless
   because the id is assigned per connection.

**Our port.** Two new protocol messages, `admin` (client → server, a request)
and `kicked` (server → one client, a notice):

```ts
interface AdminMessage { kind: 'admin'; action: 'kick' | 'ban'; clientId: number; reason: string }
interface KickedMessage { kind: 'kicked'; reason: string }
```

The server holds a ban list of remote addresses and refuses a connection from
one at accept time. The self-kick guard is the server's, not the UI's — a UI
guard is a courtesy, and the rule has to hold against a hand-crafted message.

**There is no authentication**, and the spec says so rather than implying
otherwise: this relay has never had a password, so "admin" means "any connected
client can ask". That is acceptable for a LAN game between people who know each
other and is *not* acceptable on the open internet; it is recorded in the
deferred ledger rather than half-built, because a password field that does not
actually gate anything is worse than none.

## 3. Pause on join (`network.cpp:458-467`)

```cpp
static void CheckPauseOnJoin()
{
	if (_pause_mode.Test(PauseMode::Error) ||
			(!_settings_client.network.pause_on_join && !_pause_mode.Test(PauseMode::Join))) {
		return;
	}
	CheckPauseHelper(NetworkHasJoiningClient(), PauseMode::Join);
}
```

with `NetworkHasJoiningClient` true for any client between `STATUS_AUTHORIZED`
and `STATUS_ACTIVE` — that is, one that has connected but not yet finished
receiving the world.

**Why this cannot be a local flag.** The obvious implementation is "when a
client joins, stop stepping the sim" — and it desyncs the game. Our sim advances
by *frames* driven by the lockstep client (`src/net/client.ts`): every peer must
execute the same frames in the same order. A client that stops stepping locally
has not paused the game, it has fallen behind it, and when it resumes it will
replay frames the others already executed while its own commands land at the
wrong tick.

So pause-on-join **rides the command stream**, like every other state change:
the server broadcasts a `pause` command into the frame it is already
constructing, every peer executes it at the same frame, and every peer stops
together. The resume is a second command when the joiner reports active. That is
the same mechanism the existing `game.pause` action uses locally, promoted to
the wire.

The setting itself (`pause_on_join`, default true upstream) is a server-side
flag; a client cannot turn it off for everyone else.

## 4. Protocol additions

```ts
| AdminMessage      // client → server: kick/ban a client
| KickedMessage     // server → one client: you have been removed
| PauseMessage      // server → all: pause/unpause at this frame
```

`PauseMessage` carries the frame it takes effect at, for the same reason
`FrameMessage` does: a message with no frame number is a message whose effect
depends on arrival time, and arrival time is the one thing that differs between
peers.

## 5. Determinism

The windows are render-only. The admin messages change *who is connected*, which
is not hashed state. The pause command is a command like any other and is
executed at a definite frame on every peer — which is precisely the property
that makes it safe, and why the local-flag version would not be.

No sim change, no save bump.

## 6. Tests

- **Protocol**: every new message round-trips through `encode`/`decode`; an
  unknown `kind` is rejected rather than crashing the parser.
- **Kick**: the server drops the named client and broadcasts a new client list;
  a kick aimed at the server itself is refused.
- **Ban**: the address is remembered and a reconnection from it is refused.
- **Pause on join**: the pause is issued as a command at a frame, not as a
  local flag — asserted by checking the command stream rather than the sim's
  paused state, because the whole point is *where* it happens.
- **Windows**: the three open, render their model, and the chat entry submits a
  line into the log. Covered by a QA driver rather than vitest, as every other
  pix window is.
