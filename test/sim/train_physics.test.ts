/**
 * Train physics oracle fixtures — hand-derived from the upstream formulas
 * (ground_vehicle.cpp:100-183, train_cmd.cpp:307-370; see spec 06).
 */

import { describe, expect, it } from 'vitest';
import { RAIL_ENGINES } from '../../src/sim/data/rail_engines';
import {
  AccelModel, AccelStatus, ConsistPart, computeConsistCache, curveSpeedLimit,
  doUpdateSpeed, getAcceleration, originalAcceleration, updateTrainSpeed,
} from '../../src/sim/train_physics';
import { EngineClass } from '../../src/sim/data/rail_engines';

const kirby = RAIL_ENGINES[0]!; // 300hp, 47t, speed 64
const passCar = RAIL_ENGINES[27]!; // wagon 25t
const lev1 = RAIL_ENGINES[84]!; // maglev 10000hp 105t 400speed

function mkParts(...specs: Array<typeof kirby>): ConsistPart[] {
  return specs.map((s) => ({ spec: s, cargoWeight: 0, slopeDir: 0 }));
}

describe('computeConsistCache (ground_vehicle.cpp:18-98)', () => {
  it('single Kirby Paul: exact cache values', () => {
    const parts = mkParts(kirby);
    const c = computeConsistCache(parts);
    expect(c.weight).toBe(47);
    expect(c.power).toBe(300);
    expect(c.axleResistance).toBe(470);
    // maxTE = floor(47*76*9800/256) = floor(35002400/256)=136728
    expect(c.maxTE).toBe(Math.floor((47 * 76 * 9800) / 256));
    // air drag: max_speed 64 → ad = max(2048/64,1)=32; drag = 32 + 3*32*1/20 = 32+4 = 36
    expect(c.airDrag).toBe(36);
    expect(c.maxSpeed).toBe(64);
  });

  it('Kirby + 3 passenger cars', () => {
    const parts = mkParts(kirby, passCar, passCar, passCar);
    const c = computeConsistCache(parts);
    expect(c.weight).toBe(47 + 75);
    expect(c.power).toBe(300);
    // Only powered part adds TE: engine only
    expect(c.maxTE).toBe(Math.floor((47 * 76 * 9800) / 256));
    // wagons speed 0 → no cap; maxSpeed 64
    expect(c.maxSpeed).toBe(64);
    // ad = 32; drag = 32 + 3*32*4/20 = 32 + 19 (trunc 19.2) = 51
    expect(c.airDrag).toBe(51);
    expect(c.totalLength).toBe(32);
  });
});

describe('getAcceleration (ground_vehicle.cpp:100-183)', () => {
  it('standing start accelerates positively', () => {
    const parts = mkParts(kirby);
    const c = computeConsistCache(parts);
    const a = getAcceleration(c, parts, 0, AccelStatus.Accel, EngineClass.Steam);
    expect(a).toBeGreaterThan(0);
  });

  it('exact value at speed 32 (hand computation)', () => {
    const parts = mkParts(kirby);
    const c = computeConsistCache(parts);
    // resistance = 470 + 47*trunc(15*(512+32)/512) + trunc(14*36*32*32/1000)
    //  rolling = trunc(15*544/512)=trunc(15.9)=15 → 47*15=705
    //  air = trunc(14*36*1024/1000)=trunc(516.096)=516
    //  total = 470+705+516 = 1691
    // force = trunc(300*746*18/(32*5)) = trunc(4028400/160)... 300*746=223800; *18=4028400; /160=25177.5→25177
    //  capped at maxTE 136728? no, 25177 < cap.
    // accel = trunc((25177-1691)/(47*4)) = trunc(23486/188) = 124
    const a = getAcceleration(c, parts, 32, AccelStatus.Accel, EngineClass.Steam);
    expect(a).toBe(124);
  });

  it('braking is strongly negative', () => {
    const parts = mkParts(kirby);
    const c = computeConsistCache(parts);
    const a = getAcceleration(c, parts, 50, AccelStatus.Brake, EngineClass.Steam);
    // brake: min(-force - resistance, -10000)/mass → at most -10000/47 = -212 (trunc)
    expect(a).toBeLessThanOrEqual(-212);
  });

  it('uphill slope adds resistance', () => {
    const parts = mkParts(kirby);
    const flat = getAcceleration(computeConsistCache(parts), parts, 32, AccelStatus.Accel, EngineClass.Steam);
    const upParts: ConsistPart[] = [{ spec: kirby, cargoWeight: 0, slopeDir: 1 }];
    const up = getAcceleration(computeConsistCache(upParts), upParts, 32, AccelStatus.Accel, EngineClass.Steam);
    // slope resistance = 47*3*100 = 14100; force@32 = 25177 still wins,
    // so the light engine climbs — but far slower than on flat.
    // accel_up = trunc((25177 - (1691+14100)) / 188) = trunc(9386/188) = 49
    expect(up).toBe(49);
    expect(up).toBeLessThan(flat);
  });

  it('maglev ignores rolling friction', () => {
    const parts = mkParts(lev1);
    const c = computeConsistCache(parts);
    // At speed 100: resistance = air only; force = power*746/25
    const a = getAcceleration(c, parts, 100, AccelStatus.Accel, EngineClass.Maglev);
    const force = Math.trunc((10000 * 746) / 25);
    // air drag: ad = max(2048/400,1)=5; drag=5+trunc(3*5*1/20)=5; air=trunc(14*5*100*100/1000)=700
    const resistance = 700;
    expect(a).toBe(Math.trunc((Math.min(force, force) - resistance) / (105 * 4)));
  });
});

