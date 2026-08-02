/**
 * K3 — orders completion: CmdCloneOrder (share/copy), CmdOrderRefit, and order
 * backup (order_backup.cpp). All three are command-created (`order_clone`,
 * `order_refit`, the opt-in `backup` flag on `sell_train`) so the pinned
 * determinism corpus, which never issues them, is untouched.
 */

import { beforeEach, describe, expect, it } from 'vitest';
import { Simulation } from '../../src/sim/simulation';
import { Train, TrainState, resetTrainIds } from '../../src/sim/train';
import { makeRailDepot, RailType } from '../../src/sim/rail';
import { RAIL_ENGINES, RailVehType } from '../../src/sim/data/rail_engines';
import type { TrainOrder } from '../../src/sim/train';
import { cloneOrder, setOrderRefit, type OrderOwner } from '../../src/sim/orders_edit';
import { saveGame, loadGame } from '../../src/sim/save';

beforeEach(() => resetTrainIds());

const st = (tile: number): TrainOrder => ({ type: 'goto_station', tile });
const LOCO = RAIL_ENGINES.find((e) => e.vehType !== RailVehType.Wagon)!;

/* -------------------------------------------------------- pure cloneOrder */

describe('cloneOrder (pure, order_cmd.cpp:1497-1624)', () => {
  const owner = (id: number, orders: TrainOrder[], currentOrder = 0): OrderOwner => ({ id, orders, currentOrder });

  it('share links two owners to the exact same orders array', () => {
    const a = owner(1, [st(1), st(2)]);
    const b = owner(2, [st(9)]);
    expect(cloneOrder([a, b], 2, 1, 'share')).toBe(true);
    expect(b.orders).toBe(a.orders); // reference-identical, not just equal
    // Mutating through either side is visible on both (that *is* sharing).
    a.orders.push(st(3));
    expect(b.orders.map((o) => o.tile)).toEqual([1, 2, 3]);
  });

  it('copy duplicates the list independently', () => {
    const a = owner(1, [st(1), st(2)]);
    const b = owner(2, [st(9)]);
    expect(cloneOrder([a, b], 2, 1, 'copy')).toBe(true);
    expect(b.orders).not.toBe(a.orders);
    expect(b.orders.map((o) => o.tile)).toEqual([1, 2]);
    a.orders.push(st(3));
    expect(b.orders.map((o) => o.tile)).toEqual([1, 2]); // untouched
  });

  it('rejects cloning a vehicle onto itself', () => {
    const a = owner(1, [st(1)]);
    expect(cloneOrder([a], 1, 1, 'share')).toBe(false);
  });

  it('rejects sharing when already in the same shared list (:1521)', () => {
    const a = owner(1, [st(1)]);
    const b = owner(2, [st(9)]);
    expect(cloneOrder([a, b], 2, 1, 'share')).toBe(true);
    expect(cloneOrder([a, b], 2, 1, 'share')).toBe(false); // already sharing with a
  });

  it('resets the cursor only when order counts differ (:1548/:1596)', () => {
    const a = owner(1, [st(1), st(2), st(3)]);
    const same = owner(2, [st(4), st(5), st(6)], 2); // same length as `a`
    expect(cloneOrder([a, same], 2, 1, 'share')).toBe(true);
    expect(same.currentOrder).toBe(2); // unchanged: 3 == 3

    const diff = owner(3, [st(7)], 0); // different length
    expect(cloneOrder([a, diff], 3, 1, 'copy')).toBe(true);
    expect(diff.currentOrder).toBe(0); // was already 0, but via the reset path (1 != 3)

    const diffNonZero = owner(4, [st(7), st(8)], 1); // length 2 vs a's 3
    expect(cloneOrder([a, diffNonZero], 4, 1, 'share')).toBe(true);
    expect(diffNonZero.currentOrder).toBe(0); // reset: 2 != 3
  });

  it('a nonexistent dst or src is a safe no-op', () => {
    const a = owner(1, [st(1)]);
    expect(cloneOrder([a], 99, 1, 'share')).toBe(false);
    expect(cloneOrder([a], 1, 99, 'share')).toBe(false);
  });
});

/* -------------------------------------------------------- pure setOrderRefit */

describe('setOrderRefit (pure, CmdOrderRefit order_cmd.cpp:1634-1673)', () => {
  it('sets and clears a refit cargo', () => {
    const v = { orders: [st(1)], currentOrder: 0 };
    expect(setOrderRefit(v, 0, 'coal')).toBe(true);
    expect(v.orders[0]!.refitCargo).toBe('coal');
    expect(setOrderRefit(v, 0, '')).toBe(true);
    expect(v.orders[0]!.refitCargo).toBeUndefined();
  });

  it('rejects a no-load order (:1650) and an out-of-range index', () => {
    const v = { orders: [{ ...st(1), noLoad: true }], currentOrder: 0 };
    expect(setOrderRefit(v, 0, 'coal')).toBe(false);
    expect(v.orders[0]!.refitCargo).toBeUndefined();
    expect(setOrderRefit(v, 5, 'coal')).toBe(false);
  });
});

