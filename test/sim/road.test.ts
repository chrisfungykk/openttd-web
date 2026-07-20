/**
 * Roads + road vehicles: build, bus network profit loop.
 */

import { beforeEach, describe, expect, it } from 'vitest';
import { Simulation } from '../../src/sim/simulation';
import { ClearGround, makeClear } from '../../src/sim/clear';
import { RoadBits, RvState, getRoadBits, isRoadTile, resetRvIds, RoadTileType, getRoadTileType } from '../../src/sim/road';
import { TileType } from '../../src/sim/map';
import { resetTrainIds } from '../../src/sim/train';

beforeEach(() => {
  resetTrainIds();
  resetRvIds();
});

function flatSim(): Simulation {
  const sim = new Simulation(0x7777, { mapSizeX: 128, mapSizeY: 128 });
  const s = sim.state;
  s.map.height.fill(2);
  for (let t = 0; t < s.map.size; t++) makeClear(s.map, t, ClearGround.Grass, 0);
  return sim;
}

describe('RoadBuilder', () => {
  it('builds X road with exact per-piece cost', () => {
    const sim = flatSim();
    const s = sim.state;
    const t = s.map.tileXY(10, 10);
    const res = s.roadBuilder.build(t, RoadBits.X, true);
    expect(res.ok).toBe(true);
    // PR_BUILD_ROAD 95 → 71 (floor 71.25); ×8>>3 = 71; 2 bits = 142
    expect(res.cost).toBe(142);
    expect(isRoadTile(s.map, t)).toBe(true);
    expect(getRoadBits(s.map, t)).toBe(RoadBits.X);
  });

  it('adds bits incrementally; removal reverts to clear', () => {
    const sim = flatSim();
    const s = sim.state;
    const t = s.map.tileXY(10, 10);
    s.roadBuilder.build(t, RoadBits.X, true);
    const res2 = s.roadBuilder.build(t, RoadBits.Y, true);
    expect(res2.ok).toBe(true);
    expect(getRoadBits(s.map, t)).toBe(RoadBits.All);
    s.roadBuilder.remove(t, RoadBits.All, true);
    expect(s.map.getTileType(t)).toBe(TileType.Clear);
  });

  it('depot builds on flat land', () => {
    const sim = flatSim();
    const s = sim.state;
    const t = s.map.tileXY(12, 12);
    const res = s.roadBuilder.buildDepot(t, 2, 1, true);
    expect(res.ok).toBe(true);
    expect(res.cost).toBe(375); // 500 → 375
    expect(getRoadTileType(s.map, t)).toBe(RoadTileType.Depot);
  });
});

describe('bus network profit loop', () => {
  it('bus hauls passengers between two bay stops and earns', () => {
    const sim = flatSim();
    const s = sim.state;
    const m = s.map;

    // Road line y=20 from x=8..30; depot at (8,19) attached; stops at 10 and 28
    for (let x = 8; x <= 30; x++) s.roadBuilder.build(m.tileXY(x, 20), RoadBits.X, true);
    // connect depot: road stub on (8,20) already; depot north of road at (8,19) facing SE(1)
    const depotT = m.tileXY(8, 19);
    s.roadBuilder.buildDepot(depotT, 1, s.nextDepotId++, true);
    // add connecting piece on road tile toward depot
    s.roadBuilder.build(m.tileXY(8, 20), RoadBits.NW, true);

    sim.commands.submit({ tick: 0, type: 'build_bay_stop', payload: { tile: m.tileXY(10, 20), truck: 0, dir: 0 } });
    sim.commands.submit({ tick: 0, type: 'build_bay_stop', payload: { tile: m.tileXY(28, 20), truck: 0, dir: 0 } });
    sim.run(1);

    const stops = [...s.stationManager.stations.values()].map((st) => st.id);
    expect(stops).toHaveLength(2);

    // Passenger generator at stop 1
    s.cargoGenerators.push({ stationId: stops[0]!, cargo: 'passengers', amountPerDay: 80 });

    sim.commands.submit({ tick: 1, type: 'buy_rv', payload: { depot: depotT, engine: 0 } });
    sim.commands.submit({ tick: 100, type: 'set_rv_stops', payload: { rv: 1, stops: `${stops[0]};${stops[1]}` } });

    // Let all build costs + RV purchase settle before measuring profit
    sim.run(600);
    const afterCosts = s.money;
    sim.run(15000);

    const rv = s.roadVehicles.vehicles.get(1)!;
    expect([RvState.Moving, RvState.AtStop]).toContain(rv.state);
    expect(s.money).toBeGreaterThan(afterCosts);
  });

  it('road network is replay-deterministic', () => {
    const run = (): string => {
      resetRvIds();
      resetTrainIds();
      const sim = flatSim();
      const s = sim.state;
      const m = s.map;
      for (let x = 8; x <= 30; x++) s.roadBuilder.build(m.tileXY(x, 20), RoadBits.X, true);
      const depotT = m.tileXY(8, 19);
      s.roadBuilder.buildDepot(depotT, 1, s.nextDepotId++, true);
      s.roadBuilder.build(m.tileXY(8, 20), RoadBits.NW, true);
      sim.commands.submit({ tick: 0, type: 'build_bay_stop', payload: { tile: m.tileXY(10, 20), truck: 0, dir: 0 } });
      sim.commands.submit({ tick: 0, type: 'build_bay_stop', payload: { tile: m.tileXY(28, 20), truck: 0, dir: 0 } });
      sim.commands.submit({ tick: 1, type: 'buy_rv', payload: { depot: depotT, engine: 0 } });
      sim.commands.submit({ tick: 100, type: 'set_rv_stops', payload: { rv: 1, stops: '1;2' } });
      const st1 = s.stationManager.stations.get(1);
      if (st1) s.cargoGenerators.push({ stationId: 1, cargo: 'passengers', amountPerDay: 80 });
      sim.run(6000);
      return sim.hash();
    };
    const a = run();
    const b = run();
    expect(a).toBe(b);
    expect(a).toMatchSnapshot();
  });
});
