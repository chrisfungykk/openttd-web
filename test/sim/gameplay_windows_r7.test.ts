/**
 * R7 (spec 106) — the sim half of the gameplay windows.
 *
 * Two of R7's windows needed state the simulation was not keeping (the cargo
 * histories), and three of its buttons needed commands that did not exist (the
 * per-part sell, the sell-chain flag, the service-only depot order). Those are
 * what this file covers; the pure UI models are in `test/ui/`.
 */

import { describe, expect, it } from 'vitest';
import { Simulation } from '../../src/sim/simulation';
import { ClearGround, makeClear } from '../../src/sim/clear';
import { TrainState } from '../../src/sim/train';
import { Industry } from '../../src/sim/industry';
import { TOWN_HISTORY_RECORDS } from '../../src/sim/town';
import { saveGame, loadGame } from '../../src/sim/save';

function flatSim(seed = 0x71): Simulation {
  const sim = new Simulation(seed, { mapSizeX: 64, mapSizeY: 64 });
  const s = sim.state;
  s.map.height.fill(2);
  for (let t = 0; t < s.map.size; t++) makeClear(s.map, t, ClearGround.Grass, 0);
  return sim;
}

/** A train of `n` parts sitting in a depot. */
function depotTrain(sim: Simulation, n = 3): { depot: number; trainId: number } {
  const s = sim.state;
  const depot = s.map.tileXY(10, 10);
  s.rail.buildDepot(depot, 0, 2, 0, true);
  const built = s.trainManager.buyVehicle(depot, 0);
  const trainId = built.trainId!;
  for (let i = 1; i < n; i++) s.trainManager.buyVehicle(depot, 0, trainId);
  return { depot, trainId };
}

const submit = (
  sim: Simulation, type: string, payload: Record<string, number | string>,
): void => {
  sim.commands.submit({ tick: sim.state.tick, type, payload });
  sim.tick();
};

describe('per-part sell + sell chain (spec 106 §4)', () => {
  it('sells exactly one part, leaving the rest of the consist', () => {
    const sim = flatSim();
    const { trainId } = depotTrain(sim, 3);
    const before = sim.state.trainManager.trains.get(trainId)!.parts.length;
    const res = sim.state.trainManager.sellRailVehicle(trainId, 1, false);
    expect(res.ok).toBe(true);
    expect(res.refund).toBeGreaterThan(0);
    expect(sim.state.trainManager.trains.get(trainId)!.parts).toHaveLength(before - 1);
  });

  it('sell-chain takes the part and everything behind it', () => {
    // depot_gui.cpp:1109 — one boolean decides how much of the chain goes.
    const sim = flatSim();
    const { trainId } = depotTrain(sim, 4);
    const res = sim.state.trainManager.sellRailVehicle(trainId, 1, true);
    expect(res.ok).toBe(true);
    expect(sim.state.trainManager.trains.get(trainId)!.parts).toHaveLength(1);
  });

  it('deletes the train when the chain sell empties it', () => {
    const sim = flatSim();
    const { trainId } = depotTrain(sim, 3);
    sim.state.trainManager.sellRailVehicle(trainId, 0, true);
    expect(sim.state.trainManager.trains.has(trainId)).toBe(false);
  });

  it('refuses a train that is not in the depot', () => {
    // Same guard as `moveRailVehicle`, for the same reason: a moving train is
    // not a thing you can take a wagon off.
    const sim = flatSim();
    const { trainId } = depotTrain(sim, 2);
    const train = sim.state.trainManager.trains.get(trainId)!;
    train.state = TrainState.Moving;
    const res = sim.state.trainManager.sellRailVehicle(trainId, 0, false);
    expect(res.ok).toBe(false);
    expect(res.error).toBe('not-in-depot');
    expect(train.parts.length).toBeGreaterThan(0);
  });

  it('refuses an out-of-range index and an unknown train', () => {
    const sim = flatSim();
    const { trainId } = depotTrain(sim, 2);
    expect(sim.state.trainManager.sellRailVehicle(trainId, 9, false).ok).toBe(false);
    expect(sim.state.trainManager.sellRailVehicle(4242, 0, false).ok).toBe(false);
  });

  it('is reachable as a command and pays the refund into the company', () => {
    const sim = flatSim();
    const { trainId } = depotTrain(sim, 3);
    const before = sim.state.money;
    submit(sim, 'sell_rail_vehicle', { train: trainId, index: 1, chain: 0 });
    expect(sim.state.money).toBeGreaterThan(before);
    expect(sim.state.trainManager.trains.get(trainId)!.parts).toHaveLength(2);
  });

  it('defaults to a single-part sell when the chain flag is absent', () => {
    // The payload default matters: an omitted flag must not sell the chain.
    const sim = flatSim();
    const { trainId } = depotTrain(sim, 3);
    submit(sim, 'sell_rail_vehicle', { train: trainId, index: 1 });
    expect(sim.state.trainManager.trains.get(trainId)!.parts).toHaveLength(2);
  });
});

