/**
 * D9 (spec 73) — vehicle callbacks, sprite stacking and colour mapping.
 *
 * Expected values are `GetVehicleCallback` (newgrf_engine.cpp:1198-1206),
 * `GetCustomEngineSprite`'s stack loop (:1105-1122) and `GetEngineColourMap`
 * (vehicle.cpp:2074-2098).
 */

import { describe, expect, it } from 'vitest';
import {
  GrfFeature, scanVehicleSprites, resolveVehicleCallback, resolveVehicleSpriteStack,
  engineColourMap, vehicleVariable, VehicleCallback, CALLBACK_FAILED,
  ENGINE_FLAG_SPRITE_STACK, MAX_SPRITE_STACK,
  type VehicleSpriteState,
} from '../../src/sim/newgrf_vehicle_sprites';
import type { ScanRecord } from '../../src/sim/newgrf_act5';

const real = (): ScanRecord => ({ data: new Uint8Array([0]), isRealSprite: true });
const pseudo = (...b: number[]): ScanRecord => ({ data: new Uint8Array(b), isRealSprite: false });
const act1 = (feature: number, sets: number, ents: number): ScanRecord =>
  pseudo(0x01, feature, sets, ents);
const act2real = (groupId: number, sets: number[]): ScanRecord =>
  pseudo(0x02, 0x00, groupId, sets.length, 0, ...sets.flatMap((s) => [s & 0xff, s >> 8]));
const act3 = (ids: number[], def: number): ScanRecord =>
  pseudo(0x03, 0x00, ids.length, ...ids, 0, def & 0xff, def >> 8);

/**
 * A deterministic group over `variable`, one range → `group`, default `def`.
 * Type 0x81: scope self, byte-sized.
 */
const act2det = (
  groupId: number, variable: number,
  ranges: { group: number; low: number; high: number }[], def: number,
): ScanRecord => pseudo(
  0x02, 0x00, groupId, 0x81,
  variable, 0x00, 0xff,
  ranges.length,
  ...ranges.flatMap((r) => [r.group & 0xff, r.group >> 8, r.low, r.high]),
  def & 0xff, def >> 8,
);

/**
 * A deterministic group that *stores* `value` into register `reg` and then
 * returns `def`. Two adjusts: RST to load the constant, STO to store it.
 * Byte-sized groups cannot hold a 32-bit constant, so use type 0x89 (dword).
 */
const act2store = (groupId: number, reg: number, value: number, def: number): ScanRecord => {
  const u32 = (v: number): number[] => [v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff];
  return pseudo(
    0x02, 0x00, groupId, 0x89, // deterministic, self, dword
    // adjust 0 (op implicit ADD): variable 0x1A (constant -1) & value
    0x1a, 0x20 /* continue */, ...u32(value),
    // adjust 1: STO (op 14) variable 0x1A & reg
    14, 0x1a, 0x00, ...u32(reg),
    0, // no ranges
    def & 0xff, def >> 8,
  );
};

const veh = (over: Partial<VehicleSpriteState> = {}): VehicleSpriteState => ({
  feature: GrfFeature.Trains, engineId: 0, direction: 0,
  cargoCount: 0, cargoCap: 10, loading: false, ...over,
});

describe('D9 callback constants', () => {
  it('has CALLBACK_FAILED at 0xFFFF, outside any valid result', () => {
    expect(CALLBACK_FAILED).toBe(0xffff);
    // A 15-bit callback can never produce it.
    expect(CALLBACK_FAILED & 0x7fff).not.toBe(CALLBACK_FAILED);
  });

  it('has the callback ids upstream defines', () => {
    expect(VehicleCallback.Length).toBe(0x11);
    expect(VehicleCallback.LoadAmount).toBe(0x12);
    expect(VehicleCallback.RefitCapacity).toBe(0x15);
    expect(VehicleCallback.ColourMapping).toBe(0x2d);
    expect(VehicleCallback.Periodic32Day).toBe(0x32);
    expect(VehicleCallback.ModifyProperty).toBe(0x36);
  });

  it('has SpriteStack at bit 7 and 8 stack slots', () => {
    expect(ENGINE_FLAG_SPRITE_STACK).toBe(1 << 7);
    expect(MAX_SPRITE_STACK).toBe(8);
  });
});

describe('D9 variable 0x10 is callback_param1', () => {
  it('reports the parameter the resolve was given', () => {
    expect(vehicleVariable(veh({ callbackParam1: 0x0305 }), 0x10, 0))
      .toEqual({ value: 0x0305, available: true });
  });

  it('is zero, available, when no parameter was set', () => {
    expect(vehicleVariable(veh(), 0x10, 0)).toEqual({ value: 0, available: true });
  });
});

