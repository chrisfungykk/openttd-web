# 84 — Disasters (K6)

Upstream: `ref/openttd` @ 15.3, commit `14ec60f2`.

- `src/disaster_vehicle.cpp:56-90` — `_disaster_delay`, `DisasterClearSquare`
  (per-tile destruction rule).
- `src/disaster_vehicle.cpp:216-410` — `DisasterTick_Zeppeliner`,
  `DisasterTick_Ufo` (small UFO).
- `src/disaster_vehicle.cpp:412-519` — `DestructIndustry`,
  `DisasterTick_Aircraft` (shared airplane/helicopter attack FSM),
  `DisasterTick_Airplane`, `DisasterTick_Helicopter`,
  `DisasterTick_Helicopter_Rotors`.
- `src/disaster_vehicle.cpp:521-668` — `DisasterTick_Big_Ufo`,
  `DisasterTick_Big_Ufo_Destroyer`.
- `src/disaster_vehicle.cpp:670-698` — `DisasterTick_Submarine`.
- `src/disaster_vehicle.cpp:708-723` — `_disastervehicle_tick_procs` (the
  8 FSM slots + `DisasterTick_NULL` for non-ticking shadow/rotor subtypes).
- `src/disaster_vehicle.cpp:732-907` — the eight `Disaster_*_Init` procs
  (spawn + targeting), including `Disaster_CoalMine_Init` (:883-907, the one
  disaster with **no** vehicle/tick component — it runs synchronously).
- `src/disaster_vehicle.cpp:909-959` — `_disasters` table (min/max year per
  kind), `DoDisaster` (year-window filter + pick), `ResetDisasterDelay`,
  the daily `IntervalTimer` gate on `_settings_game.difficulty.disasters`.
- `src/disaster_vehicle.cpp:966-995` — `ReleaseDisastersTargetingIndustry`,
  `ReleaseDisasterVehicle` (industry/RV deletion notifies in-flight disasters).
- `src/industrytype.h:59-79` — `IndustryBehaviour` enum (`AirplaneAttacks=11`,
  `ChopperAttacks=12`, `CanSubsidence=13`).
- `src/table/build_industry.h:1130-1265,1380-1395` — confirms the behaviour
  flags apply to exactly `OIL_REFINERY` (AirplaneAttacks), `FACTORY`
  temperate-climate id (ChopperAttacks), `COAL_MINE` (CanSubsidence); no other
  spec in the default set carries these flags.
- `src/roadveh_cmd.cpp` (`RoadVehicle::Crash`) — victims formula reused by the
  small-UFO crash effect; already ported as `RoadVehicleManager`'s private
  `crashRv` (`src/sim/road.ts:535-544`), extended here (§5).

## 0. What sits under this

`src/sim/disasters.ts` (P-something stub) already modeled the *scheduler*
correctly: the day-delay countdown (`ResetDisasterDelay`,
`GB(Random(),0,9)+730`), the year-window gate (`availableDisasters`), and the
coal-mine industry picker (`pickSubsidence`). That code is kept byte-for-byte
(same exports, same RNG draw order) — K6 only *adds* the eight
vehicle-carrying disasters and the actual destructive/news side-effects the
old stub never produced (it picked a disaster type and an industry, but never
spawned anything or touched the map).

Upstream's disaster vehicles are full `Vehicle` subclasses with pixel
positions, viewport sprites, and an effect-vehicle particle system. None of
that exists in this headless sim, so every FSM below is re-expressed as a
**tile-granular** state machine: one tile of movement per manager tick,
states numbered to mirror `v->state` where a direct correspondence exists.
§2 covers the movement model precisely; §11 lists every place this
diverges from upstream and why.

## 1. Spawn schedule

