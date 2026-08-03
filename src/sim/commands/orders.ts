/**
 * Order-editing commands (UI-I4) — the command-stream front for the pure edits
 * in `orders_edit.ts`, mirroring order_cmd.cpp (CmdInsertOrder / CmdDeleteOrder /
 * CmdMoveOrder / CmdModifyOrder / CmdSkipToOrder). Command-created ⇒ determinism
 * corpus untouched (these only run when a player edits orders).
 */

import { registerCommand } from '../command';
import type { TrainOrder } from '../train';
import {
  insertOrder,
  deleteOrder,
  moveOrder,
  setOrderFlag,
  skipToOrder,
  cloneOrder,
  setOrderRefit,
  type OrderFlag,
  type CloneOrderMode,
} from '../orders_edit';

export function registerOrderCommands(): void {
  // order_insert {train, at, otype: 's'|'d'|'c', tile}
  registerCommand('order_insert', (state, cmd) => {
    const t = state.trainManager.trains.get(Number(cmd.payload['train']));
    if (!t) return;
    const otype = String(cmd.payload['otype'] ?? 's');
    const tile = Number(cmd.payload['tile']);
    let order: TrainOrder;
    if (otype === 'd') order = { type: 'goto_depot', tile };
    else if (otype === 'c') {
      // Conditional order (unconditional jump to order 0 by default; the
      // in-window comparator editor refines it — CmdInsertOrder OT_CONDITIONAL).
      order = { type: 'conditional', tile: 0, condVariable: 'unconditionally', condOp: 'is_true', condValue: 0, skipTo: 0 };
    } else order = { type: 'goto_station', tile };
    insertOrder(t, Number(cmd.payload['at'] ?? t.orders.length), order);
  });

  // order_delete {train, at}
  registerCommand('order_delete', (state, cmd) => {
    const t = state.trainManager.trains.get(Number(cmd.payload['train']));
    if (t) deleteOrder(t, Number(cmd.payload['at']));
  });

  // order_move {train, from, to}
  registerCommand('order_move', (state, cmd) => {
    const t = state.trainManager.trains.get(Number(cmd.payload['train']));
    if (t) moveOrder(t, Number(cmd.payload['from']), Number(cmd.payload['to']));
  });

  // order_set_flags {train, at, flag: fullLoad|noLoad|noUnload|transfer, value: 0|1}
  registerCommand('order_set_flags', (state, cmd) => {
    const t = state.trainManager.trains.get(Number(cmd.payload['train']));
    if (t) {
      setOrderFlag(
        t,
        Number(cmd.payload['at']),
        String(cmd.payload['flag']) as OrderFlag,
        Number(cmd.payload['value']) === 1,
      );
    }
  });

  // order_skip_to {train, at}
  registerCommand('order_skip_to', (state, cmd) => {
    const t = state.trainManager.trains.get(Number(cmd.payload['train']));
    if (t) skipToOrder(t, Number(cmd.payload['at']));
  });

  // order_clone {dst, src, mode: 'share'|'copy'} — CmdCloneOrder (order_cmd.cpp:1497).
  registerCommand('order_clone', (state, cmd) => {
    const mode: CloneOrderMode = String(cmd.payload['mode'] ?? 'share') === 'copy' ? 'copy' : 'share';
    cloneOrder(state.trainManager.trains.values(), Number(cmd.payload['dst']), Number(cmd.payload['src']), mode);
  });

  // order_refit {train, at, cargo} — CmdOrderRefit (order_cmd.cpp:1634). Empty cargo clears it.
  registerCommand('order_refit', (state, cmd) => {
    const t = state.trainManager.trains.get(Number(cmd.payload['train']));
    if (t) setOrderRefit(t, Number(cmd.payload['at']), String(cmd.payload['cargo'] ?? ''));
  });

  /**
   * `CmdClearOrderBackup` (order_backup.cpp:132) — R5, spec 103 §2.
   *
   * K3 stashes a sold vehicle's orders so a replacement built at the same depot
   * inherits them, and nothing could ever discard that stash — so an order list
   * you meant to be rid of came back on the next purchase.
   *
   * Two behaviours from one argument, matching upstream's own massage
   * (`tile == 0 ? INVALID_TILE : tile`): a tile clears the stash only if it
   * matches, and **no tile — or tile 0 — clears unconditionally**. Tile 0 is
   * the map corner and never holds a depot, which is why upstream can overload
   * it that way.
   *
   * Upstream also keys on the client id; ours does not, because there is no
   * per-command client identity in this sim (order_backup.ts records that).
   */
  registerCommand('clear_order_backup', (state, cmd) => {
    const raw = cmd.payload['tile'];
    const tile = raw === undefined ? 0 : Number(raw) | 0;
    const backup = state.trainManager.orderBackup;
    if (!backup) return;
    if (tile === 0 || backup.tile === tile) state.trainManager.orderBackup = null;
  });
}
