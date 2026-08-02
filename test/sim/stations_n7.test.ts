/**
 * N7 (spec 86) — stations advanced: draining D11/D12's four deferrals
 * (spec 76 §6).
 *
 * Expected values are `GetCustomStationRelocation` (newgrf_station.cpp:622-635),
 * `StationScopeResolver::GetVariable` (:339-397), `GetRailContinuationInfo`
 * (:197-235), and the station animation/random-trigger accessors (:239-248,
 * :906-953).
 */

import { describe, expect, it } from 'vitest';
import {
  stationVariable, decodeStationOffset, railContinuationInfo,
  resolveStationRelocation, stationRelocationVariable,
  stationRandomBits, stationRandomTriggers,
  STATION_ANIMATION_TRIGGER_AREA, STATION_RANDOM_TRIGGER_AREA,
  AXIS_X, AXIS_Y, SPR_RAIL_PLATFORM_Y_FRONT,
  type StationVarState, type NearbyStationTile, type RailNeighbourTile,
} from '../../src/sim/newgrf_station_vars';
import { buildRegistry, type GroupRegistry } from '../../src/sim/newgrf_resolve';
import type { DeterministicSpriteGroup, RealSpriteGroup, SpriteGroup } from '../../src/sim/newgrf_groups';
import { Var2Op, Var2Type } from '../../src/sim/newgrf_var2';
import { prepareLayout, processRegisters, TLF, type SpriteLayout, type LayoutRegisters } from '../../src/sim/newgrf_layout';

const st = (over: Partial<NonNullable<StationVarState['station']>> = {}): StationVarState => ({
  station: {
    platforms: 1, length: 1, platform: 0, tile: 0, gfx: 0, ...over,
  },
});

/* -------------------------------------------------------------- deferral 1 */
/* Temp-storage registers for advanced layouts (spec 76 §6, spec 86 §6). */

describe('N7 register-carrying Action 1/2/3 chain (newgrf_station.cpp:622-635)', () => {
  const emptyRegs = (): LayoutRegisters => ({
    flags: 0, dodraw: 0, sprite: 0, palette: 0,
    maxSpriteOffset: 0, maxPaletteOffset: 0,
    parent: [0, 0, 0], child: [0, 0], spriteVar10: 0, paletteVar10: 0,
  });

  function buildChain(): GroupRegistry {
    // Deterministic group: last = var 0x82 (always 50), then STO it to
    // register 50 (the STO operand, not the accumulator, picks the index —
    // newgrf_var2.ts's `evalAdjust` Sto case). Falls through to the real leaf.
    const det: DeterministicSpriteGroup = {
      kind: 'deterministic', feature: 0x04, groupId: 1, scope: 'self',
      var2: {
        sizeBytes: 4,
        adjusts: [
          {
            operation: Var2Op.Add, type: Var2Type.None, variable: 0x82, parameter: 0,
            shiftNum: 0, andMask: 0xff, addVal: 0, divmodVal: 0,
          },
          {
            operation: Var2Op.Sto, type: Var2Type.None, variable: 0x82, parameter: 0,
            shiftNum: 0, andMask: 0xff, addVal: 0, divmodVal: 0,
          },
        ],
        ranges: [],
        defaultGroup: { calculated: false, groupId: 2 },
      },
    };
    const real: RealSpriteGroup = {
      kind: 'real', feature: 0x04, groupId: 2,
      loaded: [10, 11, 12], loading: [20, 21, 22],
    };
    return buildRegistry([det, real] as SpriteGroup[], []);
  }

  it('walks the chain and stores a real value into the register the STO op named', () => {
    const reg = buildChain();
    const cargo = { waiting: new Map([['coal', 60]]), width: 2, height: 4 };
    const result = resolveStationRelocation(1, reg, st(), 0, 'coal', cargo, { cargoThreshold: 100 });

    // amount 60 <= threshold 100 -> ramps through `loaded`: set = trunc(60*3/101) = 1.
    expect(result.offset).toBe(11 - SPR_RAIL_PLATFORM_Y_FRONT);
    expect(result.registers[50]).toBe(50);
  });

  it('still returns registers when nothing resolves to a real group (offset 0)', () => {
    // "ProcessRegisters must be called no matter the type of the sprite
    // resolve result" (newgrf_station.cpp:629-631) — an unknown root group id
    // resolves to no RealSpriteGroup, but the caller still gets an offset.
    const reg = buildChain();
    const result = resolveStationRelocation(999, reg, st(), 0, 'coal', null);
    expect(result.offset).toBe(0);
    expect(result.registers).toHaveLength(0x110);
  });

  it('exposes var10 as variable 0x10 and CBID_NO_CALLBACK as 0x0C', () => {
    expect(stationRelocationVariable(st(), 3, 0x10, 0).value).toBe(3);
    expect(stationRelocationVariable(st(), 3, 0x0c, 0).value).toBe(0);
    expect(stationRelocationVariable(st(), 3, 0x18, 0).value).toBe(0);
  });

  it('delegates every other variable to the ordinary station binding', () => {
    expect(stationRelocationVariable(st(), 0, 0x82, 0)).toEqual(stationVariable(st(), 0x82));
  });

  it('feeds real register values through processRegisters into a drawn sprite (full round trip)', () => {
    // Ground sprite 100, whose register-flagged sprite offset comes from
    // register 50 — exactly the register our chain above populated.
    const layout: SpriteLayout = {
      ground: { sprite: 100, pal: 0 },
      seq: [],
      registers: [{ ...emptyRegs(), flags: TLF.Sprite, sprite: 50 }],
      consistentMaxOffset: 0,
      invalid: false,
    };
    const prepared = prepareLayout(layout);
    const reg = buildChain();
    const cargo = { waiting: new Map([['coal', 60]]), width: 2, height: 4 };
    const result = resolveStationRelocation(1, reg, st(), 0, 'coal', cargo, { cargoThreshold: 100 });

    processRegisters(prepared, result.registers, 0, result.offset);
    expect(prepared.seq[0]!.image.sprite).toBe(100 + 50);
  });
});