Unchanged from the existing stub (`DisasterManager.rollDelay`,
`dailyLoop`): `delay = GB(rng.next(), 0, 9) + 730` days
(`disaster_vehicle.cpp:942-945`), decremented once per calendar day; at 0 it
rerolls and, if disasters are enabled, calls the equivalent of `DoDisaster`
(`:926-939`) — build the list of `_disasters[]` entries whose
`[min_year, max_year)` contains the current year, then
`list[rng.nextRange(list.length)]` (upstream: `RandomRange(size)`, a
count-then-pick draw, *not* reservoir sampling — the reservoir pattern is
used elsewhere, e.g. the airplane/helicopter industry pick in §5).

Year windows (`_disasters[]`, `:915-923`), identical to the stub's
`DISASTER_TYPES` table: zeppeliner 1930-1955, smallUfo 1940-1970, airplane
1960-1990, helicopter 1970-2000, bigUfo 2000-2100, smallSubmarine 1940-1965,
bigSubmarine 1975-2010, coalMine 1950-1985. All eight are wired to live
effects in K6 (the old stub only *named* them).

## 2. Movement & tile model (simplification)

Upstream vehicles carry `x_pos`/`y_pos` in sub-tile pixels and step every
game tick along a `Direction` (8-way) computed by `GetDirectionTowards`.
This sim's disaster vehicles instead carry a single `tile` and step at most
one tile per `DisasterManager.tick()` call, moving along whichever of the 4
axis directions most reduces the remaining `|dx|+|dy|` to the target tile
(ties broken toward the X axis) — a `Delta`-style Manhattan closing move,
not upstream's diagonal pixel interpolation. This is an explicit, documented
reduction: no oracle fixture pins a bit-exact flight path for a *new*
opt-in subsystem, and the resulting state machine (spawn → target → impact →
aftermath → despawn) is what §§3-8 and the tests actually verify.

Two consequences worth calling out:

- Vehicles spawn already *on* an edge tile/row of the map (upstream spawns
  several tiles *outside* the map and flies in) and despawn the tick they
  would step off the opposite edge. There is no off-map coordinate space in
  this sim.
- Tick-count constants that are purely cosmetic upstream (the 38/300/350-tick
  zeppeliner crash-smoke timings, the 8880-tick submarine lifetime, the
  112/55-tick aircraft attack timings) are replaced with small
  `AFTERMATH_TICKS`-style constants local to `disasters.ts`. They preserve
  the *shape* of the state machine (attack → impact news → a short holding
  state → despawn) without pretending to reproduce numbers that were
  calibrated against a per-tick sprite animation this sim never renders.

## 3. Zeppeliner (`disaster_vehicle.cpp:216-307`, `Disaster_Zeppeliner_Init` :732-750)

States: `Flying → Crashed → Removed`.

