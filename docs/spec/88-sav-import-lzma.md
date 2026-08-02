# Spec 88 — `.sav` import completion: OTTX/lzma, version gate, vehicles + orders (K7)

Spec 34 covered slice 1 (container framing, map, towns); S6 (spec 60 §5) added
stations, industries and companies. K7 closes the three gaps those two left
open: the `OTTX` container tag, a stated supported-version range, and
best-effort placement of trains and their order lists.

Source: `ref/openttd` @ 15.3 (`14ec60f2`).

Files: `src/sim/lzma.ts` (new), `src/sim/sav_import.ts`.
Tests: `test/sim/sav_import_k7.test.ts`.

## 1. Supported savegame version range

`parseSav` now rejects anything outside `[295, 362]`:

| bound | value | why |
|-------|-------|-----|
| min | 295 | `SLV_TABLE_CHUNKS` (`saveload.h`) — the first version whose chunks carry a self-describing table header. Spec 34's chunk reader has **no** compiled struct descriptors; it reads whatever the header declares. Below 295 there is no header to read, so a pre-295 save would be parsed as garbage rather than rejected. |
| max | 362 | `SAVEGAME_VERSION` at the pinned commit. Every field-offset citation in `sav_import.ts` is pinned to that commit; a newer save may have moved or renamed fields, and silently importing it would produce a plausible-looking wrong world. |

Both are *hard* errors, not warnings. The previous behaviour — parse anything,
hope the header matched — was the one place the importer could produce a
corrupt world without saying so.

## 2. OTTX container (lzma)

`saveload.cpp:2809-2811` maps container tag → compression:
`OTTN` none, `OTTZ` zlib, `OTTX` lzma. Slice 1 threw on `OTTX`.

**OpenTTD contains no lzma codec.** It links liblzma and calls
`lzma_easy_encoder(&_lzma, level, LZMA_CHECK_CRC32)` (`LZMASaveFilter`), so
there is nothing to port — the format is external. `src/sim/lzma.ts` is
therefore a from-spec implementation of the *public* formats, not a port of
upstream source, and its header says so explicitly:

- **xz container** — "The .xz File Format" (Lasse Collin, xz-utils).
- **LZMA2 chunk framing** and the **LZMA1 range coder** — "The LZMA SDK"
  (Igor Pavlov, 7-Zip, public domain): probability-model bit decoding,
  bit-tree and reverse-bit-tree decoding for literals/lengths/distances, the
  12-state match/literal FSM, and the four distance slot classes.

### Scope deliberately narrowed to what `lzma_easy_encoder` emits

That API always produces **one Stream, one Block, one filter (LZMA2)** — no
multithreaded block splitting, no filter chains, no delta/BCJ prefilter. The
decoder implements exactly that shape:

