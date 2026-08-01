/**
 * Hotkey registry (U2) — our `HotkeyList` (hotkeys.cpp:255-311) over a single
 * flat, global list of commands.
 *
 * Upstream keeps one `HotkeyList` per window class and walks the window stack
 * front-to-back offering each the keycode (window.cpp:2683-2691), falling back
 * to the global list. We have no per-window lists — every binding in this port
 * is global — so the ladder collapses to a single `match()`; see spec 48 §4.
 *
 * Persistence mirrors `HotkeyList::Load` (:269-284): an entry present in storage
 * *replaces* the defaults (an empty string therefore means "unbound", not
 * "restore the default"), and a malformed entry is dropped rather than thrown
 * on — the same policy V5 uses for the transparency masks.
 */

import {
  keycodesToString, parseKeycodes, WKC_GLOBAL_HOTKEY, WKC_NONE,
} from './keycode';

/** A registered action. `run` is the only side-effecting part. */
export interface Command {
  /** Stable id — the storage key and the palette's identity. */
  id: string;
  /** Palette section, e.g. 'Build', 'Windows', 'View'. */
  category: string;
  title: string;
  run: () => void;
  /** Default bindings as keycodes (empty = unbound by default). */
  defaults?: number[];
  /** Extra palette search terms beyond category + title. */
  keywords?: string;
}

const STORAGE_KEY = 'ottd.hotkeys';

/**
 * Upstream's `Hotkey::keycodes` is a `std::set<uint16_t>` — deduped and ordered.
 * We store an array, so normalise on every write to keep in-memory order equal
 * to the stored order (otherwise a save→load round-trip reorders the bindings).
 */
const normalise = (codes: readonly number[]): number[] =>
  [...new Set(codes)].filter((k) => k !== WKC_NONE).sort((a, b) => a - b);

export class HotkeyRegistry {
  private commands: Command[] = [];
  private byId = new Map<string, Command>();
  /** commandId → its bound keycodes (a set, as upstream's Hotkey::keycodes is). */
  private bindings = new Map<string, number[]>();
  /** Fires after any rebinding, so open windows can redraw their labels. */
  private listeners: Array<() => void> = [];

  /** Register a command with its default bindings. Ids must be unique. */
  register(cmd: Command): void {
    if (this.byId.has(cmd.id)) throw new Error(`hotkeys: duplicate command '${cmd.id}'`);
    this.commands.push(cmd);
    this.byId.set(cmd.id, cmd);
    this.bindings.set(cmd.id, normalise(cmd.defaults ?? []));
  }

  registerAll(cmds: readonly Command[]): void {
    for (const c of cmds) this.register(c);
  }

  all(): readonly Command[] {
    return this.commands;
  }

  get(id: string): Command | undefined {
    return this.byId.get(id);
  }

  keycodesOf(id: string): readonly number[] {
    return this.bindings.get(id) ?? [];
  }

  /** Replace a command's bindings wholesale (the rebinding window's write). */
  setKeycodes(id: string, keycodes: readonly number[]): void {
    if (!this.byId.has(id)) return;
    this.bindings.set(id, normalise(keycodes));
    this.save();
    for (const l of this.listeners) l();
  }

  /** Restore every command to its registered defaults and clear storage. */
  resetDefaults(): void {
    for (const c of this.commands) this.bindings.set(c.id, normalise(c.defaults ?? []));
    this.save();
    for (const l of this.listeners) l();
  }

  onChange(cb: () => void): void {
    this.listeners.push(cb);
  }

  /**
   * `HotkeyList::CheckMatch` (hotkeys.cpp:301-311): first command whose set
   * contains the keycode (or its GLOBAL-flagged form). First-wins, so a
   * duplicate binding registered later is shadowed — the rebinding window
   * surfaces that rather than silently resolving it.
   */
  match(keycode: number, globalOnly = false): Command | null {
    if (keycode === WKC_NONE) return null;
    for (const c of this.commands) {
      const codes = this.bindings.get(c.id);
      if (!codes) continue;
      if (codes.includes(keycode | WKC_GLOBAL_HOTKEY)) return c;
      if (!globalOnly && codes.includes(keycode)) return c;
    }
    return null;
  }

  /** Every command bound to `keycode`, in registration order (first is live). */
  conflicts(keycode: number): Command[] {
    if (keycode === WKC_NONE) return [];
    return this.commands.filter((c) => {
      const codes = this.bindings.get(c.id) ?? [];
      return codes.includes(keycode) || codes.includes(keycode | WKC_GLOBAL_HOTKEY);
    });
  }

  /** Run the command bound to a keycode; true when one was found. */
  dispatch(keycode: number): boolean {
    const c = this.match(keycode);
    if (!c) return false;
    c.run();
    return true;
  }

  // ---- persistence (HotkeyList::Load / ::Save, hotkeys.cpp:269-297) ----

  /** Serialise to the storage shape: `{ [id]: "CTRL+K,F1" }`. */
  toJSON(): Record<string, string> {
    const out: Record<string, string> = {};
    for (const c of this.commands) {
      out[c.id] = keycodesToString(this.bindings.get(c.id) ?? []);
    }
    return out;
  }

  /**
   * Apply a stored map. A key present here clears that command's defaults first
   * (upstream `:275-280`), so `""` unbinds; unknown ids and non-string values
   * are dropped.
   */
  applyStored(stored: Record<string, unknown>): void {
    for (const [id, value] of Object.entries(stored)) {
      if (!this.byId.has(id) || typeof value !== 'string') continue;
      this.bindings.set(id, normalise(parseKeycodes(value)));
    }
  }

  load(): void {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const parsed: unknown = JSON.parse(raw);
      if (typeof parsed !== 'object' || parsed === null) return;
      this.applyStored(parsed as Record<string, unknown>);
    } catch {
      /* corrupt store — keep the defaults (V5 mask policy) */
    }
  }

  save(): void {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.toJSON()));
    } catch {
      /* storage disabled/full — bindings stay in memory for this session */
    }
  }
}
