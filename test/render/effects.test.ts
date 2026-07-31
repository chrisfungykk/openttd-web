/**
 * V3 oracles (spec 44) — effect state machines vs effectvehicle.cpp:29-541 and
 * the extracted movement tables vs effectvehicle.cpp `_bulldozer_movement` /
 * `_bubble_movement` / `_inc_by_dir`.
 */
import { describe, expect, it } from 'vitest';
import {
  EffectType, initEffect, tickEffect, effectSpriteIds,
  SPR_CHIMNEY_SMOKE_0, SPR_CHIMNEY_SMOKE_7, SPR_STEAM_SMOKE_0, SPR_STEAM_SMOKE_4,
  SPR_DIESEL_SMOKE_0, SPR_ELECTRIC_SPARK_0, SPR_SMOKE_0,
  SPR_EXPLOSION_LARGE_0, SPR_EXPLOSION_LARGE_F, SPR_BREAKDOWN_SMOKE_0,
  SPR_EXPLOSION_SMALL_0, SPR_BULLDOZER_NE, SPR_BUBBLE_GENERATE_0,
} from '../../src/render/effects';
import { BULLDOZER_MOVEMENT, INC_BY_DIR, BUBBLE_MOVEMENT } from '../../src/render/data/effect_tables';

const rngConst = (v: number) => (): number => v;

describe('extracted tables', () => {
  it('bulldozer: 20 rows, first/last match effectvehicle.cpp:246-267', () => {
    expect(BULLDOZER_MOVEMENT).toHaveLength(20);
    expect(BULLDOZER_MOVEMENT[0]).toEqual([0, 0, 4]);
    expect(BULLDOZER_MOVEMENT[1]).toEqual([3, 3, 4]);
    expect(BULLDOZER_MOVEMENT[19]).toEqual([3, 1, 7]);
  });

  it('inc_by_dir matches :269-277', () => {
    expect(INC_BY_DIR).toEqual([[-1, 0], [0, 1], [1, 0], [0, -1]]);
  });

  it('bubble: 4 float paths (5 rows), burst (5), absorb (85)', () => {
    expect(BUBBLE_MOVEMENT).toHaveLength(6);
    expect(BUBBLE_MOVEMENT.slice(0, 5).map((p) => p.length)).toEqual([5, 5, 5, 5, 5]);
    expect(BUBBLE_MOVEMENT[5]).toHaveLength(85);
    // float_sw rows :328-334
    expect(BUBBLE_MOVEMENT[0]![0]).toEqual([0, 0, 1, 0]);
    expect(BUBBLE_MOVEMENT[0]![1]).toEqual([1, 0, 1, 1]);
    expect(BUBBLE_MOVEMENT[0]![4]).toEqual([1, 4, 0, 0]); // ME(1)
    // burst ends ME(0)
    expect(BUBBLE_MOVEMENT[4]![4]).toEqual([0, 4, 0, 0]);
  });
});

describe('chimney smoke (:39-65)', () => {
  it('init picks sprite from low 3 bits, progress from bits 16-18', () => {
    const e = initEffect(EffectType.ChimneySmoke, rngConst(0x0005_0003));
    expect(e.sprite).toBe(SPR_CHIMNEY_SMOKE_0 + 3);
    expect(e.progress).toBe(5);
  });

  it('cycles 0..7 with progress 7 between frames, never dies', () => {
    const e = initEffect(EffectType.ChimneySmoke, rngConst(0));
    // progress 0 → advance immediately
    expect(tickEffect(e, rngConst(0))).toBe(true);
    expect(e.sprite).toBe(SPR_CHIMNEY_SMOKE_0 + 1);
    expect(e.progress).toBe(7);
    // wrap: set to last, next advance goes back to 0
    e.sprite = SPR_CHIMNEY_SMOKE_7;
    e.progress = 0;
    tickEffect(e, rngConst(0));
    expect(e.sprite).toBe(SPR_CHIMNEY_SMOKE_0);
  });
});

describe('steam smoke (:67-94)', () => {
  it('rises every 8 progress, advances sprite at &0xF==4, dies after last', () => {
    const e = initEffect(EffectType.SteamSmoke, rngConst(0));
    expect(e.sprite).toBe(SPR_STEAM_SMOKE_0);
    expect(e.progress).toBe(12);
    let alive = true;
    let rises = 0;
    let frames = 0;
    const z0 = e.z;
    while (alive && frames < 200) {
      const zb = e.z;
      alive = tickEffect(e, rngConst(0));
      if (e.z > zb) rises++;
      frames++;
    }
    expect(alive).toBe(false);
    expect(e.sprite).toBe(SPR_STEAM_SMOKE_4);
    expect(e.z).toBeGreaterThan(z0);
    expect(rises).toBeGreaterThan(0);
    // Sprite advances at progress ≡ 4 (mod 16); from start 12 that lands on
    // frames 8/24/40/56 (reaching SMOKE_4), and the failing increment that
    // kills it fires on frame 72.
    expect(frames).toBe(72);
  });
});