describe('service-only depot orders (spec 106 §8)', () => {
  it('marks the inserted order when asked, and not otherwise', () => {
    const sim = flatSim();
    const { trainId } = depotTrain(sim, 1);
    const tm = sim.state.trainManager;

    tm.sendToDepot(trainId);
    expect(tm.trains.get(trainId)!.orders[0]!.serviceOnly).toBeUndefined();

    const sim2 = flatSim();
    const b = depotTrain(sim2, 1);
    sim2.state.trainManager.sendToDepot(b.trainId, true);
    expect(sim2.state.trainManager.trains.get(b.trainId)!.orders[0]!.serviceOnly).toBe(true);
  });

  it('leaves the default order shape untouched — the replay corpus depends on it', () => {
    // The flag is additive and absent by default; an order without it must be
    // byte-identical to the one this always produced.
    const sim = flatSim();
    const { trainId, depot } = depotTrain(sim, 1);
    sim.state.trainManager.sendToDepot(trainId);
    expect(sim.state.trainManager.trains.get(trainId)!.orders[0])
      .toEqual({ type: 'goto_depot', tile: depot });
  });

  it('passes the service flag through the command', () => {
    const sim = flatSim();
    const { trainId } = depotTrain(sim, 1);
    submit(sim, 'vehicle_send_to_depot', { id: trainId, service: 1 });
    expect(sim.state.trainManager.trains.get(trainId)!.orders[0]!.serviceOnly).toBe(true);
  });
});

describe('industry production history (spec 106 §2)', () => {
  it('closes a month for every industry, including idle ones', () => {
    // An industry that produced nothing this month still has a graph; skipping
    // it would leave a stale month sitting at history[0].
    const sim = flatSim();
    const im = sim.state.industryManager;
    im.generate(4);
    const before = [...im.industries.values()].map((i) => i.history.length);
    im.monthlyUpdate();
    const after = [...im.industries.values()].map((i) => i.history.length);
    expect(after.length).toBeGreaterThan(0);
    after.forEach((n, i) => expect(n).toBe((before[i] ?? 0) + 1));
  });

  it('bounds the history at HISTORY_RECORDS', () => {
    const sim = flatSim();
    const im = sim.state.industryManager;
    im.generate(1);
    const ind = [...im.industries.values()][0];
    if (!ind) return;
    for (let i = 0; i < Industry.HISTORY_RECORDS + 8; i++) ind.closeMonth();
    expect(ind.history).toHaveLength(Industry.HISTORY_RECORDS);
  });

  it('resets the accumulators after closing, so a month is not counted twice', () => {
    const sim = flatSim();
    const im = sim.state.industryManager;
    im.generate(1);
    const ind = [...im.industries.values()][0];
    if (!ind) return;
    ind.producedThisMonth[0] = 40;
    ind.transportedThisMonth[0] = 25;
    ind.closeMonth();
    expect(ind.history[0]![0]).toEqual({ produced: 40, transported: 25 });
    expect(ind.producedThisMonth[0]).toBe(0);
    expect(ind.transportedThisMonth[0]).toBe(0);
    ind.closeMonth();
    // The second close records an empty month, not a repeat of the first.
    expect(ind.history[0]![0]).toEqual({ produced: 0, transported: 0 });
    expect(ind.history[1]![0]).toEqual({ produced: 40, transported: 25 });
  });

  it('keeps one record per produced cargo', () => {
    const sim = flatSim();
    const im = sim.state.industryManager;
    im.generate(6);
    for (const ind of im.industries.values()) {
      ind.closeMonth();
      expect(ind.history[0]).toHaveLength(ind.produces.length);
    }
  });
});

