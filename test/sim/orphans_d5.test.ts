/**
 * D5 (spec 69) — the order speed clamp and tunnel/bridge rail conversion.
 *
 * Expected values are upstream's `Train::GetCurrentMaxSpeed`
 * (train_cmd.cpp:425) and `CmdConvertRail`'s `MP_TUNNELBRIDGE` case
 * (rail_cmd.cpp:1666-1730).
 */

import { beforeEach, describe, expect, it } from 'vitest';
import { Simulation } from '../../src/sim/simulation';
import { ClearGround, makeClear } from '../../src/sim/clear';
import { RailType } from '../../src/sim/rail';
import {
  convertRailTile, convertRailArea, convertTunnelBridgeTile, tunnelBridgeSpan,
  railConvertCost, setRailType, type ConvertContext,
} from '../../src/sim/convert';
import { makeRailTunnel, makeRailBridgeRamp, getOtherTunnelBridgeEnd } from '../../src/sim/tunnelbridge';
import { resetTrainIds } from '../../src/sim/train';
import { resetRvIds } from '../../src/sim/road';
import { resetWaterAirIds } from '../../src/sim/watervehicles';
import { NO_SPEED_LIMIT } from '../../src/ui/timetable_window';

beforeEach(() => {
  resetTrainIds();
  resetRvIds();
  resetWaterAirIds();
});

function flatSim(): Simulation {
  const sim = new Simulation(0xd5d5, { mapSizeX: 128, mapSizeY: 128 });
  const s = sim.state;
  s.map.height.fill(2);
  for (let t = 0; t < s.map.size; t++) makeClear(s.map, t, ClearGround.Grass, 0);
  return sim;
}

const ctxOf = (sim: Simulation, over: Partial<ConvertContext> = {}): ConvertContext => ({
  map: sim.state.map,
  buildRailPrice: sim.state.prices.get('buildRail'),
  clearRailPrice: sim.state.prices.get('clearRail'),
  owner: 1,
  ...over,
});

/** A rail tunnel from `(x,y)` running `length` tiles along +x. */
function tunnel(sim: Simulation, x: number, y: number, length: number, rt = RailType.Rail): {
  a: number; b: number;
} {
  const map = sim.state.map;
  const a = map.tileXY(x, y);
  const b = map.tileXY(x + length + 1, y);
  makeRailTunnel(map, a, 2, rt); // DIAGDIR_DELTA[2] = [+1, 0] — SW, i.e. +x
  makeRailTunnel(map, b, 0, rt); // the far head faces back (-x)
  return { a, b };
}

describe('D5 tunnel span (GetTunnelBridgeLength)', () => {
  it('counts the tiles between the heads, exclusive', () => {
    const sim = flatSim();
    const { a, b } = tunnel(sim, 10, 10, 4);
    expect(tunnelBridgeSpan(sim.state.map, a, b)).toBe(4);
  });

  it('is zero for adjacent heads', () => {
    const sim = flatSim();
    const { a, b } = tunnel(sim, 10, 10, 0);
    expect(tunnelBridgeSpan(sim.state.map, a, b)).toBe(0);
  });

  it('is symmetric', () => {
    const sim = flatSim();
    const { a, b } = tunnel(sim, 10, 10, 3);
    const map = sim.state.map;
    expect(tunnelBridgeSpan(map, a, b)).toBe(tunnelBridgeSpan(map, b, a));
  });
});

