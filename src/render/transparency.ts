/**
 * V5 (spec 46): transparency / invisibility / lock option bits + the zoom-level
 * LOD ladder. Pure and DOM-free — the vitest seam. `transparency.ts` upstream is
 * three `uint` masks plus inline predicates; this is the same, as a small class
 * so the app can subscribe to changes.
 *
 * Upstream: src/transparency.h:23-127, src/openttd.h:45-52, src/zoom_type.h:20-46.
 */

/** `TransparencyOption` (transparency.h:23-35). Bit index within each mask. */
export enum TransparencyOption {
  Signs = 0,
  Trees = 1,
  Houses = 2,
  Industries = 3,
  Buildings = 4,
  Bridges = 5,
  Structures = 6,
  Catenary = 7,
  Text = 8,
}
/** `TO_END` — number of option bits. */
export const TO_END = 9;

/** Button order + labels, matching `_nested_transparency_widgets` (gui:136-144). */
export const TRANSPARENCY_OPTIONS: ReadonlyArray<{
  opt: TransparencyOption;
  label: string;
  /** Toolbar glyph (we have no sprite buttons yet — U1 replaces these). */
  glyph: string;
  /** `TO_TEXT` has no invisibility button (transparency_gui.cpp:62). */
  invisible: boolean;
}> = [
  { opt: TransparencyOption.Signs, label: 'Signs', glyph: '⚑', invisible: true },
  { opt: TransparencyOption.Trees, label: 'Trees', glyph: '🌲', invisible: true },
  { opt: TransparencyOption.Houses, label: 'Houses', glyph: '🏠', invisible: true },
  { opt: TransparencyOption.Industries, label: 'Industries', glyph: '🏭', invisible: true },
  { opt: TransparencyOption.Buildings, label: 'Buildings', glyph: '🏗', invisible: true },
  { opt: TransparencyOption.Bridges, label: 'Bridges', glyph: '🌉', invisible: true },
  { opt: TransparencyOption.Structures, label: 'Structures', glyph: '📡', invisible: true },
  { opt: TransparencyOption.Catenary, label: 'Catenary', glyph: '⚡', invisible: true },
  { opt: TransparencyOption.Text, label: 'Loading text', glyph: '💬', invisible: false },
];

/** The 3-state ladder a draw layer sees (spec 46 §1). */
export type LayerMode = 'solid' | 'transparent' | 'invisible';

/** `DisplayOptions` (openttd.h:45-52). `DO_FULL_ANIMATION` is not ported. */
export enum DisplayOption {
  ShowTownNames = 0,
  ShowStationNames = 1,
  ShowSigns = 2,
  FullDetail = 5,
  ShowWaypointNames = 6,
  ShowCompetitorSigns = 7,
}

/** `ZoomLevel` (zoom_type.h:20-46). */
export enum ZoomLevel {
  In4x = 0,
  In2x = 1,
  Normal = 2,
  Out2x = 3,
  Out4x = 4,
  Out8x = 5,
}
/** `ZoomLevel::Detail` — at or below this, fine detail is drawn. */
export const ZOOM_DETAIL = ZoomLevel.Out2x;
/** `ZoomLevel::TextEffect` — above this, text effects are not drawn. */
export const ZOOM_TEXT_EFFECT = ZoomLevel.Out2x;
/** Signs switch to their small variant at or beyond this (viewport.cpp:1513). */
export const ZOOM_SMALL_SIGNS = ZoomLevel.Out4x;

/**
 * Camera orbit distance that reads as `ZoomLevel::Normal` — the camera's own
 * launch distance (camera.ts:46), so the default view is Normal by definition.
 */
export const NORMAL_DISTANCE = 60;

/**
 * Map a continuous orbit distance onto the discrete upstream ladder: each step
 * is a factor of 2 in scale (spec 46 §6). Clamped to the enum's range.
 */
export function zoomLevelFor(distance: number, normalDistance = NORMAL_DISTANCE): ZoomLevel {
  if (!(distance > 0) || !(normalDistance > 0)) return ZoomLevel.Normal;
  const step = Math.round(Math.log2(distance / normalDistance));
  return Math.min(ZoomLevel.Out8x, Math.max(ZoomLevel.In4x, ZoomLevel.Normal + step)) as ZoomLevel;
}

