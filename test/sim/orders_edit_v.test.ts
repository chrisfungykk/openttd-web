/**
 * UI-I4 — order editing. The pure index-preserving edits (orders_edit.ts,
 * order_cmd.cpp) plus their command-stream front (commands/orders.ts): insert /
 * delete / move fix up the cursor and conditional jump targets, flags are
 * mutually exclusive, and the command path is replay-deterministic. Command-
 * created ⇒ the determinism corpus is untouched.
 */

import { describe, expect, it, beforeEach } from 'vitest';
import {
  insertOrder,
  deleteOrder,
  moveOrder,
  setOrderFlag,
  skipToOrder,
  type OrderEditable,
} from '../../src/sim/orders_edit';
import type { TrainOrder } from '../../src/sim/train';
import { Train, resetTrainIds } from '../../src/sim/train';
import { Simulation } from '../../src/sim/simulation';

beforeEach(() => resetTrainIds());

const st = (tile: number): TrainOrder => ({ type: 'goto_station', tile });
const cond = (skipTo: number): TrainOrder => ({ type: 'conditional', tile: 0, skipTo });

describe('UI-I4 order edits (pure)', () => {
  it('insert shifts the cursor and conditional targets at/after the point', () => {
    const v: OrderEditable = { orders: [st(1), cond(2), st(3)], currentOrder: 2 };
    insertOrder(v, 1, st(9));
    expect(v.orders.map((o) => o.tile)).toEqual([1, 9, 0, 3]);
    expect(v.currentOrder).toBe(3); // was 2, inserted at 1 ≤ 2 → +1
    expect(v.orders[2]!.skipTo).toBe(3); // conditional target 2 ≥ 1 → +1
  });

  it('delete shifts down; a target equal to the deleted index resets to 0', () => {
    const v: OrderEditable = { orders: [st(1), st(2), cond(1), st(4)], currentOrder: 3 };
    deleteOrder(v, 1); // remove st(2)
    expect(v.orders.map((o) => o.tile)).toEqual([1, 0, 4]);
    expect(v.currentOrder).toBe(2); // 3 > 1 → -1
    expect(v.orders[1]!.skipTo).toBe(0); // target == deleted → reset
  });

  it('delete wraps the cursor to 0 when it runs off the end', () => {
    const v: OrderEditable = { orders: [st(1), st(2)], currentOrder: 1 };
    deleteOrder(v, 1);
    expect(v.orders.length).toBe(1);
    expect(v.currentOrder).toBe(0);
  });

  it('move up/down remaps the cursor to follow the moved order', () => {
    const v: OrderEditable = { orders: [st(1), st(2), st(3)], currentOrder: 0 };
    moveOrder(v, 0, 2); // move first to last
    expect(v.orders.map((o) => o.tile)).toEqual([2, 3, 1]);
    expect(v.currentOrder).toBe(2); // cursor followed the moved order

    const w: OrderEditable = { orders: [st(1), st(2), st(3)], currentOrder: 2 };
    moveOrder(w, 2, 1); // move last up one
    expect(w.orders.map((o) => o.tile)).toEqual([1, 3, 2]);
    expect(w.currentOrder).toBe(1);
  });

  it('flags are mutually exclusive (full↔noLoad, noUnload↔transfer)', () => {
    const v: OrderEditable = { orders: [st(1)], currentOrder: 0 };
    setOrderFlag(v, 0, 'fullLoad', true);
    expect(v.orders[0]!.fullLoad).toBe(true);
    setOrderFlag(v, 0, 'noLoad', true);
    expect(v.orders[0]!.noLoad).toBe(true);
    expect(v.orders[0]!.fullLoad).toBe(false); // cleared
    setOrderFlag(v, 0, 'transfer', true);
    expect(v.orders[0]!.transfer).toBe(true);
    // non-station order rejects flags
    const d: OrderEditable = { orders: [{ type: 'goto_depot', tile: 5 }], currentOrder: 0 };
    expect(setOrderFlag(d, 0, 'fullLoad', true)).toBe(false);
  });

  it('skipTo clamps to a valid order index', () => {
    const v: OrderEditable = { orders: [st(1), st(2)], currentOrder: 0 };
    expect(skipToOrder(v, 1)).toBe(true);
    expect(v.currentOrder).toBe(1);
    expect(skipToOrder(v, 9)).toBe(false);
    expect(skipToOrder({ orders: [], currentOrder: 0 }, 0)).toBe(false);
  });
});

describe('UI-I4 order commands (replay-deterministic)', () => {
  function withTrain(): Simulation {
    const sim = new Simulation(12345);
    const t = new Train(0);
    t.orders = [st(1), st(2), st(3), cond(1)];
    t.currentOrder = 0;
    sim.state.trainManager.trains.set(t.id, t);
    return sim;
  }

  it('an identical order-edit command stream yields identical order state', () => {
    const run = (): { orders: TrainOrder[]; cur: number } => {
      resetTrainIds();
      const sim = withTrain();
      const cmds = [
        { type: 'order_insert', payload: { train: 1, at: 1, otype: 's', tile: 9 } },
        { type: 'order_set_flags', payload: { train: 1, at: 0, flag: 'fullLoad', value: 1 } },
        { type: 'order_move', payload: { train: 1, from: 0, to: 2 } },
        { type: 'order_delete', payload: { train: 1, at: 3 } },
        { type: 'order_skip_to', payload: { train: 1, at: 1 } },
      ];
      cmds.forEach((c) => sim.commands.submit({ tick: 0, ...c }));
      sim.commands.runTick(sim.state, 0);
      const t = sim.state.trainManager.trains.get(1)!;
      return { orders: t.orders, cur: t.currentOrder };
    };
    const a = run();
    const b = run();
    expect(b).toEqual(a);
    // sanity: the stream actually mutated the list
    expect(a.orders.length).toBe(4); // 4 + insert - delete
  });

  it('order_insert otype=c inserts an (unconditional-jump) conditional order', () => {
    resetTrainIds();
    const sim = withTrain();
    sim.commands.submit({ tick: 0, type: 'order_insert', payload: { train: 1, at: 0, otype: 'c', tile: 0 } });
    sim.commands.runTick(sim.state, 0);
    const o = sim.state.trainManager.trains.get(1)!.orders[0]!;
    expect(o.type).toBe('conditional');
    expect(o.condVariable).toBe('unconditionally');
    expect(o.skipTo).toBe(0);
  });

  it('an out-of-range edit command is a safe no-op', () => {
    resetTrainIds();
    const sim = withTrain();
    sim.commands.submit({ tick: 0, type: 'order_delete', payload: { train: 1, at: 99 } });
    sim.commands.submit({ tick: 0, type: 'order_move', payload: { train: 1, from: 0, to: 99 } });
    sim.commands.runTick(sim.state, 0);
    const t = sim.state.trainManager.trains.get(1)!;
    expect(t.orders.length).toBe(4); // unchanged
  });
});
