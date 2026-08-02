/**
 * H3 (Roadmap v5, spec 77): autosave scheduling and the numbered slot ring.
 *
 * Behaviour is upstream's; storage is ours (a browser has no `save/autosave/`).
 * This module holds the two pure pieces — when to fire, and which slot to write
 * — so both are testable without IndexedDB or a clock. `slots.ts` is the
 * storage, `main.ts` wires them to the frame loop.
 *
 * Upstream: `src/openttd.cpp:1288-1317` (the real-time interval timer),
 * `src/fios.cpp:697-751` (`FiosNumberedSaveName`),
 * `src/table/settings/gui_settings.ini:57-63, 649-655` (the two settings),
 * `src/settings_gui.cpp:78-85` (the offered intervals). Pinned at 15.3
 * `14ec60f2`.
 */

/**
 * The intervals the settings dropdown offers, in minutes.
 * `settings_gui.cpp:79-85`. Index 0 (zero minutes) is "off".
 */
export const AUTOSAVE_INTERVALS = [0, 10, 30, 60, 120] as const;

/** `gui.autosave_interval` default: every 10 minutes (gui_settings.ini:61). */
export const DEFAULT_AUTOSAVE_MINUTES = 10;

/** `gui.autosave_interval` bounds (gui_settings.ini:62-63). */
export const MIN_AUTOSAVE_MINUTES = 0;
export const MAX_AUTOSAVE_MINUTES = 1440;

/** `gui.max_num_autosaves` default (gui_settings.ini:653). */
export const DEFAULT_MAX_AUTOSAVES = 16;

/**
 * Which dropdown entry represents `minutes`.
 *
 * Upstream walks the list and stops at the first entry `>=` the stored value
 * (`settings_gui.cpp:498-504`), so a setting outside the list — legal, since
 * the stored type is a free uint32 — still shows as *some* entry rather than
 * as nothing. A value above every entry lands on the last.
 */
export function autosaveDropdownIndex(minutes: number): number {
  let index = 0;
  for (const m of AUTOSAVE_INTERVALS) {
    index++;
    if (minutes <= m) break;
  }
  return index - 1;
}

/** Where the interval is persisted. Upstream keeps it in openttd.cfg. */
const STORAGE_KEY = 'ottd:autosaveMinutes';

/** The stored interval, or the default. A garbage value falls back. */
export function loadAutosaveMinutes(): number {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw === null) return DEFAULT_AUTOSAVE_MINUTES;
    const n = Number(raw);
    if (!Number.isFinite(n) || n < MIN_AUTOSAVE_MINUTES || n > MAX_AUTOSAVE_MINUTES) {
      return DEFAULT_AUTOSAVE_MINUTES;
    }
    return Math.trunc(n);
  } catch {
    return DEFAULT_AUTOSAVE_MINUTES; // private mode / storage disabled
  }
}

/** Persist the interval. A failure to store is not worth interrupting play. */
export function saveAutosaveMinutes(minutes: number): void {
  try {
    localStorage.setItem(STORAGE_KEY, String(Math.trunc(minutes)));
  } catch { /* storage disabled */ }
}

/**
 * The numbered autosave ring (`FiosNumberedSaveName`, fios.cpp:697-742).
 *
 * `number` starts at -1 and is **pre-incremented**, so the first filename of a
 * fresh session is slot 0; resuming a session that last wrote slot 3 continues
 * at 4. Reaching `maxSlots` wraps to 0, overwriting the oldest.
 */
export class NumberedSaveName {
  /** The slot most recently *written*; -1 before the first one. */
  number: number;

  constructor(
    private readonly prefix = 'autosave',
    private maxSlots: number = DEFAULT_MAX_AUTOSAVES,
    startFrom = -1,
  ) {
    this.number = startFrom;
  }

  /** Advance the ring and return the next slot's name. */
  filename(): string {
    // fios.cpp:740 — pre-increment, then wrap. With maxSlots 0 the comparison
    // is always true, so every save lands in slot 0; that is what upstream's
    // arithmetic does with the setting at its minimum, not a special case.
    if (++this.number >= this.maxSlots) this.number = 0;
    return `${this.prefix}${this.number}`;
  }

  /** Change the ring size; an out-of-range current slot wraps on next use. */
  setMaxSlots(n: number): void {
    this.maxSlots = Math.max(0, Math.min(255, Math.trunc(n)));
  }

  get slots(): number {
    return this.maxSlots;
  }
}

/**
 * The real-time autosave timer (`openttd.cpp:1289-1317`).
 *
 * Real time, not game time: it fires every N wall-clock minutes whatever the
 * game speed, and a paused game still autosaves. `tick(now)` returns true on
 * each firing; feed it the same `performance.now()` the frame loop uses.
 */
export class AutosaveTimer {
  private intervalMs: number;
  private elapsed = 0;
  private last: number | null = null;

  constructor(minutes: number = DEFAULT_AUTOSAVE_MINUTES) {
    this.intervalMs = this.clamp(minutes) * 60_000;
  }

  private clamp(minutes: number): number {
    if (!Number.isFinite(minutes)) return 0;
    return Math.max(MIN_AUTOSAVE_MINUTES, Math.min(MAX_AUTOSAVE_MINUTES, Math.trunc(minutes)));
  }

  /** Zero minutes is off, and is the only value that is. */
  get enabled(): boolean {
    return this.intervalMs > 0;
  }

  get minutes(): number {
    return Math.trunc(this.intervalMs / 60_000);
  }

  /** Milliseconds accumulated toward the next firing. */
  get pendingMs(): number {
    return this.elapsed;
  }

  /**
   * `ChangeAutosaveFrequency` (openttd.cpp:1314-1317).
   *
   * Without `reset` the elapsed time carries over, so shortening the interval
   * below what has already elapsed fires on the next tick — upstream documents
   * that at `:1305-1313` and it is deliberate, not a rounding artefact.
   */
  setIntervalMinutes(minutes: number, reset = false): void {
    this.intervalMs = this.clamp(minutes) * 60_000;
    if (reset) this.elapsed = 0;
  }

  /**
   * Advance to `now` and report whether an autosave is due.
   *
   * The first call only establishes the baseline (there is no delta from a
   * clock we have not read yet). A backgrounded tab produces one enormous
   * delta on return; that fires once, not once per missed interval — an
   * autosave burst on tab focus is not what upstream's timer would have done
   * with real elapsed time either, since it saves the *current* state.
   */
  tick(now: number): boolean {
    if (this.last === null) {
      this.last = now;
      return false;
    }
    const dt = Math.max(0, now - this.last);
    this.last = now;
    if (!this.enabled) return false;
    this.elapsed += dt;
    if (this.elapsed < this.intervalMs) return false;
    this.elapsed = 0;
    return true;
  }

  /** Forget the baseline, e.g. after a save the player triggered by hand. */
  reset(): void {
    this.elapsed = 0;
  }
}
