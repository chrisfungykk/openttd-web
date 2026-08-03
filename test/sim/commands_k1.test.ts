/**
 * K1 — command orphans: build/infra.
 *
 * Covers CmdConvertRoad (audit: genuinely missing, now a structurally
 * faithful no-op given this sim's single-implicit-road-type-per-RTT model),
 * CmdRemoveRoadStop, CmdOpenCloseAirport, CmdRemoveSignalTrack, aqueducts
 * (TRANSPORT_WATER bridges), and farmland/rail fences (opt-in, off by
 * default). Oracle values are derived from the upstream citations in each
 * subsystem (station.ts, road.ts, tunnelbridge.ts, clear.ts, rail.ts,
 * tileloop.ts).
 */
import { describe, it, expect } from 'vitest';
import { inflateSync, deflateSync, strToU8, strFromU8 } from 'fflate';
import { GameMap, Slope, TileType } from '../../src/sim/map';
import { Prices } from '../../src/sim/prices';
import { Simulation } from '../../src/sim';
import { saveGame, loadGame, SAVE_VERSION } from '../../src/sim/save';
import {
  ClearGround, makeClear, setFieldType,
  getFence, FenceSide, updateFences,
} from '../../src/sim/clear';
import {
  RailType, Track, TrackBits, makeRailNormal, getRailGroundType, RailGroundType,
} from '../../src/sim/rail';
import { trackFenceTileLoop, clearTileLoop } from '../../src/sim/tileloop';
import {
  RoadType, RoadBits, isRoadStop, isDriveThroughStop, isRoadTile, getRoadBits,
} from '../../src/sim/road';
import { convertRoadArea, convertRoadTile } from '../../src/sim/convert';
import {
  TunnelBridgeBuilder, isBridgeHead, hasBridgeAbove, getTransportType, TransportType,
} from '../../src/sim/tunnelbridge';
import { Terraformer } from '../../src/sim/terraform';

const prices = new Prices();

function flatMap(h = 2): GameMap {
  const m = new GameMap(64, 64);
  m.height.fill(h);
  for (let t = 0; t < m.size; t++) makeClear(m, t, ClearGround.Grass, 0);
  return m;
}

function flatSim(seed = 1): Simulation {
  const sim = new Simulation(seed);
  const m = sim.state.map;
  m.height.fill(2);
  for (let t = 0; t < m.size; t++) makeClear(m, t, ClearGround.Grass, 0);
  sim.state.money = 5_000_000;
  return sim;
}

/* ------------------------------------------------------------- airport */

describe('CmdOpenCloseAirport (station_cmd.cpp:2836-2851)', () => {
  it('toggles airportClosed via the command queue; no-op on a non-airport id', () => {
    const sim = flatSim();
    const res = sim.state.waterAir.buildAirport(10, 10, 0);
    expect(res.ok).toBe(true);
    const id = res.stationId!;
    const st = sim.state.stationManager.stations.get(id)!;
    expect(st.airportClosed).toBe(false);

    sim.commands.submit({ tick: sim.state.tick, type: 'open_close_airport', payload: { id } });
    sim.tick();
    expect(st.airportClosed).toBe(true);

    sim.commands.submit({ tick: sim.state.tick, type: 'open_close_airport', payload: { id } });
    sim.tick();
    expect(st.airportClosed).toBe(false);

    // Not an airport station at all — silently ignored.
    sim.commands.submit({ tick: sim.state.tick, type: 'open_close_airport', payload: { id: 999999 } });
    expect(() => sim.tick()).not.toThrow();
  });
});

/* ------------------------------------------------------------ signals */

describe('CmdRemoveSignalTrack (rail_cmd.cpp:1500-1527)', () => {
  it('removes every signal on a straight line, reverting tiles to plain rail', () => {
    const sim = flatSim();
    const m = sim.state.map;
    const y = 20;
    for (let x = 10; x <= 15; x++) sim.state.rail.buildSingleRail(m.tileXY(x, y), RailType.Rail, Track.X, true);

    const start = m.tileXY(10, y);
    const end = m.tileXY(15, y);
    sim.commands.submit({
      tick: sim.state.tick, type: 'build_signal_line', payload: { start, end, sigtype: 0, oneway: 0, spacing: 1 },
    });
    sim.tick();

    for (let x = 10; x <= 15; x++) {
      expect(sim.state.signals.remove(m.tileXY(x, y), Track.X, false).ok).toBe(true);
    }

    sim.commands.submit({ tick: sim.state.tick, type: 'remove_signal_line', payload: { start, end } });
    sim.tick();

    for (let x = 10; x <= 15; x++) {
      expect(sim.state.signals.remove(m.tileXY(x, y), Track.X, false).ok).toBe(false); // already gone
    }
  });
});

