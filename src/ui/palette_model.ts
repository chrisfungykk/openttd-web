/**
 * Command palette model (U2) — pure fuzzy matching + keyboard state machine.
 *
 * No upstream equivalent: the palette is a SOTA addition (Roadmap v4 U2,
 * docs/DESIGN_SPEC.md:53). Spec docs/spec/48 §6. DOM-free so the ranking is a
 * vitest oracle; `command_palette.ts` renders it.
 */

/** The shape the palette needs from a `Command` (app/hotkeys.ts). */
export interface PaletteEntry {
  id: string;
  category: string;
  title: string;
  keywords?: string;
  /** Rendered binding label, e.g. 'Ctrl+K'. Not searched. */
  binding?: string;
}

export interface PaletteResult {
  entry: PaletteEntry;
  score: number;
}

/** Scoring weights (spec 48 §6). */
export const SCORE_BOUNDARY = 12;
export const SCORE_CONTIGUOUS = 6;
export const SCORE_PLAIN = 2;
export const SCORE_SUBSTRING = 8;
/** Earliness penalty per skipped leading char, floored. */
export const PENALTY_LEAD_MAX = 20;
/**
 * Per-gap penalty cap: 1 per character skipped *between* two matched
 * characters, at most this much per gap. Without it a query that lands on
 * several word boundaries far apart ties a contiguous prefix of the same
 * length — `'rail'` against "Restore all invisible layers" scored exactly as
 * high as against "Rail construction".
 */
export const PENALTY_GAP_MAX = 4;

const isBoundary = (hay: string, i: number): boolean =>
  i === 0 || hay[i - 1] === ' ' || hay[i - 1] === '.' || hay[i - 1] === '/';

/**
 * Case-insensitive subsequence score, or null when `query` is not a
 * subsequence of `hay`. Greedy left-to-right: upstream has no analogue to
 * compare against, so the rule is the simplest one that is total and stable.
 */
export function fuzzyScore(hay: string, query: string): number | null {
  if (query === '') return 0;
  const h = hay.toLowerCase();
  const q = query.toLowerCase();
  let score = 0;
  let hi = 0;
  let prev = -2;
  let first = -1;
  for (const ch of q) {
    let found = -1;
    for (let i = hi; i < h.length; i++) {
      if (h[i] === ch) {
        found = i;
        break;
      }
    }
    if (found < 0) return null;
    if (first < 0) first = found;
    if (isBoundary(h, found)) score += SCORE_BOUNDARY;
    else if (found === prev + 1) score += SCORE_CONTIGUOUS;
    else score += SCORE_PLAIN;
    if (prev >= 0 && found > prev + 1) {
      score -= Math.min(found - prev - 1, PENALTY_GAP_MAX);
    }
    prev = found;
    hi = found + 1;
  }
  score -= Math.min(first, PENALTY_LEAD_MAX);
  if (h.includes(q)) score += SCORE_SUBSTRING;
  return score;
}

/** Searchable haystack for an entry: `"<category> <title>"` plus keywords. */
export function haystack(e: PaletteEntry): string {
  return e.keywords ? `${e.category} ${e.title} ${e.keywords}` : `${e.category} ${e.title}`;
}

/**
 * Rank entries against a query. Empty query = every entry in registration order
 * (categories stay grouped). Otherwise score-descending, then title ascending —
 * total and deterministic, so the oracle can pin an exact order.
 */
export function filterCommands(
  entries: readonly PaletteEntry[],
  query: string,
): PaletteResult[] {
  if (query.trim() === '') return entries.map((entry) => ({ entry, score: 0 }));
  const out: PaletteResult[] = [];
  for (const entry of entries) {
    const s = fuzzyScore(haystack(entry), query.trim());
    if (s !== null) out.push({ entry, score: s });
  }
  out.sort((a, b) =>
    b.score - a.score || a.entry.title.localeCompare(b.entry.title),
  );
  return out;
}

export interface PaletteState {
  query: string;
  /** Selected index within the current result list. */
  index: number;
}

export type PaletteAction =
  | { kind: 'none'; state: PaletteState }
  | { kind: 'close'; state: PaletteState }
  | { kind: 'run'; state: PaletteState; id: string };

/**
 * Keyboard transition (spec 48 §6). Selection is clamped rather than wrapped —
 * the list is re-filtered on every keystroke, and wrapping past a shrinking
 * list loses the user's place. Any query edit resets the selection to 0.
 */
export function paletteKey(
  state: PaletteState,
  key: string,
  results: readonly PaletteResult[],
): PaletteAction {
  switch (key) {
    case 'Escape':
      return { kind: 'close', state: { query: '', index: 0 } };
    case 'ArrowDown':
      return {
        kind: 'none',
        state: { ...state, index: Math.min(state.index + 1, Math.max(0, results.length - 1)) },
      };
    case 'ArrowUp':
      return { kind: 'none', state: { ...state, index: Math.max(0, state.index - 1) } };
    case 'Home':
      return { kind: 'none', state: { ...state, index: 0 } };
    case 'End':
      return { kind: 'none', state: { ...state, index: Math.max(0, results.length - 1) } };
    case 'Enter': {
      const hit = results[state.index];
      if (!hit) return { kind: 'none', state };
      return { kind: 'run', state: { query: '', index: 0 }, id: hit.entry.id };
    }
    case 'Backspace':
      return { kind: 'none', state: { query: state.query.slice(0, -1), index: 0 } };
    default:
      if (key.length === 1) {
        return { kind: 'none', state: { query: state.query + key, index: 0 } };
      }
      return { kind: 'none', state };
  }
}
