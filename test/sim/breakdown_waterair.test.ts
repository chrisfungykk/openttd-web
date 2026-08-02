/**
 * Breakdowns wired into ships + aircraft (P4f): opt-in, dedicated RNG, ships get
 * the reliability bonus, replay-deterministic, save round-trips. Reuses the P4b
 * breakdown engine — mirrors the train (P4c) / road-vehicle (P4e) wiring.
 */

import { beforeEach, describe, expect, it } from 'vitest';
import { Simulation } from '../../src/sim/simulation';
import { saveGame, loadGame } from '../../src/sim/save';
import { ClearGround, makeClear } from '../../src/sim/clear';
import { TileType } from '../../src/sim/map';
import { resetTrainIds } from '../../src/sim/train';
import { resetRvIds } from '../../src/sim/road';
import { resetWaterAirIds, VState } from '../../src/sim/watervehicles';

beforeEach(() => {
  resetTrainIds();
  resetRvIds();
  resetWaterAirIds();
});

/** A ship route on a lake + an aircraft route between two airports. */
function waterAirSim(enableBreakdowns: boolean): Simulation {
  resetWaterAirIds();
  const sim = new Simulation(0x2468, { mapSizeX: 128, mapSizeY: 128 });
  const s = sim.state;
  const m = s.map;
  m.height.fill(2);
  for (let t = 0; t < m.size; t++) makeClear(m, t, ClearGround.Grass, 0);

  // Lake for the ship.
  for (let y = 40; y <= 60; y++) for (let x = 20; x <= 60; x++) {
    const t = m.tileXY(x, y);
    m.setTileHeight(t, 0);
    m.setTileType(t, TileType.Water);
    m.m5[t] = 0;
  }
  const d1 = s.waterAir.buildDock(m.tileXY(25, 50));
  const d2 = s.waterAir.buildDock(m.tileXY(55, 50));
  s.cargoGenerators.push({ stationId: d1.stationId!, cargo: 'oil', amountPerDay: 60 });

  const a1 = s.waterAir.buildAirport(20, 90);
  const a2 = s.waterAir.buildAirport(90, 20);
  s.cargoGenerators.push({ stationId: a1.stationId!, cargo: 'passengers', amountPerDay: 120 });

  if (enableBreakdowns) s.waterAir.enableBreakdowns(s.seed);

  const ship = s.waterAir.buyShip(d1.stationId!, 0);
  s.waterAir.setShipStops(ship.shipId!, [d1.stationId!, d2.stationId!]);
  const plane = s.waterAir.buyAircraft(a1.stationId!, 0);
  s.waterAir.setAircraftStops(plane.planeId!, [a1.stationId!, a2.stationId!]);
  return sim;
}

describe('ship + aircraft breakdowns (P4f)', () => {
  it('default: no breakdown state, behaviour unchanged', () => {
    const sim = waterAirSim(false);
    sim.run(2000);
    expect([...sim.state.waterAir.ships.values()][0]!.breakdown).toBeNull();
    expect([...sim.state.waterAir.aircraft.values()][0]!.breakdown).toBeNull();
  });

  it('enabling breakdowns initialises state; ships get the reliability bonus', () => {
    const sim = waterAirSim(true);
    sim.run(300);
    const ship = [...sim.state.waterAir.ships.values()][0]!;
    const plane = [...sim.state.waterAir.aircraft.values()][0]!;
    expect(ship.breakdown).not.toBeNull();
    expect(plane.breakdown).not.toBeNull();
    // K5: the +0x6666 ship bonus applies only to the breakdown-roll comparison
    // (vehicle.cpp:1313), not the stored/displayed reliability — see breakdown_k5.
    expect(ship.breakdown!.reliability).toBeGreaterThan(0x6000);
  });

  it('a low-reliability ship breaks down and stops', () => {
    const sim = waterAirSim(true);
    sim.run(300);
    const ship = [...sim.state.waterAir.ships.values()][0]!;
    ship.breakdown!.reliability = 0; // force frequent failures
    let sawStopped = false;
    for (let i = 0; i < 8000 && !sawStopped; i++) {
      sim.run(1);
      if (ship.breakdownFlag && ship.curSpeed === 0 && ship.state === VState.Moving) sawStopped = true;
    }
    expect(sawStopped).toBe(true);
    expect(ship.breakdown!.breakdownsSinceService).toBeGreaterThan(0);
  });

  it('servicing resets the breakdown counter', () => {
    const sim = waterAirSim(true);
    sim.run(300);
    const ship = [...sim.state.waterAir.ships.values()][0]!;
    ship.breakdown!.breakdownsSinceService = 5;
    sim.state.waterAir.serviceShip(ship.id);
    expect(ship.breakdown!.breakdownsSinceService).toBe(0);
  });

  it('replay-deterministic with breakdowns enabled', () => {
    const run = (): string => {
      const sim = waterAirSim(true);
      sim.run(6000);
      return sim.hash();
    };
    expect(run()).toBe(run());
  });

  it('breakdown state round-trips through save + continues hash-identical', () => {
    const sim = waterAirSim(true);
    sim.run(4000);
    const loaded = loadGame(saveGame(sim));
    expect(loaded.state.waterAir.breakdownsEnabled).toBe(true);
    expect([...loaded.state.waterAir.ships.values()][0]!.breakdown).toEqual(
      [...sim.state.waterAir.ships.values()][0]!.breakdown,
    );
    expect(loaded.hash()).toBe(sim.hash());
    sim.run(3000);
    loaded.run(3000);
    expect(loaded.hash()).toBe(sim.hash());
  });
});