/* --------------------------------------------------------- road stops */

describe('CmdRemoveRoadStop (station_cmd.cpp:2230-2330)', () => {
  it('bay stop reverts to grass; the 1-tile station is dropped once empty', () => {
    const sim = flatSim();
    const m = sim.state.map;
    const tile = m.tileXY(5, 5);
    sim.commands.submit({ tick: sim.state.tick, type: 'build_bay_stop', payload: { tile, truck: 0, dir: 0 } });
    sim.tick();
    expect(isRoadStop(m, tile)).toBe(true);
    const stCount = sim.state.stationManager.stations.size;

    sim.commands.submit({ tick: sim.state.tick, type: 'remove_road_stop', payload: { tile } });
    sim.tick();

    expect(isRoadStop(m, tile)).toBe(false);
    expect(m.getTileType(tile)).toBe(TileType.Clear);
    expect(sim.state.stationManager.stations.size).toBe(stCount - 1);
  });

  it('drive-through stop restores a plain straight road tile along its axis', () => {
    const sim = flatSim();
    const m = sim.state.map;
    const tile = m.tileXY(6, 6);
    sim.commands.submit({
      tick: sim.state.tick, type: 'build_drive_through_stop', payload: { tile, truck: 1, axis: 1 },
    });
    sim.tick();
    expect(isDriveThroughStop(m, tile)).toBe(true);

    sim.commands.submit({ tick: sim.state.tick, type: 'remove_road_stop', payload: { tile } });
    sim.tick();

    expect(isRoadStop(m, tile)).toBe(false);
    expect(isRoadTile(m, tile)).toBe(true);
    expect(getRoadBits(m, tile)).toBe(RoadBits.X);
  });

  it('a plain road tile (not a stop) is left untouched', () => {
    const sim = flatSim();
    const m = sim.state.map;
    const tile = m.tileXY(7, 7);
    sim.state.roadBuilder.build(tile, RoadBits.X, true);
    sim.commands.submit({ tick: sim.state.tick, type: 'remove_road_stop', payload: { tile } });
    expect(() => sim.tick()).not.toThrow();
    expect(getRoadBits(m, tile)).toBe(RoadBits.X);
  });
});

/* ---------------------------------------------------------- CmdConvertRoad */

describe('CmdConvertRoad audit (road_cmd.cpp:2460-2620)', () => {
  it('was genuinely missing: convertRoadTile always returns same-type today (single implicit type per RTT)', () => {
    const m = flatMap();
    m.height.fill(2);
    for (let t = 0; t < m.size; t++) makeClear(m, t, ClearGround.Grass, 0);
    const tile = m.tileXY(8, 8);

    // No road at all -> no-track, not same-type.
    expect(convertRoadTile({ map: m, buildRailPrice: 0, clearRailPrice: 0, owner: 1 }, tile, RoadType.Road))
      .toEqual({ converted: false, cost: 0, skip: 'no-track' });

    // Build a road: the only legal "conversion target" is what's already there.
    m.setTileType(tile, TileType.Road);
    m.m1[tile] = 1;
    m.m5[tile] = RoadBits.X; // RoadTileType.Normal (0) << 6 | bits
    expect(convertRoadTile({ map: m, buildRailPrice: 0, clearRailPrice: 0, owner: 1 }, tile, RoadType.Road))
      .toEqual({ converted: false, cost: 0, skip: 'same-type' });

    // Ownership check still fires before the same-type verdict.
    expect(convertRoadTile(
      { map: m, buildRailPrice: 0, clearRailPrice: 0, owner: 2, ownerOf: () => 1 }, tile, RoadType.Road,
    )).toEqual({ converted: false, cost: 0, skip: 'not-yours' });
  });

  it('convert_road command walks the box and validates, but never spends money (no-op)', () => {
    const sim = flatSim();
    const m = sim.state.map;
    sim.state.roadBuilder.build(m.tileXY(9, 9), RoadBits.X, true);
    const before = sim.state.money;

    sim.commands.submit({
      tick: sim.state.tick, type: 'convert_road', payload: { x0: 9, y0: 9, x1: 9, y1: 9, rtt: 0 },
    });
    sim.tick();

    expect(sim.state.money).toBe(before);
    const r = convertRoadArea({ map: m, buildRailPrice: 0, clearRailPrice: 0, owner: 1 }, m.tileXY(9, 9), m.tileXY(9, 9), RoadType.Road);
    expect(r.ok).toBe(false);
    expect(r.tiles).toEqual([]);
  });
});

