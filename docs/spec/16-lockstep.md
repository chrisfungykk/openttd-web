# Spec 16 — Lockstep networking core

Original protocol layer over the deterministic sim (not a formula port). The
determinism invariant (`src/sim` is headless + integer-only; same seed + same command
log ⇒ byte-identical state — ADR + `test/determinism`) is the hard prerequisite and is
already met, so multiplayer reduces to: **agree on the exact command sequence per tick**.

Concept mirrors upstream OpenTTD networking (`src/network/network_command.cpp`,
`network.cpp` `_frame_counter`): a client issuing a command at frame *F* schedules it for
a future frame `F + delay`; every peer executes the same commands at that frame in the
same order. This spec ports the *ordering + framing* discipline, not the TCP wire code
(that is `src/net`, a browser/Node transport, deferred).

## Command serialization

`serializeCommand(cmd)` → a **canonical** string: JSON with a fixed top-level field order
(`tick`, `type`, `payload`) and payload keys **sorted**. Two commands that differ only in
payload-key insertion order serialize identically — required so a command hashes the same
on every peer. `deserializeCommand` is the inverse. The `Command` shape (integer/string
payload only) is already the replay-log unit, so the wire format and the replay format are
one and the same.

## Total order

`NetCommand = Command + { clientId, seq }`, where `seq` is a per-client monotonic counter.
`compareNetCommands` orders by **tick, then clientId, then seq**. Because `(clientId, seq)`
is unique, this is a strict total order — independent of network arrival order, so all
peers derive the identical execution sequence.

## Lockstep buffer

`LockstepBuffer(delay)`:
- `targetFrame(currentFrame)` = `currentFrame + delay` — the execution frame for a command
  issued now (the delay hides latency; all peers use the same delay).
- `enqueue(frame, cmd)` — buffer a command for its execution frame.
- `commit(frame, clientId)` — a client signals it has sent all its commands for `frame`
  (an empty commit is normal). This is the lockstep barrier.
- `isReady(frame, clients)` — true once **every** participating client has committed the
  frame; the sim must not advance past a frame until it is ready (no peer may run ahead).
- `drain(frame)` — remove the frame's commands and return them sorted by
  `compareNetCommands`, ready to submit to the `CommandQueue` for that tick.

## Determinism guarantee

For a fixed set of commands at a frame, `drain` yields the same ordered sequence regardless
of the order they were `enqueue`d. Feeding that sequence into two `Simulation`s with the
same seed yields byte-identical state hashes — even for order-dependent commands. Executing
the raw arrival order instead can diverge, which is exactly what the canonical order
prevents (verified by an end-to-end hash fixture).

## Deferred (documented)

The actual transport (`src/net` WebSocket client + `server/` Node dedicated server),
join/sync (state snapshot via the P13 save format), client-lag / desync detection (periodic
hash exchange), command authorisation + company assignment, and pause-on-not-ready.
