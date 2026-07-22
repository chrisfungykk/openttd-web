# Spec 34 — Upstream OpenTTD `.sav` importer (E4)

Slice 1: read a modern OpenTTD savegame container far enough to reconstruct a
**viewable, runnable map** plus towns; report industry/company counts. Vehicles,
orders, stations, and full struct fidelity are slice 2.

Source: `ref/openttd` @ 15.3 (`14ec60f2`), `src/saveload/*`.

## Container (`saveload.cpp`)

Header = 8 bytes: a 4-char big-endian tag then `u32 = (version << 16) | (minor << 8)`.

| tag | compression | line |
|-----|-------------|------|
| `OTTN` | none | saveload.cpp:2809 |
| `OTTZ` | zlib (fflate `inflateSync`) | saveload.cpp:2810 |
| `OTTX` | lzma — **deferred to slice 2** | saveload.cpp:2811 |

`version = (BE32(hdr[1]) >> 16)`, `minor = (>> 8) & 0xFF` (saveload.cpp:3102-3106).
The remaining bytes are the (decompressed) chunk stream.

## Chunk stream (`saveload.cpp:2148-2196, 2311-2323`)

Loop: read `u32` chunk id (BE); `id == 0` ends the stream. Then `u8 m`;
`mode = m & 0xF`:

- **CH_RIFF (0)**: `len = ((m >> 4) << 24) | (u8 << 16) | u16`; body = next `len` bytes.
- **CH_ARRAY (1) / CH_TABLE (3)** (and sparse 2/4): a sequence of gamma-length-
  prefixed elements. The **first** element is the table header; the rest are
  records; a gamma length of `0` terminates. Each element body is `gamma - 1`
  bytes (`SlIterateArray`, saveload.cpp:677-714). Sparse variants prefix each
  record with a gamma index.

**Gamma** (`SlReadSimpleGamma`, saveload.cpp:470-493): 1–5 byte big-endian
variable length; the leading 1-bits of the first byte count the extra bytes.

## Self-describing table header (`saveload.cpp:1899-1976`)

Header body = `(u8 type, SLE_STR key)*` terminated by `type == SLE_FILE_END (0)`,
followed by a nested header for **each struct field**, in order.

`SLE_FILE_*` (saveload.h:640-655): I8=1 U8=2 I16=3 U16=4 I32=5 U32=6 I64=7 U64=8
STRINGID=9 STRING=10 STRUCT=11; mask `0xF`; `HAS_LENGTH_FIELD = 1<<4` (arrays /
strings / struct-lists carry a gamma count in each record).

Record read (per header order): scalars → fixed BE bytes; strings → gamma len +
bytes; arrays → gamma count + count scalars; struct-lists → gamma count + count
recursed records. Because the header is self-describing, the importer needs no
compiled struct descriptor — it reads whatever the save declares.

## Map chunks (`map_sl.cpp`)

`MAPS` (CH_TABLE): `dim_x`, `dim_y` (U32) → `Map::Allocate`. Then RIFF arrays of
`Map::Size()` elements, 1:1 with our `GameMap`:

| chunk | field | width |
|-------|-------|-------|
| MAPT | type | u8 |
| MAPH | height | u8 |
| MAPO | m1 | u8 |
| MAP2 | m2 | u16 |
| M3LO | m3 | u8 |
| M3HI | m4 | u8 |
| MAP5 | m5 | u8 |
| MAPE | m6 | u8 (modern) |
| MAP7 | m7 | u8 |
| MAP8 | m8 | u16 |

Tile **type** lives in the high nibble of the type byte (`GetTileType = GB(type,4,4)`,
tile_map.h:99) — matching our `GameMap` layout exactly, so the raw arrays import
without translation.

## Towns / industries / companies

`CITY` (town_sl.cpp:332), `INDY` (industry_sl.cpp), `PLYR` (company_sl.cpp:552)
are CH_TABLE. Slice 1 imports towns by `xy` + `population` + `name` (enough to
place + render); industry/company records are counted, full placement is slice 2
(industry-type→spec mapping + company model + cargo/station structs).

## Deferred (slice 2)

OTTX/lzma; station/vehicle/order/depot chunks; industry + company placement;
old (pre-table, < SLV_TABLE_CHUNKS 295) chunk formats; NewGRF label remapping;
`afterload` fix-ups. Slice-1 imported tiles use the raw upstream encoding, which
matches our TTD-derived layout for the common tile classes.
