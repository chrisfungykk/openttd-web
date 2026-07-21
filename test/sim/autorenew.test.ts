/**
 * Autorenew (P11f): an old vehicle is renewed to a fresh one of the same engine
 * on a depot visit (NeedsAutorenewing, vehicle.cpp:156; autoreplace_cmd.cpp:302).
 * Opt-in; default off. Spec refs in train.ts.
 */

import { beforeEach, describe, expect, it } from 'vitest';
import { Simulation } from '../../src/sim/simulation';
import { saveGame, loadGame } from '../../src/sim/save';
import { ClearGround, makeClear } from '../../src/sim/clear';
import { RailType, Track } from '../../src/sim/rail';
import { resetTrainIds, TrainState } from '../../src/sim/train';
import { resetRvIds } from '../../src/sim/road';

const YEAR_TICKS = 366 * 74;

beforeEach(() => {
  resetTrainIds();
  resetRvIds();
});

/** Two depots on a straight track; a train travels A→B (no reversing needed). */
function depotLoop(): { sim: Simulation; depotA: number; depotB: number } {
  resetTrainIds();
  const sim = new Simulation(0x1357, { mapSizeX: 128, mapSizeY: 128 });
  const s = sim.state;
  s.map.height.fill(2);
  for (let t = 0; t < s.map.size; t++) makeClear(s.map, t, ClearGround.Grass, 0);
  const m = s.map;
  const depotA = m.tileXY(8, 20);
  const depotB = m.tileXY(21, 20);
  s.rail.buildDepot(depotA, RailType.Rail, 2, s.nextDepotId++, true); // exits +x
  s.rail.buildDepot(depotB, RailType.Rail, 0, s.nextDepotId++, true); // exits −x
  for (let x = 9; x <= 20; x++) s.rail.buildSingleRail(m.tileXY(x, 20), RailType.Rail, Track.X, true);
  sim.commands.submit({ tick: 0, type: 'buy_vehicle', payload: { depot: depotA, engine: 9 } });
  sim.run(2);
  s.trainManager.setOrders(1, [{ type: 'goto_depot', tile: depotB }]);
  return { sim, depotA, depotB };
}

describe('autorenew (P11f)', () => {
  it('NeedsAutorenewing gates on the enabled flag + age vs max_age', () => {
    const { sim } = depotLoop();
    const tm = sim.state.trainManager;
    const train = tm.trains.get(1)!;

    // Off by default → never renews, even when ancient.
    train.buildTick = -100 * YEAR_TICKS;
    expect(tm.needsAutorenew(train)).toBe(false);

    tm.enableAutorenew(0); // renew at max_age
    expect(tm.needsAutorenew(train)).toBe(true); // 100y old ≫ max_age

    train.buildTick = sim.state.tick; // brand new
    expect(tm.needsAutorenew(train)).toBe(false);
  });

  it('months threshold renews earlier (negative = before max_age)', () => {
    const { sim } = depotLoop();
    const tm = sim.state.trainManager;
    const train = tm.trains.get(1)!;
    const maxAgeDays = (train.parts[0]!.spec.baseLife) * 366;
    // Age the train to 300 days before max_age (inside the 12×30=360-day window,
    // outside the 0-month window).
    train.buildTick = sim.state.tick - (maxAgeDays - 300) * 74;
    tm.enableAutorenew(0); // at max_age → not yet
    expect(tm.needsAutorenew(train)).toBe(false);
    tm.enableAutorenew(-12); // 12 months (360 days) before → yes
    expect(tm.needsAutorenew(train)).toBe(true);
  });

  it('an old train visiting a depot is renewed (age reset)', () => {
    const { sim } = depotLoop();
    const tm = sim.state.trainManager;
    tm.enableAutorenew(0);
    const train = tm.trains.get(1)!;
    train.buildTick = -50 * YEAR_TICKS; // ancient before it reaches the depot
    // Run until it returns to the depot.
    let renewed = false;
    for (let i = 0; i < 6000 && !renewed; i++) {
      sim.run(1);
      if (train.state === TrainState.InDepot && train.buildTick > 0) renewed = true;
    }
    expect(renewed).toBe(true);
    expect(tm.needsAutorenew(train)).toBe(false); // young again
  });

  it('autorenew settings round-trip through save', () => {
    const { sim } = depotLoop();
    sim.state.trainManager.enableAutorenew(-6);
    const loaded = loadGame(saveGame(sim));
    expect(loaded.state.trainManager.autorenewEnabled).toBe(true);
    expect(loaded.state.trainManager.autorenewMonths).toBe(-6);
  });
});
