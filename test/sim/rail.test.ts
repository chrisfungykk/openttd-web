/**
 * Rail construction oracle fixtures.
 *
 * Cost references (defaults: construction_cost=0 → ×0.75 on bases):
 *   PR_BUILD_RAIL 100 → 75;  RailBuildCost = 75×mult>>3
 *   rail 75, electric 112, mono 150, maglev 225 (rail.h:428-432)
 *   PR_CLEAR_RAIL -70 → floor(-52.5) = -53
 *   RailClearCost = max(-53, -build×3/4)
 */

import { describe, expect, it } from 'vitest';
import { GameMap, Slope, TileType } from '../../src/sim/map';
import { Prices } from '../../src/sim/prices';
import { ClearGround, makeClear } from '../../src/sim/clear';
import {
  Foundation, RailBuilder, RailType, Track, TrackBits,
  getRailFoundation, getTrackBits, getRailType, railBuildCost, railClearCost,
  railConvertCost, tracksOverlap, getRailTileType, RailTileType, getDepotDirection,
} from '../../src/sim/rail';
import { TunnelBridgeBuilder, calcBridgeLenCostFactor, isBridgeHead, isTunnelHead } from '../../src/sim/tunnelbridge';
import { Terraformer } from '../../src/sim/terraform';

const prices = new Prices();

function flatMap(h = 2): GameMap {
  const m = new GameMap(64, 64);
  m.height.fill(h);
  for (let t = 0; t < m.size; t++) makeClear(m, t, ClearGround.Grass, 0);
  return m;
}

describe('rail costs (rail.h:428-470 fixtures)', () => {
  it('RailBuildCost per railtype', () => {
    expect(railBuildCost(prices, RailType.Rail)).toBe(75);
    expect(railBuildCost(prices, RailType.Electric)).toBe(112);
    expect(railBuildCost(prices, RailType.Monorail)).toBe(150);
    expect(railBuildCost(prices, RailType.Maglev)).toBe(225);
  });

  it('RailClearCost is negative (earn), clamped at 3/4 build', () => {
    expect(railClearCost(prices, RailType.Rail)).toBe(-53); // max(-53, -56)
    expect(railClearCost(prices, RailType.Electric)).toBe(-53); // max(-53, -84)
    expect(railClearCost(prices, RailType.Maglev)).toBe(-53);
  });

  it('RailConvertCost rail→electric = upgrade path', () => {
    // upgrade = 112/8 + max(0,112-75) = 14+37 = 51; rebuild = 112-53 = 59 → 51
    expect(railConvertCost(prices, RailType.Rail, RailType.Electric)).toBe(51);
    // incompatible: mono→maglev = rebuild = 225 + (-53) = 172
    expect(railConvertCost(prices, RailType.Monorail, RailType.Maglev)).toBe(172);
  });
});

describe('tracksOverlap (track_func.h:645-653)', () => {
  it('matches upstream semantics', () => {
    expect(tracksOverlap(TrackBits.X)).toBe(false);
    expect(tracksOverlap(TrackBits.None)).toBe(false);
    expect(tracksOverlap(TrackBits.Horz)).toBe(false);
    expect(tracksOverlap(TrackBits.Vert)).toBe(false);
    expect(tracksOverlap(TrackBits.Cross)).toBe(true);
    expect(tracksOverlap(TrackBits.X | TrackBits.Upper)).toBe(true);
    expect(tracksOverlap(TrackBits.All)).toBe(true);
  });
});

