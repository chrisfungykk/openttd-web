/**
 * UI2 — order-line label formatting (order_gui.cpp DrawOrderString / the order
 * string table). Pure text formatting over a vehicle's order, so the wording of
 * each order line is unit-testable independent of the pix window that draws it.
 * Presentation-only — depends only on the TrainOrder shape (type-only import;
 * no sim runtime), matching the src/ui non-pix boundary.
 *
 * Upstream: ref/openttd @ 15.3 src/order_gui.cpp
 *   :37-100   the load/unload combined-string table (full-load / no-load /
 *             unload / transfer permutations)
 *   :120-152  GO_TO / GO_TO_DEPOT / CONDITIONAL heads
 *   :169-176  conditional comparator strings
 *   :205-207  service / non-stop heads
 *
 * Faithful subset: our TrainOrder models full-load / no-load / no-unload /
 * transfer; the "full-load-any", forced-"unload-all", refit, and non-stop-flag
 * variants are outside the order model (documented deferral).
 */

import type { TrainOrder, OrderCondVariable, OrderCondOp } from '../sim/train';

const cap = (s: string): string => (s ? s[0]!.toUpperCase() + s.slice(1) : s);

/** The `(Full load)` / `(Transfer and no load)` suffix. order_gui.cpp:37-100. */
export function orderCargoSuffix(o: TrainOrder): string {
  const load = o.fullLoad ? 'full load' : o.noLoad ? 'no load' : '';
  const unload = o.transfer ? 'transfer' : o.noUnload ? 'no unload' : '';
  if (unload && load) return ` (${cap(unload)} and ${load})`;
  if (unload) return ` (${cap(unload)})`;
  if (load) return ` (${cap(load)})`;
  return '';
}

const COND_VAR_NAME: Record<OrderCondVariable, string> = {
  load_percentage: 'load %',
  reliability: 'reliability',
  max_speed: 'max speed',
  unconditionally: '',
};

/** order_gui.cpp:169-176 comparator strings (compact symbols). */
const COND_OP_SYM: Record<OrderCondOp, string> = {
  eq: '=',
  ne: '≠',
  lt: '<',
  le: '≤',
  gt: '>',
  ge: '≥',
  is_true: 'is true',
  is_false: 'is false',
};

/** The condition clause of a conditional order (order_gui.cpp CONDITIONAL). */
export function orderCondClause(o: TrainOrder): string {
  const target = (o.skipTo ?? 0) + 1; // 1-based line number
  const v = o.condVariable ?? 'unconditionally';
  if (v === 'unconditionally') return `Jump to ${target}`;
  const name = COND_VAR_NAME[v];
  const op = o.condOp ?? 'eq';
  if (op === 'is_true' || op === 'is_false') {
    return `Jump to ${target} when ${name} ${COND_OP_SYM[op]}`;
  }
  const suffix = v === 'load_percentage' ? '%' : '';
  return `Jump to ${target} when ${name} ${COND_OP_SYM[op]} ${o.condValue ?? 0}${suffix}`;
}

/** A full order line, prefixed with its 1-based index. */
export function orderLabel(o: TrainOrder, index: number): string {
  const n = `${index}.`;
  switch (o.type) {
    case 'goto_station':
      return `${n} Go to Station #${o.tile}${orderCargoSuffix(o)}`;
    case 'goto_depot':
      return `${n} Go to Depot #${o.tile} (Service)`;
    case 'conditional':
      return `${n} ${orderCondClause(o)}`;
    default:
      return `${n} ?`;
  }
}

/** The whole order list as display lines (or a single empty-state line). */
export function orderLines(orders: readonly TrainOrder[]): string[] {
  if (orders.length === 0) return ['(no orders)'];
  return orders.map((o, i) => orderLabel(o, i + 1));
}
