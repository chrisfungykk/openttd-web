/**
 * U2 oracles — command-palette ranking + keyboard state machine (spec 48 §6).
 * No upstream source: the palette is a SOTA addition, so these pin *our* rules.
 */
import { describe, it, expect } from 'vitest';
import {
  fuzzyScore, haystack, filterCommands, paletteKey,
  SCORE_BOUNDARY, SCORE_CONTIGUOUS, SCORE_PLAIN, SCORE_SUBSTRING, PENALTY_GAP_MAX,
  type PaletteEntry, type PaletteState,
} from '../../src/ui/palette_model';

const e = (id: string, category: string, title: string, keywords?: string): PaletteEntry =>
  keywords === undefined ? { id, category, title } : { id, category, title, keywords };

describe('fuzzyScore', () => {
  it('an empty query scores 0 against anything', () => {
    expect(fuzzyScore('Build Rail', '')).toBe(0);
  });

  it('returns null when the query is not a subsequence', () => {
    expect(fuzzyScore('Build Rail', 'zz')).toBeNull();
    expect(fuzzyScore('Build Rail', 'liar')).toBeNull(); // out of order
  });

  it('is case-insensitive', () => {
    expect(fuzzyScore('Build Rail', 'BR')).toBe(fuzzyScore('build rail', 'br'));
  });

  it('rewards word-boundary hits over mid-word ones', () => {
    // 'br' = B at 0 (boundary) + R at 6 (boundary, after the space), minus the
    // capped 4-char gap between them.
    expect(fuzzyScore('Build Rail', 'br')).toBe(SCORE_BOUNDARY * 2 - PENALTY_GAP_MAX);
    // 'ui' = u at 1 (plain) + i at 2 (contiguous), 1 leading char skipped,
    // plus the substring bonus — mid-word, so it still loses to 'br'.
    expect(fuzzyScore('Build Rail', 'ui'))
      .toBe(SCORE_PLAIN + SCORE_CONTIGUOUS - 1 + SCORE_SUBSTRING);
    expect(fuzzyScore('Build Rail', 'br')!).toBeGreaterThan(fuzzyScore('Build Rail', 'ui')!);
  });

  it('rewards contiguity and the whole-query substring', () => {
    // 'bui' = boundary + 2 contiguous, plus the substring bonus.
    expect(fuzzyScore('Build Rail', 'bui'))
      .toBe(SCORE_BOUNDARY + SCORE_CONTIGUOUS * 2 + SCORE_SUBSTRING);
  });

  it('penalises a late first match (earliness), floored', () => {
    const early = fuzzyScore('xy target', 't')!;
    const late = fuzzyScore('xxxxxxxxxxxxxxxxxxxxxxxxxxxx target', 't')!;
    expect(late).toBeLessThan(early);
    // The floor keeps a very long haystack from going unboundedly negative.
    expect(late).toBeGreaterThan(-100);
  });

  it('a prefix outranks a scattered subsequence for the same query', () => {
    expect(fuzzyScore('Rail construction', 'rail')!)
      .toBeGreaterThan(fuzzyScore('Restore all invisible layers', 'rail')!);
  });
});

describe('haystack', () => {
  it('searches category + title, and keywords when present', () => {
    expect(haystack(e('a', 'Build', 'Rail'))).toBe('Build Rail');
    expect(haystack(e('a', 'Build', 'Rail', 'track'))).toBe('Build Rail track');
  });
});

describe('filterCommands', () => {
  const entries = [
    e('build.rail', 'Build', 'Rail construction'),
    e('build.road', 'Build', 'Road construction'),
    e('win.finances', 'Windows', 'Finances', 'money loan'),
    e('view.perf', 'View', 'Performance HUD', 'fps stats'),
  ];

  it('an empty query lists everything in registration order', () => {
    expect(filterCommands(entries, '').map((r) => r.entry.id))
      .toEqual(entries.map((x) => x.id));
    expect(filterCommands(entries, '   ').map((r) => r.entry.id))
      .toEqual(entries.map((x) => x.id));
  });

  it('drops non-matches', () => {
    expect(filterCommands(entries, 'zzz')).toEqual([]);
  });

  it('matches through keywords, not just the title', () => {
    expect(filterCommands(entries, 'money').map((r) => r.entry.id)).toEqual(['win.finances']);
    expect(filterCommands(entries, 'fps').map((r) => r.entry.id)).toEqual(['view.perf']);
  });

  it('ranks by score, then title — a total, stable order', () => {
    const ids = filterCommands(entries, 'rc').map((r) => r.entry.id);
    // Both Build rows match 'rc'; 'Rail construction' scores the boundary R.
    expect(ids[0]).toBe('build.rail');
    // Equal scores fall back to the title: two identical-scoring entries.
    const tie = [e('b', 'X', 'Beta'), e('a', 'X', 'Alpha')];
    expect(filterCommands(tie, 'x').map((r) => r.entry.id)).toEqual(['a', 'b']);
  });

  it('a full title query puts that command first', () => {
    expect(filterCommands(entries, 'Performance HUD')[0]!.entry.id).toBe('view.perf');
  });
});

describe('paletteKey (spec 48 §6)', () => {
  const results = filterCommands(
    [e('a', 'C', 'Alpha'), e('b', 'C', 'Beta'), e('c', 'C', 'Gamma')],
    '',
  );
  const st = (query = '', index = 0): PaletteState => ({ query, index });

  it('Escape closes and clears the query', () => {
    const r = paletteKey(st('rail', 2), 'Escape', results);
    expect(r.kind).toBe('close');
    expect(r.state).toEqual({ query: '', index: 0 });
  });

  it('arrows move the selection and clamp at both ends (no wrap)', () => {
    expect(paletteKey(st('', 0), 'ArrowDown', results).state.index).toBe(1);
    expect(paletteKey(st('', 2), 'ArrowDown', results).state.index).toBe(2);
    expect(paletteKey(st('', 1), 'ArrowUp', results).state.index).toBe(0);
    expect(paletteKey(st('', 0), 'ArrowUp', results).state.index).toBe(0);
  });

  it('Home/End jump to the ends', () => {
    expect(paletteKey(st('', 2), 'Home', results).state.index).toBe(0);
    expect(paletteKey(st('', 0), 'End', results).state.index).toBe(2);
  });

  it('arrows on an empty result list stay at 0', () => {
    expect(paletteKey(st('', 0), 'ArrowDown', []).state.index).toBe(0);
    expect(paletteKey(st('', 0), 'End', []).state.index).toBe(0);
  });

  it('Enter runs the selected command and resets', () => {
    const r = paletteKey(st('', 1), 'Enter', results);
    expect(r.kind).toBe('run');
    expect(r.kind === 'run' && r.id).toBe('b');
    expect(r.state).toEqual({ query: '', index: 0 });
  });

  it('Enter with no results does nothing', () => {
    expect(paletteKey(st('zz', 0), 'Enter', []).kind).toBe('none');
  });

  it('printable characters append and Backspace trims, both resetting the index', () => {
    expect(paletteKey(st('ra', 3), 'i', results).state).toEqual({ query: 'rai', index: 0 });
    expect(paletteKey(st('rai', 3), 'Backspace', results).state).toEqual({ query: 'ra', index: 0 });
    expect(paletteKey(st('', 0), 'Backspace', results).state.query).toBe('');
  });

  it('unhandled multi-character keys are inert', () => {
    expect(paletteKey(st('x', 1), 'Shift', results).state).toEqual({ query: 'x', index: 1 });
    expect(paletteKey(st('x', 1), 'F5', results).state).toEqual({ query: 'x', index: 1 });
  });
});
