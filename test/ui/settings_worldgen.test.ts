/**
 * U5 oracles — the settings tree + worldgen option models (spec 51).
 * Ports of settingentry_gui.cpp:176-209 (`IsVisibleByRestrictionMode`),
 * :217-247 (`UpdateFilterState`), settings_internal.h:45-52 (the category
 * bits), town_cmd.cpp:2432-2439, industry_cmd.cpp:2360-2376 and
 * map_func.h:340-345 (`Map::ScaleBySize`).
 */
import { describe, it, expect } from 'vitest';
import {
  isVisibleByMode, matchesQuery, isVisible, filterSettings, groupByPage,
  settingsLines, toggleFold, valueLabel,
  RestrictionMode, RESTRICT_LABELS,
  SC_BASIC, SC_ADVANCED, SC_EXPERT, SC_BASIC_LIST, SC_ADVANCED_LIST, SC_EXPERT_LIST,
  type SettingEntry,
} from '../../src/ui/settings_tree';
import {
  scaleBySize, logOf, townsForDensity, industriesForDensity, stepStartYear,
  worldgenSummary, defaultWorldgenOptions,
  TOWN_DENSITY_LABELS, INDUSTRY_DENSITY_LABELS, NUM_INITIAL_TOWNS,
  NUMOF_INDUSTRY_TABLE, MIN_START_YEAR, MAX_START_YEAR, ID_FUND_ONLY,
} from '../../src/ui/worldgen_options';

const st = (over: Partial<SettingEntry> & { key: string }): SettingEntry => ({
  page: 'Vehicles',
  title: over.key,
  help: '',
  cat: SC_BASIC,
  value: false,
  def: false,
  ...over,
});

// ---- categories + restriction modes (spec 51 §1) ------------------------

describe('SettingCategory bits (settings_internal.h:45-52)', () => {
  it('a basic setting is in every list; advanced in advanced+expert', () => {
    expect(SC_BASIC).toBe(SC_BASIC_LIST | SC_ADVANCED_LIST | SC_EXPERT_LIST);
    expect(SC_ADVANCED).toBe(SC_ADVANCED_LIST | SC_EXPERT_LIST);
    expect(SC_EXPERT).toBe(SC_EXPERT_LIST);
  });
});

describe('IsVisibleByRestrictionMode (settingentry_gui.cpp:176-209)', () => {
  it('RM_ALL shows everything, whatever the category', () => {
    for (const cat of [SC_BASIC, SC_ADVANCED, SC_EXPERT]) {
      expect(isVisibleByMode(st({ key: 'a', cat }), RestrictionMode.All)).toBe(true);
    }
  });

  it('RM_BASIC shows only settings carrying SC_BASIC_LIST', () => {
    expect(isVisibleByMode(st({ key: 'a', cat: SC_BASIC }), RestrictionMode.Basic)).toBe(true);
    expect(isVisibleByMode(st({ key: 'a', cat: SC_ADVANCED }), RestrictionMode.Basic)).toBe(false);
    expect(isVisibleByMode(st({ key: 'a', cat: SC_EXPERT }), RestrictionMode.Basic)).toBe(false);
  });

  it('RM_ADVANCED shows basic AND advanced, but not expert', () => {
    expect(isVisibleByMode(st({ key: 'a', cat: SC_BASIC }), RestrictionMode.Advanced)).toBe(true);
    expect(isVisibleByMode(st({ key: 'a', cat: SC_ADVANCED }), RestrictionMode.Advanced)).toBe(true);
    expect(isVisibleByMode(st({ key: 'a', cat: SC_EXPERT }), RestrictionMode.Advanced)).toBe(false);
  });

  it('the CHANGED modes show only settings differing from their default', () => {
    const unchanged = st({ key: 'a', value: false, def: false });
    const changed = st({ key: 'b', value: true, def: false });
    for (const m of [RestrictionMode.ChangedAgainstDefault, RestrictionMode.ChangedAgainstNew]) {
      expect(isVisibleByMode(unchanged, m)).toBe(false);
      expect(isVisibleByMode(changed, m)).toBe(true);
    }
  });

  it('numeric settings work in the CHANGED modes too', () => {
    expect(isVisibleByMode(st({ key: 'a', value: 5, def: 5 }), RestrictionMode.ChangedAgainstDefault)).toBe(false);
    expect(isVisibleByMode(st({ key: 'a', value: 7, def: 5 }), RestrictionMode.ChangedAgainstDefault)).toBe(true);
  });

  it('there is a label per mode', () => {
    expect(RESTRICT_LABELS).toHaveLength(5);
  });
});

