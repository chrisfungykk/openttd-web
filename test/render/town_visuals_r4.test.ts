/**
 * R4 — town visuals.
 *
 * R3 unlocked the house table; R4 draws what it unlocked. The parts worth
 * testing are the pure ones — which sprite row a stage picks, where a street
 * tree goes, how tall a bucket is — because the three.js half needs a GPU and
 * is covered on-device instead.
 *
 * The retro half is almost entirely wiring, and that is the point: the draw
 * table has carried four construction stages per house per tile-hash since
 * spec 10 (1760 rows) and we were only ever indexing the fourth. The sim change
 * in R3 is what made the other 1320 reachable.
 */

import { describe, expect, it } from 'vitest';
import { Simulation } from '../../src/sim/simulation';
import { ClearGround, makeClear } from '../../src/sim/clear';
import { TileType } from '../../src/sim/map';
import { houseDraw, tileHash2Bit } from '../../src/render/retro_ground';
import { streetTreePlacements, treeSpeciesForLandscape, TreeSpecies } from '../../src/render/trees';
import { lampPostPlacements } from '../../src/render/road';
import { makeRoadNormal, RoadBits } from '../../src/sim/road';
import { makeHouseTile, TOWN_HOUSE_COMPLETED } from '../../src/sim/town';

describe('retro house stages (R4)', () => {
  it('draws a different sprite for each construction stage', () => {
    // The stage indexes the low two bits of the draw-table row
    // (town_cmd.cpp:281). A house going up must not look finished.
    const rows = [0, 1, 2, 3].map((stage) => houseDraw(0x00, 4, 4, stage));
    for (const r of rows) expect(r).not.toBeNull();
    const buildings = rows.map((r) => r!.building);
    // Stages need not all differ (some houses reuse art between early stages),
    // but the finished one must differ from the first — that is the scaffolding.
    expect(buildings[0]).not.toBe(buildings[3]);
  });

  it('defaults to the completed stage, as GetHouseBuildingStage does', () => {
    expect(houseDraw(0x00, 4, 4)).toEqual(houseDraw(0x00, 4, 4, TOWN_HOUSE_COMPLETED));
  });

  it('clamps a stage outside 0..3 rather than indexing past the row', () => {
    // A NewGRF or a corrupted tile could hand us anything; the table is exactly
    // four stages wide and reading past it would silently draw another house.
    expect(houseDraw(0x00, 4, 4, 99)).toEqual(houseDraw(0x00, 4, 4, 3));
    expect(houseDraw(0x00, 4, 4, -5)).toEqual(houseDraw(0x00, 4, 4, 0));
  });

  it('varies by tile hash at neighbourhood scale, not per tile', () => {
    // Worth stating plainly, because it is easy to expect the opposite:
    // `TileHash` (tile_map.h:324) is built from `x >> 4`, `x >> 6`, `y >> 4`
    // and `y >> 6` — every shift discards the low four bits, so the hash is
    // **constant across any 16x16 block**. A terrace of one house spec really
    // is one repeated sprite in upstream too; variety along a street comes from
    // the mix of specs (which is what R3 restored), and the hash varies the
    // look between *neighbourhoods*.
    //
    // So sampling a few adjacent tiles can never show variation, and a test
    // that expected it would be pinning a bug rather than the behaviour.
    for (let x = 0; x < 16; x++) {
      for (let y = 0; y < 16; y++) {
        expect(tileHash2Bit(x, y)).toBe(tileHash2Bit(0, 0));
      }
    }

    // Across blocks it does move, and the draw row moves with it.
    const buckets = new Set<number>();
    const sprites = new Set<number>();
    for (let bx = 0; bx < 8; bx++) {
      for (let by = 0; by < 8; by++) {
        const x = bx * 16;
        const y = by * 16;
        buckets.add(tileHash2Bit(x, y));
        sprites.add(houseDraw(0x06, x, y, 3)!.building);
      }
    }
    expect(buckets.size).toBeGreaterThan(1);
    expect(sprites.size).toBeGreaterThan(1);
  });
});

