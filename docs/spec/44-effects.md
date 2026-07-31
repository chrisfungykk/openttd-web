# 44 — Effects + motion + livery (V3)

Upstream pin: OpenTTD 15.3 `14ec60f2` (see PROVENANCE.md).

## 1. Effect vehicles — `effectvehicle.cpp`

All 12 `EffectVehicleType`s (`effectvehicle_func.h:16-30`) ported as pure state
machines (`src/render/effects.ts`), one `initEffect`/`tickEffect` pair per type
matching `_effect_procs` (`effectvehicle.cpp:543-556`):

| Type | Behaviour (cite) |
|---|---|
| ChimneySmoke | random start frame + phase, loops 3701-3708 forever (:39-65) |
| SteamSmoke | rise /8 ticks, frame /16 ticks, dies after 3083 (:67-94) |
| DieselSmoke | rise /4, frame /8 offset 1, dies after 3078 (:96-118) |
| ElectricSpark | frame every 3rd tick, dies after 3089 (:120-141) |
| CrashSmoke / BreakdownSmokeAircraft / CopperMineSmoke | shared SmokeInit/Tick 2040-2044 (:143-170) |
| ExplosionLarge | frame /4, 3709-3724 (:172-189) |
| BreakdownSmoke | 4-frame loop /8, lives exactly 40 ticks (`animation_state`, vehicle.cpp:1364) (:191-215) |
| ExplosionSmall | frame /4, 3725-3736 (:217-234) |
| Bulldozer | walks the 20-row `_bulldozer_movement` × `_inc_by_dir`, /8 ticks (:236-310) |
| Bubble | generator frames then float path (rng-picked of 4) / burst / 85-row absorb (:312-528) |

Movement tables extracted programmatically (`tools/extract-effects.mjs` →
`src/render/data/effect_tables.ts`); ME(i) terminators kept upstream-encoded as
`[i, 4, 0, 0]`. Positions in upstream pixel space (TILE_SIZE 16 px,
TILE_HEIGHT 8 px) relative to the spawn anchor.

## 2. Live layer — `src/render/effects_layer.ts`

Render-layer only (wall-clock 30 Hz accumulator, own LCG RNG — zero sim
interaction). Spawn sources per `Vehicle::ShowVisualEffect`
(vehicle.cpp:2840-2900, `smoke_amount = 1`):

- **Steam**: `GB(tick, 0, 2 + cur*3/max) == 0` per moving steam train.
- **Diesel**: `cur < max/2` and `Chance16(64 − cur·32/max, 256)`.
- **Electric**: `GB(tick,0,2)==0` and `Chance16(6 − cur·4/max, 180)`.
- **Breakdown smoke** while `breakdownCtr == 1` (vehicle.cpp:1364).
- **Crash smoke** over trains with `crashCtr > 0` (train_cmd.cpp crash anim).
- **Chimney smoke**: ONE persistent looping effect per chimney industry
  (power station / refinery / factory / steel mill) — upstream's effect loops
  forever, so spawning is deduped per industry id.

Billboards ride the retro tier's dynamic vehicle meshes via
`RetroRenderer.pushEffect` (after `updateVehicles` resets counts);
`effectSpriteIds()` closed set packed into the atlas. 3D tier keeps its own
particle plumes.

## 3. Ground-quad slope fix (found by this phase's QA)

V1d selected the *sloped* sprite variants (offsets 1-18) for displaced ground
quads. Wrong: a sloped ground sprite is the iso projection of a sloped tile —
its diamond outline doesn't align with our corner-displaced quad, leaving sky
gaps along every slope (QA: dark/sky triangles). Ground quads now always use
the flat (offset 0) art; the per-vertex corner displacement conveys the slope
shape. Slope offsets remain correct for the non-displaced selector paths
(tested oracles unchanged).

## 4. Motion + livery

- **Ship bob/roll** (`watercraft.ts`): wall-clock sine bob (±0.02 wu) + roll
  (±0.02 rad), per-ship phase — presentation only.
- **Livery**: `src/render/livery.ts` resolves a company `Colours` value through
  `COLOUR_GRADIENT` shade 4 → DOS palette RGB → `THREE.Color` (cached);
  wired into the previously-dead `InstancePool.setColorAt` for train engines,
  RVs, ships, aircraft. Single-company sim pins `PLAYER_COMPANY_COLOUR = 0`
  (DARK_BLUE, upstream first-company default) until RUN S4 adds company state.

## 5. Deferred

Wheel/prop/rotor spin (3D-tier model animation pass), ship wake foam, advanced
visual effects (NewGRF callback 0x10 positions, vehicle.cpp:2747-2750),
per-vehicle smoke offsets (effects anchor at vehicle tile centre), bubble
generator industry (toyland-gated), effect transparency toggles (V5), copper
mine ground-tile animation trigger.
