# 60 — Small orphans: objects, ship depots, convert rail/road, move-sign, .sav slice 2 (S6)

Upstream pin: OpenTTD 15.3 (`14ec60f2`). Sources:
`src/object_cmd.cpp:210-396` (`CmdBuildObject`), `:397-430` (`CmdBuildObjectArea`),
`src/table/object_land.h:109-127` (`_original_objects`),
`src/object_type.h:18-22` (`OBJECT_*` ids),
`src/water_cmd.cpp:112-170` (`CmdBuildShipDepot`),
`src/rail_cmd.cpp:1539-1760` (`CmdConvertRail`), `src/rail.h:450-475`
(`RailConvertCost`), `src/road_cmd.cpp:2460-2620` (`CmdConvertRoad`),
`src/road.h:255-276` (`RoadConvertCost` / `RoadClearCost`),
`src/signs_cmd.cpp:100-128` (`CmdMoveSign`),
`src/saveload/vehicle_sl.cpp`, `order_sl.cpp`, `station_sl.cpp`,
`company_sl.cpp:552`, `industry_sl.cpp:152` (the slice-2 payloads).

GAP_CODE rows 8/9/10/11 — four unrelated gaps small enough to share a phase.

---

## 1. Generic objects (row 9)

`_original_objects` (`table/object_land.h:121-127`), in id order:

| id | object | size | build mult | clear mult | height | climates | gen amount | flags |
|---|---|---|---|---|---|---|---|---|
| 0 | Transmitter | 0x11 | 0 | 0 | 10 | T,A,S | 15 | CannotRemove, OnlyInScenedit |
| 1 | Lighthouse | 0x11 | 0 | 0 | 8 | T,A | 8 | CannotRemove, OnlyInScenedit, ScaleByWater |
| 2 | Statue | 0x11 | 0 | 0 | 5 | T,S,A,Y | 0 | CannotRemove, OnlyInGame, OnlyInScenedit |
| 3 | Owned land | 0x11 | 10 | 10 | 0 | T,S,A,Y | 0 | Autoremove, OnlyInGame, ClearIncome, HasNoFoundation |
| 4 | Company HQ | 0x22 | 0 | 0 | 7 | T,S,A,Y | 0 | CannotRemove, OnlyInGame |

