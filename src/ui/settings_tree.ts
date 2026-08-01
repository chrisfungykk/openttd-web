/**
 * Settings tree model (U5, spec 51 §1-§3) — pure.
 *
 * Ports `RestrictionMode` + `SettingCategory` (settingentry_gui.h:32-39,
 * settings_internal.h:41-55), `IsVisibleByRestrictionMode`
 * (settingentry_gui.cpp:176-209) and `UpdateFilterState` (:217-247).
 *
 * Upstream's tree is `SettingsPage` nodes over `SettingEntry` leaves; ours is a
 * flat list with a `page` per entry, since our settings surface is one level
 * deep. The filter semantics are upstream's.
 */

/** `RestrictionMode` (settingentry_gui.h:32-39). */
export enum RestrictionMode {
  Basic = 0,
  Advanced = 1,
  All = 2,
  ChangedAgainstDefault = 3,
  ChangedAgainstNew = 4,
}

/** The restrict-dropdown labels (settings_gui.cpp:365-369). */
export const RESTRICT_LABELS: readonly string[] = [
  'Basic', 'Advanced', 'All', 'Changed', 'Changed (new game)',
];

/** `SettingCategory` bits (settings_internal.h:45-52). */
export const SC_BASIC_LIST = 1 << 0;
export const SC_ADVANCED_LIST = 1 << 1;
export const SC_EXPERT_LIST = 1 << 2;
/** A basic setting is in every list; advanced in advanced+expert; expert alone. */
export const SC_BASIC = SC_BASIC_LIST | SC_ADVANCED_LIST | SC_EXPERT_LIST;
export const SC_ADVANCED = SC_ADVANCED_LIST | SC_EXPERT_LIST;
export const SC_EXPERT = SC_EXPERT_LIST;

/** One leaf of the tree. */
export interface SettingEntry {
  /** Stable key — what the `set_setting` command takes. */
  key: string;
  /** Group heading (upstream's `SettingsPage`). */
  page: string;
  title: string;
  /** Help text; searched alongside the title (settingentry_gui.cpp:228-231). */
  help: string;
  /** `SettingCategory` bitmask. */
  cat: number;
  /** Current value. Booleans are the common case; numbers are supported. */
  value: boolean | number;
  /** Default value, for the CHANGED modes. */
  def: boolean | number;
}

/**
 * `IsVisibleByRestrictionMode` (settingentry_gui.cpp:176-209).
 *
 * `RM_CHANGED_AGAINST_NEW` needs a separate new-game settings object we do not
 * have (spec 51 §5), so it resolves against the defaults like
 * `RM_CHANGED_AGAINST_DEFAULT`.
 */
export function isVisibleByMode(e: SettingEntry, mode: RestrictionMode): boolean {
  if (mode === RestrictionMode.All) return true;
  if (mode === RestrictionMode.Basic) return (e.cat & SC_BASIC_LIST) !== 0;
  if (mode === RestrictionMode.Advanced) return (e.cat & SC_ADVANCED_LIST) !== 0;
  return e.value !== e.def;
}

/**
 * Upstream's `StringFilter`: whitespace-split, case-insensitive, **all** words
 * must appear (stringfilter_type.h). An empty query matches everything.
 */
export function matchesQuery(haystack: string, query: string): boolean {
  const words = query.trim().toLowerCase().split(/\s+/).filter((w) => w !== '');
  if (words.length === 0) return true;
  const h = haystack.toLowerCase();
  return words.every((w) => h.includes(w));
}

/**
 * `UpdateFilterState` (settingentry_gui.cpp:217-247): the text filter runs
 * first — over the title *and* the help text — and only a surviving entry is
 * then tested against the restriction mode.
 */
export function isVisible(
  e: SettingEntry, query: string, mode: RestrictionMode,
): boolean {
  if (!matchesQuery(`${e.title} ${e.help}`, query)) return false;
  return isVisibleByMode(e, mode);
}

export function filterSettings(
  entries: readonly SettingEntry[], query: string, mode: RestrictionMode,
): SettingEntry[] {
  return entries.filter((e) => isVisible(e, query, mode));
}

/** A page and its surviving leaves. */
export interface SettingsPage {
  page: string;
  entries: SettingEntry[];
}

/**
 * Group the filtered entries by page, in first-appearance order. A page with no
 * surviving leaf disappears entirely — upstream's `SettingsPage::UpdateFilterState`
 * behaviour reduced to one level (spec 51 §3).
 */
export function groupByPage(entries: readonly SettingEntry[]): SettingsPage[] {
  const pages: SettingsPage[] = [];
  const byName = new Map<string, SettingsPage>();
  for (const e of entries) {
    let p = byName.get(e.page);
    if (!p) {
      p = { page: e.page, entries: [] };
      byName.set(e.page, p);
      pages.push(p);
    }
    p.entries.push(e);
  }
  return pages;
}

/** The rendered rows: a page heading, then its leaves (or a folded heading). */
export interface SettingsLine {
  kind: 'page' | 'entry';
  text: string;
  /** Present on entry lines. */
  key?: string;
  /** Present on page lines. */
  page?: string;
  folded?: boolean;
}

/** Value as shown on the row, e.g. `[on]` / `[off]` / a number. */
export function valueLabel(e: SettingEntry): string {
  if (typeof e.value === 'boolean') return e.value ? '[on]' : '[off]';
  return String(e.value);
}

/**
 * Flatten filtered pages into display lines. A folded page shows its heading
 * only. Searching does not auto-unfold — upstream keeps the fold state and the
 * filter independent.
 */
export function settingsLines(
  pages: readonly SettingsPage[],
  folded: ReadonlySet<string>,
): SettingsLine[] {
  const out: SettingsLine[] = [];
  for (const p of pages) {
    const isFolded = folded.has(p.page);
    out.push({
      kind: 'page',
      text: `${isFolded ? '▸' : '▾'} ${p.page}`,
      page: p.page,
      folded: isFolded,
    });
    if (isFolded) continue;
    for (const e of p.entries) {
      out.push({ kind: 'entry', text: `    ${e.title}  ${valueLabel(e)}`, key: e.key });
    }
  }
  return out;
}

/** Toggle a page's fold state, returning the new set. */
export function toggleFold(folded: ReadonlySet<string>, page: string): Set<string> {
  const next = new Set(folded);
  if (!next.delete(page)) next.add(page);
  return next;
}