/* ------------------------------------------------------------- aqueducts */

describe('Aqueducts — CmdBuildBridge(TRANSPORT_WATER) (tunnelbridge_cmd.cpp:310-637)', () => {
  function slopedValley(): { m: GameMap; start: number; end: number } {
    const m = flatMap(2);
    // North ramp (NE) at x=10,y=10; south ramp (SW) at x=14,y=10; valley between.
    m.setTileHeight(m.tileXY(11, 10), 1);
    m.setTileHeight(m.tileXY(11, 11), 1);
    m.setTileHeight(m.tileXY(14, 10), 1);
    m.setTileHeight(m.tileXY(14, 11), 1);
    return { m, start: m.tileXY(10, 10), end: m.tileXY(14, 10) };
  }

  it('builds over a valley with sloped ends; flat pricing, bridgeType always 0', () => {
    const { m, start, end } = slopedValley();
    const tf = new Terraformer(m, prices);
    const tb = new TunnelBridgeBuilder(m, prices, tf);
    const res = tb.buildAqueduct(start, end, true);
    expect(res.ok).toBe(true);
    expect(res.cost).toBeGreaterThan(0);
    expect(isBridgeHead(m, start)).toBe(true);
    expect(isBridgeHead(m, end)).toBe(true);
    expect(getTransportType(m, start)).toBe(TransportType.Water);
    expect(m.m6[start]).toBe(0); // bridgeType always 0 (no spec table for water)
    expect(hasBridgeAbove(m, m.tileXY(12, 10))).toBe(true);
  });

  it('rejects flat land at either end (tunnelbridge_cmd.cpp:472)', () => {
    // Reuse the classic valley-only setup: start is sloped (edge of the dig)
    // but the end tile sits untouched and flat.
    const m = flatMap(2);
    for (let y = 9; y <= 12; y++) {
      for (let x = 11; x <= 12; x++) m.setTileHeight(m.tileXY(x, y), 1);
    }
    const tf = new Terraformer(m, prices);
    const tb = new TunnelBridgeBuilder(m, prices, tf);
    const start = m.tileXY(10, 10);
    const end = m.tileXY(13, 10);
    expect(m.tileSlope(end).slope).toBe(Slope.Flat);
    const res = tb.buildAqueduct(start, end, true);
    expect(res).toEqual({ ok: false, cost: 0, error: 'land sloped in wrong direction' });
  });

  it('removes an aqueduct at flat PR_CLEAR_AQUEDUCT per tile, clearing both heads + bridge-above', () => {
    const { m, start, end } = slopedValley();
    const tf = new Terraformer(m, prices);
    const tb = new TunnelBridgeBuilder(m, prices, tf);
    tb.buildAqueduct(start, end, true);

    const res = tb.removeAqueduct(start, true);
    expect(res.ok).toBe(true);
    // len = 5 tiles (10..14 inclusive) * base 2000 (construction_cost=0 -> x0.75 = 1500)
    expect(res.cost).toBe(5 * prices.computeBase(2000));
    expect(isBridgeHead(m, start)).toBe(false);
    expect(isBridgeHead(m, end)).toBe(false);
    expect(m.getTileType(start)).toBe(TileType.Clear);
    expect(m.getTileType(end)).toBe(TileType.Clear);
    expect(hasBridgeAbove(m, m.tileXY(12, 10))).toBe(false);
  });

  it('build_aqueduct / remove_aqueduct commands wire through state.spend', () => {
    const sim = flatSim();
    const m = sim.state.map;
    m.setTileHeight(m.tileXY(21, 10), 1);
    m.setTileHeight(m.tileXY(21, 11), 1);
    m.setTileHeight(m.tileXY(24, 10), 1);
    m.setTileHeight(m.tileXY(24, 11), 1);
    const start = m.tileXY(20, 10);
    const end = m.tileXY(24, 10);
    const before = sim.state.money;

    sim.commands.submit({ tick: sim.state.tick, type: 'build_aqueduct', payload: { start, end } });
    sim.tick();
    expect(isBridgeHead(m, start)).toBe(true);
    expect(sim.state.money).toBeLessThan(before);

    const afterBuild = sim.state.money;
    sim.commands.submit({ tick: sim.state.tick, type: 'remove_aqueduct', payload: { tile: start } });
    sim.tick();
    expect(isBridgeHead(m, start)).toBe(false);
    expect(sim.state.money).toBeLessThan(afterBuild);
  });
});