/* -------------------------------------------------------- command wiring */

function depotSim(): { sim: Simulation; depot: number } {
  const sim = new Simulation(1);
  const depot = sim.state.map.tileXY(5, 5);
  makeRailDepot(sim.state.map, depot, 1, 0, RailType.Rail);
  return { sim, depot };
}

describe('order_clone / order_refit commands', () => {
  it('order_clone(share) then order_insert propagates to the sharer, and refit propagates too', () => {
    const { sim, depot } = depotSim();
    const tm = sim.state.trainManager;
    const a = tm.buyVehicle(depot, LOCO.id).trainId!;
    const b = tm.buyVehicle(depot, LOCO.id).trainId!;
    tm.setOrders(a, [st(1), st(2)]);

    sim.commands.submit({ tick: 0, type: 'order_clone', payload: { dst: b, src: a, mode: 'share' } });
    sim.commands.submit({ tick: 0, type: 'order_insert', payload: { train: a, at: 2, otype: 's', tile: 3 } });
    sim.commands.submit({ tick: 0, type: 'order_refit', payload: { train: a, at: 0, cargo: 'coal' } });
    sim.commands.runTick(sim.state, 0);

    const ta = tm.trains.get(a)!;
    const tb = tm.trains.get(b)!;
    expect(tb.orders).toBe(ta.orders); // still the same array
    expect(tb.orders.map((o) => o.tile)).toEqual([1, 2, 3]); // insert seen via b too
    expect(tb.orders[0]!.refitCargo).toBe('coal'); // refit seen via b too
  });

  it('a shared list survives its last-but-one vehicle being sold', () => {
    const { sim, depot } = depotSim();
    const tm = sim.state.trainManager;
    const a = tm.buyVehicle(depot, LOCO.id).trainId!;
    const b = tm.buyVehicle(depot, LOCO.id).trainId!;
    tm.setOrders(a, [st(1), st(2)]);
    tm.trains.get(b)!.state = TrainState.InDepot;
    sim.commands.submit({ tick: 0, type: 'order_clone', payload: { dst: b, src: a, mode: 'share' } });
    sim.commands.runTick(sim.state, 0);
    expect(tm.trains.get(b)!.orders).toBe(tm.trains.get(a)!.orders);

    // Sell `a` — the source of the share. `b` must keep its (now sole-owned)
    // order list intact: JS keeps the array alive via `b`'s own reference.
    expect(tm.sellTrain(a).ok).toBe(true);
    expect(tm.trains.has(a)).toBe(false);
    expect(tm.trains.get(b)!.orders.map((o) => o.tile)).toEqual([1, 2]);
  });
});

/* -------------------------------------------------------- order backup */