describe('explosions (:178-234)', () => {
  it('large: advances every 4 ticks through 16 sprites then dies', () => {
    const e = initEffect(EffectType.ExplosionLarge, rngConst(0));
    let frames = 0;
    while (tickEffect(e, rngConst(0)) && frames < 200) frames++;
    expect(e.sprite).toBe(SPR_EXPLOSION_LARGE_F);
    expect(frames).toBe((SPR_EXPLOSION_LARGE_F - SPR_EXPLOSION_LARGE_0) * 4 + 3);
  });

  it('small: 12-sprite span', () => {
    const e = initEffect(EffectType.ExplosionSmall, rngConst(0));
    let frames = 0;
    while (tickEffect(e, rngConst(0)) && frames < 200) frames++;
    expect(frames).toBe(11 * 4 + 3);
  });
});

describe('breakdown smoke (:197-215)', () => {
  it('lives exactly animation_state=40 ticks, cycling 4 sprites every 8', () => {
    const e = initEffect(EffectType.BreakdownSmoke, rngConst(0));
    expect(e.animState).toBe(40);
    let frames = 0;
    while (tickEffect(e, rngConst(0)) && frames < 100) frames++;
    expect(frames).toBe(39); // 40th tick returns false
    expect(e.sprite).toBeGreaterThanOrEqual(SPR_BREAKDOWN_SMOKE_0);
  });
});

describe('bulldozer (:262-310)', () => {
  it('walks the 20-step movement table and dies at the end', () => {
    const e = initEffect(EffectType.Bulldozer, rngConst(0));
    expect(e.sprite).toBe(SPR_BULLDOZER_NE);
    let frames = 0;
    let alive = true;
    while (alive && frames < 2000) {
      alive = tickEffect(e, rngConst(0));
      frames++;
    }
    expect(alive).toBe(false);
    // Total steps = sum durations (4+4+7+7+3+7+7+3+7+7+6+6+7+7+3+7+7+3+7+7) × 8 ticks
    const total = BULLDOZER_MOVEMENT.reduce((a, r) => a + r[2], 0);
    expect(frames).toBe(total * 8);
    // Net displacement returns towards start (loop pattern) — x moved by table
    const dx = BULLDOZER_MOVEMENT.reduce((a, r) => a + INC_BY_DIR[r[0]]![0] * r[2], 0);
    expect(e.x).toBe(dx);
  });
});

describe('bubble (:469-528)', () => {
  it('generator phase advances then enters a float path (rng-picked)', () => {
    const e = initEffect(EffectType.Bubble, rngConst(0));
    e.animSubstate = 1; // random-path mode
    expect(e.sprite).toBe(SPR_BUBBLE_GENERATE_0);
    // Each tick fires at &3==0; three sprite steps to reach GENERATE_3.
    for (let i = 0; i < 12; i++) tickEffect(e, rngConst(0));
    expect(e.spritenum).toBe(1); // (0 & 3) + 1
  });

  it('absorb path (spritenum 6) runs its long table', () => {
    const e = initEffect(EffectType.Bubble, rngConst(0));
    e.animSubstate = 0; // bubble catcher present → absorb path
    let alive = true;
    let frames = 0;
    while (alive && frames < 3000) {
      alive = tickEffect(e, rngConst(1)); // rng!=0 avoids early burst chance
      frames++;
    }
    expect(alive).toBe(false);
    expect(frames).toBeGreaterThan(300); // 85-row path at 1 step / 4 ticks
  });
});

describe('effectSpriteIds', () => {
  it('covers every sprite the machines can emit', () => {
    const ids = new Set(effectSpriteIds());
    for (const s of [SPR_BULLDOZER_NE, SPR_BULLDOZER_NE + 3, SPR_SMOKE_0, SPR_DIESEL_SMOKE_0,
      SPR_STEAM_SMOKE_0, SPR_ELECTRIC_SPARK_0, SPR_CHIMNEY_SMOKE_0, SPR_CHIMNEY_SMOKE_7,
      SPR_EXPLOSION_LARGE_F, SPR_EXPLOSION_SMALL_0, SPR_BREAKDOWN_SMOKE_0, SPR_BUBBLE_GENERATE_0]) {
      expect(ids.has(s)).toBe(true);
    }
  });
});
