/**
 * V3 (spec 44): live effects layer — owns the pool of active `Effect`s, spawns
 * them from sim state each frame, ticks them at the upstream effect-tick rate,
 * and hands their billboards to the retro tier (or nothing on the 3D tier —
 * its particle system already covers plumes; effect sprites are retro-native).
 *
 * Spawn sources (upstream behaviour):
 *  - steam/diesel/electric per moving train, cadence per Vehicle::ShowVisualEffect
 *    (vehicle.cpp:2840-2900, smoke_amount=1 medium);
 *  - breakdown smoke while a vehicle's breakdown is active (vehicle.cpp:1364);
 *  - chimney smoke per smoke-emitting industry (power station etc.,
 *    industry animation behaviour);
 *  - crash smoke while a train's crash counter runs (train_cmd.cpp crash anim).
 *
 * Positions: effects live in upstream pixel space (16 px per tile edge,
 * TILE_HEIGHT 8 px per height level) relative to their world-tile anchor; the
 * retro billboard mapping divides by PX_PER_TILE-like factors here directly.
 *
 * Render-layer only: wall-clock ticked, own LCG RNG — zero sim interaction.
 */

import type { GameState } from '../sim/state';
import { TrainState } from '../sim/train';
import { EngineClass } from '../sim/data/rail_engines';
import { HEIGHT_STEP } from './terrain';
import { initEffect, tickEffect, EffectType, type Effect } from './effects';

/** Upstream pixels per tile edge (TILE_SIZE, map_type.h). */
const PX_PER_TILE_EDGE = 16;
/** Upstream pixels per height level (TILE_HEIGHT). */
const PX_PER_HEIGHT = 8;
/** Effect ticks per second — upstream day ticks at 30 Hz drive effect procs. */
const TICK_HZ = 30;
const MAX_EFFECTS = 512;

/** Industries whose layout includes a chimney (original smoke emitters). */
const CHIMNEY_INDUSTRIES = new Set(['power_station', 'oil_refinery', 'factory', 'steel_mill']);

interface LiveEffect {
  e: Effect;
  /** World anchor (tile-units) the pixel offsets are relative to. */
  wx: number;
  wy: number;
  wz: number;
}

export class EffectsLayer {
  private effects: LiveEffect[] = [];
  private acc = 0;
  private chimneyAcc = 0;
  private rngState = 0x12345678;
  /** Industries that already own a live chimney effect (upstream spawns one
   *  persistent smoke per chimney tile, not a stream — ChimneySmokeTick loops
   *  forever until its tile stops being an industry). */
  private chimneys = new Set<number>();
  enabled = true;

  constructor(private state: GameState) {}

  /** Non-sim LCG (Numerical Recipes constants) — presentation randomness only. */
  private rng = (): number => {
    this.rngState = (Math.imul(this.rngState, 1664525) + 1013904223) >>> 0;
    return this.rngState;
  };

  private spawn(type: EffectType, wx: number, wy: number, wz: number): void {
    if (this.effects.length >= MAX_EFFECTS) return;
    this.effects.push({ e: initEffect(type, this.rng), wx, wy, wz });
  }

  /** Spawn an effect at a tile (public for breakdown/crash wiring + QA). */
  spawnAtTile(type: EffectType, tile: number): void {
    const map = this.state.map;
    this.spawn(
      type,
      map.tileX(tile) + 0.5,
      map.tileSlope(tile).minH * HEIGHT_STEP,
      map.tileY(tile) + 0.5,
    );
  }

