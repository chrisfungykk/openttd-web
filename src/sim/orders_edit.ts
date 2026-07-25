/**
 * Order-list editing (UI-I4) — the index-preserving edits OTTD's order commands
 * perform (order_cmd.cpp: CmdInsertOrder / CmdDeleteOrder / CmdMoveOrder /
 * CmdModifyOrder / CmdSkipToOrder). Pure, integer, no-RNG: each edit mutates the
 * order array *and* fixes up the two index references that would otherwise dangle
 * — the vehicle's `currentOrder` cursor and every conditional order's `skipTo`
 * jump target — exactly as upstream fixes `cur_real_order_index` and the
 * OrderList conditional targets across all vehicles sharing the list.
 *
 * Command-stream only ⇒ determinism-safe by construction: nothing here runs
 * unless an `order_*` command is submitted, so the replay corpus is untouched.
 */

import type { TrainOrder } from './train';

/** The minimal order-owning shape these edits operate on (a Train satisfies it). */
export interface OrderEditable {
  orders: TrainOrder[];
  currentOrder: number;
}

/** Load/unload/transfer flags a goto_station order can carry. */
export type OrderFlag = 'fullLoad' | 'noLoad' | 'noUnload' | 'transfer';

/**
 * Insert `order` at `at` (clamped to [0, len]). Orders at/after `at` shift up, so
 * the cursor and any conditional target ≥ `at` advance by one (order_cmd.cpp
 * CmdInsertOrder: cur_real_order_index++ and conditional-target fix-up).
 */
export function insertOrder(v: OrderEditable, at: number, order: TrainOrder): boolean {
  const n = v.orders.length;
  const ins = Math.min(Math.max(0, at), n);
  for (const o of v.orders) {
    if (o.type === 'conditional' && o.skipTo !== undefined && o.skipTo >= ins) o.skipTo++;
  }
  v.orders.splice(ins, 0, order);
  if (ins <= v.currentOrder) v.currentOrder++;
  return true;
}

/**
 * Delete the order at `at`. Orders after it shift down; the cursor decrements if
 * it was past `at` (and wraps to 0 if it now runs off the end), and conditional
 * targets past `at` decrement — a target *equal* to `at` (the deleted order)
 * resets to 0 (order_cmd.cpp CmdDeleteOrder / DeleteOrderFromAllVehicles).
 */
export function deleteOrder(v: OrderEditable, at: number): boolean {
  const n = v.orders.length;
  if (at < 0 || at >= n) return false;
  v.orders.splice(at, 1);
  for (const o of v.orders) {
    if (o.type === 'conditional' && o.skipTo !== undefined) {
      if (o.skipTo === at) o.skipTo = 0;
      else if (o.skipTo > at) o.skipTo--;
    }
  }
  if (v.currentOrder > at) v.currentOrder--;
  if (v.currentOrder >= v.orders.length) v.currentOrder = 0;
  return true;
}

/** Remap a stored index across a move(from→to) (post-removal insertion index). */
function remapIndex(idx: number, from: number, to: number): number {
  if (idx === from) return to;
  let r = idx;
  if (idx > from) r--;
  if (r >= to) r++;
  return r;
}

/**
 * Move the order at `from` to `to` (both valid indices in the current array; `to`
 * is the post-removal insertion index). The cursor and conditional targets are
 * remapped so they keep pointing at the same logical orders (order_cmd.cpp
 * CmdMoveOrder). The order-window Up/Down buttons use adjacent moves.
 */
export function moveOrder(v: OrderEditable, from: number, to: number): boolean {
  const n = v.orders.length;
  if (from < 0 || from >= n || to < 0 || to >= n || from === to) return false;
  const [ord] = v.orders.splice(from, 1);
  v.orders.splice(to, 0, ord!);
  v.currentOrder = remapIndex(v.currentOrder, from, to);
  for (const o of v.orders) {
    if (o.type === 'conditional' && o.skipTo !== undefined) {
      o.skipTo = remapIndex(o.skipTo, from, to);
    }
  }
  return true;
}

/**
 * Toggle/set load-unload flags on the order at `at` (order_cmd.cpp CmdModifyOrder
 * MOF_LOAD / MOF_UNLOAD). full-load and no-load are mutually exclusive, as are
 * no-unload and transfer (they are opposite unload modes).
 */
export function setOrderFlag(v: OrderEditable, at: number, flag: OrderFlag, value: boolean): boolean {
  const o = v.orders[at];
  if (!o || o.type !== 'goto_station') return false;
  o[flag] = value;
  if (value) {
    if (flag === 'fullLoad') o.noLoad = false;
    if (flag === 'noLoad') o.fullLoad = false;
    if (flag === 'noUnload') o.transfer = false;
    if (flag === 'transfer') o.noUnload = false;
  }
  return true;
}

/**
 * Jump the cursor to order `at` (order_cmd.cpp CmdSkipToOrder — sets the current
 * order index). Clamped to a valid index; no-op on an empty list.
 */
export function skipToOrder(v: OrderEditable, at: number): boolean {
  if (v.orders.length === 0 || at < 0 || at >= v.orders.length) return false;
  v.currentOrder = at;
  return true;
}
