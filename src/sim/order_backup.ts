/**
 * Order backup (K3) — order_backup.cpp (read in full; it's 246 lines). When a
 * vehicle is sold with the "keep my orders" option it stashes its order list +
 * a handful of consist properties; building a fresh primary vehicle in the
 * *same* depot picks them back up.
 *
 * Upstream keys backups by (tile, user) and `Backup()` deletes any existing
 * backup *of that user* first (order_backup.cpp:84-94). This sim has no
 * per-vehicle ownership at all (train.ts's forceProceed doc: "commands carry
 * no per-command ownership gate — single-player-oriented"), i.e. exactly one
 * implicit user — the same case upstream collapses to when networking isn't
 * compiled in (`CLIENT_ID_SERVER`, order_backup.cpp:171). With one user there
 * is only ever one pending backup, so it's a single slot keyed by tile rather
 * than a pool.
 *
 * Command-created ⇒ determinism-safe: nothing here runs unless the opt-in
 * `backup` flag rides a `sell_train` command, so the pinned replay corpus
 * (which never sets it) never allocates one and `buyVehicle`'s restore check
 * always misses.
 */

import type { TrainOrder } from './train';
import type { OrderOwner } from './orders_edit';
import { cloneOrder } from './orders_edit';

/** The consist properties `BaseConsist::CopyConsistPropertiesFrom` carries (base_consist.h:33-56). */
export interface BackupVehicle extends OrderOwner {
  name: string;
  groupId: number;
  serviceInterval: number;
  servintIsCustom: boolean;
  servintIsPercent: boolean;
  currentOrderTime: number;
  latenessCounter: number;
  timetableStart: number;
  timetableStarted: boolean;
  autofill: boolean;
  autofillPreserveWait: boolean;
}

/** The stashed data (order_backup.h `OrderBackup : BaseConsist`). Plain JSON ⇒ rides `TrainManagerState` for free. */
export interface OrderBackupEntry {
  tile: number;
  /**
   * Set when the source was order-list-shared: id of a still-alive share-mate
   * at backup time (order_backup.cpp:41-43 `this->clone`). Restore re-shares
   * with it via `cloneOrder` rather than replaying a private copy.
   */
  cloneId?: number | undefined;
  /** Only set when NOT shared — a private copy of the order list (:44-47). */
  orders?: TrainOrder[] | undefined;
  oldOrderIndex: number;
  groupId: number;
  name: string;
  serviceInterval: number;
  servintIsCustom: boolean;
  servintIsPercent: boolean;
  currentOrderTime: number;
  latenessCounter: number;
  timetableStart: number;
  timetableStarted: boolean;
  autofill: boolean;
  autofillPreserveWait: boolean;
}

/**
 * `OrderBackup::OrderBackup(v, user)` (order_backup.cpp:37-48). `owners` is
 * scanned for another vehicle already holding `v`'s exact `orders` array
 * (`v->IsOrderListShared()`) — if found, only its id is kept (`this->clone`);
 * otherwise the order list itself is deep-copied.
 */
export function makeOrderBackup<T extends BackupVehicle>(
  owners: Iterable<T>,
  v: T,
  tile: number,
): OrderBackupEntry {
  let cloneId: number | undefined;
  for (const other of owners) {
    if (other !== v && other.orders === v.orders) { cloneId = other.id; break; }
  }
  return {
    tile,
    cloneId,
    orders: cloneId === undefined ? v.orders.map((o) => ({ ...o })) : undefined,
    oldOrderIndex: v.currentOrder,
    groupId: v.groupId,
    name: v.name,
    serviceInterval: v.serviceInterval,
    servintIsCustom: v.servintIsCustom,
    servintIsPercent: v.servintIsPercent,
    currentOrderTime: v.currentOrderTime,
    latenessCounter: v.latenessCounter,
    timetableStart: v.timetableStart,
    timetableStarted: v.timetableStarted,
    autofill: v.autofill,
    autofillPreserveWait: v.autofillPreserveWait,
  };
}

/**
 * `OrderBackup::DoRestore` (order_backup.cpp:54-76), minus the GUI/window
 * invalidation calls that have no headless equivalent. `v` must already be in
 * `owners` (the caller adds a freshly-built vehicle to its manager's map
 * before restoring) so the `cloneId` lookup inside `cloneOrder` can find it.
 */
export function restoreOrderBackup<T extends BackupVehicle>(
  owners: Iterable<T>,
  v: T,
  backup: OrderBackupEntry,
): void {
  // :57-58 — re-share via the exact CO_SHARE command path. If the share-mate
  // is gone too, this is a no-op and `v` simply keeps its (empty) order list,
  // same as upstream: DoRestore never falls back to a private copy here.
  if (backup.cloneId !== undefined) {
    cloneOrder(owners, v.id, backup.cloneId, 'share');
  } else if (backup.orders && backup.orders.length > 0) {
    v.orders = backup.orders.map((o) => ({ ...o }));
  }
  // :71 `UpdateRealOrderIndex` — clamp into range rather than trust the old
  // index verbatim (the fresh list may be shorter than it was).
  v.currentOrder = v.orders.length > 0 ? Math.min(backup.oldOrderIndex, v.orders.length - 1) : 0;

  // :65-66 — a backed-up name that collides with a current one is dropped
  // rather than restored (IsUniqueVehicleName), mirroring renameTrain's scan.
  let name = backup.name;
  if (name !== '') {
    for (const other of owners) {
      if (other !== v && other.name === name) { name = ''; break; }
    }
  }
  v.name = name;
  v.serviceInterval = backup.serviceInterval;
  // base_consist.cpp:37-43 — these flags are only ever turned ON by a restore,
  // never off (a fresh vehicle starts all-false anyway, so this rarely bites);
  // ServiceIntervalIsPercent is the one exception, fully synced via Flip there.
  v.servintIsCustom = v.servintIsCustom || backup.servintIsCustom;
  v.servintIsPercent = backup.servintIsPercent;
  v.currentOrderTime = backup.currentOrderTime;
  v.latenessCounter = backup.latenessCounter;
  v.timetableStart = backup.timetableStart;
  v.timetableStarted = v.timetableStarted || backup.timetableStarted;
  v.autofill = v.autofill || backup.autofill;
  v.autofillPreserveWait = v.autofillPreserveWait || backup.autofillPreserveWait;
  // :75 `CMD_ADD_VEHICLE_GROUP` — restored directly; this sim assigns group
  // ids with a plain field write elsewhere too (state.ts `assignGroup`), with
  // no re-validation that the group still exists.
  v.groupId = backup.groupId;
}
