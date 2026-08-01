/**
 * D12 (spec 76) — station variables and Action 2/3 resolution.
 *
 * Expected values are `GetPlatformInfo` (newgrf_station.cpp:120-155),
 * `StationScopeResolver::GetVariable` (:271-400),
 * `StationResolverObject::ResolveReal` (:505-545) and the resolver's cargo pick
 * (:573-605).
 */

import { describe, expect, it } from 'vitest';
import {
  platformInfo, stationVariable, pickStationCargo, resolveStationReal,
  PURCHASE_PLATFORM_INFO, SG_DEFAULT, SG_DEFAULT_NA, SG_PURCHASE,
  AXIS_X, AXIS_Y,
  type StationVarState, type StationCargoState,
} from '../../src/sim/newgrf_station_vars';

/** A 2-platform, 4-tile station, this tile at (platform, tile). */
const st = (over: Partial<NonNullable<StationVarState['station']>> = {}): StationVarState => ({
  station: {
    platforms: 2, length: 4, platform: 0, tile: 0, gfx: 0, ...over,
  },
});

const cargo = (waiting: Record<string, number>, w = 2, h = 4): StationCargoState =>
  ({ waiting: new Map(Object.entries(waiting)), width: w, height: h });

describe('D12 GetPlatformInfo (newgrf_station.cpp:120-155)', () => {
  it('packs length and platform count into bits 16-23', () => {
    const v = platformInfo(AXIS_Y, 0, 2, 4, 0, 0, false);
    expect((v >>> 16) & 0xf).toBe(4); // length
    expect((v >>> 20) & 0xf).toBe(2); // platforms
  });

  it('swaps the axes for an X-axis station', () => {
    // The swap comes first, so the result is along the station's own axis.
    const y = platformInfo(AXIS_Y, 0, 2, 4, 0, 0, false);
    const x = platformInfo(AXIS_X, 0, 4, 2, 0, 0, false);
    expect((x >>> 16) & 0xf).toBe((y >>> 16) & 0xf);
    expect((x >>> 20) & 0xf).toBe((y >>> 20) & 0xf);
  });

  it('reports the distance from *both* ends', () => {
    // This is how a GRF draws different art on the first and last tile without
    // knowing the length: it tests one nibble for zero.
    const first = platformInfo(AXIS_Y, 0, 1, 4, 0, 0, false);
    const last = platformInfo(AXIS_Y, 0, 1, 4, 0, 3, false);
    expect(first & 0xf).toBe(0);
    expect((first >>> 4) & 0xf).toBe(3);
    expect(last & 0xf).toBe(3);
    expect((last >>> 4) & 0xf).toBe(0);
  });

  it('saturates every field at 15', () => {
    // From the near corner of a 40x40 station: the near distances are 0, the
    // far ones are 39, and the dimensions are 40 — so every capped field is 15.
    const v = platformInfo(AXIS_Y, 0, 40, 40, 0, 0, false);
    for (const shift of [4, 12, 16, 20]) {
      expect((v >>> shift) & 0xf).toBe(15);
    }
    expect(v & 0xf).toBe(0);
    expect((v >>> 8) & 0xf).toBe(0);
  });

  it('reports the true far distance while it is under 15', () => {
    // bits 4-7 are `length - y - 1`, which only saturates past 16 tiles.
    expect((platformInfo(AXIS_Y, 0, 40, 40, 30, 30, false) >>> 4) & 0xf).toBe(9);
  });

  it('carries the gfx byte in bits 24-31', () => {
    expect((platformInfo(AXIS_Y, 0xab, 1, 1, 0, 0, false) >>> 24) & 0xff).toBe(0xab);
  });

  it('centres relative to the middle when asked', () => {
    // A 4-long platform's middle tiles straddle 0.
    const mid = platformInfo(AXIS_Y, 0, 1, 4, 0, 2, true);
    expect(mid & 0xf).toBe(0); // 2 - 4/2 = 0
    const near = platformInfo(AXIS_Y, 0, 1, 4, 0, 0, true);
    expect(near & 0xf).toBe(-2 & 0xf);
  });

  it('clamps a centred coordinate to [-8, 7]', () => {
    const v = platformInfo(AXIS_Y, 0, 1, 40, 0, 39, true);
    expect(v & 0xf).toBe(7);
  });
});