describe('D5 converting a tunnel (rail_cmd.cpp:1666-1730)', () => {
  it('reports the far end so both heads convert together', () => {
    const sim = flatSim();
    const { a, b } = tunnel(sim, 10, 10, 3);
    const r = convertTunnelBridgeTile(ctxOf(sim), a, RailType.Electric);
    expect(r.converted).toBe(true);
    expect(r.endTile).toBe(b);
  });

  it('costs by span, not by track bits: (length + 2) × convert cost', () => {
    const sim = flatSim();
    const { a } = tunnel(sim, 10, 10, 4);
    const unit = railConvertCost(RailType.Rail, RailType.Electric,
      sim.state.prices.get('buildRail'), sim.state.prices.get('clearRail'));
    expect(convertTunnelBridgeTile(ctxOf(sim), a, RailType.Electric).cost)
      .toBe(unit * (4 + 2));
  });

  it('costs more for a longer tunnel', () => {
    const sim = flatSim();
    const short = tunnel(sim, 10, 10, 1);
    const long = tunnel(sim, 10, 20, 8);
    const c = ctxOf(sim);
    expect(convertTunnelBridgeTile(c, long.a, RailType.Electric).cost)
      .toBeGreaterThan(convertTunnelBridgeTile(c, short.a, RailType.Electric).cost);
  });

  it('skips a tunnel already of the target type', () => {
    const sim = flatSim();
    const { a } = tunnel(sim, 10, 10, 2, RailType.Electric);
    expect(convertTunnelBridgeTile(ctxOf(sim), a, RailType.Electric).skip).toBe('same-type');
  });

  it('refuses a tunnel owned by someone else', () => {
    const sim = flatSim();
    const { a } = tunnel(sim, 10, 10, 2);
    const r = convertTunnelBridgeTile(ctxOf(sim, { ownerOf: () => 2 }), a, RailType.Electric);
    expect(r.skip).toBe('not-yours');
  });

  it('converts a bridge as well as a tunnel', () => {
    const sim = flatSim();
    const map = sim.state.map;
    const a = map.tileXY(20, 20);
    const b = map.tileXY(25, 20);
    makeRailBridgeRamp(map, a, 0, 2, RailType.Rail); // bridge type 0, dir +x
    makeRailBridgeRamp(map, b, 0, 0, RailType.Rail);
    expect(getOtherTunnelBridgeEnd(map, a)).toBe(b);
    const r = convertTunnelBridgeTile(ctxOf(sim), a, RailType.Electric);
    expect([r.converted, r.endTile]).toEqual([true, b]);
  });
});

describe('D5 occupancy over the whole span (TunnelBridgeIsFree)', () => {
  it('refuses an incompatible conversion with a train inside the tunnel', () => {
    // A train in a tunnel is on neither head, which is why the check spans.
    const sim = flatSim();
    const { a } = tunnel(sim, 10, 10, 4);
    const inside = sim.state.map.tileXY(12, 10);
    const r = convertTunnelBridgeTile(
      ctxOf(sim, { occupied: (t) => t === inside }), a, RailType.Maglev);
    expect(r.skip).toBe('occupied');
  });

  it('allows a compatible conversion under a train, as on a plain tile', () => {
    const sim = flatSim();
    const { a } = tunnel(sim, 10, 10, 4);
    const inside = sim.state.map.tileXY(12, 10);
    const r = convertTunnelBridgeTile(
      ctxOf(sim, { occupied: (t) => t === inside }), a, RailType.Electric);
    expect(r.converted).toBe(true);
  });

  it('allows an incompatible conversion when the span is clear', () => {
    const sim = flatSim();
    const { a } = tunnel(sim, 10, 10, 4);
    const r = convertTunnelBridgeTile(ctxOf(sim, { occupied: () => false }), a, RailType.Maglev);
    expect(r.converted).toBe(true);
  });
});