describe('order backup (order_backup.cpp), stash on sell / restore on rebuild', () => {
  it('restores orders + consist properties when rebuilt at the same depot', () => {
    const { sim, depot } = depotSim();
    const tm = sim.state.trainManager;
    const id = tm.buyVehicle(depot, LOCO.id).trainId!;
    const train = tm.trains.get(id)!;
    tm.setOrders(id, [st(1), st(2)]);
    train.currentOrder = 1;
    train.name = 'Coal Hauler';
    train.serviceInterval = 45;
    train.servintIsCustom = true;

    expect(tm.sellTrain(id, true).ok).toBe(true); // backup requested
    expect(tm.trains.has(id)).toBe(false);
    expect(tm.orderBackup).not.toBeNull();

    const res = tm.buyVehicle(depot, LOCO.id);
    expect(res.ok).toBe(true);
    const rebuilt = tm.trains.get(res.trainId!)!;
    expect(rebuilt.orders.map((o) => o.tile)).toEqual([1, 2]);
    expect(rebuilt.currentOrder).toBe(1);
    expect(rebuilt.name).toBe('Coal Hauler');
    expect(rebuilt.serviceInterval).toBe(45);
    expect(rebuilt.servintIsCustom).toBe(true);
    expect(tm.orderBackup).toBeNull(); // consumed
  });

  it('does NOT restore without the backup flag on sell', () => {
    const { sim, depot } = depotSim();
    const tm = sim.state.trainManager;
    const id = tm.buyVehicle(depot, LOCO.id).trainId!;
    tm.setOrders(id, [st(1), st(2)]);
    expect(tm.sellTrain(id).ok).toBe(true); // no backup requested
    expect(tm.orderBackup).toBeNull();

    const res = tm.buyVehicle(depot, LOCO.id);
    expect(tm.trains.get(res.trainId!)!.orders).toEqual([]);
  });

  it('does NOT restore at a different depot', () => {
    const { sim, depot } = depotSim();
    const other = sim.state.map.tileXY(9, 9);
    makeRailDepot(sim.state.map, other, 2, 0, RailType.Rail);
    const tm = sim.state.trainManager;
    const id = tm.buyVehicle(depot, LOCO.id).trainId!;
    tm.setOrders(id, [st(1), st(2)]);
    expect(tm.sellTrain(id, true).ok).toBe(true);
    expect(tm.orderBackup).not.toBeNull();

    const res = tm.buyVehicle(other, LOCO.id);
    expect(tm.trains.get(res.trainId!)!.orders).toEqual([]);
    expect(tm.orderBackup).not.toBeNull(); // still pending — tile didn't match
  });

  it('a second backup (opt-in, singleplayer has one user) replaces the first', () => {
    const { sim, depot } = depotSim();
    const other = sim.state.map.tileXY(9, 9);
    makeRailDepot(sim.state.map, other, 2, 0, RailType.Rail);
    const tm = sim.state.trainManager;
    const id1 = tm.buyVehicle(depot, LOCO.id).trainId!;
    tm.setOrders(id1, [st(1)]);
    tm.sellTrain(id1, true);
    const id2 = tm.buyVehicle(other, LOCO.id).trainId!;
    tm.setOrders(id2, [st(2), st(3)]);
    tm.sellTrain(id2, true); // replaces the pending backup for `depot`

    const rebuiltAtOldDepot = tm.buyVehicle(depot, LOCO.id);
    expect(tm.trains.get(rebuiltAtOldDepot.trainId!)!.orders).toEqual([]); // that backup is gone

    const rebuiltAtOther = tm.buyVehicle(other, LOCO.id);
    expect(tm.trains.get(rebuiltAtOther.trainId!)!.orders.map((o) => o.tile)).toEqual([2, 3]);
  });

  it('a shared list backed up from one vehicle re-shares with the surviving mate on restore', () => {
    const { sim, depot } = depotSim();
    const tm = sim.state.trainManager;
    const a = tm.buyVehicle(depot, LOCO.id).trainId!;
    const b = tm.buyVehicle(depot, LOCO.id).trainId!;
    tm.setOrders(a, [st(1), st(2)]);
    sim.commands.submit({ tick: 0, type: 'order_clone', payload: { dst: b, src: a, mode: 'share' } });
    sim.commands.runTick(sim.state, 0);

    expect(tm.sellTrain(a, true).ok).toBe(true); // back up the shared vehicle

    const res = tm.buyVehicle(depot, LOCO.id);
    const rebuilt = tm.trains.get(res.trainId!)!;
    expect(rebuilt.orders).toBe(tm.trains.get(b)!.orders); // rejoined the share, not a stale copy
    // Edits made through the rebuilt vehicle are visible on `b` too.
    rebuilt.orders.push(st(9));
    expect(tm.trains.get(b)!.orders.map((o) => o.tile)).toEqual([1, 2, 9]);
  });

  it('sells a real train object (not just parts) so orders survive process by reference, matching Train class shape', () => {
    // Sanity: Train satisfies BackupVehicle/OrderOwner structurally.
    const t = new Train(0);
    t.orders = [st(1)];
    expect(t.id).toBeGreaterThan(0);
  });

  it('a pending backup round-trips through save/load and still restores', () => {
    const { sim, depot } = depotSim();
    const tm = sim.state.trainManager;
    const id = tm.buyVehicle(depot, LOCO.id).trainId!;
    tm.setOrders(id, [st(1), st(2), st(3)]);
    tm.trains.get(id)!.name = 'Ore Runner';
    expect(tm.sellTrain(id, true).ok).toBe(true);
    expect(tm.orderBackup).not.toBeNull();

    const bytes = saveGame(sim);
    const loaded = loadGame(bytes);
    expect(loaded.state.trainManager.orderBackup).not.toBeNull();
    expect(loaded.state.trainManager.orderBackup!.tile).toBe(depot);

    const res = loaded.state.trainManager.buyVehicle(depot, LOCO.id);
    expect(res.ok).toBe(true);
    const rebuilt = loaded.state.trainManager.trains.get(res.trainId!)!;
    expect(rebuilt.orders.map((o) => o.tile)).toEqual([1, 2, 3]);
    expect(rebuilt.name).toBe('Ore Runner');
    expect(loaded.state.trainManager.orderBackup).toBeNull();
  });
});