describe('getRailFoundation (rail_cmd.cpp:258-380 fixtures)', () => {
  it('flat: no foundation for anything', () => {
    expect(getRailFoundation(Slope.Flat, TrackBits.All)).toBe(Foundation.None);
  });
  it('X track on NE incline (N+E raised): no foundation', () => {
    // slope NE = N|E = 12; table[12] = X
    expect(getRailFoundation((Slope.N | Slope.E) as Slope, TrackBits.X)).toBe(Foundation.None);
  });
  it('Y track on NE incline: leveled foundation', () => {
    expect(getRailFoundation((Slope.N | Slope.E) as Slope, TrackBits.Y)).toBe(Foundation.Leveled);
  });
  it('X track on one-corner slope: inclined', () => {
    expect(getRailFoundation(Slope.N, TrackBits.X)).toBe(Foundation.InclinedX);
  });
  it('single-corner track needing support: halftile', () => {
    // slope W(1): table[1] = RIGHT → LEFT needs foundation → halftile W
    expect(getRailFoundation(Slope.W, TrackBits.Left)).toBe(Foundation.HalftileW);
    expect(getRailFoundation(Slope.W, TrackBits.Right)).toBe(Foundation.None);
  });
  it('steep slope: only along-slope tracks valid', () => {
    const steepN = (Slope.Steep | Slope.N | Slope.W | Slope.E) as Slope;
    expect(getRailFoundation(steepN, TrackBits.Upper)).toBe(Foundation.SteepBoth);
    expect(getRailFoundation(steepN, TrackBits.Lower)).toBe(Foundation.SteepLower);
    expect(getRailFoundation(steepN, TrackBits.X)).toBe(Foundation.Invalid);
  });
});

describe('RailBuilder', () => {
  it('builds X track on flat clear land: rail cost only', () => {
    const m = flatMap();
    const rb = new RailBuilder(m, prices);
    const t = m.tileXY(10, 10);
    const res = rb.buildSingleRail(t, RailType.Rail, Track.X, true);
    expect(res.ok).toBe(true);
    expect(res.cost).toBe(75); // bare grass free clear + build 75
    expect(m.getTileType(t)).toBe(TileType.Railway);
    expect(getTrackBits(m, t)).toBe(TrackBits.X);
    expect(getRailType(m, t)).toBe(RailType.Rail);
  });

  it('adds second track to same tile; rejects duplicate', () => {
    const m = flatMap();
    const rb = new RailBuilder(m, prices);
    const t = m.tileXY(10, 10);
    rb.buildSingleRail(t, RailType.Rail, Track.X, true);
    const res2 = rb.buildSingleRail(t, RailType.Rail, Track.Y, true);
    expect(res2.ok).toBe(true);
    expect(getTrackBits(m, t)).toBe(TrackBits.Cross);
    const dup = rb.buildSingleRail(t, RailType.Rail, Track.X, true);
    expect(dup.ok).toBe(false);
    expect(dup.error).toBe('already built');
  });

  it('rejects incompatible railtype mix on one tile', () => {
    const m = flatMap();
    const rb = new RailBuilder(m, prices);
    const t = m.tileXY(10, 10);
    rb.buildSingleRail(t, RailType.Rail, Track.X, true);
    const res = rb.buildSingleRail(t, RailType.Maglev, Track.Y, true);
    expect(res.ok).toBe(false);
  });

  it('electric on rail tile is compatible', () => {
    const m = flatMap();
    const rb = new RailBuilder(m, prices);
    const t = m.tileXY(10, 10);
    rb.buildSingleRail(t, RailType.Rail, Track.X, true);
    const res = rb.buildSingleRail(t, RailType.Electric, Track.Y, true);
    expect(res.ok).toBe(true);
  });

  it('foundation charged on slope, once', () => {
    const m = flatMap(2);
    // Make NE incline at (10,10): raise N and E corners... corners N=(10,10), E=(10,11)
    m.setTileHeight(m.tileXY(10, 10), 3);
    m.setTileHeight(m.tileXY(10, 11), 3);
    const rb = new RailBuilder(m, prices);
    const t = m.tileXY(10, 10);
    // Y track on NE slope needs leveled foundation: +187
    const res = rb.buildSingleRail(t, RailType.Rail, Track.Y, true);
    expect(res.ok).toBe(true);
    expect(res.cost).toBe(187 + 75);
    // Adding Upper (valid on leveled per table[NE]): foundation unchanged → no extra 187
    const res2 = rb.buildSingleRail(t, RailType.Rail, Track.Upper, true);
    expect(res2.ok).toBe(true);
    expect(res2.cost).toBe(75);
    // Adding X (CROSS not in leveled table for NE): refused, like upstream
    const res3 = rb.buildSingleRail(t, RailType.Rail, Track.X, false);
    expect(res3.ok).toBe(false);
  });

  it('remove earns clear cost; empty tile reverts to clear', () => {
    const m = flatMap();
    const rb = new RailBuilder(m, prices);
    const t = m.tileXY(10, 10);
    rb.buildSingleRail(t, RailType.Rail, Track.X, true);
    rb.buildSingleRail(t, RailType.Rail, Track.Y, true);
    const r1 = rb.removeSingleRail(t, Track.X, true);
    expect(r1.ok).toBe(true);
    expect(r1.cost).toBe(-53);
    expect(m.getTileType(t)).toBe(TileType.Railway);
    rb.removeSingleRail(t, Track.Y, true);
    expect(m.getTileType(t)).toBe(TileType.Clear);
  });

  it('depot: flat build, encoding round-trips', () => {
    const m = flatMap();
    const rb = new RailBuilder(m, prices);
    const t = m.tileXY(12, 12);
    const res = rb.buildDepot(t, RailType.Rail, 2, 1, true);
    expect(res.ok).toBe(true);
    expect(res.cost).toBe(450); // PR_BUILD_DEPOT_TRAIN 600 → 450, free clear
    expect(getRailTileType(m, t)).toBe(RailTileType.Depot);
    expect(getDepotDirection(m, t)).toBe(2);
    expect(getRailType(m, t)).toBe(RailType.Rail);
  });
});