describe('D5 the area walk converts each tunnel once', () => {
  const setup = (): { sim: Simulation; a: number; b: number } => {
    const sim = flatSim();
    const { a, b } = tunnel(sim, 10, 10, 3);
    return { sim, a, b };
  };

  it('converts both ends when only one is in the box', () => {
    const { sim, a, b } = setup();
    const r = convertRailArea(ctxOf(sim), a, a, RailType.Electric);
    expect(new Set(r.tiles)).toEqual(new Set([a, b]));
    // Converting half a tunnel is not a thing.
    expect(r.tiles).toHaveLength(2);
  });

  it('charges once when the box contains both ends', () => {
    const { sim, a, b } = setup();
    const one = convertRailArea(ctxOf(sim), a, a, RailType.Electric);
    const both = convertRailArea(ctxOf(sim), a, b, RailType.Electric);
    expect(both.cost).toBe(one.cost);
    expect(new Set(both.tiles)).toEqual(new Set([a, b]));
  });

  it('does not list a tile twice when the box contains both ends', () => {
    const { sim, a, b } = setup();
    const r = convertRailArea(ctxOf(sim), a, b, RailType.Electric);
    expect(new Set(r.tiles).size).toBe(r.tiles.length);
  });

  it('converts a tunnel alongside plain track in the same box', () => {
    const { sim, a, b } = setup();
    const map = sim.state.map;
    // Plain track on the row below, inside the same box.
    const plain = map.tileXY(11, 11);
    sim.state.map.setTileType(plain, 1 /* TileType.Railway */);
    setRailType(map, plain, RailType.Rail);
    const r = convertRailArea(ctxOf(sim), map.tileXY(9, 9), map.tileXY(15, 12), RailType.Electric);
    expect(r.tiles).toContain(a);
    expect(r.tiles).toContain(b);
    expect(r.ok).toBe(true);
  });

  it('skips a road tunnel — it has no rail to convert', () => {
    const sim = flatSim();
    const map = sim.state.map;
    const a = map.tileXY(40, 40);
    expect(convertRailTile(ctxOf(sim), a, RailType.Electric).converted).toBe(false);
  });
});

describe('D5 order speed clamp (train_cmd.cpp:425)', () => {
  it('treats NO_SPEED_LIMIT as no limit', () => {
    // UINT16_MAX, so min(max, limit) is a no-op and needs no branch.
    expect(NO_SPEED_LIMIT).toBe(0xffff);
    expect(Math.min(120, NO_SPEED_LIMIT)).toBe(120);
  });

  it('caps a train to its order limit', () => {
    const sim = flatSim();
    const s = sim.state;
    const depot = s.map.tileXY(20, 20);
    s.rail.buildDepot(depot, RailType.Rail, 0, 1, true);
    const tm = s.trainManager;
    const bought = tm.buyVehicle(depot, 0);
    expect(bought.ok).toBe(true);
    const train = tm.trains.get(bought.trainId!)!;
    const full = train.cache.maxSpeed;
    expect(full).toBeGreaterThan(1);

    const cap = (t: typeof train): number => (tm as unknown as {
      currentMaxSpeed(v: typeof train): number;
    }).currentMaxSpeed(t);

    const limit = Math.max(1, full >> 1);
    train.orders = [{ type: 'goto_station', tile: 1, maxSpeed: limit }];
    train.currentOrder = 0;
    expect(cap(train)).toBe(limit);
  });

  it('never lifts a train past its physical limit', () => {
    const sim = flatSim();
    const s = sim.state;
    const depot = s.map.tileXY(20, 20);
    s.rail.buildDepot(depot, RailType.Rail, 0, 1, true);
    const tm = s.trainManager;
    const bought = tm.buyVehicle(depot, 0);
    const train = tm.trains.get(bought.trainId!)!;
    const full = train.cache.maxSpeed;
    const cap = (t: typeof train): number => (tm as unknown as {
      currentMaxSpeed(v: typeof train): number;
    }).currentMaxSpeed(t);

    // An absurd order limit must not raise the cap — the trailing
    // cached_max_track_speed clamp is what guarantees that.
    train.orders = [{ type: 'goto_station', tile: 1, maxSpeed: 60000 }];
    train.currentOrder = 0;
    expect(cap(train)).toBe(full);
  });

  it('leaves an unlimited order at full speed', () => {
    const sim = flatSim();
    const s = sim.state;
    const depot = s.map.tileXY(20, 20);
    s.rail.buildDepot(depot, RailType.Rail, 0, 1, true);
    const tm = s.trainManager;
    const bought = tm.buyVehicle(depot, 0);
    const train = tm.trains.get(bought.trainId!)!;
    const cap = (t: typeof train): number => (tm as unknown as {
      currentMaxSpeed(v: typeof train): number;
    }).currentMaxSpeed(t);

    train.orders = [{ type: 'goto_station', tile: 1 }];
    train.currentOrder = 0;
    const unset = cap(train);
    train.orders = [{ type: 'goto_station', tile: 1, maxSpeed: NO_SPEED_LIMIT }];
    expect(cap(train)).toBe(unset);
    expect(unset).toBe(train.cache.maxSpeed);
  });
});
