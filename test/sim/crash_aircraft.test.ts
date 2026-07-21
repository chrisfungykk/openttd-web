/**
 * Aircraft crashes (P4g) — opt-in MaybeCrashAirplane on landing (aircraft_cmd.cpp:
 * 1384). Default off → fixtures byte-identical; victims/cargo-loss/removal + a
 * dedicated crash RNG off the main stream. Seed 0xa1c00 crashes on the first
 * landing (found by searching the crash-RNG roll), so the crash path is testable
 * deterministically.
 */

import { beforeEach, describe, expect, it } from 'vitest';
import { Simulation } from '../../src/sim/simulation';
import { saveGame, loadGame } from '../../src/sim/save';
import { ClearGround, makeClear } from '../../src/sim/clear';
import { resetTrainIds } from '../../src/sim/train';
import { resetRvIds } from '../../src/sim/road';
import { resetWaterAirIds } from '../../src/sim/watervehicles';

beforeEach(() => { resetTrainIds(); resetRvIds(); resetWaterAirIds(); });

function airSim(seed: number, crashes: boolean): Simulation {
  resetWaterAirIds();
  const sim = new Simulation(seed, { mapSizeX: 128, mapSizeY: 128 });
  const s = sim.state;
  const m = s.map;
  m.height.fill(2);
  for (let t = 0; t < m.size; t++) makeClear(m, t, ClearGround.Grass, 0);
  const a1 = s.waterAir.buildAirport(20, 20);
  const a2 = s.waterAir.buildAirport(80, 20);
  s.cargoGenerators.push({ stationId: a1.stationId!, cargo: 'passengers', amountPerDay: 120 });
  if (crashes) s.enableAircraftCrashes();
  const plane = s.waterAir.buyAircraft(a1.stationId!, 0);
  s.waterAir.setAircraftStops(plane.planeId!, [a1.stationId!, a2.stationId!]);
  return sim;
}

describe('aircraft crashes (P4g)', () => {
  it('default off: a plane completes landings without crashing', () => {
    const sim = airSim(0xa1c00, false);
    sim.run(6000);
    const plane = [...sim.state.waterAir.aircraft.values()][0];
    // Either still flying its route or already delivered — never crashed.
    if (plane) expect(plane.crashed).toBe(false);
  });

  it('crashes enabled: the plane crashes on its first landing (seed 0xa1c00)', () => {
    const sim = airSim(0xa1c00, true);
    let crashed = false;
    let victims = -1;
    for (let i = 0; i < 6000 && !crashed; i++) {
      sim.run(1);
      const p = [...sim.state.waterAir.aircraft.values()][0];
      if (p?.crashed) { crashed = true; victims = p.victims; }
    }
    expect(crashed).toBe(true);
    expect(victims).toBeGreaterThanOrEqual(0);
  });

  it('a crashed plane loses its cargo and is removed after the rubble timer', () => {
    const sim = airSim(0xa1c00, true);
    // Advance until the crash, then confirm cargo cleared + eventual removal.
    for (let i = 0; i < 6000; i++) {
      sim.run(1);
      const p = [...sim.state.waterAir.aircraft.values()][0];
      if (p?.crashed) { expect(p.paxAboard).toBe(0); break; }
    }
    sim.run(6000); // rubble timer (crashCtr += 3/tick to 10000)
    expect(sim.state.waterAir.aircraft.size).toBe(0);
  });

  it('replay-deterministic with crashes enabled', () => {
    const run = (): string => { const sim = airSim(0xa1c00, true); sim.run(4000); return sim.hash(); };
    expect(run()).toBe(run());
  });

  it('crash state round-trips through save + continues hash-identical', () => {
    const sim = airSim(0xa1c00, true);
    // Stop just after the crash so crashed state is live.
    for (let i = 0; i < 6000; i++) { sim.run(1); if ([...sim.state.waterAir.aircraft.values()][0]?.crashed) break; }
    const loaded = loadGame(saveGame(sim));
    expect(loaded.state.waterAir.crashesEnabled).toBe(true);
    expect(loaded.hash()).toBe(sim.hash());
    sim.run(2000);
    loaded.run(2000);
    expect(loaded.hash()).toBe(sim.hash());
  });
});
