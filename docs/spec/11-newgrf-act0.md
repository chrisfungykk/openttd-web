# Spec 11 — NewGRF Action 0 (property change) for trains

Upstream: ref/openttd @ 15.3 (`14ec60f2`).
- `src/newgrf/newgrf_act0.cpp:172-215` — `FeatureChangeInfo` (generic Action 0 header)
- `src/newgrf/newgrf_act0.cpp:33-66` — `CommonVehicleChangeInfo` (shared vehicle props)
- `src/newgrf/newgrf_act0.cpp:112-139` — `HandleChangeInfoResult` (unknown → disable GRF)
- `src/newgrf/newgrf_act0_trains.cpp:29-354` — `RailVehicleChangeInfo` (train props)
- `src/newgrf/newgrf_bytereader.h:56-60` — `ReadExtendedByte`

This spec is canonical for the P14b decoder. Scope: feature `0x00` (trains). Other
vehicle features share the same header + `CommonVehicleChangeInfo`; their feature-specific
tables are follow-up work.

## Record header (`FeatureChangeInfo`)

An Action 0 pseudo-sprite payload is (after the leading `0x00` action byte):

```
feature   u8               GSF_* (0x00 = trains)
num-props u8               number of property blocks
num-info  u8               number of consecutive items this record touches
first-id  ExtendedByte     id of the first item (engine id for trains)
[ property-id u8, value×num-info ] × num-props
```

Each property block: one property id byte, then **`num-info` values** back to back
(one per consecutive item id `first-id + i`, `i = 0 … num-info-1`). Value width is
fixed per property (table below); variable-length properties read a count first.

### ExtendedByte (`newgrf_bytereader.h:56-60`)

Read one byte `b`. If `b == 0xFF`, read a further little-endian `u16` and return it
(3 bytes total). Otherwise return `b` (1 byte). Used for `first-id` and property `0x1A`.

## Unknown properties (`HandleChangeInfoResult`, act0.cpp:112-139)

There is **no** per-property length prefix. A property id the handler does not know
returns `CIR_UNKNOWN` → `DisableGrf()` → the whole GRF is disabled and decoding stops.
The port mirrors this: an unknown property marks the decode `disabled` and halts; no
guessing, no skip.

## Common vehicle properties (`CommonVehicleChangeInfo`, act0.cpp:33-66)

Consulted when the train handler does not claim the property.

| prop | bytes | field |
|------|-------|-------|
| 0x00 | 2 | intro date (days since 1920-01-01, word) → `introDate` |
| 0x02 | 1 | decay speed (consumed) |
| 0x03 | 1 | vehicle life (years) → `lifeLength` |
| 0x04 | 1 | model life (years) → `baseLife` |
| 0x06 | 1 | climates available → `climates` |
| 0x07 | 1 | loading speed (consumed) |

## Train properties (`RailVehicleChangeInfo`, act0_trains.cpp:29-354)

`bytes` = width of one item value. `apply` = mapped onto `RailEngineSpec`; others are
decoded (bytes consumed exactly) but not yet mapped.

| prop | bytes | apply → field | note |
|------|-------|---------------|------|
| 0x05 | 1 | `railType` (0..3) | track type |
| 0x08 | 1 | — | AI passenger-only flag |
| 0x09 | 2 | `maxSpeed` | |
| 0x0B | 2 | `power` | |
| 0x0D | 1 | `runningCostFactor` | |
| 0x0E | 4 | — | running-cost base id (ConvertTTDBasePrice; class map deferred) |
| 0x12 | 1 | — | sprite/image index |
| 0x13 | 1 | `vehType` | `!=0` → MultiHead else SingleHead |
| 0x14 | 1 | `capacity` | |
| 0x15 | 1 | — | default cargo type (needs cargo translation) |
| 0x16 | 1 | `weight` bits 0-7 | low byte (`SB(weight,0,8)`) |
| 0x17 | 1 | `costFactor` | |
| 0x18 | 1 | — | AI rank (unused upstream too) |
| 0x19 | 1 | `engClass` | traction-type range map (below) |
| 0x1A | 1\|3 | — | purchase list order (ExtendedByte) |
| 0x1B | 2 | — | powered-wagon power bonus |
| 0x1C | 1 | — | refit cost |
| 0x1D | 4 | — | refit cargo mask |
| 0x1E | 1 | — | callback mask bits 0-7 |
| 0x1F | 1 | — | tractive effort coeff |
| 0x20 | 1 | — | air drag |
| 0x21 | 1 | — | shorten factor |
| 0x22 | 1 | — | visual effect |
| 0x23 | 1 | — | powered-wagon weight bonus |
| 0x24 | 1 | `weight` bits 8-15 | high byte (`SB(weight,8,8)`) |
| 0x25 | 1 | — | user-defined data |
| 0x26 | 1 | — | retire early |
| 0x27 | 1 | — | misc flags |
| 0x28 | 2 | — | cargo classes allowed |
| 0x29 | 2 | — | cargo classes disallowed |
| 0x2A | 4 | — | long intro date (days since year 0; calendar convert deferred) |
| 0x2B | 2 | — | cargo aging period |
| 0x2C | 1+n | — | CTT refit include (u8 count, then n×u8) |
| 0x2D | 1+n | — | CTT refit exclude (u8 count, then n×u8) |
| 0x2E | 2 | — | curve speed modifier |
| 0x2F | 2 | — | variant id |
| 0x30 | 4 | — | extra flags |
| 0x31 | 1 | — | callback mask bits 8-15 |
| 0x32 | 2 | — | cargo classes required |
| 0x33 | 2+n×2 | — | badge list (u16 count, then n×u16) |
| 0x34 | 1+n | — | track-type list (u8 count, then n×u8) |

### Traction-type map (prop 0x19)

Value ranges (NewGRF spec, matching upstream engclass buckets):

| value | EngineClass |
|-------|-------------|
| 0x00-0x07 | Steam |
| 0x08-0x27 | Diesel |
| 0x28-0x2F | Electric |
| 0x30-0x37 | Monorail |
| 0x38-0x41 | Maglev |

## Application model

Decode produces `Map<engineId, RailEngineSpec>` overrides. For each touched id a draft
is cloned from the base roster (overrides of existing engines; brand-new engine ids
beyond the base roster are decoded but not instantiated — new-engine creation is a
follow-up). Weight props 0x16/0x24 mutate the draft's `weight` in place so low/high
byte writes compose. `applyTrainOverrides(base, drafts)` returns a roster with each
overridden id replaced.

**Deferred (documented):** 0x0E running-cost-class mapping, 0x15 cargo translation,
0x2A calendar convert, refit masks (0x1D/0x28/0x29/0x2C/0x2D/0x32), new-engine creation
(ids past base roster), VarAction2 VM + sprite groups (later sub-phase), non-train features.