/* -------------------------------------------------------------- deferral 2 */
/* Nearby-tile variables 0x66-0x6B (spec 76 §6, spec 86 §4). */

describe('N7 nearby-tile offset decode (newgrf_commons.cpp:411-425)', () => {
  it('sign-extends each nibble', () => {
    expect(decodeStationOffset(0x00, AXIS_X)).toEqual([0, 0]);
    expect(decodeStationOffset(0x01, AXIS_X)).toEqual([1, 0]);
    expect(decodeStationOffset(0x0f, AXIS_X)).toEqual([-1, 0]);
    expect(decodeStationOffset(0xf0, AXIS_X)).toEqual([0, -1]);
  });

  it('swaps x/y for a Y-axis station and not for an X-axis one', () => {
    expect(decodeStationOffset(0x12, AXIS_X)).toEqual([2, 1]);
    expect(decodeStationOffset(0x12, AXIS_Y)).toEqual([1, 2]);
  });
});

describe('N7 nearby-tile variables (newgrf_station.cpp:339-397)', () => {
  const nt = (over: Partial<NearbyStationTile> = {}): NearbyStationTile => ({
    sameStation: false, animationFrame: 0, landInfo: 0, hasStationRail: false,
    gfx: 0, axis: AXIS_X, spec: null, ...over,
  });

  it('reports unavailable for 0x66/0x67/0x68/0x6A/0x6B without a nearby provider', () => {
    for (const v of [0x66, 0x67, 0x68, 0x6a, 0x6b]) {
      expect(stationVariable(st(), v).available).toBe(false);
    }
  });

  it('0x66: reports the neighbour animation frame only when it is the same station', () => {
    const same = st({ nearby: () => nt({ sameStation: true, animationFrame: 7 }) });
    expect(stationVariable(same, 0x66, 0x01).value).toBe(7);

    const other = st({ nearby: () => nt({ sameStation: false, animationFrame: 7 }) });
    expect(stationVariable(other, 0x66, 0x01).value).toBe(0xffffffff);
  });

  it('0x66: passes the decoded offset through to the provider', () => {
    let seen: [number, number] | null = null;
    const s = st({
      gfx: 1, // Y axis
      nearby: (dx, dy) => { seen = [dx, dy]; return nt(); },
    });
    // parameter 0x21: low nibble x=1, high nibble y=2, swapped to (2,1) on Y axis.
    stationVariable(s, 0x66, 0x21);
    expect(seen).toEqual([2, 1]);
  });

  it('0x67: reports the packed land info unchanged on an X-axis station', () => {
    const s = st({ gfx: 0, nearby: () => nt({ landInfo: 0x1234 }) });
    expect(stationVariable(s, 0x67, 0x01).value).toBe(0x1234);
  });

  it('0x67: XORs in SLOPE_EW on a Y-axis station when corners W and E disagree', () => {
    // CORNER_W = bit 0, CORNER_E = bit 2 (slope_type.h). Set W, clear E: they
    // disagree, so the swap applies.
    const s = st({ gfx: 1, nearby: () => nt({ landInfo: 0b0001 }) });
    const v = stationVariable(s, 0x67, 0x01).value;
    expect(v).toBe(0b0001 ^ 5); // SLOPE_EW = SLOPE_E | SLOPE_W = 4 | 1 = 5
  });

  it('0x67: does not swap when corners W and E agree, or on an X-axis station', () => {
    const bothSet = st({ gfx: 1, nearby: () => nt({ landInfo: 0b0101 }) }); // W and E both set
    expect(stationVariable(bothSet, 0x67, 0x01).value).toBe(0b0101);

    const xAxis = st({ gfx: 0, nearby: () => nt({ landInfo: 0b0001 }) });
    expect(stationVariable(xAxis, 0x67, 0x01).value).toBe(0b0001);
  });

  it('0x68: reports 0xFFFFFFFF when the neighbour has no station rail', () => {
    const s = st({ nearby: () => nt({ hasStationRail: false }) });
    expect(stationVariable(s, 0x68, 0x01).value).toBe(0xffffffff);
  });

  it('0x68: packs gfx bits, perpendicular and same-station flags', () => {
    const s = st({
      gfx: 0, // our axis X
      nearby: () => nt({ hasStationRail: true, gfx: 0b110, axis: AXIS_Y, sameStation: true }),
    });
    const v = stationVariable(s, 0x68, 0x01).value;
    expect((v >>> 12) & 0x3).toBe((0b110 >>> 1) & 0x3);
    expect((v >>> 11) & 1).toBe(1); // perpendicular: axes differ
    expect((v >>> 10) & 1).toBe(1); // same station
  });

  it('0x68: sets bit 9 for a mismatched neighbour grfid, bit 8 for a match, and carries localidx', () => {
    const base = { hasStationRail: true, gfx: 0, axis: AXIS_X, sameStation: false };
    const mismatch = st({
      specGrfId: 111,
      nearby: () => nt({ ...base, spec: { grfId: 222, localIdx: 5 } }),
    });
    const vMismatch = stationVariable(mismatch, 0x68, 0x01).value;
    expect((vMismatch >>> 9) & 1).toBe(1);
    expect((vMismatch >>> 8) & 1).toBe(0);
    expect(vMismatch & 0xff).toBe(5);

    const match = st({
      specGrfId: 111,
      nearby: () => nt({ ...base, spec: { grfId: 111, localIdx: 9 } }),
    });
    const vMatch = stationVariable(match, 0x68, 0x01).value;
    expect((vMatch >>> 9) & 1).toBe(0);
    expect((vMatch >>> 8) & 1).toBe(1);
    expect(vMatch & 0xff).toBe(9);
  });

  it('0x6A: reports the GRFID of a custom neighbour, 0 for a built-in tile, 0xFFFFFFFF off-rail', () => {
    const offRail = st({ nearby: () => nt({ hasStationRail: false }) });
    expect(stationVariable(offRail, 0x6a, 0x01).value).toBe(0xffffffff);

    const builtin = st({ nearby: () => nt({ hasStationRail: true, spec: null }) });
    expect(stationVariable(builtin, 0x6a, 0x01).value).toBe(0);

    const custom = st({ nearby: () => nt({ hasStationRail: true, spec: { grfId: 0xdeadbeef, localIdx: 1 } }) });
    expect(stationVariable(custom, 0x6a, 0x01).value).toBe(0xdeadbeef);
  });

  it('0x6B: reports the local index only when the grfid matches ours, else 0xFFFE', () => {
    const offRail = st({ nearby: () => nt({ hasStationRail: false }) });
    expect(stationVariable(offRail, 0x6b, 0x01).value).toBe(0xffffffff);

    const builtin = st({ nearby: () => nt({ hasStationRail: true, spec: null }) });
    expect(stationVariable(builtin, 0x6b, 0x01).value).toBe(0xfffe);

    const s = st({
      specGrfId: 55,
      nearby: () => nt({ hasStationRail: true, spec: { grfId: 55, localIdx: 3 } }),
    });
    expect(stationVariable(s, 0x6b, 0x01).value).toBe(3);

    const other = st({
      specGrfId: 55,
      nearby: () => nt({ hasStationRail: true, spec: { grfId: 66, localIdx: 3 } }),
    });
    expect(stationVariable(other, 0x6b, 0x01).value).toBe(0xfffe);
  });
});

