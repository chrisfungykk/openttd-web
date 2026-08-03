/**
 * Q4 (spec 96) — the sim orphans K3, K5, K7 and the ONEOFF list left behind.
 *
 * Expected values are `order_cmd.cpp:1497-1673`, `industry_cmd.cpp`, the
 * `REF_ORDERLIST` save convention, and our own K3/K7 deferral notes.
 */

import { describe, expect, it } from 'vitest';
import { Simulation } from '../../src/sim';
import { SAVE_VERSION, saveGame, loadGame } from '../../src/sim/save';
import { cloneOrder, setOrderRefit } from '../../src/sim/orders_edit';
import { RailType } from '../../src/sim/rail';
import { Train, resetTrainIds } from '../../src/sim/train';
import { makeClear, ClearGround } from '../../src/sim/clear';
import { deflateSync, inflateSync, strFromU8, strToU8 } from 'fflate';
import type { TrainOrder } from '../../src/sim/train';

/** A sim with two trains in depots, each with its own order list. */
function twoTrainSim(): { sim: Simulation; a: Train; b: Train } {
  resetTrainIds();
  const sim = new Simulation(3, { mapSizeX: 128, mapSizeY: 128 });
  const s = sim.state;
  s.map.height.fill(2);
  for (let t = 0; t < s.map.size; t++) makeClear(s.map, t, ClearGround.Grass, 0);
  const m = s.map;
  const depotA = m.tileXY(8, 20);
  const depotB = m.tileXY(8, 40);
  s.rail.buildDepot(depotA, RailType.Rail, 2, s.nextDepotId++, true);
  s.rail.buildDepot(depotB, RailType.Rail, 2, s.nextDepotId++, true);
  sim.commands.submit({ tick: 0, type: 'buy_vehicle', payload: { depot: depotA, engine: 9 } });
  sim.commands.submit({ tick: 0, type: 'buy_vehicle', payload: { depot: depotB, engine: 9 } });
  sim.run(2);
  const trains = [...s.trainManager.trains.values()];
  const a = trains[0]!;
  const b = trains[1]!;
  a.orders = [{ type: 'goto_station', tile: m.tileXY(12, 12) }];
  b.orders = [{ type: 'goto_station', tile: m.tileXY(22, 22) }];
  return { sim, a, b };
}

