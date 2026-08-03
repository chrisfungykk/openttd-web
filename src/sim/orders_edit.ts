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
import { CARGO_SPECS, resolveCargo } from './data/cargo';

/** The minimal order-owning shape these edits operate on (a Train satisfies it). */
export interface OrderEditable {
  orders: TrainOrder[];
  currentOrder: number;
}

/** An `OrderEditable` with an identity — what clone/backup need to find peers. */
export interface OrderOwner extends OrderEditable {
  readonly id: number;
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

/** `share` links two vehicles to the *same* order-list object; `copy` makes an independent duplicate. */
export type CloneOrderMode = 'share' | 'copy';

/**
 * CmdCloneOrder (order_cmd.cpp:1497-1624), `CO_SHARE`/`CO_COPY` only — `CO_UNSHARE`
 * is out of K3's scope (it's a plain "delete all orders", CmdDeleteOrder's job).
 *
 * Sharing here *is* two `Train`s holding the exact same `orders` array by
 * reference: mutating it through either vehicle (order_insert, order_refit, …)
 * is instantly visible to every sharer, exactly like upstream's `OrderList`
 * pointer — no separate list registry needed. `owners` is scanned linearly for
 * `dstId`/`srcId` (fleets are small; matches the scan style `renameTrain` etc.
 * already use over `trains.values()`).
 */
export function cloneOrder<T extends OrderOwner>(
  owners: Iterable<T>,
  dstId: number,
  srcId: number,
  mode: CloneOrderMode,
): boolean {
  let dst: T | undefined;
  let src: T | undefined;
  for (const o of owners) {
    if (o.id === dstId) dst = o;
    if (o.id === srcId) src = o;
  }
  // :1500,1510 — both must resolve, and to two distinct vehicles.
  if (!dst || !src || dst === src) return false;
  // :1521 `src->FirstShared() == dst->FirstShared()` — already in the same
  // shared chain. Reference equality of the array stands in for that check:
  // sharing *is* holding the same array object.
  if (mode === 'share' && dst.orders === src.orders) return false;

  // :1548 (share) / :1596 (copy) `DeleteVehicleOrders(dst, …, reset_order_indices)`
  // — the cursor only resets to 0 when the order counts differ; otherwise it's
  // left as-is, trusting it still points somewhere valid in the new list.
  const oldLen = dst.orders.length;
  dst.orders = mode === 'share' ? src.orders : src.orders.map((o) => ({ ...o }));
  if (dst.orders.length !== oldLen) dst.currentOrder = 0;
  return true;
}

/**
 * CmdOrderRefit (order_cmd.cpp:1634-1673): stash a refit-cargo on one order.
 * `cargo === ''` clears it (upstream `CARGO_NO_REFIT`). No central cargo-id
 * registry exists in this sim (see `vehicle_refit`'s equally permissive
 * `String(cmd.payload['cargo'])`), so unlike upstream we don't bounds-check
 * the cargo id — any non-empty string is accepted.
 *
 * :1650 `order->GetLoadType() == OrderLoadType::NoLoad` rejects the order: a
 * no-load stop never loads anything, so a refit there could never apply.
 */
export function setOrderRefit(v: OrderEditable, at: number, cargo: string): boolean {
  const o = v.orders[at];
  if (!o) return false;
  if (o.noLoad) return false;
  // Q4 (spec 96 §2): upstream bounds-checks the cargo id, and K3 could not —
  // it recorded that no central cargo registry existed. `CARGO_SPECS` is that
  // registry, so an id no spec names is now rejected rather than stored and
  // later ignored. The empty string still means CARGO_NO_REFIT.
  if (cargo !== '' && !isKnownCargo(cargo)) return false;
  o.refitCargo = cargo === '' ? undefined : cargo;
  return true;
}

/**
 * Is this a cargo the game actually carries?
 *
 * Accepts both a concrete id (`coal`) and a `mixed:` role name (`mixed:grain`),
 * because an order may legitimately name a role that resolves per climate —
 * `resolveCargo` is what turns it concrete at the point of use.
 */
function isKnownCargo(cargo: string): boolean {
  if (cargo.startsWith('mixed:')) return resolveCargo(cargo, 'temperate') !== null;
  return Object.hasOwn(CARGO_SPECS, cargo);
}