/** `_cur_dpi->zoom <= ZoomLevel::Detail` (road_cmd.cpp:1670). */
export const showsDetail = (zoom: ZoomLevel): boolean => zoom <= ZOOM_DETAIL;
/** `dpi->zoom > ZoomLevel::TextEffect` → skipped (texteff.cpp:120). */
export const showsTextEffect = (zoom: ZoomLevel): boolean => zoom <= ZOOM_TEXT_EFFECT;
/** `dpi->zoom >= ZoomLevel::Out4x` → small sign variant (viewport.cpp:1513). */
export const usesSmallSigns = (zoom: ZoomLevel): boolean => zoom >= ZOOM_SMALL_SIGNS;

const STORAGE_KEY = 'ottd.transparency';
const DISPLAY_KEY = 'ottd.displayOpt';
/** All label bits on: upstream's default `_display_opt` for a fresh config. */
const DEFAULT_DISPLAY =
  (1 << DisplayOption.ShowTownNames) |
  (1 << DisplayOption.ShowStationNames) |
  (1 << DisplayOption.ShowSigns) |
  (1 << DisplayOption.FullDetail) |
  (1 << DisplayOption.ShowWaypointNames) |
  (1 << DisplayOption.ShowCompetitorSigns);

/** Opacity used for the "transparent" mode in both tiers (spec 46 §5). */
export const TRANSPARENT_OPACITY = 0.35;

const bit = (n: number): number => (1 << n) >>> 0;
const hasBit = (mask: number, n: number): boolean => (mask & bit(n)) !== 0;

/**
 * The three masks + display options, with a change subscription. Mirrors the
 * free functions in transparency.h; every mutator is named after its upstream
 * counterpart.
 */
export class TransparencyState {
  /** `_transparency_opt`. */
  opt = 0;
  /** `_invisibility_opt`. */
  invisibility = 0;
  /** `_transparency_lock`. */
  lock = 0;
  /** `_display_opt`. */
  display = DEFAULT_DISPLAY;

  private listeners: Array<() => void> = [];

  onChange(cb: () => void): void {
    this.listeners.push(cb);
  }

  /** `MarkWholeScreenDirty` analogue — notify the render/UI subscribers. */
  private changed(): void {
    for (const cb of this.listeners) cb();
  }

  /** `IsTransparencySet` (transparency.h:50-53). */
  isTransparent(to: TransparencyOption): boolean {
    return hasBit(this.opt, to);
  }

  /** `IsInvisibilitySet` — requires *both* bits (transparency.h:61-64). */
  isInvisible(to: TransparencyOption): boolean {
    return hasBit(this.opt & this.invisibility, to);
  }

  isLocked(to: TransparencyOption): boolean {
    return hasBit(this.lock, to);
  }

  /** The effective 3-state mode a draw layer should use (spec 46 §1). */
  modeOf(to: TransparencyOption): LayerMode {
    if (this.isInvisible(to)) return 'invisible';
    if (this.isTransparent(to)) return 'transparent';
    return 'solid';
  }

  /** `ToggleTransparency` (transparency.h:71-74). */
  toggleTransparency(to: TransparencyOption): void {
    this.opt ^= bit(to);
    this.changed();
  }

  /** `ToggleInvisibility` (transparency.h:81-84) — the GUI strip's action. */
  toggleInvisibility(to: TransparencyOption): void {
    this.invisibility ^= bit(to);
    this.changed();
  }

  /** `ToggleInvisibilityWithTransparency` (transparency.h:93-102) — the hotkey. */
  toggleInvisibilityWithTransparency(to: TransparencyOption): void {
    if (this.isInvisible(to)) {
      this.invisibility &= ~bit(to);
      this.opt &= ~bit(to);
    } else {
      this.invisibility |= bit(to);
      this.opt |= bit(to);
    }
    this.changed();
  }

  /** `ToggleTransparencyLock` (transparency.h:109-112) — ctrl-click. */
  toggleLock(to: TransparencyOption): void {
    this.lock ^= bit(to);
    this.changed();
  }

  /**
   * `ResetRestoreAllTransparency` (transparency.h:115-127) — the `X` key.
   * Sets every non-locked option when none is currently set, else clears them.
   */
  resetRestoreAll(): void {
    const nonLocked = ((1 << TO_END) - 1) & ~this.lock;
    if ((this.opt & ~this.lock) === 0) this.opt |= nonLocked;
    else this.opt &= this.lock;
    this.changed();
  }

  /** `HasBit(_display_opt, x)`. */
  isDisplaySet(opt: DisplayOption): boolean {
    return hasBit(this.display, opt);
  }

  toggleDisplay(opt: DisplayOption): void {
    this.display ^= bit(opt);
    this.changed();
  }

