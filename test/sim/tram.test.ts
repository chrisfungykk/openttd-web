/**
 * Trams (P8b): tram-track infrastructure — tram bits (m3) stored independently of
 * road bits (m5). No default tram vehicles exist upstream (NewGRF-provided), so
 * this covers the track. Spec docs/spec/27-trams.md.
 */

import { beforeEach, describe, expect, it } from 'vitest';
import { Simulation } from '../../src/sim/simulation';
import { saveGame, loadGame } from '../../src/sim/save';
import { ClearGround, makeClear } from '../../src/sim/clear';
import { RoadBits, getRoadBits, getTramBits, hasTramTrack, isRoadTile } from '../../src/sim/road';
import { resetTrainIds } from '../../src/sim/train';
import { resetRvIds } from '../../src/sim/road';

beforeEach(() => {
  resetTrainIds();
  resetRvIds();
});

function flatSim(seed = 0x4444): Simulation {
  const sim = new Simulation(seed, { mapSizeX: 128, mapSizeY: 128 });
  const s = sim.state;
  s.map.height.fill(2);
  for (let t = 0; t < s.map.size; t++) makeClear(s.map, t, ClearGround.Grass, 0);
  return sim;
}

describe('trams (P8b)', () => {
  it('build_tram on clear land makes a tram-only road tile and charges cost', () => {
    const sim = flatSim();
    const s = sim.state;
    const t = s.map.tileXY(20, 20);
    const cost = s.roadBuilder.buildTram(t, RoadBits.X, false).cost;
    const moneyBefore = s.money;
    sim.commands.submit({ tick: 0, type: 'build_tram', payload: { tile: t, bits: RoadBits.X } });
    sim.run(1);
    expect(isRoadTile(s.map, t)).toBe(true);
    expect(hasTramTrack(s.map, t)).toBe(true);
    expect(getTramBits(s.map, t)).toBe(RoadBits.X);
    expect(getRoadBits(s.map, t)).toBe(RoadBits.None); // tram-only: no road bits
    expect(s.money).toBe(moneyBefore - cost);
  });

  it('road and tram bits coexist independently on one tile', () => {
    const sim = flatSim();
    const s = sim.state;
    const t = s.map.tileXY(30, 20);
    s.roadBuilder.build(t, RoadBits.X, true); // road bits
    s.roadBuilder.buildTram(t, RoadBits.X, true); // tram bits on the same tile
    expect(getRoadBits(s.map, t)).toBe(RoadBits.X);
    expect(getTramBits(s.map, t)).toBe(RoadBits.X);
  });

  it('tram costs more than plain road (ELRL multiplier)', () => {
    const sim = flatSim();
    const road = sim.state.roadBuilder.pieceCost();
    const tram = sim.state.roadBuilder.tramPieceCost();
    expect(tram).toBe(road * 2);
  });

  it('tram tiles round-trip through save (map arrays, hash-identical)', () => {
    const sim = flatSim();
    const t = sim.state.map.tileXY(20, 20);
    sim.commands.submit({ tick: 0, type: 'build_tram', payload: { tile: t, bits: RoadBits.Y } });
    sim.run(1);
    const loaded = loadGame(saveGame(sim));
    expect(getTramBits(loaded.state.map, t)).toBe(RoadBits.Y);
    expect(loaded.hash()).toBe(sim.hash());
  });
});