`size` is packed: `0x11` = 1×1, `0x22` = 2×2, and which nibble is X depends on
the view — `size_x = GB(size, HasBit(view,0) ? 4 : 0, 4)` (`:226-227`). Two of
these already exist here under other names (owned land is B6's `LandManager`,
the HQ is W4's `hqTile`), so S6 adds the **transmitter and lighthouse** as real
placeable objects and models the table for all five.

`CmdBuildObject`'s validation, in order (`:214-296`):

```
type < Count(); spec available for the game mode
OnlyInScenedit  → editor/worldgen only, and only as OWNER_NONE
OnlyInGame      → normal game only
view < spec.views
a town must exist                    → STR_ERROR_MUST_FOUND_TOWN_FIRST
every tile of the size area is on the map
owned land: any slope allowed (it is the exception)
otherwise: water iff BuiltOnWater/NotOnLand, ground iff !NotOnLand,
           then a flat-or-one-step slope check
```

The slope rule is the interesting one: `GetTileSlopeZ(tile)` gives the anchor,
and a non-flat anchor raises the allowed Z by one (`:277-278`), so an object may
sit on a slope but every tile of it must reach the same level.

Build cost is `PR_BUILD_OBJECT` (base 40, `pricebase.h:61`) scaled by the
spec's `build_cost_multiplier`; a multiplier of 0 means the object is free,
which is why scenario-only decoration costs nothing.

## 2. Ship depots (row 10)

`CmdBuildShipDepot` (`water_cmd.cpp:112-170`). A ship depot is **two tiles**:
`tile` and `tile + TileOffsByAxis(axis)`, North and South parts of one depot.

```
axis valid
both tiles have water ground        → STR_ERROR_MUST_BE_BUILT_ON_WATER
neither has a bridge above          → STR_ERROR_MUST_DEMOLISH_BRIDGE_FIRST
both tiles flat                     → STR_ERROR_SITE_UNSUITABLE  ("no depots on rapids")
cost = PR_BUILD_DEPOT_SHIP (700) + the clear cost of any non-water tile
execute: MakeShipDepot(tile, …, North, axis, wc1)
         MakeShipDepot(tile2, …, South, axis, wc2)
```

Each tile keeps the **water class it had** (`wc1`/`wc2` read before clearing),
so a depot dug into a canal stays canal and one in the sea stays sea — that is
what makes the infrastructure count come out right. Water infrastructure gains
`2 * LOCK_DEPOT_TILE_FACTOR`, plus one per tile that was canal and not already
this company's.

Our `WaterTileType.Depot` and `LockPart` already exist (V-run locks); S6 adds
the command, the two-tile layout and the depot id.

## 3. Convert rail / road (row 11)

`CmdConvertRail` (`rail_cmd.cpp:1539-1760`) walks a tile area and converts each
tile that carries track. Per tile:

```
tile must be MP_RAILWAY, a rail station, a level crossing, or a rail
    tunnel/bridge — anything else is skipped, not an error
same type (or hidden elrail→rail) → skip
must be your track
if the types are not compatible, the tile must be vehicle-free
execute: drop any reservation whose train has no power on the new type,
         update the infrastructure counters, set the new type
```

Cost is `RailConvertCost(from, to)` **per track bit** (`rail.h:456-474`):

```
rebuildcost = RailBuildCost(to) + RailClearCost(from)
if HasPowerOnRail(from,to) or HasPowerOnRail(to,from):
    upgradecost = RailBuildCost(to)/8 + max(0, RailBuildCost(to) - RailBuildCost(from))
    return min(upgradecost, rebuildcost)
return rebuildcost
```

So converting between *related* types (rail↔electric) costs an eighth of the
new track plus any price difference — labour plus materials — and never more
than tearing it up and rebuilding. Unrelated types pay the full rebuild.

`RoadConvertCost` (`road.h:269-276`) is simpler and worth contrasting: same
type costs **zero** (so building a road stop over existing road is free), and
otherwise it is exactly build + clear, with no upgrade discount.

A tile with overlapping track counts `num_pieces = CountBits(bits)` squared
(`:1661` and the infrastructure block), which is upstream's standard "a crossing
costs more than two straights" rule.

## 4. Move sign (row 8's neighbour)

`CmdMoveSign` (`signs_cmd.cpp:106-128`): re-anchor an existing sign to a new
tile and take ownership of it unless in the editor. No cost, no validation
beyond "the sign exists and you may edit it" — it is pure eyecandy, as the
upstream comment says.

## 5. `.sav` import slice 2 (row 8)

Slice 1 (E4) reads the container, the chunk framing, all ten map arrays and the
towns. Slice 2 adds the payloads that make an imported map *playable* rather
than merely visible:

- **VEHS** (`vehicle_sl.cpp`) — per-vehicle type, position, cargo, owner. We
  import the scalar fields onto our own vehicle classes; the upstream
  articulated/parts chain is flattened to our single-consist model.
- **ORDR** (`order_sl.cpp`) — order lists, joined to vehicles by index.
- **STNS** (`station_sl.cpp`) — station id, position, facilities, cargo waiting.
- **PLYR** (`company_sl.cpp:552`) — money/loan/name/face/colour, now that S4
  gives us somewhere to put them.
- **INDY** (`industry_sl.cpp:152`) — type + position + production.

Every one of these is *lossy by design*: we import what our model has a place
for and drop the rest, because the alternative — a faithful struct-for-struct
port of 30 years of savegame versions — is a project, not a phase. The importer
reports what it read so the UI can say so.

## 6. Deferred, documented

- **NewGRF objects.** `ObjectSpec::Count()` is 5 here; GRF-defined objects and
  their callbacks (slope check, colour) are a RUN P concern.
- **`CmdBuildObjectArea`** — the drag variant. The single-tile command is the
  mechanism; the area version is a UI convenience over it.
- **Ship depots as *destinations*.** The command builds one, and ships already
  path over water, but "send ship to depot" ordering is the ship-order surface,
  not this phase.
- ~~**Convert on tunnels and bridges.**~~ **Closed by D5** (spec 69 §2,
  `src/sim/convert.ts`): a span converts as a whole at
  `(length + 2) * RailConvertCost` (`:1728`), both heads together, and
  occupancy is tested over the whole span because a train inside a tunnel is on
  neither head tile.
- **`.sav` OTTX (lzma)** — still unsupported; only OTTZ (zlib) and uncompressed
  containers load.