  /**
   * Whether a label of the given kind should draw at all (viewport.cpp:1448-1452):
   * each kind has its own display bit, and signs additionally answer to
   * `IsInvisibilitySet(TO_SIGNS)`.
   */
  showsLabel(kind: 'town' | 'station' | 'waypoint' | 'sign'): boolean {
    switch (kind) {
      case 'town': return this.isDisplaySet(DisplayOption.ShowTownNames);
      case 'station': return this.isDisplaySet(DisplayOption.ShowStationNames);
      case 'waypoint': return this.isDisplaySet(DisplayOption.ShowWaypointNames);
      case 'sign':
        return this.isDisplaySet(DisplayOption.ShowSigns) && !this.isInvisible(TransparencyOption.Signs);
    }
  }

  /**
   * Road works / fine road decoration: `DO_FULL_DETAIL` *and* the zoom test
   * (road_cmd.cpp:1670).
   */
  showsRoadDetail(zoom: ZoomLevel): boolean {
    return this.isDisplaySet(DisplayOption.FullDetail) && showsDetail(zoom);
  }

  /** Serialised form (spec 46 §8). */
  toJSON(): { opt: number; invis: number; lock: number; display: number } {
    return { opt: this.opt, invis: this.invisibility, lock: this.lock, display: this.display };
  }

  /** Restore from a parsed blob; anything malformed leaves the field at default. */
  fromJSON(v: unknown): void {
    if (typeof v !== 'object' || v === null) return;
    const o = v as Record<string, unknown>;
    const mask = (1 << TO_END) - 1;
    if (typeof o['opt'] === 'number') this.opt = o['opt'] & mask;
    if (typeof o['invis'] === 'number') this.invisibility = o['invis'] & mask;
    if (typeof o['lock'] === 'number') this.lock = o['lock'] & mask;
    if (typeof o['display'] === 'number') this.display = o['display'] & 0xff;
  }

  /** Persist to localStorage (best-effort — a full/blocked store is not fatal). */
  save(store: Pick<Storage, 'setItem'> | undefined = globalThis.localStorage): void {
    if (!store) return;
    try {
      const j = this.toJSON();
      store.setItem(STORAGE_KEY, JSON.stringify({ opt: j.opt, invis: j.invis, lock: j.lock }));
      store.setItem(DISPLAY_KEY, String(j.display));
    } catch { /* private mode / quota — options just don't persist */ }
  }

  /** Load from localStorage; a corrupt or absent entry leaves the defaults. */
  load(store: Pick<Storage, 'getItem'> | undefined = globalThis.localStorage): void {
    if (!store) return;
    try {
      const raw = store.getItem(STORAGE_KEY);
      if (raw) this.fromJSON(JSON.parse(raw));
      const d = store.getItem(DISPLAY_KEY);
      if (d !== null && d !== '' && Number.isFinite(Number(d))) this.display = Number(d) & 0xff;
    } catch { /* corrupt entry — keep defaults */ }
  }
}

/**
 * Hotkey resolution (main_gui.cpp:500-518). Returns the action for a keydown, or
 * null when the combination isn't a transparency hotkey.
 *
 * `Ctrl+1..9` transparency, `Ctrl+Shift+1..8` invisibility (`TO_TEXT` excluded),
 * `Ctrl+X` toolbar, bare `X` reset/restore.
 */
export type TransparencyHotkey =
  | { action: 'transparency'; opt: TransparencyOption }
  | { action: 'invisibility'; opt: TransparencyOption }
  | { action: 'toolbar' }
  | { action: 'resetRestore' };

export function transparencyHotkey(
  key: string,
  mods: { ctrl: boolean; shift: boolean },
): TransparencyHotkey | null {
  const k = key.length === 1 ? key.toLowerCase() : key;
  if (mods.ctrl && k === 'x') return { action: 'toolbar' };
  if (!mods.ctrl && !mods.shift && k === 'x') return { action: 'resetRestore' };
  if (!mods.ctrl) return null;
  // Shift+digit yields a punctuation `key` on most layouts, so resolve the digit
  // from `code`-independent data: callers pass the physical digit as `key` when
  // shifted (main.ts uses e.code). Accept both here.
  const digit = /^[1-9]$/.test(k) ? Number(k) : 0;
  if (digit === 0) return null;
  const opt = (digit - 1) as TransparencyOption;
  if (mods.shift) {
    if (opt === TransparencyOption.Text) return null; // no invisibility for TO_TEXT
    return { action: 'invisibility', opt };
  }
  return { action: 'transparency', opt };
}