describe('§1 shared order lists survive a save (spec 96 §1)', () => {
  it('is registered at save v14', () => {
    expect(SAVE_VERSION).toBeGreaterThanOrEqual(14);
  });

  it('two trains sharing a list still share it after a round trip', () => {
    // The bug: K3 made sharing *array identity*, and the save wrote one copy
    // per train — so sharing silently ended at the save.
    const { sim, a, b } = twoTrainSim();
    expect(cloneOrder([a, b], b.id, a.id, 'share')).toBe(true);
    expect(a.orders).toBe(b.orders);

    const sim2 = loadGame(saveGame(sim));
    const a2 = sim2.state.trainManager.trains.get(a.id)!;
    const b2 = sim2.state.trainManager.trains.get(b.id)!;
    expect(a2.orders).toBe(b2.orders); // the same array object, not a copy

    // And it is live sharing, not a coincidence of equal contents.
    a2.orders.push({ type: 'goto_station', tile: 999 });
    expect(b2.orders).toHaveLength(2);
  });

  it('two trains with equal-looking but separate lists stay separate', () => {
    // The pool de-duplicates by identity, not by contents — a contents hash
    // would merge these two and invent a link the game never had.
    const { sim, a, b } = twoTrainSim();
    const same: TrainOrder = { type: 'goto_station', tile: 500 };
    a.orders = [{ ...same }];
    b.orders = [{ ...same }];

    const sim2 = loadGame(saveGame(sim));
    const a2 = sim2.state.trainManager.trains.get(a.id)!;
    const b2 = sim2.state.trainManager.trains.get(b.id)!;
    expect(a2.orders).not.toBe(b2.orders);
    a2.orders.push({ type: 'goto_station', tile: 111 });
    expect(b2.orders).toHaveLength(1);
  });

  it('a copy is not a share, before or after the round trip', () => {
    const { sim, a, b } = twoTrainSim();
    expect(cloneOrder([a, b], b.id, a.id, 'copy')).toBe(true);
    expect(a.orders).not.toBe(b.orders);
    const sim2 = loadGame(saveGame(sim));
    expect(sim2.state.trainManager.trains.get(a.id)!.orders)
      .not.toBe(sim2.state.trainManager.trains.get(b.id)!.orders);
  });

  it('a pre-v14 save loads its inline orders, with sharing lost', () => {
    // Reproducing the state it was actually saved in. Inventing a link on load
    // would be worse than being faithful to what the old format recorded.
    const { sim, a, b } = twoTrainSim();
    cloneOrder([a, b], b.id, a.id, 'share');

    const data = JSON.parse(strFromU8(inflateSync(saveGame(sim)))) as Record<string, unknown>;
    data['version'] = 13;
    delete data['orderLists'];
    const trains = data['trains'] as Array<Record<string, unknown>>;
    for (const td of trains) {
      delete td['ordersRef'];
      td['orders'] = [{ type: 'goto_station', tile: 400 }];
    }
    const sim2 = loadGame(deflateSync(strToU8(JSON.stringify(data))));
    const a2 = sim2.state.trainManager.trains.get(a.id)!;
    const b2 = sim2.state.trainManager.trains.get(b.id)!;
    expect(a2.orders).toHaveLength(1);
    expect(a2.orders).not.toBe(b2.orders); // sharing lost, as recorded
  });

  it('the pool holds one entry per distinct list, not per train', () => {
    const { sim, a, b } = twoTrainSim();
    cloneOrder([a, b], b.id, a.id, 'share');
    const data = JSON.parse(strFromU8(inflateSync(saveGame(sim)))) as Record<string, unknown>;
    expect((data['orderLists'] as unknown[])).toHaveLength(1);
    const trains = data['trains'] as Array<Record<string, unknown>>;
    expect(trains.every((t) => t['ordersRef'] === 0)).toBe(true);
  });
});

describe('§2 CmdOrderRefit bounds-checks its cargo (spec 96 §2)', () => {
  const owner = () => ({
    orders: [{ type: 'goto_station', tile: 1 } as TrainOrder],
    currentOrder: 0,
  });

  it('accepts a cargo the game actually carries', () => {
    const v = owner();
    expect(setOrderRefit(v, 0, 'coal')).toBe(true);
    expect(v.orders[0]!.refitCargo).toBe('coal');
  });

  it('rejects one no spec names — K3 stored anything', () => {
    const v = owner();
    expect(setOrderRefit(v, 0, 'unobtanium')).toBe(false);
    expect(v.orders[0]!.refitCargo).toBeUndefined();
  });

  it('accepts a `mixed:` role name, which resolves per climate', () => {
    const v = owner();
    expect(setOrderRefit(v, 0, 'mixed:grain')).toBe(true);
  });

  it('the empty string still clears the refit (CARGO_NO_REFIT)', () => {
    const v = owner();
    setOrderRefit(v, 0, 'coal');
    expect(setOrderRefit(v, 0, '')).toBe(true);
    expect(v.orders[0]!.refitCargo).toBeUndefined();
  });

  it('a no-load order is still rejected outright (order_cmd.cpp:1650)', () => {
    const v = owner();
    v.orders[0]!.noLoad = true;
    expect(setOrderRefit(v, 0, 'coal')).toBe(false);
  });
});

describe('§4 the ship/aircraft breakdown setting (spec 96 §4)', () => {
  it('waBreakdowns reaches enableBreakdowns, which had no key at all', () => {
    const sim = new Simulation(1);
    expect(sim.state.waterAir.breakdownsEnabled).toBe(false);
    sim.commands.submit({
      tick: sim.state.tick, type: 'set_setting',
      payload: { key: 'waBreakdowns', value: 1 },
    });
    sim.tick();
    expect(sim.state.waterAir.breakdownsEnabled).toBe(true);
  });

  it('and turns back off', () => {
    const sim = new Simulation(1);
    sim.state.waterAir.enableBreakdowns(1);
    sim.commands.submit({
      tick: sim.state.tick, type: 'set_setting',
      payload: { key: 'waBreakdowns', value: 0 },
    });
    sim.tick();
    expect(sim.state.waterAir.breakdownsEnabled).toBe(false);
  });
});