describe('street trees (R4)', () => {
  function townish(): Simulation {
    const sim = new Simulation(1, { mapSizeX: 64, mapSizeY: 64 });
    const m = sim.state.map;
    m.height.fill(2);
    for (let t = 0; t < m.size; t++) makeClear(m, t, ClearGround.Grass, 0);
    return sim;
  }

  it('plants on the verge of a road tile that faces a house', () => {
    const sim = townish();
    const m = sim.state.map;
    // A road tile at (10,10) with a house to its north.
    makeRoadNormal(m, m.tileXY(10, 10), RoadBits.X, 0);
    makeHouseTile(m, m.tileXY(10, 9), 1, 0x06);

    const trees = streetTreePlacements(m);
    const here = trees.filter((t) => t.tile === m.tileXY(10, 10));
    expect(here).toHaveLength(1);
    // On the house side (−z) and pushed off the carriageway; nudged along the
    // street so it does not share a corner with the lamp post.
    expect(here[0]!.z).toBeLessThan(10.5);
    expect(here[0]!.x).toBeGreaterThan(10.5);
  });

  it('leaves country road bare', () => {
    const sim = townish();
    const m = sim.state.map;
    for (let x = 4; x < 20; x++) makeRoadNormal(m, m.tileXY(x, 30), RoadBits.X, 0);
    expect(streetTreePlacements(m)).toEqual([]);
  });

  it('plants at most one tree per tile, on alternating tiles', () => {
    const sim = townish();
    const m = sim.state.map;
    // A street with houses on both sides, the whole way along.
    for (let x = 4; x < 20; x++) {
      makeRoadNormal(m, m.tileXY(x, 30), RoadBits.X, 0);
      makeHouseTile(m, m.tileXY(x, 29), 1, 0x06);
      makeHouseTile(m, m.tileXY(x, 31), 1, 0x06);
    }
    const trees = streetTreePlacements(m);
    // One per tile at most...
    expect(new Set(trees.map((t) => t.tile)).size).toBe(trees.length);
    // ...and only half the tiles, so it reads as an avenue not a hedge.
    expect(trees.length).toBeGreaterThan(0);
    expect(trees.length).toBeLessThan(16);
  });

  it('takes the map\'s silhouette family, not the tile\'s', () => {
    // A street tree has no tile to read a tree type from — it is decoration
    // over a road tile — so the family comes from the landscape.
    expect(treeSpeciesForLandscape('temperate')).toBe(TreeSpecies.Temperate);
    expect(treeSpeciesForLandscape('arctic')).toBe(TreeSpecies.Arctic);
    expect(treeSpeciesForLandscape('toyland')).toBe(TreeSpecies.Toyland);
    // Tropic gets palms rather than cactus: a cactus-lined avenue is not what a
    // desert town looks like, and towns sit in the rainforest half anyway.
    expect(treeSpeciesForLandscape('tropic')).toBe(TreeSpecies.SubTropical);
  });

  it('never plants on a tile that is not road', () => {
    const sim = townish();
    const m = sim.state.map;
    makeRoadNormal(m, m.tileXY(10, 10), RoadBits.X, 0);
    makeHouseTile(m, m.tileXY(10, 9), 1, 0x06);
    for (const t of streetTreePlacements(m)) {
      expect(m.getTileType(t.tile)).toBe(TileType.Road);
    }
  });

  it('coexists with the lamp posts on the same street', () => {
    // Both read the same road tiles; a tree that displaced a lamp (or shared
    // its corner) would look like a mistake rather than a street.
    const sim = townish();
    const m = sim.state.map;
    for (let x = 4; x < 12; x++) {
      makeRoadNormal(m, m.tileXY(x, 30), RoadBits.X, 0);
      makeHouseTile(m, m.tileXY(x, 29), 1, 0x06);
    }
    const trees = streetTreePlacements(m);
    const lamps = lampPostPlacements(m);
    expect(trees.length).toBeGreaterThan(0);
    expect(lamps.length).toBeGreaterThan(0);
    for (const tree of trees) {
      for (const lamp of lamps) {
        if (lamp.tile !== tree.tile) continue;
        const d = Math.hypot(lamp.x - tree.x, lamp.z - tree.z);
        expect(d).toBeGreaterThan(0.1);
      }
    }
  });
});
