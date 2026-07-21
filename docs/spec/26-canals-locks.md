# Spec 26 — Canals + locks

Upstream: ref/openttd @ 15.3. Canonical after write.

Port of canal building + the 3-tile lock structure. Canals are player-built
navigable water; a lock is a 3-tile ramp letting ships cross between two water
heights. Ships already BFS over `TileType.Water`, so canals + lock tiles are
navigable once built.

Sources:
- `src/water_map.h:19-44,65-70` — `WaterTileType` (Clear/Coast/Lock/Depot,
  m5[4:7]), `WaterClass` (Sea/Canal/River/Invalid, m1[5:6]), `LockPart`
  (Middle/Lower/Upper, m5[2:3]), lock direction m5[0:1].
- `src/water_map.h:171,305,447,487-523` — `IsCanal`, `IsLock`, `MakeCanal`,
  `MakeLockTile`, `MakeLock` (middle@t, lower@t−delta, upper@t+delta).
- `src/water_cmd.cpp:492-569` — `CmdBuildCanal` (cost PR_BUILD_CANAL per tile).
- `src/water_cmd.cpp:326-466` — `DoBuildLock`/`CmdBuildLock` (3 tiles, middle on
  an inclined slope, cost PR_BUILD_LOCK).
- `src/ship_cmd.cpp:566-609` — `ShipTestUpDownOnLock`/`ShipMoveUpDownOnLock`
  (the z-transit — deferred here).
- pricebase.h:71-76 — PR_BUILD_CANAL 5000, PR_CLEAR_CANAL 5000,
  PR_BUILD_AQUEDUCT 10000, PR_BUILD_LOCK 7500, PR_CLEAR_LOCK 2000.

## Encoding

- `WaterClass`: Sea=0, Canal=1, River=2, Invalid=3 — m1 bits [5:6].
- `WaterTileType`: Clear=0, Coast=1, Lock=2, Depot=3 — m5 bits [4:7].
- `LockPart`: Middle=0, Lower=1, Upper=2 — m5 bits [2:3]; lock DiagDirection m5[0:1].
- `getWaterClass(t) = (m1 >> 5) & 3`; `getWaterTileType(t) = (m5 >> 4) & 0xf`.
- `isCanal(t) = TileType.Water && getWaterClass == Canal`.
- `isLock(t) = TileType.Water && getWaterTileType == Lock`.
- `makeCanal(t, owner)`: `setTileType(Water)`; `m1 = (owner & 0x1f) | (Canal<<5)`;
  `m5 = 0` (WaterTileType Clear).
- `makeLockTile(t, dir, part, owner)`: `setTileType(Water)`; set WaterClass Canal;
  `m5 = (Lock<<4) | (part<<2) | (dir & 3)`.
- `makeLock(t, dir)`: `delta = DIAGDIR_DELTAS[dir]`; middle@t (part 0), lower@t−delta
  (part 1), upper@t+delta (part 2).

## Building

`buildCanal(tile)`: the tile must be clearable land (not already a lock/dock).
Cost = `computeBase(PR_BUILD_CANAL=5000)`. Sets the tile to a Canal water tile.
Ships then BFS over it like any water.

`buildLock(tile, dir)`: `tile` is the middle (must be on an inclined, non-flat
slope — a ramp — `slope !== Slope.Flat`). `dir` is the lock DiagDirection. The
lower (`tile − delta`) and upper (`tile + delta`) flanks must be in bounds. Cost =
`computeBase(PR_BUILD_LOCK=7500)`. Writes the 3 lock tiles. Making the middle +
flanks navigable water connects the two water bodies for ship routing.

Both run through the deterministic command system (`build_canal`, `build_lock`),
charging `state.money`.

## Determinism / save

Canals + locks only change map tiles, and only when a build command is issued —
existing fixtures never issue them, so pinned hashes are byte-identical. The
changed tiles round-trip automatically through the already-saved/hashed map arrays
(no new state).

**Deferred (documented)**: the ship z up/down transit through a lock
(ShipMoveUpDownOnLock — our ships don't track z on water, so a lock is modelled as
a navigable connection without the raise/lower animation), aqueducts (water
bridges over a valley — needs the bridge system extended to water), canal/lock
removal + clear costs, river generation (WaterClass::River), canal-edge
flat-land + coast rules, infrastructure-cost accounting (LOCK_DEPOT_TILE_FACTOR),
exact GetInclinedSlopeDirection inference (an explicit `dir` is passed instead).
