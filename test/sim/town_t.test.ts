/**
 * Track T oracles (opt-in town builds): T5 grid road layouts + T6 multi-tile
 * houses. Off by default (townBuildsEnabled) so growth stays byte-identical;
 * these tests turn it on. Spec docs/spec/10-towns.md (Track T).
 */
import { describe, it, expect } from 'vitest';
import { Simulation } from '../../src/sim';
import { ClearGround, makeClear } from '../../src/sim/clear';
import { getHouseType, houseFootprintTiles } from '../../src/sim/town';
import { HOUSE_SPECS } from '../../src/sim/data/houses';
import { isRoadTile, makeRoadNormal, RoadBits } from '../../src/sim/road';
import { makeCanal, isWaterTile } from '../../src/sim/water';
import { isBridgeHead, isRoadTunnelBridge, getOtherTunnelBridgeEnd } from '../../src/sim/tunnelbridge';
import { TileType } from '../../src/sim/map';

function flatSim(): Simulation {
  const sim = new Simulation(1);
  const m = sim.state.map;
  m.height.fill(2);
  for (let t = 0; t < m.size; t++) makeClear(m, t, ClearGround.Grass, 0);
  return sim;
}

// growTown is private — reach it for a deterministic, bounded grow.
function grow(tm: unknown, town: unknown, n: number): void {
  const g = (tm as { growTown(t: unknown): boolean }).growTown.bind(tm);
  for (let i = 0; i < n; i++) g(town);
}

function collectRoads(sim: Simulation): Set<number> {
  const m = sim.state.map;
  const s = new Set<number>();
  for (let t = 0; t < m.size; t++) if (isRoadTile(m, t)) s.add(t);
  return s;
}

describe('T5 — grid road layouts', () => {
  it('a 2×2-layout town builds new roads only on grid lines', () => {
    const sim = flatSim();
    const m = sim.state.map;
    const tm = sim.state.townManager;
    tm.townBuildsEnabled = true;
    const town = tm.foundTown(m.tileXY(30, 30))!;
    expect(town).toBeTruthy();
    town.layout = 2; // 2×2 grid (spacing 3)
    const before = collectRoads(sim);
    grow(tm, town, 400);
    const after = collectRoads(sim);
    const cx = m.tileX(town.xy);
    const cy = m.tileY(town.xy);
    const newRoads = [...after].filter((t) => !before.has(t));
    for (const rt of newRoads) {
      const dx = Math.abs(m.tileX(rt) - cx);
      const dy = Math.abs(m.tileY(rt) - cy);
      expect(dx % 3 === 0 || dy % 3 === 0).toBe(true);
    }
  });
});

describe('T6 — multi-tile houses', () => {
  it('houseFootprintTiles yields the W×H footprint (the multi-tile geometry)', () => {
    const sim = flatSim();
    const m = sim.state.map;
    const t = m.tileXY(10, 10);
    expect(houseFootprintTiles(m, t, '1x1')).toEqual([t]);
    expect(houseFootprintTiles(m, t, '1x2')).toEqual([t, m.tileXY(10, 11)]);
    expect(houseFootprintTiles(m, t, '2x1')).toEqual([t, m.tileXY(11, 10)]);
    expect(houseFootprintTiles(m, t, '2x2')).toEqual([
      m.tileXY(10, 10), m.tileXY(11, 10), m.tileXY(10, 11), m.tileXY(11, 11),
    ]);
    // off-map footprint → null (guards placement at the map edge)
    expect(houseFootprintTiles(m, m.tileXY(m.sizeX - 1, m.sizeY - 1), '2x2')).toBeNull();
  });

  /**
   * R3 (spec 102) replaced this test's subject.
   *
   * T6 put multi-tile houses behind `townBuildsEnabled` so the flag-off path
   * stayed byte-identical, and this test pinned that: with the flag off, every
   * house is 1x1. That gate is gone — it was one of the three filters keeping
   * ~23 of 110 house specs reachable and the skyline flat, and the phase exists
   * to remove it. The determinism argument it protected is handled instead by
   * rebaselining the worldgen fixtures, which is what a growth change is
   * supposed to cost.
   *
   * What is worth pinning now is the opposite: a town left to grow *does* build
   * something larger than 1x1, which is the visible result of the change.
   */
  it('a grown town places multi-tile houses', () => {
    const sim = flatSim();
    const m = sim.state.map;
    const tm = sim.state.townManager;
    const town = tm.foundTown(m.tileXY(30, 30))!;
    grow(tm, town, 300);

    const sizes = new Map<string, number>();
    for (let t = 0; t < m.size; t++) {
      if (m.getTileType(t) !== TileType.House) continue;
      const spec = HOUSE_SPECS.find((h) => h.id === getHouseType(m, t));
      if (spec) sizes.set(spec.size, (sizes.get(spec.size) ?? 0) + 1);
    }
    const multi = [...sizes].filter(([size]) => size !== '1x1').reduce((n, [, c]) => n + c, 0);
    expect(sizes.get('1x1') ?? 0).toBeGreaterThan(0);
    expect(multi).toBeGreaterThan(0);
  });
});