- Stream Header: 6-byte magic `FD 37 7A 58 5A 00`, 2 flags bytes, CRC32 — the
  check *type* is read but the check *value* is not verified (we need the
  bytes, not an integrity claim the caller can't act on anyway).
- Block Header: flags → filter count (must be 1), compressed/uncompressed size
  VLI fields when present, filter id `0x21` (LZMA2) with its 1-byte dictionary
  size property.
- LZMA2 chunk loop: control byte `0x00` ends the stream; `0x01`/`0x02` are
  uncompressed chunks (dict reset / no reset); `0x80|…` are LZMA chunks
  carrying 21-bit uncompressed size, 16-bit compressed size, and a 2-bit reset
  mode selecting state/prop/dict resets.
- The Index and Footer are not parsed. Decoding stops at the LZMA2
  end-of-stream marker, which is where the payload ends.

A save that is *not* of this shape fails with a specific error rather than
decoding partially.

### Determinism

`src/sim/lzma.ts` lives under `src/sim/`, so the lint rules apply: integer-only,
no `Math.random`/`Date.now`, no DOM. Every value in range-coder arithmetic is
kept in `[0, 2^32)` via `>>> 0` (the range coder's `range * prob` step is the
one that overflows 32 bits if left to float arithmetic).

### Verification

Fixtures in `test/sim/sav_import_k7.test.ts` are real `xz -2 -C crc32` output,
byte-for-byte, rather than round-trips through our own encoder (we have none) —
which is the only way this could have been wrong in a way a self-consistent
test would miss.

## 3. Vehicles (`VEHS`)

`vehicle_sl.cpp:645-810` (field list), `:1095-1100` (chunk id).

Upstream stores a train as a **chain of per-unit `Vehicle` records** linked by
`next`; each record's `train` sub-struct holds the rail-specific fields and its
`common` sub-struct the shared ones. Our `Train` is a **whole consist** with a
parts array. The two models do not correspond record-for-record, so:

- Only the chain's **front engine** becomes a `Train`. Test:
  `subtype & GVSF_FRONT` where `GVSF_FRONT = 1` (`vehicle_base.h:82-83,913-915`,
  `HasBit(subtype, 0)`).
- `type` must be `VEH_TRAIN` (0). Road/ship/aircraft records are skipped.
- `engine_type` must join a `RAIL_ENGINES` roster entry. Upstream engine ids are
  NewGRF-remappable; a miss means we cannot know what the vehicle is.
- The vehicle's `tile` must be a **rail depot tile** in the imported map
  (`getRailTileType(tile) === RailTileType.Depot`). Our `Train` starts at rest
  in a depot; a train placed mid-track with no reconstructed path state would
  be a broken train, and a broken train is worse than a skipped one.

Each accepted record yields `new Train(tile)` with **one** part from the roster
spec, plus `cur_speed`. **The wagon chain is not reconstructed** — consist
composition, cargo, and refits are a documented gap (§4).

## 4. Orders (`ORDL`)

`order_sl.cpp:161-294`; bit layouts `order_type.h` and `order_base.h:85-190`.

The source chunk is **`ORDL` (order lists), not `ORDR`**. Since `SLV_105`,
orders are owned by an `OrderList` rather than inlined on the vehicle; `ORDR`
survives only as a `CH_READONLY` chunk that saves in our supported version
range never write. Reading `ORDR` would have found an empty chunk in every real
save and reported "0 orders" as if that were the file's content.

`ORDL` is a plain (non-sparse) `CH_TABLE`, so **record position === OrderListID** —
the same index-is-the-join convention `STNS`/`INDY` already use. A vehicle's
`orders` field is a `REF_ORDERLIST` (1-based; 0 = null), so the lookup is
`orderLists[orders - 1]`.

### Field decoding

Fields are bit-packed; `GB(x, offset, bits)` is upstream's extraction macro.

| our field | from | bits |
|-----------|------|------|
| order type | `type` | `GB(type, 0, 4)` |
| load type | `flags` | `GB(flags, 4, 3)` |
| unload type | `flags` | `GB(flags, 0, 3)` |
| cond. variable | `dest` | `GB(dest, 11, 5)` |
| cond. value | `dest` | `GB(dest, 0, 11)` |
| comparator | `type` | `GB(type, 5, 3)` |
| skip-to order | `flags` | the whole byte (`GetConditionSkipToOrder`) |

`OT_GOTO_STATION` (1) → `goto_station`, with `fullLoad` for load types 2/3
(`FullLoad`/`FullLoadAny`), `noLoad` for 4, `noUnload` for unload type 4,
`transfer` for 2; `wait_time`/`travel_time` when non-zero, and `max_speed` when
not the `0xFFFF` sentinel.

`OT_CONDITIONAL` (7) → `conditional`, mapping the comparator index onto
`['eq','ne','lt','le','gt','ge','is_true','is_false']` and the variable index
onto the three our `TrainOrder` models (`load_percentage`, `reliability`,
`max_speed`), falling back to `unconditionally`/`is_true` for ones it doesn't.

If any imported list carries a wait or travel time, timetables are enabled on
the `TrainManager` — matching the file's evident intent rather than leaving
times set but inert.

### Documented gaps

- `refit_cargo` is a raw upstream `CargoID` byte with no join to our string
  cargo ids — dropped. Same reason K3's `orders_edit.ts` records: no central
  cargo-id registry yet.
- Order types we don't model (`OT_GOTO_DEPOT`, `OT_GOTO_WAYPOINT`,
  `OT_LOADING`, `OT_LEAVESTATION`, `OT_DUMMY`, `OT_IMPLICIT`, `OT_NOTHING`)
  are dropped. **Dropping one does not renumber a conditional order's `skipTo`
  elsewhere in the same list** — so a list mixing a conditional jump with an
  unmodelled order can end up pointing at the wrong index. Fixing this needs a
  `skipTo` remap pass over the surviving indices, which is worth doing when the
  unmodelled types actually get modelled and not before.

## 5. Reporting

`imported.vehicles` / `imported.orders` count what was *placed*;
`seen.vehicles` / `seen.orders` count what was *present in the file*. The gap
between them is exactly the set of records this spec's rules skipped —
wagons, unroster-able engines, trains not in a depot, and unmodelled order
types — which makes the deferral visible to the caller instead of silent.
