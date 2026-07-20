# Spec 19 — Multiplayer transport (lockstep client + relay)

Builds the transport + client that turn the P16a lockstep core (spec 16) into working
multiplayer. Concept per upstream OpenTTD dedicated server + frame sync (`src/network/`).

## Protocol (`src/net/protocol.ts`)

One message type carries a client's commands for a future frame:
```
FrameMessage { kind: 'frame', frame, clientId, cmds: NetCommand[] }
```
Every client sends exactly one `FrameMessage` per game tick (possibly with an empty
`cmds`), so receiving it doubles as that client's **commit** for `frame` (the lockstep
barrier). `frame = currentTick + delay`.

## Transport (`src/net/transport.ts`)

`Transport { send(msg); onMessage(handler) }` — a symmetric byte/JSON channel.
- `Hub` — in-process broadcast used for tests and single-process play: `connect()` returns
  a `Transport`; `send` delivers to **all** connected endpoints (including the sender), so
  every client processes its own and peers' frames through one code path.
- `WebSocketTransport` — thin adapter over the global `WebSocket` (browser / Node ≥21),
  JSON-encoding messages. Not unit-tested (integration/browser).

## Lockstep client (`src/net/client.ts`)

`LockstepClient(sim, clientId, participants, transport, delay=3)` wraps a `Simulation` +
`LockstepBuffer`:
- constructor pre-seeds frames `[0, delay)` as committed-empty for all participants (so the
  first `delay` ticks can run before any peer data arrives) and subscribes to the transport.
- `issue(type, payload)` — queue a local command for frame `tick + delay` (per-client `seq`).
- `sendFrame()` — broadcast this tick's queued commands as a `FrameMessage` (once per tick).
- incoming frames → `buffer.enqueue` + `buffer.commit`.
- `canAdvance()` — `buffer.isReady(tick, participants)`; `advance()` drains the current
  frame in canonical order into the CommandQueue and ticks the sim once.

With every client sending each tick, frame `T` is committed by all peers at their tick
`T - delay`, so a synchronized group always advances. Because every client drains the same
frame in the same canonical order into an identical deterministic sim, all peers stay
byte-identical.

## Dedicated server (`server/index.mjs`)

A Node relay (uses `ws`): accepts connections, assigns client ids, and rebroadcasts every
`FrameMessage` to all clients. Stateless w.r.t. the game (the sim runs on each client);
lives outside `src`/`test` so it is neither bundled nor part of the typecheck/lint gate.

## Gate

Two `LockstepClient`s over a `Hub`, issuing order-dependent commands, advance in lockstep
and their sims stay hash-identical every tick.

## Deferred (documented)

Join-in-progress (state snapshot via the P13 save format), desync detection (periodic hash
exchange + resync), lag/timeout handling + pause-on-not-ready, client auth + company
assignment, chat, and the browser WebSocket wiring/UI.