// ---- the text filter (spec 51 §2) ---------------------------------------

describe('StringFilter semantics (settingentry_gui.cpp:228-231)', () => {
  it('an empty query matches everything', () => {
    expect(matchesQuery('anything', '')).toBe(true);
    expect(matchesQuery('anything', '   ')).toBe(true);
  });

  it('is case-insensitive and matches substrings', () => {
    expect(matchesQuery('Train breakdowns', 'BREAK')).toBe(true);
  });

  it('every word must appear (AND, not OR)', () => {
    expect(matchesQuery('Train breakdowns', 'train break')).toBe(true);
    expect(matchesQuery('Train breakdowns', 'train nope')).toBe(false);
  });

  it('searches the help text as well as the title', () => {
    const e = st({ key: 'a', title: 'Breakdowns', help: 'Trains lose reliability' });
    expect(isVisible(e, 'reliability', RestrictionMode.All)).toBe(true);
    expect(isVisible(e, 'zzz', RestrictionMode.All)).toBe(false);
  });

  it('the text filter runs first: a text miss hides regardless of mode', () => {
    const e = st({ key: 'a', title: 'Breakdowns', cat: SC_BASIC });
    expect(isVisible(e, 'zzz', RestrictionMode.All)).toBe(false);
  });

  it('a text hit still has to pass the restriction mode', () => {
    const e = st({ key: 'a', title: 'Expert thing', cat: SC_EXPERT });
    expect(isVisible(e, 'expert', RestrictionMode.All)).toBe(true);
    expect(isVisible(e, 'expert', RestrictionMode.Basic)).toBe(false);
  });
});

describe('filterSettings + grouping (spec 51 §3)', () => {
  const entries = [
    st({ key: 'a', page: 'Vehicles', title: 'Breakdowns', cat: SC_BASIC }),
    st({ key: 'b', page: 'Vehicles', title: 'Timetables', cat: SC_ADVANCED }),
    st({ key: 'c', page: 'Towns', title: 'Layouts', cat: SC_BASIC }),
    st({ key: 'd', page: 'Towns', title: 'New Towns', cat: SC_EXPERT }),
  ];

  it('filters by mode across pages', () => {
    expect(filterSettings(entries, '', RestrictionMode.Basic).map((e) => e.key))
      .toEqual(['a', 'c']);
    expect(filterSettings(entries, '', RestrictionMode.All)).toHaveLength(4);
  });

  it('groups into pages in first-appearance order', () => {
    const pages = groupByPage(filterSettings(entries, '', RestrictionMode.All));
    expect(pages.map((p) => p.page)).toEqual(['Vehicles', 'Towns']);
    expect(pages[0]!.entries.map((e) => e.key)).toEqual(['a', 'b']);
  });

  it('a page with no surviving leaf disappears entirely', () => {
    const pages = groupByPage(filterSettings(entries, 'breakdowns', RestrictionMode.All));
    expect(pages.map((p) => p.page)).toEqual(['Vehicles']);
  });

  it('an empty result yields no pages', () => {
    expect(groupByPage(filterSettings(entries, 'zzz', RestrictionMode.All))).toEqual([]);
  });
});

describe('display lines + folding', () => {
  const pages = groupByPage([
    st({ key: 'a', page: 'Vehicles', title: 'Breakdowns', value: true }),
    st({ key: 'b', page: 'Vehicles', title: 'Timetables' }),
  ]);

  it('renders a page heading then its leaves', () => {
    const lines = settingsLines(pages, new Set());
    expect(lines).toHaveLength(3);
    expect(lines[0]!.kind).toBe('page');
    expect(lines[0]!.text).toContain('Vehicles');
    expect(lines[1]!.kind).toBe('entry');
    expect(lines[1]!.key).toBe('a');
  });

  it('a folded page shows its heading only, with a collapsed marker', () => {
    const lines = settingsLines(pages, new Set(['Vehicles']));
    expect(lines).toHaveLength(1);
    expect(lines[0]!.text.startsWith('▸')).toBe(true);
    expect(lines[0]!.folded).toBe(true);
  });

  it('toggleFold flips one page without mutating the input', () => {
    const a = new Set(['Vehicles']);
    const b = toggleFold(a, 'Vehicles');
    expect(b.has('Vehicles')).toBe(false);
    expect(a.has('Vehicles')).toBe(true);
    expect(toggleFold(b, 'Towns').has('Towns')).toBe(true);
  });

  it('the value label renders booleans and numbers', () => {
    expect(valueLabel(st({ key: 'a', value: true }))).toBe('[on]');
    expect(valueLabel(st({ key: 'a', value: false }))).toBe('[off]');
    expect(valueLabel(st({ key: 'a', value: 7 }))).toBe('7');
  });
});