describe('D9 resolveVehicleCallback (newgrf_engine.cpp:1198-1206)', () => {
  it('fails when the chain ends in a sprite group — the GRF declined', () => {
    const d = scanVehicleSprites([
      act1(0x00, 1, 8), ...Array.from({ length: 8 }, real),
      act2real(1, [0]),
      act3([0], 1),
    ]);
    const r = resolveVehicleCallback(d, veh(), VehicleCallback.Length);
    expect(r.failed).toBe(true);
    expect(r.value).toBe(CALLBACK_FAILED);
  });

  it('fails when no Action 3 map claims the engine', () => {
    const d = scanVehicleSprites([act1(0x00, 1, 8), ...Array.from({ length: 8 }, real)]);
    expect(resolveVehicleCallback(d, veh(), VehicleCallback.Length).failed).toBe(true);
  });

  it('returns a callback result named directly by the map (bit 15)', () => {
    // Action 3's default group id with bit 15 set *is* the answer (act2.cpp:298).
    const d = scanVehicleSprites([act3([0], 0x8000 | 42)]);
    const r = resolveVehicleCallback(d, veh(), VehicleCallback.Length);
    expect(r.failed).toBe(false);
    expect(r.value).toBe(42);
  });

  it('returns a callback result a deterministic group selected', () => {
    // Build year 150 takes the range, whose group id carries bit 15.
    const d = scanVehicleSprites([
      act2det(3, 0x49, [{ group: 0x8000 | 7, low: 100, high: 200 }], 0x8000 | 9),
      act3([0], 3),
    ]);
    expect(resolveVehicleCallback(d, veh({ buildYear: 150 }), VehicleCallback.Length).value).toBe(7);
    expect(resolveVehicleCallback(d, veh({ buildYear: 50 }), VehicleCallback.Length).value).toBe(9);
  });

  it('does not loop forever on a self-referencing chain', () => {
    const d = scanVehicleSprites([
      act2det(3, 0x4d, [{ group: 3, low: 0, high: 255 }], 3),
      act3([0], 3),
    ]);
    expect(resolveVehicleCallback(d, veh(), VehicleCallback.Length).failed).toBe(true);
  });
});

describe('D9 sprite stacking (newgrf_engine.cpp:1105-1122)', () => {
  /** One set of 8 sprites, drawn through a plain real group. */
  const plain = (): ReturnType<typeof scanVehicleSprites> => scanVehicleSprites([
    act1(0x00, 1, 8), ...Array.from({ length: 8 }, real),
    act2real(1, [0]),
    act3([0], 1),
  ]);

  it('draws one layer when the engine does not stack', () => {
    const layers = resolveVehicleSpriteStack(plain(), veh({ direction: 3 }));
    expect(layers).toEqual([{ spriteIndex: 3, pal: 0 }]);
  });

  it('draws one layer for a stacking engine whose register 0x100 is clear', () => {
    // Bit 31 clear ends the stack after the first layer.
    const layers = resolveVehicleSpriteStack(
      plain(), veh({ engineFlags: ENGINE_FLAG_SPRITE_STACK }));
    expect(layers).toHaveLength(1);
  });

  it('forces register 0x100 to zero when the engine does not stack', () => {
    // Even a group that writes bit 31 must not extend a non-stacking engine.
    const d = scanVehicleSprites([
      act1(0x00, 1, 8), ...Array.from({ length: 8 }, real),
      act2real(2, [0]),
      act2store(1, 0x100, (1 << 31) >>> 0, 2),
      act3([0], 1),
    ]);
    expect(resolveVehicleSpriteStack(d, veh())).toHaveLength(1);
  });

  it('continues the stack while register 0x100 bit 31 is set', () => {
    const d = scanVehicleSprites([
      act1(0x00, 1, 8), ...Array.from({ length: 8 }, real),
      act2real(2, [0]),
      act2store(1, 0x100, (1 << 31) >>> 0, 2),
      act3([0], 1),
    ]);
    const layers = resolveVehicleSpriteStack(
      d, veh({ engineFlags: ENGINE_FLAG_SPRITE_STACK }));
    // Every layer sets bit 31, so the loop runs to the 8-slot cap.
    expect(layers).toHaveLength(MAX_SPRITE_STACK);
  });

  it('takes register 0x100 low word as the layer palette', () => {
    const d = scanVehicleSprites([
      act1(0x00, 1, 8), ...Array.from({ length: 8 }, real),
      act2real(2, [0]),
      act2store(1, 0x100, 0x0777, 2),
      act3([0], 1),
    ]);
    const layers = resolveVehicleSpriteStack(
      d, veh({ engineFlags: ENGINE_FLAG_SPRITE_STACK }));
    expect(layers[0]!.pal).toBe(0x0777);
  });

  it('reports palette 0 — default recolouring — when nothing wrote it', () => {
    expect(resolveVehicleSpriteStack(plain(), veh())[0]!.pal).toBe(0);
  });

  it('produces no layers when the GRF claims nothing', () => {
    const d = scanVehicleSprites([act1(0x00, 1, 8), ...Array.from({ length: 8 }, real)]);
    expect(resolveVehicleSpriteStack(d, veh())).toEqual([]);
  });
});

describe('D9 colour mapping (vehicle.cpp:2074-2098)', () => {
  const withResult = (value: number): ReturnType<typeof scanVehicleSprites> =>
    scanVehicleSprites([act3([0], 0x8000 | value)]);

  it('returns null when the callback fails', () => {
    const d = scanVehicleSprites([
      act1(0x00, 1, 8), ...Array.from({ length: 8 }, real),
      act2real(1, [0]), act3([0], 1),
    ]);
    expect(engineColourMap(d, veh())).toBeNull();
  });

  it('takes bits 0-13 as the recolour sprite', () => {
    expect(engineColourMap(withResult(781), veh())).toEqual({
      recolour: 781, applyLivery: false,
    });
  });

  it('takes bit 14 as "apply the company livery too"', () => {
    const r = engineColourMap(withResult(0x4000 | 200), veh())!;
    expect(r.applyLivery).toBe(true);
    expect(r.recolour).toBe(200);
  });

  it('masks the recolour to 14 bits', () => {
    // Bit 14 must not leak into the sprite id — that is the whole split.
    expect(engineColourMap(withResult(0x4000 | 0x3fff), veh())!.recolour).toBe(0x3fff);
  });

  it('reports a bare 0x4000 as livery-only, recolour 0', () => {
    // Upstream notes PAL_NONE == 0, which is why this falls through to livery.
    expect(engineColourMap(withResult(0x4000), veh())).toEqual({
      recolour: 0, applyLivery: true,
    });
  });
});