describe('D12 station variables (newgrf_station.cpp:271-400)', () => {
  it('reports the packed platform info for 0x40', () => {
    const v = stationVariable(st({ platform: 1, tile: 2 }), 0x40);
    expect(v.available).toBe(true);
    expect(v.value).toBe(platformInfo(AXIS_X, 0, 2, 4, 1, 2, false));
  });

  it('reports the *centred* form for 0x49', () => {
    const plain = stationVariable(st({ tile: 0 }), 0x40).value;
    const centred = stationVariable(st({ tile: 0 }), 0x49).value;
    expect(centred).not.toBe(plain);
  });

  it('restricts 0x41 and 0x46 to their own run', () => {
    // A station built from two GRF types reports its own run, not the whole
    // platform (`FindRailStationEnd`, :158-179).
    // gfx bit 0 is the axis; use Y so `length` lands in bits 16-19 unswapped.
    const s = st({
      gfx: 1,
      typeRun: { platforms: 1, length: 2, platform: 0, tile: 0 },
      axisRun: { platforms: 2, length: 3, platform: 0, tile: 0 },
    });
    expect((stationVariable(s, 0x41).value >>> 16) & 0xf).toBe(2);
    expect((stationVariable(s, 0x46).value >>> 16) & 0xf).toBe(3);
    expect((stationVariable(s, 0x40).value >>> 16) & 0xf).toBe(4);
  });

  it('applies the axis swap to 0x40 for an X-axis station', () => {
    // gfx 0 = AXIS_X, so the packed length is the platform count.
    expect((stationVariable(st({ gfx: 0 }), 0x40).value >>> 16) & 0xf).toBe(2);
    expect((stationVariable(st({ gfx: 1 }), 0x40).value >>> 16) & 0xf).toBe(4);
  });

  it('falls back to the whole station when a run is not supplied', () => {
    expect(stationVariable(st(), 0x41).value).toBe(stationVariable(st(), 0x40).value);
  });

  it('packs terrain low and railtype high for 0x42', () => {
    expect(stationVariable(st({ terrain: 2, railType: 3 }), 0x42).value).toBe(2 | (3 << 8));
  });

  it('reports PBS status 7 when reserved and 4 when not', () => {
    expect(stationVariable(st({ reserved: true }), 0x44).value).toBe(7);
    expect(stationVariable(st({ reserved: false }), 0x44).value).toBe(4);
  });

  it('clamps the build date to 16 bits', () => {
    expect(stationVariable(st({ buildDate: 999999 }), 0xfa).value).toBe(0xffff);
    expect(stationVariable(st({ buildDate: 1234 }), 0xfa).value).toBe(1234);
  });

  it('reports 50 for variable 0x82', () => {
    expect(stationVariable(st(), 0x82).value).toBe(50);
  });

  it('reports unavailable for a variable we do not bind', () => {
    expect(stationVariable(st(), 0x68).available).toBe(false);
  });
});

describe('D12 the purchase-list defaults (:277-281)', () => {
  const none: StationVarState = { station: null };

  it('reports 0x02110000 for every platform variable', () => {
    for (const v of [0x40, 0x41, 0x46, 0x47, 0x49]) {
      // Not "unavailable": a buy-menu preview reads real numbers here, and
      // reporting unavailable would make it take its error branch.
      expect(stationVariable(none, v)).toEqual({
        value: PURCHASE_PLATFORM_INFO, available: true,
      });
    }
  });

  it('decodes as one platform, one tile, gfx 2', () => {
    const v = PURCHASE_PLATFORM_INFO;
    expect((v >>> 16) & 0xf).toBe(1);
    expect((v >>> 20) & 0xf).toBe(1);
    expect((v >>> 24) & 0xff).toBe(2);
  });

  it('reports PBS status 2 rather than 4 or 7', () => {
    expect(stationVariable(none, 0x44).value).toBe(2);
  });

  it('reports unavailable for the rest', () => {
    expect(stationVariable(none, 0x4a).available).toBe(false);
  });
});

