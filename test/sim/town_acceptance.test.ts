/**
 * House cargo-acceptance income gate (T1 item 4). A station accepts a town cargo
 * iff its catchment houses' cargo_acceptance sums to ≥ 8 (UpdateStationAcceptance,
 * station_cmd.cpp:634). Delivering pax/mail/goods to a non-accepting station pays
 * nothing. Opt-in behind vanilla towns → default fixtures byte-identical.
 */

import { beforeEach, describe, expect, it } from 'vitest';
import { Simulation } from '../../src/sim/simulation';
import { ClearGround, makeClear } from '../../src/sim/clear';
import { makeHouseTile } from '../../src/sim/town';
import { RoadBits, resetRvIds } from '../../src/sim/road';
import { resetTrainIds } from '../../src/sim/train';
import { resetWaterAirIds } from '../../src/sim/watervehicles';

beforeEach(() => { resetTrainIds(); resetRvIds(); resetWaterAirIds(); });

function flat(seed = 0xabc): Simulation {
  const sim = new Simulation(seed, { mapSizeX: 128, mapSizeY: 128 });
  const s = sim.state;
  s.map.height.fill(2);
  for (let t = 0; t < s.map.size; t++) makeClear(s.map, t, ClearGround.Grass, 0);
  return sim;
}

describe('station house-acceptance (T1 item 4)', () => {
  it('accepts passengers only when catchment houses sum ≥ 8', () => {
    const sim = flat();
    const s = sim.state;
    const m = s.map;
    const st = s.stationManager.register([m.tileXY(40, 40)]);
    expect(s.stationAcceptsTownCargo(st.id, 'passengers')).toBe(false); // no houses
    // House 0x06 (TOWN_HOUSES_1) accepts 4 passengers → one tile is below 8.
    makeHouseTile(m, m.tileXY(42, 40), 1, 0x06);
    expect(s.stationAcceptsTownCargo(st.id, 'passengers')).toBe(false); // 4 < 8
    makeHouseTile(m, m.tileXY(40, 42), 1, 0x06);
    expect(s.stationAcceptsTownCargo(st.id, 'passengers')).toBe(true); // 4 + 4 ≥ 8
  });

  it('a single office (accept 8) meets the threshold exactly', () => {
    const sim = flat();
    const s = sim.state;
    const st = s.stationManager.register([s.map.tileXY(40, 40)]);
    makeHouseTile(s.map, s.map.tileXY(41, 40), 1, 0x00); // TALL_OFFICE_BLOCK_1 accepts 8 pax
    expect(s.stationAcceptsTownCargo(st.id, 'passengers')).toBe(true);
  });

  it('houses outside the catchment radius do not count', () => {
    const sim = flat();
    const s = sim.state;
    const m = s.map;
    const st = s.stationManager.register([m.tileXY(40, 40)]);
    makeHouseTile(m, m.tileXY(40, 50), 1, 0x00); // 10 tiles away > CA_TRAIN(4)
    expect(s.stationAcceptsTownCargo(st.id, 'passengers')).toBe(false);
  });
});

/** Bus route delivering passengers to a destination, optional houses in its catchment. */
function busDeliverySim(vanilla: boolean, housesAtDest: boolean): Simulation {
  resetTrainIds();
  resetRvIds();
  resetWaterAirIds();
  const sim = flat(0x1357);
  const s = sim.state;
  const m = s.map;
  if (vanilla) s.enableVanillaTowns();
  for (let x = 8; x <= 40; x++) s.roadBuilder.build(m.tileXY(x, 20), RoadBits.X, true);
  const depotT = m.tileXY(8, 19);
  s.roadBuilder.buildDepot(depotT, 1, s.nextDepotId++, true);
  s.roadBuilder.build(m.tileXY(8, 20), RoadBits.NW, true);
  sim.commands.submit({ tick: 0, type: 'build_bay_stop', payload: { tile: m.tileXY(10, 20), truck: 0, dir: 0 } });
  sim.commands.submit({ tick: 0, type: 'build_bay_stop', payload: { tile: m.tileXY(38, 20), truck: 0, dir: 0 } });
  sim.run(1);
  const stops = [...s.stationManager.stations.values()].map((st) => st.id);
  s.cargoGenerators.push({ stationId: stops[0]!, cargo: 'passengers', amountPerDay: 80 });
  if (housesAtDest) {
    // Two offices in the destination bay-stop catchment, off the road (y=20).
    makeHouseTile(m, m.tileXY(38, 24), 1, 0x00);
    makeHouseTile(m, m.tileXY(37, 24), 1, 0x00);
  }
  sim.commands.submit({ tick: 1, type: 'buy_rv', payload: { depot: depotT, engine: 0 } });
  sim.commands.submit({ tick: 2, type: 'set_rv_stops', payload: { rv: 1, stops: `${stops[0]};${stops[1]}` } });
  return sim;
}

describe('acceptance income gate (T1 item 4)', () => {
  // NB: buy_rv is a queued command that reads the global vehicle-id counter, so
  // each sim must be built AND run to completion before the next is built.
  it('vanilla on: delivering to an accepting dest earns more than a non-accepting one', () => {
    const withHouses = busDeliverySim(true, true);
    withHouses.run(8000);
    const without = busDeliverySim(true, false);
    without.run(8000);
    expect(withHouses.state.money).toBeGreaterThan(without.state.money);
  });

  it('flag off pays a non-accepting delivery; flag on gates it to zero', () => {
    // Same scenario (no dest houses) — only the gate differs, so the flag-off
    // run (delivery pays) must out-earn the flag-on run (income gated to 0).
    const gated = busDeliverySim(true, false);
    gated.run(8000);
    const ungated = busDeliverySim(false, false);
    ungated.run(8000);
    expect(ungated.state.money).toBeGreaterThan(gated.state.money);
  });

  it('replay-deterministic with the acceptance gate on', () => {
    const run = (): string => { const sim = busDeliverySim(true, true); sim.run(6000); return sim.hash(); };
    expect(run()).toBe(run());
  });
});