- Spawn: if any station has an airport (queried via `DisasterHooks.findAirportTile`,
  since airport state lives in `WaterAirManager`, out of scope to touch
  directly — :739-744 picks the first `AT_SMALL`/`AT_LARGE` airport found),
  spawn column = airport tile's X (upstream offsets +2 tiles for the sprite's
  hangar approach; irrelevant at tile granularity, so we spawn directly on
  the airport's column), row = the map's north edge. Otherwise spawn at a
  random column, same edge (upstream: `RandomTile()`'s X, :737).
- `Flying`: step south one tile per tick. If the current tile is the airport
  tile, raise `NewsType.Accident` ("zeppeliner crashed", :248) and enter
  `Crashed`. If the vehicle reaches the south edge without crossing an
  airport tile, despawn silently (upstream: state stays 0 forever until
  `y_pos` exceeds the map, :253-256 — no airport means no event at all).
- `Crashed`: hold for `ZEPPELINER_AFTERMATH_TICKS`, then despawn. Upstream
  also sets `Station::airport.blocks` (`AirportBlock::Zeppeliner`,
  `RunwayIn`, :262) to lock the runway for ~13320 ticks (:266-273); this sim's
  `WaterAirManager` has no such block flag and is out of scope to edit, so
  the "airport closed while wreck is cleared" effect is dropped — the news
  item and the crash itself are the only externally-observable effects. See
  §11.

## 4. Small UFO (`disaster_vehicle.cpp:309-410`, `Disaster_Small_Ufo_Init` :753-768)

States: `Wander → Homing → Crashed → Removed`.

- Spawn: random edge column, `dest_tile` = map center (:761-763).
- `Wander`: step toward `dest_tile`. On arrival, if `age < 6`, re-roll
  `dest_tile` to a random tile and increment `age` (:331-334 — the "fly
  around randomly" wobble before locking on). At `age == 6`, pick a target:
  count total road vehicles via `DisasterHooks.countRoadVehicles`, draw
  `n = rng.nextRange(total)` (`RandomRange`, :348 — count-then-pick, like
  `DoDisaster`, not reservoir), then ask the hook for the `n`-th vehicle's id
  + tile (:349-363). No road vehicles at all → despawn (:342-346). If the
  picked vehicle is already crashed or already another disaster's target,
  upstream also just destroys the UFO (:352-356) — this sim's hook simply
  won't hand back a vehicle that's already `crashed`, so the same "abort, no
  target" path is taken uniformly.
- `Homing`: step toward the target's **current** tile (re-queried each tick,
  since the RV keeps moving — upstream tracks the live vehicle the same way,
  :368-378). On arrival (same tile), crash it via
  `DisasterHooks.crashRoadVehicle` (§5's road.ts addition), raise
  `NewsType.Accident` (:393), then hold for `SMALL_UFO_AFTERMATH_TICKS`
  before despawning (upstream: `age > 50`, :401-406). If the RV vanished or
  was already crashed by the time the UFO arrives, upstream still counts
  down and eventually self-destructs without an explosion callout
  (:387-398 only fires the crash+news `if` the target is live) — this sim's
  hook returning `undefined` takes the same silent path.

## 5. Airplane / Helicopter (`disaster_vehicle.cpp:412-519`,
`Disaster_Airplane_Init` :771-794, `Disaster_Helicopter_Init` :797-822)

Both share one FSM (`DisasterTick_Aircraft`, parameterised by which
`IndustryBehaviour` it hunts); `disasters.ts` mirrors that with a single
`tickAircraft` helper taking a `behaviour` tag.

**Target pick at spawn**, not at the moment of "locking on" — this is a
genuine upstream quirk, reproduced deliberately (see §11): `Disaster_*_Init`
reservoir-samples one industry with the right behaviour flag
(`found == nullptr || Chance16(1,2)` over `Industry::Iterate()`, :778-783 /
:804-809) purely to pick the **spawn row** (`y = TileY(found->location.tile)`,
:789/:814). The FSM itself re-detects the actual target by scanning the tile
15 (airplane) tiles ahead each tick for `MP_INDUSTRY` with the matching
behaviour (:474-489) — so if two matching industries happen to share a row,
the plane can lock onto a *different* one than the reservoir pick chose. This
sim keeps the two steps distinct: `DisasterHooks.pickBehaviourIndustry`
reservoir-samples (for the spawn row + as the fallback target), and each tick
`DisasterHooks.industryAtTile(tile, behaviour)` is queried the way upstream
scans for an `MP_INDUSTRY` tile match.

- No industry with the right behaviour at all → **nothing spawns**
  (upstream: `if (found == nullptr) return;`, :785/:811 — this is the one
  Init that can be a complete no-op).
- `Flying`: airplane spawns on the west edge and steps east along the target
  row; helicopter spawns on the east edge and steps west (upstream: airplane
  "leave at top"/north-bound in its own coordinate frame, helicopter the
  opposite — direction is flavour only at tile granularity, kept as two
  distinct directions purely so the two disasters are visually
  distinguishable, not because it changes behaviour). Each tick, if the
  current tile carries a matching-behaviour industry, lock target = that
  industry and enter `Attacking`.
- `Attacking`: hold `AIRCRAFT_ATTACK_TICKS`, then call `DestructIndustry`
  (§11 — cosmetic no-op in this port, since our `Industry` has no
  construction-stage animation to reset) and raise `NewsType.Accident`
  (:471, airplane text references the oil refinery, helicopter the factory).
  Enter `Aftermath`.
- `Aftermath`: continue stepping in the original direction; despawn on
  reaching the far edge (upstream state 3, :443-446). If the industry was
  deleted mid-flight before impact, `ReleaseDisastersTargetingIndustry`
  (:966-975) forces state 3 early — this sim's `industryAtTile`/target-lookup
  hooks return `undefined` for a gone industry, which this FSM treats the
  same way (skip straight to `Aftermath`, no destruction, no news).
- The rotor sub-vehicle (`DisasterTick_Helicopter_Rotors`, :508-519) is pure
  sprite animation with zero state; it has no counterpart here at all (no
  sprites exist to animate).

## 6. Big UFO + Big UFO Destroyer (`disaster_vehicle.cpp:521-668`,
`Disaster_Big_Ufo_Init` :825-840)

