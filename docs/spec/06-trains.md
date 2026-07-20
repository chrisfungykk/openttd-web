# Spec 06 — Trains: physics, movement, consists

Upstream: ref/openttd @ 15.3. Canonical after write.

## Speed units

cur_speed in km/h-ish (1 unit = 1/1.6 mph). subspeed = u8 fractional accumulator.
`GetAdvanceSpeed(speed) = speed * 3 / 4` (vehicle_base.h:400-403). Per movement step: `GetAdvanceDistance() = (direction & 1) ? 192 : 256` (vehicle_base.h:412-415; TILE_AXIAL_DISTANCE=192, TILE_CORNER_DISTANCE=128). Direction odd = axial (along X/Y tile axis); even = corner-crossing diagonal. A step = one 1/16-tile position update; full axial tile = 16 steps.

## Acceleration — realistic model (ground_vehicle.cpp:100-183)

```
speed = cur_speed (km/h-ish)
mass = cached_weight (t) = Σ part weights (incl. cargo + powered-wagon +? P4: engine+wagon weights, freight multiplier P6)
power = cached_power * 746 (W)
resistance (non-maglev):
  = cached_axle_resistance            (= 10 * total weight, ground_vehicle.cpp:94)
  + mass * RollingFriction(speed)     (= 15*(512+speed)/512, train.h:302-308)
  + area * cached_air_drag * speed² / 1000
  + slope_resistance                  (Σ ±cached_slope_resistance per part on slope)
maglev: only air drag + slope.
area = 14 (28 in tunnels) (train.h:265-269)
cached_air_drag = ad + 3*ad*parts/20, ad = air_drag prop==0 ? (max_speed<=10?192:max(2048/max_speed,1)) : (prop==1?0:prop)  (ground_vehicle.cpp:44-57)
cached_slope_resistance per part = weight * slope_steepness(def 3) * 100  (CargoChanged; N)
cached_max_te = Σ powered-part weight * tractive_effort(default 76) * 9800 / 256  (PowerChanged:59-60)
force:
  speed>0: non-maglev: power*18/(speed*5), capped at max_te when accelerating; maglev: power/25
  speed==0: (accel && !maglev) ? min(max_te, power) : power; then max(force, mass*8 + resistance)
accel result:
  AS_ACCEL: force==resistance→0; accel=clamp_i32((force-resistance)/(mass*4)); force<resistance→min(-1,accel) else max(1,accel)
  AS_BRAKE: clamp_i32(min(-force - resistance, -10000) / mass)
```

## UpdateSpeed (train_cmd.cpp:3019-3029, ground_vehicle.hpp:365-389)

- original model (setting train_acceleration_model=0): accel = `this->acceleration * (brake ? -4 : 2)`; `acceleration = Clamp(power / weight * 4, 1, 255)` (train_cmd.cpp:430-438, C++ integer division power/weight first).
- realistic (def=1): accel = GetAcceleration(), min_speed = brake?0:2.
- DoUpdateSpeed: `spd = subspeed + accel; subspeed = u8(spd); tempmax = cur>max ? max(cur - cur/10 - 1, max) : max; cur_speed = max(min(cur + (spd>>8), tempmax), min_speed)`; advance = GetAdvanceSpeed(cur_speed) + progress.

## Curve speed (train_cmd.cpp:307-370, realistic only)

Walk consist; direction diffs between consecutive parts: 45° → curvecount per side, track pos deltas; adjacent (≤8 units) curves → cap 88; 90° → cap 61. numcurve>0 && max>88: S-curve (1 left+1 right) → uncapped; else `max = 232 - (13-clamp(avg,1,12))²` where avg = ceil(sum/8)/numcurve. Then railtype curve advantage (default rail: `max_speed * curve_speed = ×1`? — curve_speed prop: rail 0, mono 1, maglev 2 → multiplier `max * (curve_speed+1)`? verify: `max_speed += (max_speed / 2) * rti->curve_speed` — port at implementation).

## Movement (P4 model)

Tile-based with 1/16-tile progress along track pieces, direction = 8-way. Straight piece across tile = 16 progress units (256 advance), diagonal = 8 units? — upstream: vehicle moves in 1/16 tile steps via GetNewVehiclePos + _fractcoords; diagonal steps advance 192 vs 256. P4 port: per-piece path length in advance units: X/Y pieces 256×? Simplification with exact speed semantics: distance accumulates in "advance units" where 256 units = one 1/16-tile step straight, 192 diagonal; a full X/Y tile crossing = 16 steps; corner pieces = 8 diagonal steps.
Entry/exit points per trackbit + direction from upstream _fractcoords tables — P4 uses piece graph: each track piece connects two tile edges (NE/SE/SW/NW) or corner diagonals; heading picks next piece among connected bits on the entered tile edge.

## Consists

Front engine + chain. cached_weight/power/max_te/air_drag per above; recompute on composition change (CargoChanged→PowerChanged). Dual-head (MultiHead): both heads powered (power counted once per head... upstream duplicates engine as two parts each with own power/weight; P4: MultiHead spawns rear part with same spec, power both, weight both).
cached_veh_length = 8 per part (VEHICLE_LENGTH), total_length = Σ.

## Orders v0 (P4)

Order list: goto-depot only (station orders P6). Train states: in-depot, moving, stopped. Reversal: at track end, reverse direction (consist flips). Servicing/breakdowns: P4 gate excludes (deferred P6 with finances integration) — wait, plan says P4 includes breakdowns/servicing. Implement: service_interval days → head to depot (needs pathfind to depot); breakdown counter from reliability — reliability model needs date/aging (P6 economy). **P4 ships: buy/sell, consists, movement, physics, pathfinding, depot enter/exit, reversing; breakdowns stubbed to flag only** — documented deferral.

## Pathfinder (P4 scope)

Upstream YAPF is A* over track-follow graph with signal/reserve costs. P4: exact-cost A* over (tile, trackdir) nodes with YAPF base costs (tile=100, diag=71 — YAPF_TILE_LENGTH 100, diag length 71 from yapf_costbase... verify), 90° ban option, penalties for slopes/curves per yapf_costrail defaults; signals P5. Destination: depot tile or coordinate.
