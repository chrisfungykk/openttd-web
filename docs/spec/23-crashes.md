# Spec 23 — Train crashes / collisions

Upstream: ref/openttd @ 15.3. Canonical after write.

Opt-in port of train collisions + the crash animation/removal lifecycle. Off by
default (`enableCrashes(seed)`), with a dedicated crash RNG off the main stream —
so existing determinism fixtures + pinned hashes are byte-identical.

Sources:
- `src/train_cmd.cpp:3205-3268` — `CheckTrainCollision`: the collision test +
  `TrainCrashed` on match.
- `src/train_cmd.cpp:3142-3171` — `Train::Crash(flooded)`: `crash_anim_pos =
  flooded ? 4000 : 1`, `victims += 2` (the crew), calls `GroundVehicleBase::Crash`.
- `src/vehicle.cpp:291-316` — `Vehicle::Crash`: `pass += Σ passenger cargo`,
  set VehState::Crashed on every part, `return RandomRange(pass + 1)`.
- `src/train_cmd.cpp:3742-3772` — `HandleCrashedTrain`: `state = ++crash_anim_pos`;
  `state == 4` → explosion; `state ≤ 200` → `Chance16R(1,7)` small explosion;
  `state ≤ 240` → random direction every 4 ticks; `state ≥ 4440` → `DeleteLastWagon`
  every 32 ticks. Max `crash_anim_pos = 4440`.

## Collision test — train_cmd.cpp:3219-3234

Upstream, at pixel resolution (16 sub-units/tile):
```
x_diff = v.x_pos - t.x_pos;  y_diff = v.y_pos - t.y_pos;
hash = (y_diff + 7) | (x_diff + 7);
if (hash & ~15) return 0;                       // > 7 px apart on an axis → no
min_diff = (len1+1)/2 + (len2+1)/2 - 1;
if (x_diff² + y_diff² > min_diff²) return 0;     // outside the combined half-lengths
if (|v.z_pos - t.z_pos| > 5) return 0;           // different height (bridge over)
→ collision.
```

Our port has no pixel `x_pos/y_pos/z_pos` — trains are at `(tile, pieceProgress)`.
We approximate the test at **tile granularity**: two distinct trains, both in a
non-crashed moving/loading state, occupying the **same tile** with any of their
parts collide. This is the faithful outcome (trains meeting on a tile) minus the
sub-tile precision; documented simplification. PBS/block signals already prevent
most same-tile meetings, so collisions arise from unsignalled junctions — exactly
the upstream cause.

## Crash — Train::Crash + Vehicle::Crash

```
crashTrain(train):
  if train.crashCtr != 0: return          // already crashed
  pass = Σ passenger-cargo amount aboard  // 'passengers'/'mail' classed pax
  train.victims = 2 + crashRandomRange(pass + 1)   // +2 crew (train_cmd.cpp:3170)
  train.crashCtr = 1                      // normal (non-flooded) start
  train.state = Crashed
  train.speed = 0
  train.cargo = []                        // cargo destroyed
  unreserve train.path                    // free the block for others
```
`crashRandomRange(n) = crashRng.next() % n` (upstream `RandomRange`).

## HandleCrashedTrain — train_cmd.cpp:3742-3772

Each tick a crashed train runs:
```
train.crashCtr++
if train.crashCtr >= 4440 && train.crashCtr % 32 == 0:
    remove the last part
    if train.parts is empty: delete the train (and free any reservation)
```
The 4→200→240 explosion/spin stages are render-only (no sim state) and are not
ported. `CRASH_ANIM_MAX = 4440`; wagons are removed every 32 ticks thereafter, so
a train fully clears at `4440 + parts×32` ticks — matching DeleteLastWagon cadence.

## Determinism

`crashesEnabled` default **false** → `detectCollisions` never runs, no field is
hashed, behaviour + pinned hashes byte-identical. When enabled, `crashCtr` +
`victims` join `sim.hash()` (guarded) and the save (per-train), and `victims` uses
the dedicated `crashRng` seeded from the game seed — never the shared `_random`
stream. Level-crossing road-vehicle crashes (train_cmd.cpp crossing path) are a
documented deferral (road vehicles are not yet modelled at crossing granularity).
