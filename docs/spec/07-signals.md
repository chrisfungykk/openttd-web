# Spec 07 — Signals

Upstream: ref/openttd @ 15.3. Canonical after write.

## Types (signal_type.h:16-33)

SignalVariant: ELECTRIC=0, SEMAPHORE=1.
SignalType: BLOCK=0, ENTRY=1 (pre-entry), EXIT=2, COMBO=3, PBS=4, PBS_ONEWAY=5.
IsPbsSignal: PBS or PBS_ONEWAY. IsOnewaySignal: type ≠ PBS (i.e., PBS is two-way passable-in-reverse).

## Tile encoding (rail_map.h:292-400, on MP_RAILWAY with RailTileType::Signals=1)

- m2 bits 0..2: signal type for TRACK upper-group (X/Y/UPPER/LEFT); bits 4..6: for LOWER/RIGHT group. bit 3 / bit 7: variant per group.
- m3 bits 4..7: present signals mask (4 bits — two per track, along/against).
- m4 bits 4..7: signal states (green=1) mask.
- Signal bit tables (table/signal_data.h, verbatim):
  - `_signal_along_trackdir[16] = [8,8,8,2,4,1,0,0, 4,4,4,1,8,2]`
  - `_signal_against_trackdir[16] = [4,4,4,1,8,2,0,0, 8,8,8,2,4,1]`
  - `_signal_on_track[6] = [0xC,0xC,0xC,0x3,0xC,0x3]`
- Only tiles with ≤1 track (or HORZ/VERT pairs? upstream: signals on tile with one track or two parallel) can hold signals; signals + track overlap forbidden.

## Reservations (PBS)

- Plain rail: reservation stored m2 bits 8..11 (track bits reserved) — pbs GetRailReservationTrackBits: GB(m2,8,3)... upstream rail_map.h: `GetRailReservationTrackBits` = track from GB(m2, 8, 3) with bit 11 = extra for X? Actual: 3 bits track number + 1 bit set flag (m2 bits 8..10 = track, bit 11 = has reservation on second... verify at implementation). P5 port: store reserved TrackBits mask in m2 bits 8..13 (6 bits, one per track) — deviation documented (upstream compresses; our layout functionally identical, hash-stable within our own save format).
- Depot reservation: m5 bit 4 (HasDepotReservation).

## Semantics port (P5 scope)

- **Block signals**: signal segments = connected track graph regions bounded by signals/track ends. Segment occupied if any train on its tiles → entry signals red. Pre-signals: ENTRY red iff all guarded EXITs red; EXIT/COMBO behave as block + participate in pre-logic.
- **PBS**: train reserves a path from its position through next PBS signal up to the following safe waiting point (signal/depot/end). Reserved tiles block other reservations. Signal shows green only for the train holding the reservation (rendered red otherwise).
- Trains: stop at red (brake to halt before signal tile); at PBS signal attempt re-reservation each approach tick; block signals re-evaluate on segment occupancy change (train enter/leave, signal build/remove, track change).
- Crashes: two trains on same non-reserved tile piece → both crash (P5 basic: stop + flag crashed).

## Build/remove (rail_cmd.cpp CmdBuildSingleSignal)

Cost PR_BUILD_SIGNALS 100 (pricebase.h) → default 75; remove: PR_CLEAR_SIGNALS 30? (verify pricebase: PR_CLEAR_SIGNALS... table row exists) → default cost. Signals only on plain-rail tiles with exactly one track piece (or two parallel — HORZ/VERT each own signals). Convert/cycle types free-ish (P5: build/remove/type-set commands).
