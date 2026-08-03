/**
 * Q7 — the localization migration, and the structural rule that holds it.
 *
 * The sweep itself was mechanical (`tools/loc-migrate.mjs`); what needs a test
 * is that it *stays* swept. A new window written with raw literals would
 * silently reopen the gap, and nobody would notice until a translator asked
 * why one button is still English.
 *
 * Sources are read through Vite's `?raw` imports rather than `node:fs`, the
 * same way `test/app/structure.test.ts` does, so the check runs in the browser
 * environment the rest of the suite uses.
 */

import { describe, expect, it } from 'vitest';
import {
  ENGLISH_STRINGS, LANGUAGES, allStringIds, languagePackUrl, selectLanguage, str,
} from '../../src/ui/lang/strings';
import { DEFAULT_CONTEXT, formatString, type StringParam } from '../../src/ui/lang/format';

// The files the sweep rewrote, plus the ones it deliberately left alone. Both
// halves matter: the first proves the migration happened, the second records
// *why* each exception is one.
const uiSources = import.meta.glob('../../src/ui/**/*.ts', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

/**
 * Files that legitimately hold raw text.
 *
 * Kept in step with `tools/loc-migrate.mjs`'s own allowlist — if they drift,
 * the tool will re-migrate something this test then fails on, which is the
 * loud failure rather than the quiet one.
 */
const ALLOWED = new Set([
  'lang/strings.ts', // the table itself
  'lang/format.ts', // format-code names
  'lang/pack.ts', // pack-header keys
  'lang/plural.ts', // plural-form tables
  'pix/window_spriteinspect.ts', // a developer tool
  'perf_hud.ts', // a developer overlay
  'theme.ts', // CSS property names
  'pix/draw.ts', // canvas API strings
  'pix/canvas.ts',
  'minimap_modes.ts', // mode ids that double as labels
]);

/** The label positions the tool migrates — the same list, as one regex. */
const LABEL_CALL = /\b(?:label|inset)\(\s*'([^']{2,})'|(?:textBtn|imgBtn|dropdown|setTooltip)\(\s*[A-Za-z0-9_.+ ]+,\s*'([^']{2,})'|(?:title|text|tooltip|caption):\s*'([^']{2,})'/g;