States (Big UFO): `Wander → Landed(→destroyed by Destroyer)`. States
(Destroyer): `Homing → Impact → Removed`.

- Spawn: random column on the south edge, `dest_tile` = map center
  (:831-835), same `age<6` re-roll wobble as the small UFO (:575-588).
- Target pick at `age == 6`: count-then-pick (`RandomRange`, :609, **not**
  reservoir — different draw shape from §5's industry pick) over trains
  that are front engines, human-owned-equivalent, on a plain rail tile, and
  not crashed (`is_valid_target`, :591-596). This sim can't touch `train.ts`
  to build that filter itself (K6 scope), so `DisasterHooks.listBigUfoTargets`
  (implemented in `state.ts`, which already imports `TrainManager`) returns
  the filtered tile list; `disasters.ts` only does the `nextRange` draw. No
  candidates → despawn (:603-607).
- `Landed`: once within 1 tile of the target's (snapshotted, not re-tracked —
  upstream stores a fixed `dest_tile`, :614, it does not keep following the
  train) tile and at ground level, transition. Effects, all fired once on
  landing:
  - `NewsType.Accident` naming the closest town to the landing tile
    (`ClosestTownFromTile`, :565 → `DisasterHooks.closestTownId`).
  - Radius breakdown on ground vehicles within 12 tiles
    (`Delta`+`Delta` Manhattan-style band, :556-563 in pixels ≈ 12 tiles
    here). Upstream applies this to **all** `IsGroundVehicle()` vehicles
    (trains and road vehicles alike). This sim only reaches road vehicles —
    `RoadVehicleManager.breakdownNearDisaster` (§ new method, `road.ts`) — the
    train side is dropped because `train.ts` is out of scope to extend with
    a public breakdown-setter this phase. Documented scope cut, §11/§12.
  - Spawn a `BigUfoDestroyer` at the west edge, same row as the landing tile
    (:572-574).
  - The landed Big UFO itself then does **nothing** on its own ticks forever
    (upstream: state 2 falls through both `if` branches of
    `DisasterTick_Big_Ufo`, :527-622 — no branch handles it) — it is only
    ever removed by the Destroyer's `delete u` (:648). This sim's `Landed`
    state is likewise a pure no-op tick; removal happens from the destroyer
    side (below).
- Destroyer `Homing`: step east each tick toward the Big UFO's tile. On
  arrival (adjacent or same tile), enter `Impact`.
- Destroyer `Impact` (once): remove the target Big UFO from the manager
  (mirrors `delete u`, :648), then clear a 6×6 tile block centred on the
  destroyer's own tile (`dx,dy` each `-3..2`, :659-664) via `DisasterClearSquare`
  (§9). Upstream's destroyer then sits inert forever too (state 1 is never
  handled by another branch) — this sim despawns it immediately after the
  crater-clear instead, since keeping a functionally-spent vehicle in
  save/hash state forever serves no purpose without rendering (§11, a
  deliberate, documented divergence).

