# Spec 28 — Level crossings (road ↔ rail)

Upstream: ref/openttd @ 15.3. Canonical after write.

Port of the level-crossing tile + the road-vehicle barring behaviour (an RV holds
before a barred crossing). A crossing is one tile carrying both road and rail.

Sources:
- `src/road_map.h:22,646` — `RoadTileType::Crossing`, `MakeRoadCrossing`
  (`m5 = (Crossing<<6) | roaddir`).
- `src/road_map.h:400-415` — `IsCrossingBarred` (m5 bit 5), `SetCrossingBarred`.
- `src/road_map.h:309` — `GetCrossingRoadAxis` (m5 bit 0).
- `src/train_cmd.cpp:1756-1883` — `CheckLevelCrossing` / `MaybeBarCrossingWithSound`
  (a train on/approaching bars the crossing).
- `src/roadveh_cmd.cpp:999` — an RV stops at a barred crossing.
- `src/roadveh_cmd.cpp:573-585` — `RoadVehCheckTrainCrash` (RV on an occupied crossing).

## Encoding

A crossing tile is `TileType.Road`, `RoadTileType.Crossing`. m5: `[7:6]` type,
`[5]` barred, `[4]` reserved, `[0]` road axis (0=X, 1=Y).
- `isLevelCrossing(t)` = road tile & type Crossing.
- `isCrossingBarred(t)` = `(m5 >> 5) & 1`.
- `setCrossingBarred(t, b)` = set/clear m5 bit 5.
- `getCrossingRoadAxis(t)` = `m5 & 1`.
- `makeRoadCrossing(t, axis)` = `setTileType(Road)`; `m5 = (Crossing<<6) | axis`.

## Road-vehicle behaviour

- The RV route BFS now treats a crossing tile as passable road (previously
  excluded), so RVs route across an unbarred crossing.
- In `move`, before entering the next tile, if that tile is a **barred** crossing
  the RV holds (`curSpeed = 0`, no advance) until it clears (roadveh_cmd.cpp:999).

A crossing is built with the deterministic `build_crossing` command (cost = one
road piece). `setCrossingBarred` is the API a train system calls to bar/unbar.

## Determinism / save

Crossings only exist after a `build_crossing` command — existing fixtures never
issue one, and the RV-passability change is a no-op without a crossing tile, so
pinned hashes are byte-identical. Crossing tiles + the barred bit round-trip
through the already-saved/hashed map arrays.

**Deferred (documented)**: trains driving onto crossing tiles + auto-barring
(`CheckLevelCrossing`/`MaybeBarCrossingWithSound`) — our train pathfinder runs on
pure rail tiles and does not yet traverse a road-crossing tile, so barring is
currently driven by the `setCrossingBarred` API rather than live train presence;
the RV-on-occupied-crossing crash (`RoadVehCheckTrainCrash`); crossing auto-
creation when road is built over rail; crossing reservation (PBS) + sound.
