/**
 * B7 oracles: airport layouts + opt-in terminal-capacity FSM depth.
 * Spec docs/spec/32-airports.md.
 */
import { describe, it, expect } from 'vitest';
import { Simulation } from '../../src/sim';
import { ClearGround, makeClear } from '../../src/sim/clear';
import { VState } from '../../src/sim/watervehicles';
import { AIRCRAFT_ENGINES } from '../../src/sim/data/water_air_engines';
import { AIRPORT_SPECS, airportCapacity } from '../../src/sim/data/airports';

function flatSim(): Simulation {
  const sim = new Simulation(1);
  const m = sim.state.map;
  m.height.fill(2);
  for (let t = 0; t < m.size; t++) makeClear(m, t, ClearGround.Grass, 0);
  sim.state.money = 50_000_000;
  return sim;
}

describe('airport layouts', () => {
  it('builds each type with its footprint + records the type', () => {
    const sim = flatSim();
    const wa = sim.state.waterAir;
    let x = 2;
    for (const spec of AIRPORT_SPECS) {
      const res = wa.buildAirport(x, 2, spec.id);
      expect(res.ok).toBe(true);
      expect(sim.state.stationManager.stations.get(res.stationId!)!.platformTiles).toHaveLength(
        spec.w * spec.h,
      );
      expect(wa.airportType.get(res.stationId!)).toBe(spec.id);
      x += spec.w + 1; // gap so footprints don't overlap
    }
  });

  it('airportCapacity = terminals + helipads (min 1)', () => {
    // Q1 renumbered these ids to upstream's AirportTypes (spec 93 §4):
    // International moved 3 → 4 and Heliport 5 → 2.
    expect(airportCapacity(0)).toBe(3); // Small 2+1
    expect(airportCapacity(4)).toBe(8); // International 6+2
    expect(airportCapacity(2)).toBe(1); // Heliport 0+1 → min 1
  });
});

describe('terminal-capacity FSM depth (opt-in)', () => {
  it('caps concurrently-parked aircraft at the airport capacity', () => {
    const sim = flatSim();
    const wa = sim.state.waterAir;
    wa.airportFsmDepthEnabled = true;
    const a = wa.buildAirport(2, 2, 5); // Heliport, capacity 1
    const b = wa.buildAirport(30, 30, 5); // Heliport, capacity 1
    const eng = AIRCRAFT_ENGINES[0]!.id;
    for (let i = 0; i < 3; i++) {
      const bought = wa.buyAircraft(a.stationId!, eng);
      wa.setAircraftStops(bought.planeId!, [a.stationId!, b.stationId!]);
    }

    let maxParkedAtB = 0;
    for (let t = 0; t < 4000; t++) {
      sim.tick();
      const parked = wa.aircraftAt(b.stationId!).filter((p) => p.state === VState.AtStop).length;
      if (parked > maxParkedAtB) maxParkedAtB = parked;
    }
    // At least one plane reached B, but never more than the capacity at once.
    expect(maxParkedAtB).toBeGreaterThanOrEqual(1);
    expect(maxParkedAtB).toBeLessThanOrEqual(airportCapacity(5));
  });
});
