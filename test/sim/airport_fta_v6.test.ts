/**
 * V6a — aircraft FTA integration. Under the opt-in `airportFtaEnabled` flag the
 * shared runway block (AIRPORT_BUSY, the real AirportBlocks engine primitive)
 * serialises takeoff/landing at a live airport, replacing the runwayBusy map.
 * Off by default ⇒ the determinism corpus is byte-identical (guarded hash).
 */

import { beforeEach, describe, expect, it } from 'vitest';
import { Simulation } from '../../src/sim/simulation';
import { saveGame, loadGame } from '../../src/sim/save';
import { Aircraft, VState, resetWaterAirIds } from '../../src/sim/watervehicles';
import { AIRCRAFT_ENGINES } from '../../src/sim/data/water_air_engines';
import { BLOCK_AIRPORT_BUSY, BLOCK_NONE } from '../../src/sim/data/airport_fta';

beforeEach(() => resetWaterAirIds());

const SPEC = AIRCRAFT_ENGINES[0]!;
const S = 100; // a shared airport station id

function twoPlanes(sim: Simulation): { a: Aircraft; b: Aircraft } {
  const wa = sim.state.waterAir;
  const a = new Aircraft(SPEC, S); // taking off from S
  a.state = VState.TakingOff; a.atStation = S; a.destStation = 200;
  const b = new Aircraft(SPEC, 200); // trying to land at S
  b.state = VState.Landing; b.atStation = 200; b.destStation = S;
  wa.aircraft.set(a.id, a);
  wa.aircraft.set(b.id, b);
  return { a, b };
}

describe('V6a aircraft FTA runway contention', () => {
  it('two planes serialise on the shared runway block (AIRPORT_BUSY)', () => {
    const sim = new Simulation(1);
    sim.state.waterAir.enableAirportFta();
    const { a, b } = twoPlanes(sim);
    // S3 (spec 57) changed *which* plane wins, and that is the point: a
    // departing plane now taxis to the runway through the graph (0→1→6→7 on
    // the country airfield) instead of claiming it instantly, so the landing
    // plane — which needs the runway immediately — takes it first. The
    // serialisation itself is what this test asserts.
    for (let i = 0; i < 4; i++) sim.state.waterAir.tick();
    expect(b.ftaHeld).toBe(BLOCK_AIRPORT_BUSY); // the lander holds the runway
    expect(b.cruiseProgress).toBeGreaterThan(0); // and is descending
    expect(a.ftaHeld).toBe(BLOCK_NONE);          // the departer waits...
    expect(a.cruiseProgress).toBe(0);            // ...and has not begun its roll
    // It is stuck at a node, not silently teleported past the contended block.
    expect(a.ftaWaited).toBeGreaterThan(0);
  });

  it('S3: the departing plane taxis through the graph before rolling', () => {
    const sim = new Simulation(1);
    sim.state.waterAir.enableAirportFta();
    const { a } = twoPlanes(sim);
    const startPos = a.ftaPos;
    sim.state.waterAir.tick();
    // One tick moves it one node and does *not* start the takeoff roll.
    expect(a.cruiseProgress).toBe(0);
    expect(a.ftaPos).not.toBe(startPos);
  });

  it('flag-off uses the legacy runwayBusy path (ftaHeld untouched)', () => {
    const sim = new Simulation(1);
    const { a } = twoPlanes(sim); // FTA NOT enabled
    sim.state.waterAir.tick();
    expect(a.cruiseProgress).toBe(1); // advanced via runwayBusy
    expect(a.ftaHeld).toBe(BLOCK_NONE); // FTA block model never touched
  });

  it('is replay-deterministic with the flag on', () => {
    const run = (): number[] => {
      resetWaterAirIds();
      const sim = new Simulation(7);
      sim.state.waterAir.enableAirportFta();
      const { a, b } = twoPlanes(sim);
      for (let i = 0; i < 5; i++) sim.state.waterAir.tick();
      return [a.cruiseProgress, a.ftaHeld, b.cruiseProgress, b.ftaHeld];
    };
    expect(run()).toEqual(run());
  });

  it('round-trips the FSM through save: held block + reservation restored', () => {
    const sim = new Simulation(3);
    sim.state.waterAir.enableAirportFta();
    const a = new Aircraft(SPEC, S);
    a.state = VState.TakingOff; a.atStation = S; a.destStation = 200;
    sim.state.waterAir.aircraft.set(a.id, a);
    // S3: three ticks to taxi 0→1→6→7; the runway is claimed on arrival at the
    // TAKEOFF node, not on the first tick.
    for (let i = 0; i < 3; i++) sim.state.waterAir.tick();
    expect(a.ftaHeld).toBe(BLOCK_AIRPORT_BUSY);

    const loaded = loadGame(saveGame(sim));
    const lwa = loaded.state.waterAir;
    expect(lwa.airportFtaEnabled).toBe(true);
    const la = [...lwa.aircraft.values()].find((p) => p.id === a.id)!;
    expect(la.ftaHeld).toBe(BLOCK_AIRPORT_BUSY);

    // The reservation was rebuilt: a fresh plane landing at S is still blocked.
    const c = new Aircraft(SPEC, 300);
    c.state = VState.Landing; c.atStation = 300; c.destStation = S;
    lwa.aircraft.set(c.id, c);
    lwa.tick();
    expect(c.cruiseProgress).toBe(0); // runway still held by A → circling
  });
});