/* --------------------------------------------------------- farmland fences */

describe('Farmland fences — UpdateFences (clear_cmd.cpp:170-184)', () => {
  it('fences a Fields tile bordered by non-Fields ground; shared Fields borders stay open', () => {
    const m = flatMap(2);
    const isolated = m.tileXY(20, 20);
    makeClear(m, isolated, ClearGround.Fields, 0);
    setFieldType(m, isolated, 0);
    expect(getFence(m, isolated, FenceSide.NE)).toBe(0);

    updateFences(m, isolated);
    expect(getFence(m, isolated, FenceSide.NE)).toBe(3);
    expect(getFence(m, isolated, FenceSide.SE)).toBe(3);
    expect(getFence(m, isolated, FenceSide.SW)).toBe(3);
    expect(getFence(m, isolated, FenceSide.NW)).toBe(3);

    // Two adjoining Fields tiles: the shared border grows no fence.
    const a = m.tileXY(30, 30);
    const b = m.tileXY(29, 30); // NE neighbour of a
    makeClear(m, a, ClearGround.Fields, 0);
    makeClear(m, b, ClearGround.Fields, 0);
    updateFences(m, a);
    updateFences(m, b);
    expect(getFence(m, a, FenceSide.NE)).toBe(0);
    expect(getFence(m, a, FenceSide.SE)).toBe(3);
  });

  it('is opt-in via GameState.fencesEnabled / set_setting, off by default', () => {
    const sim = flatSim();
    const m = sim.state.map;
    const tile = m.tileXY(25, 25);
    makeClear(m, tile, ClearGround.Fields, 0);
    setFieldType(m, tile, 0);
    expect(sim.state.fencesEnabled).toBe(false);

    const climateOff = { landscape: sim.state.landscape, snowLine: sim.state.snowLineHeight, fencesEnabled: false };
    clearTileLoop(m, tile, climateOff);
    expect(getFence(m, tile, FenceSide.NE)).toBe(0);

    sim.commands.submit({ tick: sim.state.tick, type: 'set_setting', payload: { key: 'fences', value: 1 } });
    sim.tick();
    expect(sim.state.fencesEnabled).toBe(true);

    const climateOn = { landscape: sim.state.landscape, snowLine: sim.state.snowLineHeight, fencesEnabled: true };
    clearTileLoop(m, tile, climateOn);
    expect(getFence(m, tile, FenceSide.NE)).toBe(3);
  });
});

/* -------------------------------------------------------- rail fences */