// ---- worldgen options (spec 51 §4) --------------------------------------

describe('Map::ScaleBySize (map_func.h:340-345)', () => {
  it('is CeilDiv(n, 16) at the 64x64 minimum (LogX+LogY = 12)', () => {
    expect(scaleBySize(16, 6, 6)).toBe(1);
    expect(scaleBySize(23, 6, 6)).toBe(2); // CeilDiv(23,16)
    expect(scaleBySize(5, 6, 6)).toBe(1);
  });

  it('is the identity at 256x256', () => {
    expect(scaleBySize(23, 8, 8)).toBe(23);
    expect(scaleBySize(55, 8, 8)).toBe(55);
  });

  it('quadruples at 512x512', () => {
    expect(scaleBySize(23, 9, 9)).toBe(23 * 4);
  });

  it('logOf inverts the power-of-two dimensions we offer', () => {
    expect([64, 128, 256, 512].map(logOf)).toEqual([6, 7, 8, 9]);
  });
});

describe('town density (town_cmd.cpp:2432-2439)', () => {
  it('ports num_initial_towns verbatim', () => {
    expect(NUM_INITIAL_TOWNS).toEqual([5, 11, 23, 46]);
    expect(TOWN_DENSITY_LABELS).toHaveLength(5); // + Custom
  });

  it('scales the preset by the map size', () => {
    expect(townsForDensity(2, 256, 256)).toBe(23);
    expect(townsForDensity(2, 512, 512)).toBe(92);
    expect(townsForDensity(2, 64, 64)).toBe(2); // CeilDiv(23,16)
  });

  it('always yields at least one town', () => {
    expect(townsForDensity(0, 64, 64)).toBeGreaterThanOrEqual(1);
  });

  it('a higher density yields more towns', () => {
    expect(townsForDensity(3, 256, 256)).toBeGreaterThan(townsForDensity(0, 256, 256));
  });

  it('the custom slot has no preset count (needs a text field, §5)', () => {
    expect(townsForDensity(4, 256, 256)).toBe(0);
  });
});

describe('industry density (industry_cmd.cpp:2360-2376)', () => {
  it('ports numof_industry_table verbatim', () => {
    expect(NUMOF_INDUSTRY_TABLE).toEqual([0, 0, 10, 25, 55, 80, 0]);
    expect(INDUSTRY_DENSITY_LABELS).toHaveLength(7);
  });

  it('funding-only and minimal generate none', () => {
    expect(industriesForDensity(ID_FUND_ONLY, 256, 256)).toBe(0);
    expect(industriesForDensity(1, 256, 256)).toBe(0);
  });

  it('scales the preset by the map size', () => {
    expect(industriesForDensity(4, 256, 256)).toBe(55);
    expect(industriesForDensity(4, 512, 512)).toBe(220);
    expect(industriesForDensity(4, 64, 64)).toBe(4); // CeilDiv(55,16)
  });

  it('a higher density yields more industries', () => {
    expect(industriesForDensity(5, 256, 256)).toBeGreaterThan(industriesForDensity(2, 256, 256));
  });
});

describe('start year stepper (genworld_gui.cpp:732)', () => {
  it('steps by the delta and clamps to our date range', () => {
    expect(stepStartYear(1950, 1)).toBe(1951);
    expect(stepStartYear(1950, -10)).toBe(1940);
    expect(stepStartYear(MIN_START_YEAR, -1)).toBe(MIN_START_YEAR);
    expect(stepStartYear(MAX_START_YEAR, 1)).toBe(MAX_START_YEAR);
  });
});

describe('worldgen summary', () => {
  it('defaults to normal towns, normal industries, 1950', () => {
    const o = defaultWorldgenOptions();
    expect(o).toEqual({ townDensity: 2, industryDensity: 4, startYear: 1950 });
    expect(worldgenSummary(o, 256, 256)).toBe('23 towns · 55 industries · 1950');
  });

  it('says "no industries" under funding-only', () => {
    expect(worldgenSummary({ townDensity: 2, industryDensity: 0, startYear: 1950 }, 256, 256))
      .toContain('no industries');
  });

  it('tracks the map size', () => {
    const o = defaultWorldgenOptions();
    expect(worldgenSummary(o, 512, 512)).toBe('92 towns · 220 industries · 1950');
  });
});
