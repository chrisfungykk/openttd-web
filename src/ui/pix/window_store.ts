/**
 * Per-window geometry persistence (U1). Our analogue of upstream's per-class
 * window prefs in openttd.cfg (window_gui.h:181-194 — `ini_key`, `pref_width`,
 * `pref_height`, `pref_sticky`; WindowDesc::LoadFromConfig/SaveToConfig).
 *
 * We have no window-class registry, so each opener supplies a stable
 * `persistKey` (the same string main.ts already uses for its openOnce map).
 * Spec docs/spec/47-window-system.md §3.
 */

const STORAGE_KEY = 'ottd.windows';

export interface WindowGeometry {
  x: number;
  y: number;
  /** User-resized width, if any (upstream pref_width). */
  w?: number;
  /** User-resized height, if any (upstream pref_height). */
  h?: number;
  /** Upstream pref_sticky (window.cpp:738 — set on ctrl-click). */
  sticky?: boolean;
  shaded?: boolean;
}

type Store = Record<string, WindowGeometry>;

function isGeometry(v: unknown): v is WindowGeometry {
  if (typeof v !== 'object' || v === null) return false;
  const g = v as Record<string, unknown>;
  const num = (k: string): boolean => g[k] === undefined || typeof g[k] === 'number';
  const bool = (k: string): boolean => g[k] === undefined || typeof g[k] === 'boolean';
  return (
    typeof g['x'] === 'number' &&
    typeof g['y'] === 'number' &&
    num('w') && num('h') && bool('sticky') && bool('shaded')
  );
}

/**
 * Read the whole store, dropping any entry that is not a well-formed geometry.
 * Same failure policy as V5's transparency masks: a corrupt entry is discarded,
 * never thrown on.
 */
export function loadStore(): Store {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return {};
    const out: Store = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (isGeometry(v)) out[k] = v;
    }
    return out;
  } catch {
    return {};
  }
}

function writeStore(s: Store): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(s));
  } catch {
    /* storage disabled / full — geometry is a convenience, never load-bearing */
  }
}

export function loadGeometry(key: string): WindowGeometry | undefined {
  return loadStore()[key];
}

/** Merge a partial geometry into the stored entry for `key`. */
export function saveGeometry(key: string, g: WindowGeometry): void {
  const s = loadStore();
  s[key] = { ...s[key], ...g };
  writeStore(s);
}

export function clearGeometry(key: string): void {
  const s = loadStore();
  if (!(key in s)) return;
  delete s[key];
  writeStore(s);
}