describe('Rail fences — TileLoop_Track (rail_cmd.cpp:2591-2718)', () => {
  it('Barren -> Grass on first visit; fences computed only on the next visit', () => {
    const m = flatMap(2);
    const tile = m.tileXY(15, 15);
    makeRailNormal(m, tile, TrackBits.X, RailType.Rail, 1);
    expect(getRailGroundType(m, tile)).toBe(RailGroundType.Barren);

    trackFenceTileLoop(m, tile);
    expect(getRailGroundType(m, tile)).toBe(RailGroundType.Grass);

    // Second visit: no track on the SE/NW "3-way" bundles for a straight X
    // track, so with plain Grass neighbours on both sides (owner mismatch:
    // rail owner 1 vs makeClear's owner 0) it fences both perpendicular sides.
    trackFenceTileLoop(m, tile);
    expect(getRailGroundType(m, tile)).toBe(RailGroundType.FenceSENW);
  });

  it('no fence where a same-owner neighbour keeps the border open', () => {
    const m = flatMap(2);
    const tile = m.tileXY(16, 16);
    makeRailNormal(m, tile, TrackBits.X, RailType.Rail, 1);
    // Match the SE and NW neighbours' owner to this rail's owner (1) so the
    // owner-mismatch fence condition doesn't fire on either side.
    m.m1[m.tileXY(16, 17)] = 1; // SE neighbour
    m.m1[m.tileXY(16, 15)] = 1; // NW neighbour
    trackFenceTileLoop(m, tile); // Barren -> Grass
    trackFenceTileLoop(m, tile); // fence computation
    expect(getRailGroundType(m, tile)).toBe(RailGroundType.Grass);
  });

  it('a House neighbour always fences its side, regardless of owner', () => {
    const m = flatMap(2);
    const tile = m.tileXY(17, 17);
    makeRailNormal(m, tile, TrackBits.X, RailType.Rail, 1);
    m.m1[m.tileXY(17, 18)] = 1; // SE neighbour: same owner...
    m.setTileType(m.tileXY(17, 18), TileType.House); // ...but a House, so still fenced
    m.m1[m.tileXY(17, 16)] = 1; // NW neighbour: same owner, plain Clear -> open
    trackFenceTileLoop(m, tile);
    trackFenceTileLoop(m, tile);
    expect(getRailGroundType(m, tile)).toBe(RailGroundType.FenceSE);
  });

  it('is opt-in via GameState.fencesEnabled, off by default (no tick-driven change)', () => {
    const sim = flatSim();
    const m = sim.state.map;
    const tile = m.tileXY(18, 18);
    makeRailNormal(m, tile, TrackBits.X, RailType.Rail, 1);
    expect(sim.state.fencesEnabled).toBe(false);
    for (let i = 0; i < 600; i++) sim.tick(); // > 2 tile-loop periods for a 64x64 map
    expect(getRailGroundType(m, tile)).toBe(RailGroundType.Barren); // untouched
  });
});

/* ----------------------------------------------------- save/load (v12) */

describe('Save/load v12 (K1)', () => {
  it('round-trips airportClosed + fencesEnabled; pre-v12 saves default both off', () => {
    const sim = flatSim();
    const res = sim.state.waterAir.buildAirport(10, 10, 0);
    const id = res.stationId!;
    sim.state.stationManager.stations.get(id)!.airportClosed = true;
    sim.state.fencesEnabled = true;

    const blob = saveGame(sim);
    const sim2 = loadGame(blob);

    expect(sim2.state.stationManager.stations.get(id)!.airportClosed).toBe(true);
    expect(sim2.state.fencesEnabled).toBe(true);
    // K1's fields landed at v12; Q1's airport renumber took the format to v13
    // (spec 93 §4). The assertion here is that the K1 fields survive a
    // round-trip at the *current* version, not that the version is still 12.
    expect(SAVE_VERSION).toBeGreaterThanOrEqual(12);
  });

  it('a pre-v12-shaped save (fields absent) loads with both defaults off', () => {
    const sim = flatSim();
    const res = sim.state.waterAir.buildAirport(11, 11, 0);
    const id = res.stationId!;

    const blob = saveGame(sim);
    // Strip the K1 fields to simulate an older save, then re-deflate.
    const data = JSON.parse(strFromU8(inflateSync(blob))) as Record<string, unknown>;
    delete data['fencesEnabled'];
    const stations = data['stations'] as Array<Record<string, unknown>>;
    for (const sd of stations) delete sd['airportClosed'];
    const rewritten = deflateSync(strToU8(JSON.stringify(data)));

    const sim2 = loadGame(rewritten);
    expect(sim2.state.fencesEnabled).toBe(false);
    expect(sim2.state.stationManager.stations.get(id)!.airportClosed).toBe(false);
  });
});