function relPath(key: string): string {
  return key.replace(/^.*\/src\/ui\//, '');
}

describe('§1 the string table', () => {
  it('holds every id the sweep generated', () => {
    // 77 before Q7, 278 after — the migration is the difference.
    expect(allStringIds().length).toBeGreaterThan(250);
  });

  it('has no duplicate ids', () => {
    const ids = allStringIds();
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('resolves every id to a non-placeholder string', () => {
    for (const id of allStringIds()) {
      const text = str(id);
      // A missing id renders visibly rather than silently (H4's rule), so a
      // resolved string must never look like that marker.
      expect(text.startsWith('<')).toBe(false);
    }
  });

  it('maps one id per distinct text, so a translator sees no duplicates', () => {
    // The sweep reuses an existing id whenever the text already had one; two
    // ids for one string would be two translation jobs for one label.
    const byText = new Map<string, string[]>();
    for (const [id, text] of Object.entries(ENGLISH_STRINGS)) {
      if (text === '') continue; // STR_NULL / STR_EMPTY are both legitimately ''
      const list = byText.get(text) ?? [];
      list.push(id);
      byText.set(text, list);
    }
    const dupes = [...byText.entries()].filter(([, ids]) => ids.length > 1);
    expect(dupes.map(([text, ids]) => `${text}: ${ids.join(', ')}`)).toEqual([]);
  });
});

describe('§2 no raw user-facing literals in src/ui', () => {
  it('every label, button, title and tooltip goes through the string table', () => {
    const offenders: string[] = [];
    for (const [key, src] of Object.entries(uiSources)) {
      const rel = relPath(key);
      if (ALLOWED.has(rel)) continue;
      for (const m of src.matchAll(LABEL_CALL)) {
        const text = m[1] ?? m[2] ?? m[3];
        if (!text) continue;
        offenders.push(`${rel}: '${text}'`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it('the allowlist names only files that exist', () => {
    // A stale allowlist entry silently exempts nothing and hides a real gap.
    const present = new Set(Object.keys(uiSources).map(relPath));
    for (const a of ALLOWED) expect(present.has(a)).toBe(true);
  });
});

describe('§3 the format codes Q7 added (spec 98 §2)', () => {
  const fmt = (text: string, ...params: StringParam[]): string =>
    formatString(text, params, DEFAULT_CONTEXT);

  it('{DECIMAL} splits rather than divides', () => {
    // strings.cpp:1332-1346 — 1234 with 2 digits is 12.34, not 617.
    expect(fmt('{DECIMAL}', 1234, 2)).toBe('12.34');
    expect(fmt('{DECIMAL}', 5, 2)).toBe('0.05');
  });

  it('{DECIMAL} with zero digits is a plain comma number', () => {
    expect(fmt('{DECIMAL}', 1234567, 0)).toBe('1,234,567');
  });

  it('{DECIMAL} pads the fraction to its digit count', () => {
    expect(fmt('{DECIMAL}', 1005, 3)).toBe('1.005');
  });

  it('{DECIMAL} keeps the sign on the whole part', () => {
    expect(fmt('{DECIMAL}', -1234, 2)).toBe('-12.34');
  });

  it('the four date forms differ as upstream\'s do', () => {
    const d = { year: 1995, month: 2, day: 7 }; // month is 0-based: March
    expect(fmt('{DATE_ISO}', d)).toBe('1995-03-07');
    expect(fmt('{DATE_TINY}', d)).toBe('07-03-1995');
    expect(fmt('{DATE_SHORT}', d)).toBe('Mar 1995');
    expect(fmt('{DATE_LONG}', d)).toBe('7 Mar 1995');
  });

  it('a date also accepts a y-m-d string', () => {
    expect(fmt('{DATE_ISO}', '1995-3-7')).toBe('1995-03-07');
  });

  it('an unparseable date says so rather than rendering nonsense', () => {
    expect(fmt('{DATE_ISO}', 'never')).toBe('(invalid DATE parameter)');
  });

  it('{CARGO_TINY} is the amount alone; the others name the cargo', () => {
    expect(fmt('{CARGO_TINY}', 'coal', 1500)).toBe('1,500');
    expect(fmt('{CARGO_SHORT}', 'coal', 1500)).toBe('1,500 coal');
    expect(fmt('{CARGO_LONG}', 'coal', 1500)).toBe('1,500 coal');
  });

  it('{CARGO_LIST} renders "nothing" when empty, which is a real case', () => {
    expect(fmt('{CARGO_LIST}', 'coal,mail')).toBe('coal, mail');
    expect(fmt('{CARGO_LIST}', '')).toBe('nothing');
  });

  it('an unknown code still renders as itself', () => {
    // A pack using something we have not ported must be visibly odd rather
    // than silently missing its text.
    expect(fmt('{NOPE}')).toBe('{NOPE}');
  });

  it('the decimal separator is independent of the group separator', () => {
    // A language can group with '.' and separate decimals with ',' —
    // conflating them renders 1.234 as 1,234.
    const euro = { ...DEFAULT_CONTEXT, digitSep: '.', decimalSep: ',' };
    expect(formatString('{DECIMAL}', [1234567, 2], euro)).toBe('12.345,67');
  });
});

describe('§3 the language picker', () => {
  it('offers English, which needs no pack', async () => {
    expect(LANGUAGES.some((l) => l.code === 'en_GB')).toBe(true);
    expect(await selectLanguage('en_GB')).toBe(true);
  });

  it('a failed load leaves the current language in place', async () => {
    // Half a UI in a new language is worse than all of it in the old one.
    const before = str('STR_BUTTON_OK');
    expect(await selectLanguage('zz_ZZ')).toBe(false);
    expect(str('STR_BUTTON_OK')).toBe(before);
  });

  it('names a pack url per code', () => {
    expect(languagePackUrl('de_DE')).toContain('de_DE');
  });
});
