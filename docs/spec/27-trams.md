# Spec 27 — Trams (tram-track infrastructure)

Upstream: ref/openttd @ 15.3. Canonical after write.

Port of the tram road-type + tram-track building. **Base OpenTTD ships no default
tram vehicles** — all 88 entries in `_orig_road_vehicle_info` are ROADTYPE_ROAD
(road_type.h); tram engines come only from a NewGRF. So the faithful default-game
port is the tram-track infrastructure (a second road type stored alongside road
bits); tram vehicles arrive through the existing NewGRF stack (P14) when a tram set
is loaded (asset-gated, like all NewGRF graphics).

Sources:
- `src/road_type.h:23-40` — `RoadType` (ROADTYPE_ROAD=0, ROADTYPE_TRAM=1),
  `RoadTramType` (RTT_ROAD=0, RTT_TRAM=1), labels 'ROAD' / 'ELRL'.
- `src/road_map.h:112-117` — tram bits `GB(m3,0,4)`, road bits `GB(m5,0,4)`.
- `src/road_map.h:218-227` — tram owner `GB(m3,4,4)`.
- `src/table/roadtypes.h:103-182` — the tram roadtype: label 'ELRL', cost ×16,
  maint ×24, flags Catenary|NoHouses.
- `src/engine_type.h:180` — `EngineMiscFlag::RoadIsTram` (a tram vehicle's flag).
- pricebase.h:13 — `PR_BUILD_ROAD` = 95 (reused for both road + tram, scaled by
  the roadtype cost multiplier).

## Encoding (road tiles)

Road + tram bits are stored **independently** on the same tile:
- road bits: `m5 & 0xf` (existing `getRoadBits`).
- tram bits: `m3 & 0xf` (`getTramBits`).
- tram owner: `(m3 >> 4) & 0xf`.

So a tile can carry road only, tram only, or both (a mixed street). `RoadType`
ROADTYPE_ROAD=0, ROADTYPE_TRAM=1; labels 'ROAD' / 'ELRL'.

- `getTramBits(t)` = road tile & Normal type ? `m3 & 0xf` : 0.
- `hasTramTrack(t)` = `getTramBits(t) !== 0`.

## Building

`buildTram(tile, bits)`:
- clear land → make a Road tile with road bits 0 and the tram bits in m3
  (a tram-only tile);
- an existing Normal road tile → OR the tram bits into m3 (a mixed road+tram tile).
- Cost = `computeBase(PR_BUILD_ROAD) × 2` — the tram roadtype cost multiplier (16)
  is 2× the road multiplier (8) (roadtypes.h; the exact multiplier table is a
  documented refinement).

Runs through the deterministic `build_tram` command, charging `state.money`.

## Tram vehicles

`RoadEngineSpec` gains an optional `tram` flag (EngineMiscFlag::RoadIsTram) so a
NewGRF-added tram engine is recognised; a tram routes over tram bits (the RV
pathfinder gains a tram-track variant). **No default trams exist**, so this is
inert until a tram NewGRF is loaded — matching upstream exactly.

## Determinism / save

Tram track only changes map tiles, and only on a `build_tram` command — existing
fixtures never issue one, so pinned hashes are byte-identical, and the tiles
round-trip through the already-saved/hashed map arrays.

**Deferred (documented)**: default trams (none exist upstream — NewGRF-provided),
the exact ELRL cost/maintenance multiplier table, tram vehicle pathfinding +
in-place tram reversal (roadveh_movement.h `_road_tram_drive_data`), catenary /
no-houses roadtype flags, road/tram type compatibility + conversion, one-way tram
disallowed-direction bits.
