/**
 * V3 (spec 44): effect-vehicle engine — the 12 upstream effect types as pure
 * per-tick state machines, faithfully ported from effectvehicle.cpp.
 *
 * Upstream: src/effectvehicle_func.h:16-30 (EffectVehicleType),
 * src/effectvehicle.cpp:29-541 (init/tick procs, `_effect_procs` :543-556,
 * movement tables), sprite ids table/sprites.h:1208-1289.
 *
 * Purely presentational — driven by the render loop with its own non-sim RNG;
 * zero sim state, determinism-independent. Positions are in *upstream pixel
 * space* relative to the spawn anchor (TILE_SIZE=16 px per tile, z in pixel
 * height units); the renderer maps them to world units.
 */

import { BULLDOZER_MOVEMENT, INC_BY_DIR, BUBBLE_MOVEMENT } from './data/effect_tables';

/** EffectVehicleType — effectvehicle_func.h:16-30. */
export enum EffectType {
  ChimneySmoke = 0,
  SteamSmoke = 1,
  DieselSmoke = 2,
  ElectricSpark = 3,
  CrashSmoke = 4,
  ExplosionLarge = 5,
  BreakdownSmoke = 6,
  ExplosionSmall = 7,
  Bulldozer = 8,
  Bubble = 9,
  BreakdownSmokeAircraft = 10,
  CopperMineSmoke = 11,
}

// Sprite bases — table/sprites.h:1208-1289 (upstream SpriteID space).
export const SPR_BULLDOZER_NE = 1416;
export const SPR_SMOKE_0 = 2040;
export const SPR_SMOKE_4 = 2044;
export const SPR_DIESEL_SMOKE_0 = 3073;
export const SPR_DIESEL_SMOKE_5 = 3078;
export const SPR_STEAM_SMOKE_0 = 3079;
export const SPR_STEAM_SMOKE_4 = 3083;
export const SPR_ELECTRIC_SPARK_0 = 3084;
export const SPR_ELECTRIC_SPARK_5 = 3089;
export const SPR_CHIMNEY_SMOKE_0 = 3701;
export const SPR_CHIMNEY_SMOKE_7 = 3708;
export const SPR_EXPLOSION_LARGE_0 = 3709;
export const SPR_EXPLOSION_LARGE_F = 3724;
export const SPR_EXPLOSION_SMALL_0 = 3725;
export const SPR_EXPLOSION_SMALL_B = 3736;
export const SPR_BREAKDOWN_SMOKE_0 = 3737;
export const SPR_BREAKDOWN_SMOKE_3 = 3740;
export const SPR_BUBBLE_0 = 4748;
export const SPR_BUBBLE_GENERATE_0 = 4751;
export const SPR_BUBBLE_GENERATE_3 = 4754;

/** One live effect. Position in upstream pixels relative to spawn anchor. */
export interface Effect {
  type: EffectType;
  sprite: number;
  x: number;
  y: number;
  z: number;
  progress: number;
  animState: number;
  animSubstate: number;
  /** Bubble path selector (upstream reuses `spritenum`). */
  spritenum: number;
}

/** Uint32 RNG the caller supplies (render layer: any non-sim source). */
export type EffectRng = () => number;

/**
 * CreateEffectVehicle init procs — effectvehicle.cpp:39-44 etc. `animState`
 * for BreakdownSmoke is upstream's `animation_state = 40` set by the caller
 * (vehicle.cpp breakdown handling).
 */
export function initEffect(type: EffectType, rng: EffectRng): Effect {
  const e: Effect = { type, sprite: 0, x: 0, y: 0, z: 0, progress: 0, animState: 0, animSubstate: 0, spritenum: 0 };
  switch (type) {
    case EffectType.ChimneySmoke: {
      const r = rng();
      e.sprite = SPR_CHIMNEY_SMOKE_0 + (r & 0x7);
      e.progress = (r >> 16) & 0x7;
      break;
    }
    case EffectType.SteamSmoke:
      e.sprite = SPR_STEAM_SMOKE_0;
      e.progress = 12;
      break;
    case EffectType.DieselSmoke:
      e.sprite = SPR_DIESEL_SMOKE_0;
      break;
    case EffectType.ElectricSpark:
      e.sprite = SPR_ELECTRIC_SPARK_0;
      e.progress = 1;
      break;
    case EffectType.CrashSmoke:
    case EffectType.BreakdownSmokeAircraft:
    case EffectType.CopperMineSmoke:
      e.sprite = SPR_SMOKE_0;
      e.progress = 12;
      break;
    case EffectType.ExplosionLarge:
      e.sprite = SPR_EXPLOSION_LARGE_0;
      break;
    case EffectType.BreakdownSmoke:
      e.sprite = SPR_BREAKDOWN_SMOKE_0;
      e.animState = 40; // vehicle.cpp sets animation_state = 40 on spawn
      break;
    case EffectType.ExplosionSmall:
      e.sprite = SPR_EXPLOSION_SMALL_0;
      break;
    case EffectType.Bulldozer:
      e.sprite = SPR_BULLDOZER_NE;
      break;
    case EffectType.Bubble:
      e.sprite = SPR_BUBBLE_GENERATE_0;
      break;
  }
  return e;
}

function incrementSprite(e: Effect, last: number): boolean {
  if (e.sprite !== last) {
    e.sprite++;
    return true;
  }
  return false;
}

/**
 * One effect tick — effectvehicle.cpp tick procs, dispatched per type
 * (`_effect_procs` :543-556). Returns false when the effect dies.
 */