describe('D12 the cargo pick (:573-605)', () => {
  it('takes the first mapped cargo with anything waiting', () => {
    // Not the largest, and not the station's own order.
    expect(pickStationCargo(['coal', 'passengers'], cargo({ passengers: 99, coal: 1 })))
      .toBe('coal');
  });

  it('follows the GRF mapping order, not the station order', () => {
    expect(pickStationCargo(['passengers', 'coal'], cargo({ passengers: 1, coal: 99 })))
      .toBe('passengers');
  });

  it('falls back to default-NA when nothing is waiting', () => {
    expect(pickStationCargo(['coal'], cargo({ coal: 0 }))).toBe(SG_DEFAULT_NA);
  });

  it('reports the purchase list when there is no station', () => {
    expect(pickStationCargo(['coal'], null)).toBe(SG_PURCHASE);
  });
});

describe('D12 ResolveReal (:505-545)', () => {
  const loaded = [10, 11, 12];
  const loading = [20, 21, 22];

  it('ramps through `loaded` below the threshold', () => {
    expect(resolveStationReal(loaded, loading, 'coal', cargo({ coal: 0 }), { cargoThreshold: 100 }))
      .toBe(10);
    expect(resolveStationReal(loaded, loading, 'coal', cargo({ coal: 50 }), { cargoThreshold: 100 }))
      .toBe(11);
  });

  it('ramps through `loading` above it — both lists are cargo ramps here', () => {
    // Different from the vehicle case, where `loading` means "at a stop".
    const r = resolveStationReal(loaded, loading, 'coal', cargo({ coal: 200 }), { cargoThreshold: 100 });
    expect(loading).toContain(r);
  });

  it('sums every cargo for SG_DEFAULT', () => {
    const a = resolveStationReal(loaded, loading, SG_DEFAULT, cargo({ coal: 60, mail: 60 }), { cargoThreshold: 100 });
    const b = resolveStationReal(loaded, loading, 'coal', cargo({ coal: 60, mail: 60 }), { cargoThreshold: 100 });
    expect(a).not.toBe(b); // 120 crosses the threshold, 60 does not
  });

  it('counts nothing for the sentinels', () => {
    expect(resolveStationReal(loaded, loading, SG_PURCHASE, cargo({ coal: 999 }), { cargoThreshold: 100 }))
      .toBe(10);
    expect(resolveStationReal(loaded, loading, SG_DEFAULT_NA, cargo({ coal: 999 }), { cargoThreshold: 100 }))
      .toBe(10);
  });

  it('divides by the station size when the flag is set', () => {
    const big = cargo({ coal: 120 }, 2, 4); // /6 = 20
    expect(resolveStationReal(loaded, loading, 'coal', big,
      { cargoThreshold: 100, divByStationSize: true })).toBe(10);
    expect(resolveStationReal(loaded, loading, 'coal', big, { cargoThreshold: 100 }))
      .not.toBe(10);
  });

  it('clamps the amount to 0xFFF before dividing', () => {
    // The clamp is what guarantees `set` stays in range with no second clamp.
    const r = resolveStationReal(loaded, loading, 'coal', cargo({ coal: 99999 }), { cargoThreshold: 0 });
    expect(loading).toContain(r);
  });

  it('stays in range at the very top of the ramp', () => {
    for (const amount of [4095, 4096, 100000]) {
      const r = resolveStationReal(loaded, loading, 'coal', cargo({ coal: amount }), { cargoThreshold: 1 });
      expect(loading).toContain(r);
    }
  });

  it('returns loading[0] when there is no station', () => {
    expect(resolveStationReal(loaded, loading, SG_PURCHASE, null)).toBe(20);
  });

  it('returns null when the requested list is empty and there is no fallback', () => {
    expect(resolveStationReal([], [], 'coal', cargo({ coal: 5 }))).toBeNull();
  });

  it('falls back to loading[0] when `loaded` is empty', () => {
    expect(resolveStationReal([], loading, 'coal', cargo({ coal: 0 }), { cargoThreshold: 100 }))
      .toBe(20);
  });
});