// tryGrowBridge is private — reach it for deterministic oracles.
function bridge(tm: unknown, town: unknown, near: number, dx: number, dy: number): boolean {
  const f = (tm as { tryGrowBridge(t: unknown, n: number, dx: number, dy: number): boolean }).tryGrowBridge;
  return f.call(tm, town, near, dx, dy);
}

// Carve a straight water channel from (x0..x1, y).
function channelX(sim: Simulation, x0: number, x1: number, y: number): void {
  const m = sim.state.map;
  for (let x = x0; x <= x1; x++) makeCanal(m, m.tileXY(x, y));
}

function clearAt(sim: Simulation, x: number, y: number): number {
  const m = sim.state.map;
  const t = m.tileXY(x, y);
  makeClear(m, t, ClearGround.Grass, 0);
  return t;
}

function countTunnelBridge(sim: Simulation): number {
  const m = sim.state.map;
  let n = 0;
  for (let t = 0; t < m.size; t++) if (m.getTileType(t) === TileType.TunnelBridge) n++;
  return n;
}

// The bridge fixtures are placed at row 50 — clear of the worldgen town road
// cluster around the map centre — and the head tiles are explicitly cleared, so
// the near head is Clear land exactly as growTown guarantees at the call site.
describe('T7 — town growth bridges', () => {
  it('bridges across a water channel (near/far become road bridge heads, span stays water)', () => {
    const sim = flatSim();
    const m = sim.state.map;
    const tm = sim.state.townManager;
    tm.townBuildsEnabled = true;
    const town = tm.foundTown(m.tileXY(30, 30))!;
    channelX(sim, 34, 36, 50); // 3-tile water gap
    const near = clearAt(sim, 33, 50);
    const far = clearAt(sim, 37, 50);

    expect(bridge(tm, town, near, 1, 0)).toBe(true);
    // Both ends are road bridge heads linked to each other.
    expect(isBridgeHead(m, near) && isRoadTunnelBridge(m, near)).toBe(true);
    expect(isBridgeHead(m, far) && isRoadTunnelBridge(m, far)).toBe(true);
    expect(getOtherTunnelBridgeEnd(m, near)).toBe(far);
    // The span is untouched water.
    for (let x = 34; x <= 36; x++) expect(isWaterTile(m, m.tileXY(x, 50))).toBe(true);
  });

  it('the length cap scales with population (pop 0 → max span 5)', () => {
    // Accept a 5-tile gap.
    const a = flatSim();
    const ta = a.state.townManager; ta.townBuildsEnabled = true;
    const townA = ta.foundTown(a.state.map.tileXY(30, 30))!; // population 0 → cap 5
    channelX(a, 34, 38, 50); // span 5 == cap
    expect(bridge(ta, townA, clearAt(a, 33, 50), 1, 0)).toBe(true);
    clearAt(a, 39, 50); // far landing

    // Reject a 6-tile gap.
    const b = flatSim();
    const tb = b.state.townManager; tb.townBuildsEnabled = true;
    const townB = tb.foundTown(b.state.map.tileXY(30, 30))!;
    channelX(b, 34, 39, 50); // span 6 > cap
    clearAt(b, 40, 50); // far landing (still rejected: probe exceeds the cap)
    expect(bridge(tb, townB, clearAt(b, 33, 50), 1, 0)).toBe(false);
    expect(countTunnelBridge(b)).toBe(0);
  });

  it('guards: no water beyond → false; far head occupied → false', () => {
    const sim = flatSim();
    const m = sim.state.map;
    const tm = sim.state.townManager; tm.townBuildsEnabled = true;
    const town = tm.foundTown(m.tileXY(30, 30))!;

    // (a) tile beyond the near head is dry land — nothing to bridge.
    expect(bridge(tm, town, clearAt(sim, 10, 50), 1, 0)).toBe(false);

    // (b) far landing tile is occupied (a road), not clear land → refused.
    channelX(sim, 34, 35, 50);
    makeRoadNormal(m, m.tileXY(36, 50), RoadBits.X, 1);
    expect(bridge(tm, town, clearAt(sim, 33, 50), 1, 0)).toBe(false);
  });

  it('gated off by default: growth beside water never builds a bridge', () => {
    const sim = flatSim();
    const m = sim.state.map;
    const tm = sim.state.townManager; // townBuildsEnabled stays false
    const town = tm.foundTown(m.tileXY(30, 30))!;
    // Carve a water channel right through the growth area.
    channelX(sim, 20, 40, 33);
    grow(tm, town, 500);
    expect(countTunnelBridge(sim)).toBe(0); // off path never reaches tryGrowBridge
  });
});