export function tickEffect(e: Effect, rng: EffectRng): boolean {
  switch (e.type) {
    case EffectType.ChimneySmoke: // :46-65
      if (e.progress > 0) {
        e.progress--;
      } else {
        if (!incrementSprite(e, SPR_CHIMNEY_SMOKE_7)) e.sprite = SPR_CHIMNEY_SMOKE_0;
        e.progress = 7;
      }
      return true;

    case EffectType.SteamSmoke: // :73-94
      e.progress++;
      if ((e.progress & 7) === 0) e.z++;
      if ((e.progress & 0xf) === 4) {
        if (!incrementSprite(e, SPR_STEAM_SMOKE_4)) return false;
      }
      return true;

    case EffectType.DieselSmoke: // :102-118
      e.progress++;
      if ((e.progress & 3) === 0) {
        e.z++;
      } else if ((e.progress & 7) === 1) {
        if (!incrementSprite(e, SPR_DIESEL_SMOKE_5)) return false;
      }
      return true;

    case EffectType.ElectricSpark: // :126-141
      if (e.progress < 2) {
        e.progress++;
      } else {
        e.progress = 0;
        if (!incrementSprite(e, SPR_ELECTRIC_SPARK_5)) return false;
      }
      return true;

    case EffectType.CrashSmoke: // SmokeTick :149-170
    case EffectType.BreakdownSmokeAircraft:
    case EffectType.CopperMineSmoke:
      e.progress++;
      if ((e.progress & 3) === 0) e.z++;
      if ((e.progress & 0xf) === 4) {
        if (!incrementSprite(e, SPR_SMOKE_4)) return false;
      }
      return true;

    case EffectType.ExplosionLarge: // :178-189
      e.progress++;
      if ((e.progress & 3) === 0) {
        if (!incrementSprite(e, SPR_EXPLOSION_LARGE_F)) return false;
      }
      return true;

    case EffectType.BreakdownSmoke: // :197-215
      e.progress++;
      if ((e.progress & 7) === 0) {
        if (!incrementSprite(e, SPR_BREAKDOWN_SMOKE_3)) e.sprite = SPR_BREAKDOWN_SMOKE_0;
      }
      e.animState--;
      if (e.animState === 0) return false;
      return true;

    case EffectType.ExplosionSmall: // :223-234
      e.progress++;
      if ((e.progress & 3) === 0) {
        if (!incrementSprite(e, SPR_EXPLOSION_SMALL_B)) return false;
      }
      return true;

    case EffectType.Bulldozer: { // :262-310
      e.progress++;
      if ((e.progress & 7) === 0) {
        const b = BULLDOZER_MOVEMENT[e.animState]!;
        e.sprite = SPR_BULLDOZER_NE + b[1];
        e.x += INC_BY_DIR[b[0]]![0];
        e.y += INC_BY_DIR[b[0]]![1];
        e.animSubstate++;
        if (e.animSubstate >= b[2]) {
          e.animSubstate = 0;
          e.animState++;
          if (e.animState === BULLDOZER_MOVEMENT.length) return false;
        }
      }
      return true;
    }

    case EffectType.Bubble: { // :469-528
      e.progress++;
      if ((e.progress & 3) !== 0) return true;

      let animState: number;
      if (e.spritenum === 0) {
        e.sprite++;
        if (e.sprite < SPR_BUBBLE_GENERATE_3) return true;
        if (e.animSubstate !== 0) {
          e.spritenum = (rng() & 0x3) + 1;
        } else {
          e.spritenum = 6;
        }
        animState = 0;
      } else {
        animState = e.animState + 1;
      }

      let b = BUBBLE_MOVEMENT[e.spritenum - 1]![animState]!;
      if (b[1] === 4 && b[0] === 0) return false; // ME(0): die
      if (b[1] === 4 && b[0] === 1) {
        // ME(1): float ends — burst at altitude or with Chance16(1,96).
        if (e.z > 180 || (rng() & 0xffff) < Math.trunc((1 << 16) / 96)) {
          e.spritenum = 5; // burst path
        }
        animState = 0;
      }
      if (b[1] === 4 && b[0] === 2) {
        animState++; // ME(2): absorbed by the bubble catcher
      }

      e.animState = animState;
      b = BUBBLE_MOVEMENT[e.spritenum - 1]![animState]!;
      e.x += b[0];
      e.y += b[1];
      e.z += b[2];
      e.sprite = SPR_BUBBLE_0 + b[3];
      return true;
    }
  }
}

/** Closed sprite set for atlas packing (every id any effect can show). */
export function effectSpriteIds(): number[] {
  const ids: number[] = [];
  const span = (a: number, b: number): void => {
    for (let s = a; s <= b; s++) ids.push(s);
  };
  span(SPR_BULLDOZER_NE, SPR_BULLDOZER_NE + 3);
  span(SPR_SMOKE_0, SPR_SMOKE_4);
  span(SPR_DIESEL_SMOKE_0, SPR_DIESEL_SMOKE_5);
  span(SPR_STEAM_SMOKE_0, SPR_STEAM_SMOKE_4);
  span(SPR_ELECTRIC_SPARK_0, SPR_ELECTRIC_SPARK_5);
  span(SPR_CHIMNEY_SMOKE_0, SPR_CHIMNEY_SMOKE_7);
  span(SPR_EXPLOSION_LARGE_0, SPR_EXPLOSION_LARGE_F);
  span(SPR_EXPLOSION_SMALL_0, SPR_EXPLOSION_SMALL_B);
  span(SPR_BREAKDOWN_SMOKE_0, SPR_BREAKDOWN_SMOKE_3);
  span(SPR_BUBBLE_0, SPR_BUBBLE_GENERATE_3);
  return ids;
}
