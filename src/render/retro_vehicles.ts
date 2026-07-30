/**
 * Retro-tier vehicle sprite selection (V1c, spec 41) - pure, three.js-free.
 *
 * All four vehicle types share one shape upstream: a per-`image_index` base
 * sprite plus the vehicle's `Direction` (0-7, `direction_type.h:24-34`). Every
 * table below is transcribed verbatim from OpenTTD 15.3 (`ref/openttd`, commit
 * 14ec60f2) - see docs/spec/41-retro-vehicles.md for citations and formulas.
 */

/** `_engine_sprite_base` - train_sprites.h:12-21. */
export const ENGINE_SPRITE_BASE: readonly number[] = [
  2905, 2913, 2921, 3041, 2929, 2933, 2941, 2941, 2949, 2949,
  2957, 2957, 3017, 3025, 3033, 3049, 3053, 3053, 3061, 3065,
  2937, 2973, 2973, 2965, 2965, 2981, 2985, 2985, 3009, 3013,
  2993, 3001, 3001, 2733, 2737, 2741, 2745, 2749, 2753, 2761,
  2765, 2773, 2769, 2777, 2757, 2769, 2773, 2809, 2813, 2821,
  2745, 2753, 2761, 2769, 2777, 2785, 2789, 2793, 2801, 2809,
  2829, 2833, 2837, 2841, 2845, 2849, 2857, 2861, 2869, 2865,
  2873, 2853, 2865, 2869,
];

/** `_engine_sprite_and` - train_sprites.h:26-35. 7 = 8 direction sprites; 3 = 4 sprites, dirs 4-7 mirror 0-3 (train_sprites.h:23-24). */
export const ENGINE_SPRITE_AND: readonly number[] = [
  7, 7, 7, 7, 3, 3, 7, 7, 7, 7, 7, 7, 7, 7, 7, 3, 7, 7, 3, 7,
  3, 7, 7, 7, 7, 3, 7, 7, 3, 3, 7, 7, 7, 3, 3, 3, 3, 3, 3, 3,
  3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3,
  3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3,
];

/** `_engine_sprite_add` - train_sprites.h:40-49. Non-zero (4) only for multihead engines (selects the rear-unit sprite set). */
export const ENGINE_SPRITE_ADD: readonly number[] = [
  0, 0, 0, 0, 0, 0, 0, 4, 0, 4, 0, 4, 0, 0, 0, 0, 0, 4, 0, 0,
  0, 0, 4, 0, 4, 0, 0, 4, 0, 0, 0, 0, 4, 0, 0, 0, 0, 0, 0, 0,
  0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
  0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
];

/** `_wagon_full_adder` - train_sprites.h:54-63. Added when a wagon is at least half loaded. */
export const WAGON_FULL_ADDER: readonly number[] = [
  0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
  0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 44, 0, 0, 0, 0, 24,
  24, 24, 24, 0, 0, 32, 32, 0, 4, 4, 4, 4, 4, 4, 4, 0, 0, 4, 4, 4,
  0, 44, 0, 0, 0, 0, 24, 24, 24, 24, 0, 0, 32, 32,
];

/** `image_index` per rail engine - `RVI` macro arg `a`, table/engines.h:413-538. */
export const RAIL_IMAGE_INDEX: readonly number[] = [
  2, 19, 2, 0, 1, 12, 14, 3, 0, 1, 0, 8, 10, 4, 5, 4, 14, 12, 13, 15,
  16, 18, 6, 20, 20, 21, 23, 33, 35, 34, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45,
  46, 47, 48, 49, 50, 51, 52, 53, 54, 55, 56, 57, 58, 59, 25, 26, 26, 60, 62, 61,
  63, 64, 65, 66, 67, 68, 69, 70, 71, 72, 73, 47, 48, 49, 50, 51, 52, 53, 54, 55,
  56, 57, 58, 59, 28, 29, 30, 31, 28, 60, 62, 61, 63, 64, 65, 66, 67, 68, 69, 70,
  71, 72, 73, 47, 48, 49, 50, 51, 52, 53, 54, 55, 56, 57, 58, 59,
];