describe('town cargo supply history (spec 106 §1)', () => {
  it('rolls the month and bounds the history', () => {
    const sim = flatSim();
    const tm = sim.state.townManager;
    tm.generateTowns(2);
    const town = [...tm.towns.values()][0];
    if (!town) return;
    for (let i = 0; i < TOWN_HISTORY_RECORDS + 5; i++) {
      town.suppliedThisMonth.set('passengers', { production: i, transported: 0 });
      tm.authorityMonthly();
    }
    expect(town.suppliedHistory).toHaveLength(TOWN_HISTORY_RECORDS);
    // Newest first: [0] is the month just closed.
    expect(town.suppliedHistory[0]!.get('passengers')!.production)
      .toBe(TOWN_HISTORY_RECORDS + 4);
  });

  it('starts each month empty', () => {
    const sim = flatSim();
    const tm = sim.state.townManager;
    tm.generateTowns(1);
    const town = [...tm.towns.values()][0];
    if (!town) return;
    town.suppliedThisMonth.set('mail', { production: 7, transported: 3 });
    tm.authorityMonthly();
    expect(town.suppliedThisMonth.size).toBe(0);
  });

  it('does not alias a closed month with the open one', () => {
    // The rollover moves the map rather than copying it, so nothing may reach
    // back into a closed month and change it.
    const sim = flatSim();
    const tm = sim.state.townManager;
    tm.generateTowns(1);
    const town = [...tm.towns.values()][0];
    if (!town) return;
    town.suppliedThisMonth.set('coal', { production: 10, transported: 4 });
    tm.authorityMonthly();
    town.suppliedThisMonth.set('coal', { production: 99, transported: 99 });
    expect(town.suppliedHistory[0]!.get('coal')).toEqual({ production: 10, transported: 4 });
  });

  it('is kept whether or not the New Towns flag is on', () => {
    // It is observational history for a graph, not the T2 growth input — a
    // flag that changes what a graph shows is a different thing from one that
    // changes how a town grows.
    const sim = flatSim();
    const tm = sim.state.townManager;
    expect(tm.newTownsEnabled).toBe(false);
    tm.generateTowns(1);
    const town = [...tm.towns.values()][0];
    if (!town) return;
    town.suppliedThisMonth.set('passengers', { production: 5, transported: 1 });
    tm.authorityMonthly();
    expect(town.suppliedHistory).toHaveLength(1);
  });
});

describe('save round-trip (spec 106 §1, §2 — save v17)', () => {
  it('carries both histories across a save and load', () => {
    // R3 shipped a bug in exactly this shape: two new town fields that the sim
    // maintained and the save quietly dropped, so a continued game diverged
    // from the one that was saved. These are observational rather than
    // simulated, so the failure would be a graph that empties on load —
    // quieter, and just as wrong.
    const sim = new Simulation(0x77, { mapSizeX: 64, mapSizeY: 64 });
    const s = sim.state;
    s.townManager.generateTowns(2);
    s.industryManager.generate(3);

    const town = [...s.townManager.towns.values()][0]!;
    town.suppliedThisMonth.set('passengers', { production: 12, transported: 5 });
    s.townManager.authorityMonthly();          // closes the month
    town.suppliedThisMonth.set('mail', { production: 3, transported: 1 });

    const ind = [...s.industryManager.industries.values()][0]!;
    ind.producedThisMonth[0] = 9;
    ind.closeMonth();
    ind.producedThisMonth[0] = 4;

    const back = loadGame(saveGame(sim));

    const t2 = [...back.state.townManager.towns.values()].find((x) => x.id === town.id)!;
    expect(t2.suppliedHistory[0]!.get('passengers')).toEqual({ production: 12, transported: 5 });
    // The *open* month has to survive too — a load mid-month must not lose it.
    expect(t2.suppliedThisMonth.get('mail')).toEqual({ production: 3, transported: 1 });

    const i2 = [...back.state.industryManager.industries.values()].find((x) => x.id === ind.id)!;
    expect(i2.history[0]![0]!.produced).toBe(9);
    expect(i2.producedThisMonth[0]).toBe(4);
  });

  it('loads a save that predates the histories with empty ones', () => {
    // v16 and older carry no history. Empty is the correct answer, not merely a
    // tolerable one: the graph then fills from the load point, which is what a
    // town nobody has been watching should show.
    const sim = new Simulation(0x78, { mapSizeX: 64, mapSizeY: 64 });
    sim.state.townManager.generateTowns(1);
    const back = loadGame(saveGame(sim));
    const t = [...back.state.townManager.towns.values()][0]!;
    expect(t.suppliedHistory).toEqual([]);
    expect(t.suppliedThisMonth.size).toBe(0);
  });
});
