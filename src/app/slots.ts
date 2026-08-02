/**
 * H3 (Roadmap v5, spec 77 §4): save slots in IndexedDB.
 *
 * Upstream writes autosaves as files into `save/autosave/`. A browser has no
 * such directory, so the slots live in IndexedDB: one database, one object
 * store keyed by slot id. Downloading a save is unchanged — that export path is
 * still the way a save leaves the browser.
 *
 * IndexedDB rather than localStorage because a 256² save is well past
 * localStorage's ~5 MB string budget, and IndexedDB stores the `Uint8Array`
 * without a base64 round-trip.
 *
 * Nothing here touches the sim: the bytes are whatever `saveGame()` produced.
 */

import { str } from '../ui/lang/strings';

export const DB_NAME = 'openttd-web-saves';
export const DB_VERSION = 1;
export const STORE = 'slots';

/** The reserved slot a tab-close writes to (spec 77 §3). */
export const CRASH_SLOT = 'crash';

export type SlotKind = 'autosave' | 'crash' | 'manual';

export interface SaveSlot {
  /** `autosave0` … `autosave15`, `crash`, or `manual:<name>`. */
  id: string;
  kind: SlotKind;
  bytes: Uint8Array;
  /** Wall-clock ms the slot was written. */
  savedAt: number;
  /** Game date + tick, so a slot can be described without decoding it. */
  gameYear: number;
  gameMonth: number;
  tick: number;
  /** `SAVE_VERSION` at write time. */
  version: number;
}

/** A slot without its bytes — what the manager window lists. */
export type SlotInfo = Omit<SaveSlot, 'bytes'> & { size: number };

/** Whether this environment can store slots at all. */
export function slotsAvailable(): boolean {
  return typeof indexedDB !== 'undefined';
}

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!slotsAvailable()) {
      reject(new Error('IndexedDB unavailable — save slots are disabled'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (): void => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'id' });
    };
    req.onsuccess = (): void => resolve(req.result);
    req.onerror = (): void => reject(req.error ?? new Error('IndexedDB open failed'));
  });
}

function run<T>(
  mode: IDBTransactionMode,
  fn: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  return open().then((db) => new Promise<T>((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const req = fn(tx.objectStore(STORE));
    req.onsuccess = (): void => resolve(req.result);
    // A quota-exceeded write is a reportable condition, not a crash: the
    // previous slot contents are untouched and the caller decides what to say.
    req.onerror = (): void => reject(req.error ?? new Error('IndexedDB request failed'));
    tx.oncomplete = (): void => db.close();
  }));
}

/** Write (or overwrite) a slot. */
export async function putSlot(slot: SaveSlot): Promise<void> {
  await run('readwrite', (s) => s.put(slot) as IDBRequest<IDBValidKey>);
}

/** Read a slot's full record, bytes included. */
export function getSlot(id: string): Promise<SaveSlot | undefined> {
  return run<SaveSlot | undefined>('readonly', (s) => s.get(id) as IDBRequest<SaveSlot | undefined>);
}

/** Delete a slot. Deleting one that does not exist is not an error. */
export async function deleteSlot(id: string): Promise<void> {
  await run('readwrite', (s) => s.delete(id) as IDBRequest<undefined>);
}

/** Every slot, newest first, without the bytes. */
export async function listSlots(): Promise<SlotInfo[]> {
  const all = await run<SaveSlot[]>('readonly', (s) => s.getAll() as IDBRequest<SaveSlot[]>);
  return all
    .map(({ bytes, ...rest }) => ({ ...rest, size: bytes?.byteLength ?? 0 }))
    .sort((a, b) => b.savedAt - a.savedAt);
}

/** The highest `autosaveN` slot present, or -1 — where a resumed ring continues. */
export function highestAutosaveNumber(slots: { id: string; kind: SlotKind }[]): number {
  let best = -1;
  for (const s of slots) {
    if (s.kind !== 'autosave') continue;
    const m = /^autosave(\d+)$/.exec(s.id);
    if (!m) continue;
    const n = Number(m[1]);
    if (n > best) best = n;
  }
  return best;
}

/** H4 (spec 78): month names resolve through the string table. */
export const MONTH_STRING_IDS = [
  'STR_MONTH_JAN', 'STR_MONTH_FEB', 'STR_MONTH_MAR', 'STR_MONTH_APR',
  'STR_MONTH_MAY', 'STR_MONTH_JUN', 'STR_MONTH_JUL', 'STR_MONTH_AUG',
  'STR_MONTH_SEP', 'STR_MONTH_OCT', 'STR_MONTH_NOV', 'STR_MONTH_DEC',
];

/**
 * One line describing a slot for the manager window.
 *
 * "autosave3" says nothing about which save it is, so the label leads with the
 * in-game date and follows with when it was written (spec 77 §3).
 */
export function describeSlot(slot: SlotInfo, now = Date.now()): string {
  const monthId = MONTH_STRING_IDS[slot.gameMonth];
  const month = monthId === undefined ? '???' : str(monthId);
  const kb = Math.max(1, Math.round(slot.size / 1024));
  const age = ageText(now - slot.savedAt);
  const tag = slot.kind === 'crash' ? 'recovery' : slot.kind === 'manual' ? 'manual' : 'auto';
  return `${slot.id} · ${month} ${slot.gameYear} · ${tag} · ${age} · ${kb} kB`;
}

/**
 * The slot a pending "load this slot" request names, if any.
 *
 * Loading replaces the whole scene, which `startGame` builds and has no
 * teardown for, so a slot load reloads the page and is picked up here on the
 * way through boot. `sessionStorage` rather than the URL: the request is
 * one-shot and should not survive being bookmarked or shared.
 */
const BOOT_SLOT_KEY = 'ottd:bootSlot';

/** Ask the next boot to start from `id`. */
export function requestSlotOnBoot(id: string): void {
  try {
    sessionStorage.setItem(BOOT_SLOT_KEY, id);
  } catch { /* storage disabled: the reload just starts normally */ }
}

/** Consume a pending boot-slot request. Returns null when there is none. */
export function takeBootSlot(): string | null {
  try {
    const id = sessionStorage.getItem(BOOT_SLOT_KEY);
    if (id !== null) sessionStorage.removeItem(BOOT_SLOT_KEY);
    return id;
  } catch {
    return null;
  }
}

/**
 * "just now" / "12 minutes ago" / "3 hours ago" / "5 days ago".
 *
 * H4 (spec 78): through the string table, so the plural agrees with the count
 * in whatever pack is loaded — `{P minute minutes}` under a form-6 pack picks
 * between three words, not two.
 */
export function ageText(ms: number): string {
  if (ms < 60_000) return str('STR_SAVELOAD_AGE_NOW');
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 60) return str('STR_SAVELOAD_AGE_MINUTES', minutes);
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return str('STR_SAVELOAD_AGE_HOURS', hours);
  return str('STR_SAVELOAD_AGE_DAYS', Math.floor(hours / 24));
}