/** `_roadveh_images` - roadveh_cmd.cpp:45-54. */
export const ROADVEH_IMAGES: readonly number[] = [
  3284, 3292, 3300, 3308, 3316, 3324, 3340, 3348, 3364, 3356,
  3372, 3332, 3356, 3364, 3436, 3444, 3452, 3092, 3100, 3108,
  3116, 3124, 3132, 3148, 3156, 3172, 3164, 3180, 3140, 3164,
  3172, 3244, 3252, 3260, 3476, 3484, 3492, 3500, 3508, 3516,
  3532, 3540, 3556, 3548, 3564, 3524, 3548, 3556, 3628, 3636,
  3644, 3092, 3100, 3116, 3132, 3148, 3164, 3172, 3180, 3188,
  3204, 3220, 3236,
];

/** `_roadveh_full_adder` - roadveh_cmd.cpp:56-65. */
export const ROADVEH_FULL_ADDER: readonly number[] = [
  0, 88, 0, 0, 0, 0, 48, 48, 48, 48, 0, 0, 64, 64, 0, 16, 16, 0, 88, 0,
  0, 0, 0, 48, 48, 48, 48, 0, 0, 64, 64, 0, 16, 16, 0, 88, 0, 0, 0, 0,
  48, 48, 48, 48, 0, 0, 64, 64, 0, 16, 16, 0, 8, 8, 8, 8, 0, 0, 0, 8,
  8, 8, 8,
];

/** `image_index` per road engine - `ROV` macro arg 1, table/engines.h. */
export const ROAD_IMAGE_INDEX: readonly number[] = [
  0, 17, 17, 34, 51, 51, 51, 1, 18, 35, 2, 19, 36, 57, 57, 57, 3, 20, 37, 4,
  21, 38, 5, 22, 39, 6, 23, 40, 7, 24, 41, 8, 25, 42, 9, 26, 43, 10, 27, 44,
  11, 28, 45, 12, 29, 46, 13, 30, 47, 14, 31, 48, 15, 32, 49, 16, 33, 50, 52, 52,
  52, 53, 53, 53, 54, 54, 54, 55, 55, 55, 56, 56, 56, 58, 58, 58, 59, 59, 59, 60,
  60, 60, 61, 61, 61, 62, 62, 62,
];

/** `_ship_sprites` - ship_cmd.cpp:67. 8 apart (8 direction sprites each). */
export const SHIP_SPRITES: readonly number[] = [
  3677, 3669, 3685, 3693,
];

/** `image_index` per ship - `SVI` macro arg 1, table/engines.h. */
export const SHIP_IMAGE_INDEX: readonly number[] = [
  1, 1, 2, 2, 3, 2, 2, 0, 0, 0, 0,
];

/** `_aircraft_sprite` - aircraft_cmd.cpp:89-97. */
export const AIRCRAFT_SPRITES: readonly number[] = [
  3765, 3773, 3781, 3789, 3797, 3805, 3741, 3749, 3757, 3813,
  3845, 3853, 3861, 3869, 3877, 3885, 3821, 3829, 3837, 3893,
  3741, 3749, 3757, 3765, 3773, 3781,
];

/** `image_index` per aircraft - `AVI` macro arg 1, table/engines.h. */
export const AIRCRAFT_IMAGE_INDEX: readonly number[] = [
  1, 0, 2, 8, 5, 6, 2, 2, 3, 3, 2, 2, 4, 7, 4, 4, 4, 3, 4, 4,
  4, 4, 6, 2, 11, 10, 15, 12, 13, 14, 16, 17, 18, 20, 21, 22, 23, 24, 9, 19,
  25,
];

/** `SPR_ROTOR_STOPPED` — table/sprites.h:1006. States 0-3 → 3901-3904. */
export const SPR_ROTOR_STOPPED = 3901;

/**
 * Train sprite — `GetDefaultTrainSprite`, train_cmd.cpp:482-486:
 * `((direction + add) & and) + base`, all three indexed by the engine's
 * `image_index`. `full` applies `_wagon_full_adder` (wagon ≥ half loaded).
 */
export function trainSprite(engineId: number, direction: number, full = false): number {
  const spritenum = RAIL_IMAGE_INDEX[engineId] ?? 0;
  const base = ENGINE_SPRITE_BASE[spritenum] ?? 0;
  const and = ENGINE_SPRITE_AND[spritenum] ?? 7;
  const add = ENGINE_SPRITE_ADD[spritenum] ?? 0;
  let sprite = ((direction + add) & and) + base;
  if (full) sprite += WAGON_FULL_ADDER[spritenum] ?? 0;
  return sprite;
}