## 7. Submarines, small + big (`disaster_vehicle.cpp:670-698`,
`Disaster_Submarine_Init` :843-876)

One state, matching upstream's comment verbatim: "just float around
aimlessly". No targeting, no news, no destruction of any kind — this is the
only disaster confirmed to have zero externally-observable effect besides
its own existence and eventual despawn.

- Spawn: a random column on the north or south edge (`HasBit(r,31)` chooses
  which, :852-859), but only if that tile is water
  (`DisasterHooks.isWaterTile`, :860 — if not, the Init silently does
  nothing, same "can be a no-op spawn" shape as §5).
- Every other tick (`HasBit(tick_counter,0)`, :683): if the tile ahead is
  water and `!Chance16(1,90)` (90% chance), step forward one tile. Otherwise
  turn 90° left or right, chosen by `rng.next() & 1` (:695, `GB(Random(),0,1)`).
- Despawn after `SUBMARINE_LIFETIME_TICKS` (upstream 8880, compressed here
  per §2's rationale, :678-681).

## 8. Coal-mine subsidence (non-vehicle, `Disaster_CoalMine_Init` :883-907)

Not a `DisasterVehicle` at all — `_disastervehicle_tick_procs` (:708-717) has
no slot for it, confirming the whole effect runs synchronously the instant
`DoDisaster` picks `coalMine`. Already modeled by the stub's `pickSubsidence`,
unchanged:

- Candidate industries = every industry with `CanSubsidence`
  (i.e. `coal_mine`, per `build_industry.h`).
- Upstream's picker (`index = GB(Random(),0,4)`; then up to 15 passes over
  the candidate list, decrementing `index` per match, taking the first
  candidate where `--index < 0`, :885-906) is mathematically
  `candidates[index % candidates.length]` **except** in the degenerate case
  of exactly one candidate: 15 passes only ever provide 15 decrements, so
  `index == 15` (1/16 of draws) exhausts the loop without ever picking
  anything — a silent one-in-sixteen fizzle that only exists with exactly
  one `CanSubsidence` industry on the map. `pickSubsidence`'s modulo
  implementation does not reproduce that fizzle (documented simplification,
  §11); with ≥2 candidates the two are exactly equivalent.
- On a pick: raise `NewsType.Accident` naming the industry's town (:891, kept
  alive even if the industry itself later closes — this sim's hook resolves
  the town id once, at raise time, same as upstream's captured `i->town`),
  then clear 30 tiles in a straight line from the industry's tile, direction
  = `GB(rng.next(), 0, 2)` (one of 4 axis steps, :895), stopping early at the
  map edge (:897-901).

## 9. Tile destruction rule (`DisasterClearSquare`, `disaster_vehicle.cpp:59-90`)

Shared by the coal-mine line-clear and the Big-Ufo-Destroyer crater:

| tile type | upstream effect | this port |
|---|---|---|
| `MP_CLEAR` / `MP_TREES` | `DoClearSquare` (reset to grass, density 0 outside map generation — `landscape.cpp:536-548`) | `makeClear(map, t, ClearGround.Grass, 0)` |
| `MP_RAILWAY`, human-owned, not a depot | `CMD_LANDSCAPE_CLEAR` | **dropped** — needs `rail.ts`/command execution, out of scope |
| `MP_HOUSE` | `CMD_LANDSCAPE_CLEAR` | **dropped** — needs `town.ts` house-removal, out of scope |
| everything else (water, station, industry, tunnel/bridge, object) | no-op | no-op (matches upstream exactly) |

`EnsureNoVehicleOnGround` (:61, aborts the whole clear if a live vehicle sits
on the tile) has no equivalent check in this port — trains/road vehicles
never occupy a `Clear`/`Trees` tile in this sim's tile model, so the guard is
structurally unreachable here rather than meaningfully dropped.