describe('bridges & tunnels', () => {
  it('CalcBridgeLenCostFactor fixture values (tunnelbridge_cmd.cpp:94-107)', () => {
    expect(calcBridgeLenCostFactor(0)).toBe(0);
    expect(calcBridgeLenCostFactor(1)).toBe(1);
    expect(calcBridgeLenCostFactor(2)).toBe(2);
    expect(calcBridgeLenCostFactor(3)).toBe(3); // 2+1
    expect(calcBridgeLenCostFactor(4)).toBe(5); // 2+1+2
    expect(calcBridgeLenCostFactor(5)).toBe(7); // 2+1+2+2
    expect(calcBridgeLenCostFactor(6)).toBe(10); // 2+1+2+2+3
  });

  it('builds a short wooden bridge over a valley', () => {
    const m = flatMap(2);
    // dig a valley at x=11..12 (heights 0 would flood; use 1)
    for (let y = 9; y <= 12; y++) {
      for (let x = 11; x <= 12; x++) {
        m.setTileHeight(m.tileXY(x, y), 1);
      }
    }
    const tf = new Terraformer(m, prices);
    const tb = new TunnelBridgeBuilder(m, prices, tf);
    const start = m.tileXY(10, 10);
    const end = m.tileXY(13, 10);
    const res = tb.buildBridge(start, end, 0, RailType.Rail, true);
    expect(res.ok).toBe(true);
    expect(res.cost).toBeGreaterThan(0);
    expect(isBridgeHead(m, start)).toBe(true);
    expect(isBridgeHead(m, end)).toBe(true);
  });

  it('digs a tunnel through a hand-built ridge', () => {
    const m = flatMap(2);
    // Ridge: corner columns x=12..13 at height 3 across a y-band.
    // Tile (11,y): corners N=2 W=3 E=2 S=3 → SLOPE_SW (rise +x).
    // Tile (13,y): corners N=3 W=2 E=3 S=2 → SLOPE_NE (complement). Dig +x.
    for (let y = 8; y <= 14; y++) {
      m.setTileHeight(m.tileXY(12, y), 3);
      m.setTileHeight(m.tileXY(13, y), 3);
    }
    const tf = new Terraformer(m, prices);
    const tb = new TunnelBridgeBuilder(m, prices, tf);
    const startTile = m.tileXY(11, 10);
    expect(m.tileSlope(startTile).slope).toBe(Slope.S | Slope.W);
    const res = tb.buildTunnel(startTile, RailType.Rail, true);
    expect(res.ok).toBe(true);
    expect(res.cost).toBeGreaterThan(0);
    expect(isTunnelHead(m, startTile)).toBe(true);
    expect(isTunnelHead(m, m.tileXY(13, 10))).toBe(true);
  });
});
