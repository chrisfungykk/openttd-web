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
import { isRoadTile } from '../../src/sim/road';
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

  it('multi-tile houses are gated off by default (1x1 growth)', () => {
    const sim = flatSim();
    const m = sim.state.map;
    const tm = sim.state.townManager; // townBuildsEnabled stays false
    const town = tm.foundTown(m.tileXY(30, 30))!;
    grow(tm, town, 300);
    for (let t = 0; t < m.size; t++) {
      if (m.getTileType(t) !== TileType.House) continue;
      const spec = HOUSE_SPECS.find((h) => h.id === getHouseType(m, t));
      expect(spec?.size).toBe('1x1'); // off path never places multi-tile
    }
  });
});