/**
 * Road-vehicle sprite — `RoadVehicle::GetImage`, roadveh_cmd.cpp:132-135.
 * `direction` is added raw (8-sprite spacing, no mask).
 */
export function roadVehSprite(engineId: number, direction: number, full = false): number {
  const spritenum = ROAD_IMAGE_INDEX[engineId] ?? 0;
  let sprite = (ROADVEH_IMAGES[spritenum] ?? 0) + direction;
  if (full) sprite += ROADVEH_FULL_ADDER[spritenum] ?? 0;
  return sprite;
}

/** Ship sprite — `Ship::GetImage`, ship_cmd.cpp:133-147. */
export function shipSprite(engineId: number, direction: number): number {
  const spritenum = SHIP_IMAGE_INDEX[engineId] ?? 0;
  return (SHIP_SPRITES[spritenum] ?? 0) + direction;
}

/** Aircraft sprite — `Aircraft::GetImage`, aircraft_cmd.cpp:172-185. */
export function aircraftSprite(engineId: number, direction: number): number {
  const spritenum = AIRCRAFT_IMAGE_INDEX[engineId] ?? 0;
  return (AIRCRAFT_SPRITES[spritenum] ?? 0) + direction;
}

/** Helicopter rotor — `GetRotorImage`, aircraft_cmd.cpp:187-198. */
export function rotorSprite(state: number): number {
  return SPR_ROTOR_STOPPED + (state & 3);
}

/**
 * Every sprite id any default vehicle can ever use — all 8 directions of every
 * `image_index`, plus the full/loaded variants and the 4 rotor frames.
 *
 * The retro atlas is packed once at build time, but vehicles move every frame, so
 * the dynamic pass can only reference rects already in the atlas. Enumerating the
 * closed set up front (a few hundred sprites) is cheaper and simpler than
 * repacking whenever a vehicle turns.
 */
export function vehicleSpriteIds(): number[] {
  const ids = new Set<number>();
  for (let e = 0; e < RAIL_IMAGE_INDEX.length; e++) {
    for (let d = 0; d < 8; d++) {
      ids.add(trainSprite(e, d, false));
      ids.add(trainSprite(e, d, true));
    }
  }
  for (let e = 0; e < ROAD_IMAGE_INDEX.length; e++) {
    for (let d = 0; d < 8; d++) {
      ids.add(roadVehSprite(e, d, false));
      ids.add(roadVehSprite(e, d, true));
    }
  }
  for (let e = 0; e < SHIP_IMAGE_INDEX.length; e++) {
    for (let d = 0; d < 8; d++) ids.add(shipSprite(e, d));
  }
  for (let e = 0; e < AIRCRAFT_IMAGE_INDEX.length; e++) {
    for (let d = 0; d < 8; d++) ids.add(aircraftSprite(e, d));
  }
  for (let s = 0; s < 4; s++) ids.add(rotorSprite(s));
  return [...ids];
}

/**
 * `Direction` (0-7) for a step of `(dx, dy)` in tile coordinates — the inverse of
 * `_tileoffs_by_dir` (map.cpp:149-158): `N={-1,-1}, NE={-1,0}, E={-1,1},
 * SE={0,1}, S={1,1}, SW={1,0}, W={1,-1}, NW={0,-1}`. A zero step (a stationary
 * vehicle) keeps the caller's previous direction, so this returns `null` for it.
 */
export function directionOf(dx: number, dy: number): number | null {
  const sx = Math.sign(dx);
  const sy = Math.sign(dy);
  if (sx === 0 && sy === 0) return null;
  if (sx === -1 && sy === -1) return 0; // N
  if (sx === -1 && sy === 0) return 1; // NE
  if (sx === -1 && sy === 1) return 2; // E
  if (sx === 0 && sy === 1) return 3; // SE
  if (sx === 1 && sy === 1) return 4; // S
  if (sx === 1 && sy === 0) return 5; // SW
  if (sx === 1 && sy === -1) return 6; // W
  return 7; // NW: sx === 0 && sy === -1
}