  /** Per-frame: spawn from sim state + advance at TICK_HZ. dt seconds. */
  update(dt: number, push: (spriteId: number, x: number, y: number, z: number) => void): void {
    if (!this.enabled) return;
    const map = this.state.map;

    this.acc += dt * TICK_HZ;
    const steps = Math.min(Math.trunc(this.acc), 8);
    this.acc -= steps;

    for (let s = 0; s < steps; s++) {
      // --- vehicle smoke spawns (once per effect tick, cadence-gated) ---
      for (const train of this.state.trainManager.trains.values()) {
        if (train.state !== TrainState.Moving || train.path.length === 0) continue;
        const piece = train.path[Math.min(train.headPiece, train.path.length - 1)];
        if (!piece) continue;
        const wx = map.tileX(piece.tile) + 0.5;
        const wz = map.tileY(piece.tile) + 0.5;
        const wy = map.tileSlope(piece.tile).minH * HEIGHT_STEP + 0.15;
        const cur = train.speed.curSpeed;
        const max = Math.max(1, train.parts[0]?.spec.maxSpeed ?? 1);
        const tick = (this.rng() >>> 8) & 0xffff; // stand-in for tick_counter bits

        // Breakdown smoke: while stopped broken-down (vehicle.cpp:1364 spawns
        // one 40-tick smoke; we respawn when none alive for this train).
        if (train.breakdown && train.breakdown.breakdownCtr === 1 && (tick & 0x1f) === 0) {
          this.spawn(EffectType.BreakdownSmoke, wx, wy + 0.2, wz);
          continue;
        }
        if (cur === 0) continue;

        switch (train.engClass) {
          case EngineClass.Steam:
            // GB(tick,0, (4>>smoke)+(cur*3/max))==0, smoke_amount=1 → 2+…
            if ((tick & ((1 << (2 + Math.trunc((cur * 3) / max))) - 1)) === 0) {
              this.spawn(EffectType.SteamSmoke, wx, wy + 0.25, wz);
            }
            break;
          case EngineClass.Diesel:
            // cur < max>>1 && Chance16(64 - cur*32/max, 256) (smoke_amount=1)
            if (cur < (max >> 1) && (this.rng() & 0xffff) < Math.trunc(((64 - Math.trunc((cur * 32) / max)) << 16) / 256)) {
              this.spawn(EffectType.DieselSmoke, wx, wy + 0.2, wz);
            }
            break;
          case EngineClass.Electric:
            // GB(tick,0,2)==0 && Chance16(6 - cur*4/max, 180) (smoke_amount=1)
            if ((tick & 3) === 0 && (this.rng() & 0xffff) < Math.trunc(((6 - Math.trunc((cur * 4) / max)) << 16) / 180)) {
              this.spawn(EffectType.ElectricSpark, wx, wy + 0.2, wz);
            }
            break;
          default:
            break;
        }
      }

      // Crash smoke over crashed trains (train_cmd.cpp HandleCrashedTrain).
      for (const train of this.state.trainManager.trains.values()) {
        if (train.crashCtr > 0 && (this.rng() & 0x1f) === 0) {
          const piece = train.path[Math.min(train.headPiece, Math.max(0, train.path.length - 1))];
          if (piece) {
            this.spawn(
              EffectType.CrashSmoke,
              map.tileX(piece.tile) + 0.5,
              map.tileSlope(piece.tile).minH * HEIGHT_STEP + 0.2,
              map.tileY(piece.tile) + 0.5,
            );
          }
        }
      }

      // --- effect ticks ---
      for (let i = this.effects.length - 1; i >= 0; i--) {
        if (!tickEffect(this.effects[i]!.e, this.rng)) {
          this.effects[i] = this.effects[this.effects.length - 1]!;
          this.effects.pop();
        }
      }
    }

    // Chimney smoke: ONE persistent looping effect per chimney industry
    // (upstream ChimneySmokeInit/Tick — the animation cycles forever).
    this.chimneyAcc += dt;
    if (this.chimneyAcc >= 1) {
      this.chimneyAcc = 0;
      for (const ind of this.state.industryManager.industries.values()) {
        if (!CHIMNEY_INDUSTRIES.has(ind.spec.id) || this.chimneys.has(ind.id)) continue;
        this.chimneys.add(ind.id);
        const [w, h] = ind.spec.size;
        this.spawn(
          EffectType.ChimneySmoke,
          map.tileX(ind.tile) + w / 2,
          map.tileSlope(ind.tile).minH * HEIGHT_STEP + 0.9,
          map.tileY(ind.tile) + h / 2,
        );
      }
    }

    // --- emit billboards ---
    for (const le of this.effects) {
      push(
        le.e.sprite,
        le.wx + le.e.x / PX_PER_TILE_EDGE,
        le.wy + (le.e.z / PX_PER_HEIGHT) * HEIGHT_STEP,
        le.wz + le.e.y / PX_PER_TILE_EDGE,
      );
    }
  }

  get count(): number { return this.effects.length; }
}