/* -------------------------------------------------------------- deferral 3 */
/* Rail continuation, variable 0x45 (spec 76 §6, spec 86 §3). */

describe('N7 rail continuation, variable 0x45 (newgrf_station.cpp:197-235)', () => {
  const noTrack = (): RailNeighbourTile => ({ trackBits: 0 });

  it('falls back to 0 with no railNeighbour provider (preserves the old default)', () => {
    expect(stationVariable(st(), 0x45).value).toBe(0);
  });

  it('sets only the upper-byte bit when a neighbour has track that does not reach back', () => {
    // X-axis neighbour 0 is {dx:1,dy:0}, exit DIAGDIR_SW (reach = 37 = X|UPPER|RIGHT).
    // TRACK_BIT_LOWER (8) is not part of that reach set.
    const s = st({
      gfx: 0, // AXIS_X
      railNeighbour: (dx, dy) => (dx === 1 && dy === 0 ? { trackBits: 8 } : noTrack()),
    });
    const v = stationVariable(s, 0x45).value;
    expect((v >>> 8) & 1).toBe(1); // neighbour i=0 has track
    expect(v & 1).toBe(0); // but it doesn't reach
  });

  it('sets both bits when a neighbour has track that reaches back', () => {
    // TRACK_BIT_X (1) is part of neighbour 0's reach set (37).
    const s = st({
      gfx: 0,
      railNeighbour: (dx, dy) => (dx === 1 && dy === 0 ? { trackBits: 1 } : noTrack()),
    });
    const v = stationVariable(s, 0x45).value;
    expect((v >>> 8) & 1).toBe(1);
    expect(v & 1).toBe(1);
  });

  it('a tunnel/bridge facing the wrong way keeps the upper bit but clears the lower one', () => {
    const s = st({
      gfx: 0,
      railNeighbour: (dx, dy) => (dx === 1 && dy === 0
        ? { trackBits: 1, wrongTunnelBridgeExit: true }
        : noTrack()),
    });
    const v = stationVariable(s, 0x45).value;
    expect((v >>> 8) & 1).toBe(1);
    expect(v & 1).toBe(0);
  });

  it('reports nothing when every neighbour is trackless', () => {
    expect(railContinuationInfo(AXIS_X, noTrack)).toBe(0);
    expect(railContinuationInfo(AXIS_Y, noTrack)).toBe(0);
  });

  it('uses the Y-axis table when the station is Y-axis', () => {
    // DIR_SE (dx=0,dy=1) is neighbour 0 on the Y-axis table but neighbour 2 on X.
    const s = st({
      gfx: 1, // AXIS_Y
      railNeighbour: (dx, dy) => (dx === 0 && dy === 1 ? { trackBits: 2 } : noTrack()), // TRACK_BIT_Y reaches SE (22)
    });
    const v = stationVariable(s, 0x45).value;
    expect((v >>> 8) & 1).toBe(1);
    expect(v & 1).toBe(1);
    expect((v >>> 9) & 1).toBe(0); // neighbour index 1 stays untouched
  });
});