describe('originalAcceleration (train_cmd.cpp:430-438)', () => {
  it('Clamp(power/weight*4, 1, 255) with integer division first', () => {
    const c = computeConsistCache(mkParts(kirby));
    // trunc(300/47)=6; 6*4=24
    expect(originalAcceleration(c)).toBe(24);
  });
});

describe('doUpdateSpeed (ground_vehicle.hpp:365-389)', () => {
  it('accumulates subspeed and advances cur_speed by whole units', () => {
    const st = { curSpeed: 0, subspeed: 0, progress: 0 };
    // accel 300: spd=300 → subspeed=44, cur += 1
    const adv = doUpdateSpeed(st, 300, 0, 64);
    expect(st.curSpeed).toBe(1);
    expect(st.subspeed).toBe(44);
    expect(adv).toBe(Math.trunc((1 * 3) / 4));
  });

  it('over-max decays gradually', () => {
    const st = { curSpeed: 100, subspeed: 0, progress: 0 };
    doUpdateSpeed(st, 0, 0, 64);
    // tempmax = max(100 - 10 - 1, 64) = 89
    expect(st.curSpeed).toBe(89);
  });
});

describe('updateTrainSpeed integration', () => {
  it('train reaches (and holds near) max speed over time', () => {
    const parts = mkParts(kirby, passCar, passCar);
    const c = computeConsistCache(parts);
    const st = { curSpeed: 0, subspeed: 0, progress: 0 };
    for (let i = 0; i < 2000; i++) {
      updateTrainSpeed(st, c, parts, AccelModel.Realistic, AccelStatus.Accel, EngineClass.Steam, c.maxSpeed);
    }
    expect(st.curSpeed).toBe(64);
  });

  it('original model also accelerates to max', () => {
    const parts = mkParts(kirby);
    const c = computeConsistCache(parts);
    const st = { curSpeed: 0, subspeed: 0, progress: 0 };
    for (let i = 0; i < 3000; i++) {
      updateTrainSpeed(st, c, parts, AccelModel.Original, AccelStatus.Accel, EngineClass.Steam, c.maxSpeed);
    }
    expect(st.curSpeed).toBe(64);
  });
});

describe('curveSpeedLimit (train_cmd.cpp:307-370)', () => {
  const L = [8, 8, 8, 8, 8, 8, 8, 8];
  it('straight consist: unlimited', () => {
    expect(curveSpeedLimit([1, 1, 1, 1], L)).toBe(0xffff);
  });
  it('single 90° turn caps at 61', () => {
    expect(curveSpeedLimit([1, 3, 3, 3], L)).toBe(61);
  });
  it('adjacent same-direction 45° curves cap at 88', () => {
    // parts turning right at consecutive boundaries: dirs 0,1,2 (two right 45s, gap 8)
    expect(curveSpeedLimit([0, 1, 2, 2], L)).toBe(88);
  });
  it('adjacent S-curve still caps at 88 (gap ≤ VEHICLE_LENGTH wins)', () => {
    // right then immediately left: the ≤8-unit gap rule fires before the
    // S-curve exemption can apply (upstream order, train_cmd.cpp:333-341)
    expect(curveSpeedLimit([1, 2, 1, 1], L)).toBe(88);
  });
  it('spread S-curve (one left one right, far apart) is uncapped', () => {
    // right at boundary 0, left at boundary 3 (24 units apart)
    expect(curveSpeedLimit([0, 1, 1, 1, 0], [8, 8, 8, 8, 8])).toBe(0xffff);
  });
  it('spread same-direction curves get formula speed', () => {
    // two right curves 32 units apart: numcurve counts the pair once
    const dirs = [0, 1, 1, 1, 1, 2];
    const lens = [8, 8, 8, 8, 8, 8];
    // sum=32; ceil(32/8)=4; avg=4/1=4 → max = 232 - (13-4)² = 232-81 = 151
    expect(curveSpeedLimit(dirs, lens)).toBe(151);
  });
});
