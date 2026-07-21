/**
 * Save/load completeness for opt-in + observational subsystems (P13b): the
 * quarterly ledger (P12c), per-vehicle timetable (P11e) + profit + breakdown
 * (P4c) state, the train-manager flags, and subsidies (P9c). The acid test is
 * continued-run hash equality: a loaded game must diverge from nothing.
 */

import { beforeEach, describe, expect, it } from 'vitest';
import { Simulation } from '../../src/sim/simulation';
import { saveGame, loadGame } from '../../src/sim/save';
import { ClearGround, makeClear } from '../../src/sim/clear';
import { RailType, Track } from '../../src/sim/rail';
import { resetTrainIds } from '../../src/sim/train';
import { resetRvIds } from '../../src/sim/road';

beforeEach(() => {
  resetTrainIds();
  resetRvIds();
});

/** Coal loop A→B, with opt-in subsystems toggled per opts. */
function coalLoop(opts: { timetables?: boolean; breakdowns?: boolean; subsidies?: boolean } = {}): Simulation {
  resetTrainIds();
  const sim = new Simulation(0x1357, { mapSizeX: 128, mapSizeY: 128 });
  const s = sim.state;
  s.map.height.fill(2);
  for (let t = 0; t < s.map.size; t++) makeClear(s.map, t, ClearGround.Grass, 0);
  const m = s.map;
  const depot = m.tileXY(8, 20);
  s.rail.buildDepot(depot, RailType.Rail, 2, s.nextDepotId++, true);
  const stA = s.stationManager.build(10, 20, 0, 1, 3, RailType.Rail, true);
  const stB = s.stationManager.build(40, 20, 0, 1, 3, RailType.Rail, true);
  s.rail.buildSingleRail(m.tileXY(9, 20), RailType.Rail, Track.X, true);
  for (let x = 13; x <= 39; x++) s.rail.buildSingleRail(m.tileXY(x, 20), RailType.Rail, Track.X, true);
  s.cargoGenerators.push({ stationId: stA.stationId!, cargo: 'coal', amountPerDay: 100 });
  if (opts.timetables) s.trainManager.enableTimetables();
  if (opts.breakdowns) s.trainManager.enableBreakdowns(s.seed);
  if (opts.subsidies) s.enableSubsidies();
  sim.commands.submit({ tick: 0, type: 'buy_vehicle', payload: { depot, engine: 9 } });
  sim.commands.submit({ tick: 1, type: 'buy_vehicle', payload: { depot, engine: 29, train: 1 } });
  sim.run(3);
  const orders = opts.timetables
    ? [
        { type: 'goto_station' as const, tile: stA.stationId!, travelTime: 300, waitTime: 80 },
        { type: 'goto_station' as const, tile: stB.stationId!, travelTime: 300, waitTime: 80 },
      ]
    : [
        { type: 'goto_station' as const, tile: stA.stationId! },
        { type: 'goto_station' as const, tile: stB.stationId! },
      ];
  s.trainManager.setOrders(1, orders);
  if (opts.timetables) s.trainManager.setTimetableStart([1], 500);
  return sim;
}

/** Save mid-run, load, then run both forward `more` ticks; hashes must match. */
function continuedHashMatches(opts: Parameters<typeof coalLoop>[0], warm: number, more: number): boolean {
  const sim = coalLoop(opts);
  sim.run(warm);
  const bytes = saveGame(sim);
  const loaded = loadGame(bytes);
  // Immediate post-load hash equality.
  if (sim.hash() !== loaded.hash()) return false;
  sim.run(more);
  loaded.run(more);
  return sim.hash() === loaded.hash();
}

describe('save/load subsystem completeness (P13b)', () => {
  it('timetables: state round-trips and continued play stays hash-identical', () => {
    const sim = coalLoop({ timetables: true });
    sim.run(8000);
    const loaded = loadGame(saveGame(sim));
    const a = sim.state.trainManager.trains.get(1)!;
    const b = loaded.state.trainManager.trains.get(1)!;
    expect(loaded.state.trainManager.timetablesEnabled).toBe(true);
    expect(b.latenessCounter).toBe(a.latenessCounter);
    expect(b.currentOrderTime).toBe(a.currentOrderTime);
    expect(b.timetableStarted).toBe(a.timetableStarted);
    expect(continuedHashMatches({ timetables: true }, 8000, 4000)).toBe(true);
  });

  it('breakdowns: RNG + per-train state round-trip → continued rolls identical', () => {
    const sim = coalLoop({ breakdowns: true });
    sim.run(9000);
    const loaded = loadGame(saveGame(sim));
    expect(loaded.state.trainManager.breakdownsEnabled).toBe(true);
    expect(loaded.state.trainManager.trains.get(1)!.breakdown).toEqual(
      sim.state.trainManager.trains.get(1)!.breakdown,
    );
    expect(continuedHashMatches({ breakdowns: true }, 9000, 6000)).toBe(true);
  });

  it('ledger: quarterly history survives a round-trip (rating preserved)', () => {
    const sim = coalLoop();
    sim.run(20000); // several quarters
    const loaded = loadGame(saveGame(sim));
    expect(loaded.state.ledger.numValid).toBe(sim.state.ledger.numValid);
    expect(loaded.state.ledger.old).toEqual(sim.state.ledger.old);
    expect(loaded.state.performanceRating().total).toBe(sim.state.performanceRating().total);
  });

  it('subsidies: offers + dedicated RNG round-trip → continued play identical', () => {
    const sim = coalLoop({ subsidies: true });
    sim.run(20000);
    const loaded = loadGame(saveGame(sim));
    expect(loaded.state.subsidyManager).not.toBeNull();
    expect(loaded.state.subsidyManager!.subsidies).toEqual(sim.state.subsidyManager!.subsidies);
    expect(continuedHashMatches({ subsidies: true }, 20000, 8000)).toBe(true);
  });

  it('all subsystems on together: full round-trip stays hash-identical', () => {
    expect(continuedHashMatches({ timetables: true, breakdowns: true, subsidies: true }, 12000, 6000)).toBe(true);
  });
});
