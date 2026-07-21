/**
 * Save/load for road vehicles, ships, aircraft (P13c). These were hashed but not
 * saved — save→load previously dropped every non-train vehicle and diverged the
 * hash. The test is round-trip + continued-run hash equality.
 */

import { beforeEach, describe, expect, it } from 'vitest';
import { Simulation } from '../../src/sim/simulation';
import { saveGame, loadGame } from '../../src/sim/save';
import { ClearGround, makeClear } from '../../src/sim/clear';
import { TileType } from '../../src/sim/map';
import { RoadBits, resetRvIds } from '../../src/sim/road';
import { resetTrainIds } from '../../src/sim/train';
import { resetWaterAirIds } from '../../src/sim/watervehicles';

beforeEach(() => {
  resetTrainIds();
  resetRvIds();
  resetWaterAirIds();
});

function flatSim(seed = 0xcccc): Simulation {
  const sim = new Simulation(seed, { mapSizeX: 128, mapSizeY: 128 });
  const s = sim.state;
  s.map.height.fill(2);
  for (let t = 0; t < s.map.size; t++) makeClear(s.map, t, ClearGround.Grass, 0);
  return sim;
}

/** Build a bus route, a ship route, and an aircraft route in one sim. */
function build(): Simulation {
  const sim = flatSim();
  const s = sim.state;
  const m = s.map;

  // Bus route.
  for (let x = 8; x <= 30; x++) s.roadBuilder.build(m.tileXY(x, 20), RoadBits.X, true);
  const depotT = m.tileXY(8, 19);
  s.roadBuilder.buildDepot(depotT, 1, s.nextDepotId++, true);
  s.roadBuilder.build(m.tileXY(8, 20), RoadBits.NW, true);
  sim.commands.submit({ tick: 0, type: 'build_bay_stop', payload: { tile: m.tileXY(10, 20), truck: 0, dir: 0 } });
  sim.commands.submit({ tick: 0, type: 'build_bay_stop', payload: { tile: m.tileXY(28, 20), truck: 0, dir: 0 } });
  sim.run(1);
  const busStops = [...s.stationManager.stations.values()].map((st) => st.id);
  s.cargoGenerators.push({ stationId: busStops[0]!, cargo: 'passengers', amountPerDay: 80 });
  sim.commands.submit({ tick: 1, type: 'buy_rv', payload: { depot: depotT, engine: 0 } });
  sim.commands.submit({ tick: 2, type: 'set_rv_stops', payload: { rv: 1, stops: `${busStops[0]};${busStops[1]}` } });

  // Ship route on a lake.
  for (let y = 40; y <= 60; y++) for (let x = 20; x <= 60; x++) {
    const t = m.tileXY(x, y);
    m.setTileHeight(t, 0);
    m.setTileType(t, TileType.Water);
    m.m5[t] = 0;
  }
  const d1 = s.waterAir.buildDock(m.tileXY(25, 50));
  const d2 = s.waterAir.buildDock(m.tileXY(55, 50));
  s.cargoGenerators.push({ stationId: d1.stationId!, cargo: 'oil', amountPerDay: 60 });
  const ship = s.waterAir.buyShip(d1.stationId!, 0);
  s.waterAir.setShipStops(ship.shipId!, [d1.stationId!, d2.stationId!]);

  // Aircraft route.
  const a1 = s.waterAir.buildAirport(20, 90);
  const a2 = s.waterAir.buildAirport(90, 20);
  s.cargoGenerators.push({ stationId: a1.stationId!, cargo: 'passengers', amountPerDay: 120 });
  const plane = s.waterAir.buyAircraft(a1.stationId!, 0);
  s.waterAir.setAircraftStops(plane.planeId!, [a1.stationId!, a2.stationId!]);

  return sim;
}

describe('save/load road vehicles + ships + aircraft (P13c)', () => {
  it('all three vehicle types round-trip and continue hash-identical', () => {
    const sim = build();
    sim.run(6000);
    // Sanity: the scenario actually has one of each.
    expect(sim.state.roadVehicles.vehicles.size).toBe(1);
    expect(sim.state.waterAir.ships.size).toBe(1);
    expect(sim.state.waterAir.aircraft.size).toBe(1);

    const loaded = loadGame(saveGame(sim));
    expect(loaded.state.roadVehicles.vehicles.size).toBe(1);
    expect(loaded.state.waterAir.ships.size).toBe(1);
    expect(loaded.state.waterAir.aircraft.size).toBe(1);
    // Immediate + continued hash equality proves every field round-trips.
    expect(loaded.hash()).toBe(sim.hash());
    sim.run(4000);
    loaded.run(4000);
    expect(loaded.hash()).toBe(sim.hash());
  });

  it('a road vehicle preserves its exact per-vehicle state', () => {
    const sim = build();
    sim.run(6000);
    const loaded = loadGame(saveGame(sim));
    const a = sim.state.roadVehicles.vehicles.get(1)!;
    const b = loaded.state.roadVehicles.vehicles.get(1)!;
    expect(b.state).toBe(a.state);
    expect(b.pathIdx).toBe(a.pathIdx);
    expect(b.cargoAmount).toBe(a.cargoAmount);
    expect(b.stops).toEqual(a.stops);
    expect(b.spec.id).toBe(a.spec.id);
  });
});
