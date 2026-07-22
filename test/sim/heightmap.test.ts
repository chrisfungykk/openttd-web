/**
 * E2 — PNG heightmap import + world-gen determinism.
 *
 * `applyHeightmap` is the pure (DOM-free) GreyscaleToMapHeights port; the app
 * decodes the PNG to a 0..255 grey array and hands it here. Oracles: the
 * grey→height scaling + nearest-neighbour resample + sea flooding, and that
 * TGP world-gen is a pure function of the seed.
 */

import { describe, expect, it } from 'vitest';
import { Simulation } from '../../src/sim/simulation';
import { applyHeightmap } from '../../src/sim/heightmap';
import { TileType } from '../../src/sim/map';

function blankMap(size = 64) {
  const sim = new Simulation(1, { mapSizeX: size, mapSizeY: size });
  return sim.state.map;
}

describe('E2 heightmap import', () => {
  it('grey 0 → sea level, grey 255 → heightmapHeight; scaled evenly', () => {
    const map = blankMap(64);
    // 1:1 image the size of the map, uniform mid-grey (128).
    const grey = new Uint8Array(64 * 64).fill(128);
    applyHeightmap(map, grey, 64, 64, { heightmapHeight: 10, freeformEdges: true });
    // heightmap.cpp:386: 1 + (128-1)*10/255 = 1 + 4 = 5. Sample an inner tile.
    const t = map.tileXY(32, 32);
    expect(map.tileHeight(t)).toBe(5);
  });

  it('a fully-black image floods to all-sea inner tiles', () => {
    const map = blankMap(64);
    const grey = new Uint8Array(32 * 32).fill(0); // black = height 0
    applyHeightmap(map, grey, 32, 32, { heightmapHeight: 15 });
    // Every inner flat z=0 clear tile converts to water.
    let water = 0;
    for (let t = 0; t < map.size; t++) if (map.getTileType(t) === TileType.Water) water++;
    expect(water).toBeGreaterThan(0);
    expect(map.getTileType(map.tileXY(32, 32))).toBe(TileType.Water);
  });

  it('white peak reaches the configured max height', () => {
    const map = blankMap(64);
    const grey = new Uint8Array(64 * 64).fill(255);
    applyHeightmap(map, grey, 64, 64, { heightmapHeight: 20 });
    // 1 + (255-1)*20/255 = 1 + 19 = 20.
    expect(map.tileHeight(map.tileXY(32, 32))).toBe(20);
  });

  it('is a pure function (same grey → identical heights)', () => {
    const grey = new Uint8Array(48 * 48);
    for (let i = 0; i < grey.length; i++) grey[i] = (i * 37) & 0xff;
    const a = blankMap(64); applyHeightmap(a, grey, 48, 48, { heightmapHeight: 12 });
    const b = blankMap(64); applyHeightmap(b, grey, 48, 48, { heightmapHeight: 12 });
    expect([...a.height]).toEqual([...b.height]);
  });
});

describe('E2 world-gen determinism per seed', () => {
  it('same seed → byte-identical generated world', () => {
    const g = (seed: number) => {
      const sim = new Simulation(seed, { mapSizeX: 128, mapSizeY: 128 });
      sim.generateWorld();
      return sim.hash();
    };
    expect(g(0xabc123)).toBe(g(0xabc123));
    expect(g(0xabc123)).not.toBe(g(0xdef456));
  });
});