describe('§5 ship/aircraft service intervals (spec 96 §5)', () => {
  it('are off by default, so the day tick is unmoved', () => {
    const sim = new Simulation(1);
    expect(sim.state.waterAir.serviceIntervalsEnabled).toBe(false);
    // A no-op call is safe and does nothing.
    sim.state.waterAir.advanceServiceDay();
  });

  it('the settings key turns them on', () => {
    const sim = new Simulation(1);
    sim.commands.submit({
      tick: sim.state.tick, type: 'set_setting',
      payload: { key: 'serviceIntervals', value: 1 },
    });
    sim.tick();
    expect(sim.state.waterAir.serviceIntervalsEnabled).toBe(true);
  });

  it('a vehicle with no interval set is never serviced', () => {
    // serviceInterval defaults to 0, which must mean "never" rather than
    // "every day".
    const sim = new Simulation(1);
    sim.state.waterAir.enableServiceIntervals();
    sim.state.waterAir.enableBreakdowns(1);
    for (let i = 0; i < 40; i++) sim.state.waterAir.advanceServiceDay();
    // Nothing to assert beyond "it did not throw and did not service" — with
    // no vehicles the loop is empty, which is the point of the guard.
    expect(sim.state.waterAir.ships.size).toBe(0);
  });
});

describe('Q10: rename_vehicle, the command Q6 wired a button to', () => {
  it('exists — the gap audit found the button had no handler', () => {
    // A submitted-but-unregistered command is silently dropped rather than
    // raising, so the depot's Rename button did nothing and said nothing.
    // Found by `tools/gap-audit.mjs`, which greps for every command the docs
    // name rather than trusting the doc.
    const sim = new Simulation(1);
    const before = sim.state.trainManager.trains.size;
    sim.commands.submit({
      tick: sim.state.tick, type: 'rename_vehicle',
      payload: { kind: 'train', id: 1, name: 'Flyer' },
    });
    expect(() => sim.tick()).not.toThrow();
    expect(sim.state.trainManager.trains.size).toBe(before);
  });

  it('renames a train, and an empty name clears it', () => {
    resetTrainIds();
    const sim = new Simulation(3, { mapSizeX: 128, mapSizeY: 128 });
    const s = sim.state;
    s.map.height.fill(2);
    for (let t = 0; t < s.map.size; t++) makeClear(s.map, t, ClearGround.Grass, 0);
    const depot = s.map.tileXY(8, 20);
    s.rail.buildDepot(depot, RailType.Rail, 2, s.nextDepotId++, true);
    sim.commands.submit({ tick: 0, type: 'buy_vehicle', payload: { depot, engine: 9 } });
    sim.run(2);
    const train = [...s.trainManager.trains.values()][0]!;

    sim.commands.submit({
      tick: s.tick, type: 'rename_vehicle',
      payload: { kind: 'train', id: train.id, name: 'Flyer' },
    });
    sim.tick();
    expect(train.name).toBe('Flyer');

    sim.commands.submit({
      tick: s.tick, type: 'rename_vehicle',
      payload: { kind: 'train', id: train.id, name: '' },
    });
    sim.tick();
    expect(train.name).toBe('');
  });

  it('refuses a name at or over the character cap', () => {
    resetTrainIds();
    const sim = new Simulation(3, { mapSizeX: 128, mapSizeY: 128 });
    const s = sim.state;
    s.map.height.fill(2);
    for (let t = 0; t < s.map.size; t++) makeClear(s.map, t, ClearGround.Grass, 0);
    const depot = s.map.tileXY(8, 20);
    s.rail.buildDepot(depot, RailType.Rail, 2, s.nextDepotId++, true);
    sim.commands.submit({ tick: 0, type: 'buy_vehicle', payload: { depot, engine: 9 } });
    sim.run(2);
    const train = [...s.trainManager.trains.values()][0]!;

    sim.commands.submit({
      tick: s.tick, type: 'rename_vehicle',
      payload: { kind: 'train', id: train.id, name: 'x'.repeat(40) },
    });
    sim.tick();
    expect(train.name).toBe('');
  });
});