## 10. Guard, RNG, save, hash

Follows `IndustryManager.enableDynamicOpen` (`src/sim/industry.ts`) exactly:

- `DisasterManager.enabled` — off by default.
- `enableDisasters(gameSeed)` — XORs a dedicated salt into `gameSeed`, lazily
  builds a private `Randomizer`. All draws (delay reroll, disaster-type pick,
  every FSM's targeting/direction/timing rolls) go through this one stream;
  nothing in `disasters.ts` touches `Math.random`/the shared game RNG.
- `serialize()` returns `{ delay, rngSeed, rngState: [s0,s1] | null, enabled,
  vehicles: DisasterVehicleSave[] } | undefined` (`undefined` when disabled
  and dormant, so an old save with no disaster section round-trips as "off,
  no vehicles in flight" — the correct default per the save-version
  constraint: `SAVE_VERSION` stays at 12, this is an additive optional field).
- `restore()` is the inverse; absent field ⇒ leave the manager at its
  constructed (disabled, empty) state.
- `Simulation.hash()` gains a guarded block, hashing `enabled`, `delay`, and
  each live disaster vehicle's `(id, kind, tile, dir, state, age, destTile)`
  — **only when `enabled`** — mirroring the RV-crash/breakdown opt-in hash
  blocks already in `simulation.ts`. Map mutations from tile clears need no
  extra hash code: the unconditional `h.array(s.map.type/height/m1..m8)` at
  the end of `hash()` already covers them.

## 11. Upstream oddities & deliberate simplifications (recap)

1. **`DestructIndustry` is cosmetic, not destructive.** Upstream resets a
   per-tile *construction-stage animation* counter and marks tiles dirty for
   redraw (:412-420) — it never closes, disables, or removes the industry.
   This port's `Industry` class has no construction-stage field at all, so
   the honest behaviour is: raise the news, industry object is otherwise
   untouched. A reimplementation guessing "disaster industries get closed"
   would be wrong twice over — wrong about upstream, and inventing a field
   this sim doesn't have.
2. **Tile-granular movement** replaces pixel/diagonal movement (§2).
3. **Airplane/helicopter target pick vs. target lock are different steps**
   upstream (§5) — reproduced faithfully rather than "simplified away",
   since it's cheap and a naive "spawn already targeting the reservoir pick"
   implementation would silently diverge from upstream on multi-industry
   rows.
4. **Coal-mine single-candidate 1/16 fizzle** (§8) is *not* reproduced —
   `pickSubsidence` treats it as `candidates[index % length]` unconditionally.
5. **Big UFO / Destroyer "inert forever"** (§6) — this port despawns both
   once their functional job is done, rather than leaving dead vehicles in
   state forever the way upstream's renderer-driven object model does.
6. **Zeppeliner airport-block** (§3) and **train-side Big-UFO breakdown**
   (§6, §12) are dropped — both require touching files out of K6's scope
   (`watervehicles.ts`, `train.ts`).
7. **`EnsureNoVehicleOnGround` clear-guard** (§9) is structurally unreachable
   here, not meaningfully dropped.

## 12. Deferred (explicit scope cuts, not oversights)

- Train-side radius breakdown from a landed Big UFO (train.ts is out of
  scope this phase; the road-vehicle side is implemented).
- `MP_RAILWAY`/`MP_HOUSE` clearing in `DisasterClearSquare` (needs
  `rail.ts`/`town.ts` command execution; `Clear`/`Trees` clearing is
  implemented).
- Zeppeliner airport-block flags (no equivalent field in `WaterAirManager`;
  out of scope to add one).
- Any cosmetic/particle-effect system (`CreateEffectVehicle*`, sprite
  overrides, sound) — no renderer exists in `src/sim`.
- AI/GameScript event hooks (`ScriptEventDisasterZeppelinerCrashed`,
  `ScriptEventVehicleCrashed`, etc.) — no AI/GS layer in this codebase.