/* -------------------------------------------------------------- deferral 4 */
/* Station animation + random triggers (spec 76 §6, spec 86 §5). */

describe('N7 station animation frame, variable 0x4A (newgrf_station.cpp:334-335)', () => {
  it('reports the caller-supplied frame, with no counter driven in sim', () => {
    expect(stationVariable(st({ animationFrame: 4 }), 0x4a).value).toBe(4);
    expect(stationVariable(st({ animationFrame: 9 }), 0x4a).value).toBe(9);
  });

  it('still reports 0 (the old constant default) when no frame is supplied — no new state added', () => {
    expect(stationVariable(st(), 0x4a).value).toBe(0);
  });

  it('a caller advancing its own counter sees each frame in turn (progression)', () => {
    // Sim carries no counter, but the binding is stateless w.r.t. `stationVariable`
    // itself: calling it again with an updated field reflects the new frame.
    let frame = 0;
    const frames: number[] = [];
    for (let i = 0; i < 3; i++) {
      frames.push(stationVariable(st({ animationFrame: frame }), 0x4a).value);
      frame += 1;
    }
    expect(frames).toEqual([0, 1, 2]);
  });
});

describe('N7 station random bits + triggers (newgrf_station.cpp:239-248)', () => {
  it('combines station-wide bits with per-tile bits in the high half', () => {
    expect(stationRandomBits(true, 0x00ff, 0x1234)).toBe(0x123400ff);
  });

  it('reports 0 with no station, same purchase-list gate as every other generic var', () => {
    expect(stationRandomBits(false, 0xffff, 0xffff)).toBe(0);
  });

  it('reports the waiting-trigger bitmask, or 0 with no station', () => {
    expect(stationRandomTriggers(true, 0x2a)).toBe(0x2a);
    expect(stationRandomTriggers(false, 0x2a)).toBe(0);
  });
});

describe('N7 station trigger coverage areas (newgrf_station.cpp:906-953)', () => {
  it('matches the 9-entry StationAnimationTrigger order (0=TA_TILE,1=TA_WHOLE,2=TA_PLATFORM)', () => {
    expect(STATION_ANIMATION_TRIGGER_AREA).toEqual([0, 1, 1, 2, 2, 2, 1, 0, 2]);
  });

  it('matches the 6-entry StationRandomTrigger order', () => {
    expect(STATION_RANDOM_TRIGGER_AREA).toEqual([1, 1, 2, 2, 2, 2]);
  });
});
