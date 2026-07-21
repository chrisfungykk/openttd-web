/**
 * P13c id-allocator bump on load. The vehicle id counters are module-global, so
 * after a mid-session load the allocators must resume past the loaded max —
 * otherwise a vehicle bought after loading reuses an existing id (the global-
 * counter gotcha surfaced by the T4 acceptance tests).
 */

import { beforeEach, describe, expect, it } from 'vitest';
import { Simulation } from '../../src/sim/simulation';
import { saveGame, loadGame } from '../../src/sim/save';
import { ClearGround, makeClear } from '../../src/sim/clear';
import { TileType } from '../../src/sim/map';
import { resetTrainIds } from '../../src/sim/train';
import { resetRvIds } from '../../src/sim/road';
import { resetWaterAirIds } from '../../src/sim/watervehicles';

beforeEach(() => { resetTrainIds(); resetRvIds(); resetWaterAirIds(); });

function build(): { sim: Simulation; dock: number; airport: number } {
  const sim = new Simulation(0xbee5, { mapSizeX: 128, mapSizeY: 128 });
  const s = sim.state;
  const m = s.map;
  m.height.fill(2);
  for (let t = 0; t < m.size; t++) makeClear(m, t, ClearGround.Grass, 0);
  for (let y = 40; y <= 60; y++) for (let x = 20; x <= 60; x++) {
    const t = m.tileXY(x, y);
    m.setTileHeight(t, 0);
    m.setTileType(t, TileType.Water);
    m.m5[t] = 0;
  }
  const d1 = s.waterAir.buildDock(m.tileXY(25, 50));
  const d2 = s.waterAir.buildDock(m.tileXY(55, 50));
  const ship = s.waterAir.buyShip(d1.stationId!, 0); // ship id 1
  s.waterAir.setShipStops(ship.shipId!, [d1.stationId!, d2.stationId!]);
  const a1 = s.waterAir.buildAirport(20, 90);
  const plane = s.waterAir.buyAircraft(a1.stationId!, 0); // aircraft id 1
  s.waterAir.setAircraftStops(plane.planeId!, [a1.stationId!]);
  return { sim, dock: d1.stationId!, airport: a1.stationId! };
}

describe('id-allocator bump on load (P13c)', () => {
  it('a ship bought after load gets a fresh id, not the loaded one', () => {
    const { sim, dock } = build();
    expect([...sim.state.waterAir.ships.keys()]).toEqual([1]);
    const bytes = saveGame(sim);
    resetWaterAirIds(); // simulate loading in a fresh session (counter at 1)
    const loaded = loadGame(bytes);
    const bought = loaded.state.waterAir.buyShip(dock, 0);
    expect(bought.ok).toBe(true);
    expect(bought.shipId).toBe(2); // not 1 — no collision with the loaded ship
    expect(loaded.state.waterAir.ships.has(1)).toBe(true); // original preserved
  });

  it('an aircraft bought after load gets a fresh id', () => {
    const { sim, airport } = build();
    expect([...sim.state.waterAir.aircraft.keys()]).toEqual([1]);
    const bytes = saveGame(sim);
    resetWaterAirIds();
    const loaded = loadGame(bytes);
    const bought = loaded.state.waterAir.buyAircraft(airport, 0);
    expect(bought.ok).toBe(true);
    expect(bought.planeId).toBe(2);
    expect(loaded.state.waterAir.aircraft.has(1)).toBe(true);
  });

  it('without the bump, a fresh-session load would reuse the ship id (regression guard)', () => {
    // Two ships (ids 1,2); after a fresh-session load the allocator must be at 3.
    const { sim, dock } = build();
    sim.state.waterAir.buyShip(dock, 0); // ship id 2
    const bytes = saveGame(sim);
    resetWaterAirIds();
    const loaded = loadGame(bytes);
    const bought = loaded.state.waterAir.buyShip(dock, 0);
    expect(bought.shipId).toBe(3); // bumped past the loaded max (2), no collision
  });

  it('load leaves the game hash-identical (bump touches only the allocator)', () => {
    const { sim } = build();
    sim.run(3000);
    const loaded = loadGame(saveGame(sim));
    expect(loaded.hash()).toBe(sim.hash());
  });
});
