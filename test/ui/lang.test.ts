/**
 * H4 (Roadmap v5, spec 78): the localization framework.
 *
 * Oracles from upstream: `DeterminePluralForm` case by case
 * (`strings.cpp:656-775`), the `_plural_forms` word counts
 * (`strgen_tables.h:174-190`), the untranslated-padding rule
 * (`strgen_base.cpp:252-267`), the number format (`strings.cpp:482-508`), and
 * the pack header grammar (`lang/english.txt:1-10`).
 *
 * The plural cases carry the most risk: several are not what a general rule
 * would produce, so each form gets its boundaries pinned rather than a spot
 * check.
 */

import { describe, it, expect, beforeEach } from 'vitest';
import {
  determinePluralForm, fitPluralWords, PLURAL_COUNTS, DEFAULT_PLURAL_FORM,
} from '../../src/ui/lang/plural';
import { parseLangPack, overlayPack, emptyPack } from '../../src/ui/lang/pack';
import {
  formatString, formatNumber, formatBytes, splitWords, DEFAULT_CONTEXT, contextOf,
} from '../../src/ui/lang/format';
import { str, setPack, resetPack, loadPackText, hasString } from '../../src/ui/lang/strings';

describe('plural forms (strings.cpp:656-775)', () => {
  it('form 0 (English): singular for 1 only', () => {
    expect([0, 1, 2, 21, 101].map((n) => determinePluralForm(n, 0))).toEqual([1, 0, 1, 1, 1]);
  });

  it('form 1 (Japanese): always one form', () => {
    expect([0, 1, 2, 5, 100].map((n) => determinePluralForm(n, 1))).toEqual([0, 0, 0, 0, 0]);
  });

  it('form 2 (French): singular for 0 and 1', () => {
    expect([0, 1, 2, 100].map((n) => determinePluralForm(n, 2))).toEqual([0, 0, 1, 1]);
  });

  it('form 3 (Latvian): cases out of order — 0 is LAST', () => {
    // Upstream calls this "hysterical reasons" (:685). A tidied version puts
    // zero first and mistranslates every Latvian zero.
    expect(determinePluralForm(0, 3)).toBe(2);
    expect(determinePluralForm(1, 3)).toBe(0);
    expect(determinePluralForm(21, 3)).toBe(0);
    expect(determinePluralForm(11, 3)).toBe(1); // ending in 11 is the exception
    expect(determinePluralForm(5, 3)).toBe(1);
  });

  it('form 4 (Irish): 1, 2, 3-6, 7-10, other', () => {
    expect([1, 2, 3, 6, 7, 10, 11].map((n) => determinePluralForm(n, 4)))
      .toEqual([0, 1, 2, 2, 3, 3, 4]);
  });

  it('form 5 (Lithuanian): ending 1 except 11; 2-9 except ending 12-19', () => {
    expect([1, 21, 11, 2, 9, 12, 19, 22].map((n) => determinePluralForm(n, 5)))
      .toEqual([0, 0, 2, 1, 1, 2, 2, 1]);
  });

  it('form 6 (Russian): ending 1 except 11; 2-4 except ending 12-14', () => {
    expect([1, 21, 11, 2, 4, 5, 12, 14, 22].map((n) => determinePluralForm(n, 6)))
      .toEqual([0, 0, 2, 1, 1, 2, 2, 2, 1]);
  });

  it('form 7 (Polish): 1; ending 2-4 except ending 12-14', () => {
    expect([1, 2, 4, 5, 12, 14, 22, 21].map((n) => determinePluralForm(n, 7)))
      .toEqual([0, 1, 1, 2, 2, 2, 1, 2]);
  });

  it('form 8 (Slovenian): ending 01, 02, 03-04', () => {
    expect([1, 101, 2, 102, 3, 4, 5].map((n) => determinePluralForm(n, 8)))
      .toEqual([0, 0, 1, 1, 2, 2, 3]);
  });

  it('form 9 (Icelandic): ending 1 except 11', () => {
    expect([1, 21, 11, 2].map((n) => determinePluralForm(n, 9))).toEqual([0, 0, 1, 1]);
  });

  it('form 10 (Czech): 1; 2-4', () => {
    expect([1, 2, 4, 5, 22].map((n) => determinePluralForm(n, 10))).toEqual([0, 1, 1, 2, 2]);
  });

  it('form 11 (Korean): consonant- vs vowel-ending digits, not plurality', () => {
    // Korean has no plural — the mechanism picks a particle by pronunciation.
    for (const n of [0, 1, 3, 6, 7, 8, 10, 11]) expect(determinePluralForm(n, 11)).toBe(0);
    for (const n of [2, 4, 5, 9, 12, 14]) expect(determinePluralForm(n, 11)).toBe(1);
  });

  it('form 12 (Maltese): 1; 0 and ending 02-10; ending 11-19', () => {
    expect([1, 0, 2, 10, 11, 19, 20].map((n) => determinePluralForm(n, 12)))
      .toEqual([0, 1, 1, 1, 2, 2, 3]);
  });

  it('form 13 (Scottish Gaelic): 1 and 11; 2 and 12; 3-10 and 13-19', () => {
    expect([1, 11, 2, 12, 3, 10, 13, 19, 20].map((n) => determinePluralForm(n, 13)))
      .toEqual([0, 0, 1, 1, 2, 2, 2, 2, 3]);
  });

  it('form 14 (Romanian): 1; 0 and ending 01-19', () => {
    expect([1, 0, 2, 19, 20, 101].map((n) => determinePluralForm(n, 14)))
      .toEqual([0, 1, 1, 1, 2, 1]);
  });

  it('uses the absolute value — −1 is singular, not plural (strings.cpp:658)', () => {
    expect(determinePluralForm(-1, 0)).toBe(0);
    expect(determinePluralForm(-2, 0)).toBe(1);
  });

  it('falls back to the English rule for an out-of-range form', () => {
    // Upstream is NOT_REACHED; a bad ##plural is still a pack we can render.
    expect(determinePluralForm(1, 99)).toBe(0);
    expect(determinePluralForm(2, 99)).toBe(1);
  });

  it('word counts match _plural_forms (strgen_tables.h:174-190)', () => {
    expect([...PLURAL_COUNTS]).toEqual([2, 1, 2, 3, 5, 3, 3, 3, 4, 2, 3, 2, 4, 4, 3]);
    expect(PLURAL_COUNTS[DEFAULT_PLURAL_FORM]).toBe(2);
  });
});

describe('fitPluralWords (strgen_base.cpp:252-267)', () => {
  it('leaves a correctly-sized list alone', () => {
    expect(fitPluralWords(['item', 'items'], 0)).toEqual(['item', 'items']);
  });

  it('truncates an over-long list rather than failing', () => {
    // A partially-translated file must still render.
    expect(fitPluralWords(['a', 'b', 'c'], 0)).toEqual(['a', 'b']);
  });

  it('pads a short list by repeating the last word', () => {
    expect(fitPluralWords(['item', 'items'], 6)).toEqual(['item', 'items', 'items']);
  });

  it('gives an empty list the right number of empty words', () => {
    expect(fitPluralWords([], 4)).toEqual(['', '', '', '', '']);
  });
});

describe('formatNumber (strings.cpp:482-508)', () => {
  it('groups in threes with the pack separator', () => {
    expect(formatNumber(1234567, ',')).toBe('1,234,567');
    expect(formatNumber(1000, ' ')).toBe('1 000');
  });

  it('prints zero as 0, not as nothing', () => {
    // The `i == max_digits - 1` clause upstream is what guarantees this.
    expect(formatNumber(0, ',')).toBe('0');
  });

  it('puts the sign before the digits', () => {
    expect(formatNumber(-1234, ',')).toBe('-1,234');
  });

  it('does not group a number under 1000', () => {
    expect(formatNumber(999, ',')).toBe('999');
    expect(formatNumber(-999, ',')).toBe('-999');
  });

  it('honours an empty separator', () => {
    expect(formatNumber(1234567, '')).toBe('1234567');
  });

  it('truncates a fractional value rather than rendering a point', () => {
    expect(formatNumber(1234.9, ',')).toBe('1,234');
  });
});

describe('formatBytes (strings.cpp:537)', () => {
  it('uses SI prefixes over 1024 steps', () => {
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(2048)).toBe('2 kB');
    expect(formatBytes(5 * 1024 * 1024)).toBe('5 MB');
  });
});

describe('splitWords (strgen_base.cpp:189-203)', () => {
  it('splits on whitespace', () => {
    expect(splitWords('item items')).toEqual(['item', 'items']);
  });

  it('keeps a quoted phrase together', () => {
    expect(splitWords('"one thing" "many things"')).toEqual(['one thing', 'many things']);
  });

  it('handles a mix of quoted and bare words', () => {
    expect(splitWords('bare "two words" other')).toEqual(['bare', 'two words', 'other']);
  });

  it('takes the rest of the body on an unterminated quote', () => {
    expect(splitWords('"never closed')).toEqual(['never closed']);
  });

  it('returns nothing for an empty body', () => {
    expect(splitWords('   ')).toEqual([]);
  });
});

describe('formatString', () => {
  it('substitutes parameters left to right', () => {
    expect(formatString('{STRING} at {STRING}', ['Coal', 'Mine'])).toBe('Coal at Mine');
  });

  it('formats {COMMA} with the context separator and {NUM} without', () => {
    expect(formatString('{COMMA}', [1234567])).toBe('1,234,567');
    expect(formatString('{NUM}', [1234567])).toBe('1234567');
  });

  it('formats {HEX} as upstream does', () => {
    expect(formatString('{HEX}', [255])).toBe('0xFF');
  });

  it('{P} reads the parameter last consumed, not the next one', () => {
    // This is the rule that makes `{NUM} {P item items}` agree with its own
    // number. Getting it backwards shifts every later argument.
    expect(formatString('{NUM} {P item items}', [1])).toBe('1 item');
    expect(formatString('{NUM} {P item items}', [3])).toBe('3 items');
  });

  it('{P} with an explicit index reads that parameter', () => {
    expect(formatString('{STRING} has {NUM} {P 1 car cars}', ['Train', 2]))
      .toBe('Train has 2 cars');
  });

  it('does not consume a parameter for {P} — the next slot is unaffected', () => {
    expect(formatString('{NUM} {P item items} at {STRING}', [2, 'Depot']))
      .toBe('2 items at Depot');
  });

  it('selects by the pack plural form, not by English rules', () => {
    // Russian (form 6): 1 → first, 3 → second, 5 → third.
    const ru = { ...DEFAULT_CONTEXT, pluralForm: 6 };
    expect(formatString('{NUM} {P дом дома домов}', [1], ru)).toBe('1 дом');
    expect(formatString('{NUM} {P дом дома домов}', [3], ru)).toBe('3 дома');
    expect(formatString('{NUM} {P дом дома домов}', [5], ru)).toBe('5 домов');
  });

  it('pads a two-word plural list for a three-form language', () => {
    const ru = { ...DEFAULT_CONTEXT, pluralForm: 6 };
    // Untranslated English text under a Russian pack: the last word repeats.
    expect(formatString('{NUM} {P house houses}', [5], ru)).toBe('5 houses');
  });

  it('reports an unusable plural parameter rather than guessing', () => {
    expect(formatString('{P item items}', [])).toContain('invalid PLURAL parameter');
  });

  it('renders the literal-character commands', () => {
    expect(formatString('{COPYRIGHT} 2026')).toBe('© 2026');
    expect(formatString('a{NBSP}b')).toBe('a b');
  });

  it('renders an unknown command as itself, so it is visibly odd', () => {
    expect(formatString('{WHAT_IS_THIS}')).toBe('{WHAT_IS_THIS}');
  });

  it('leaves an unterminated brace as literal text', () => {
    expect(formatString('a {STRING')).toBe('a {STRING');
  });

  it('renders a missing parameter as empty rather than as undefined', () => {
    expect(formatString('[{STRING}]', [])).toBe('[]');
  });

  it('leaves text with no commands untouched', () => {
    expect(formatString('plain text')).toBe('plain text');
  });
});

describe('parseLangPack (english.txt grammar)', () => {
  const sample = [
    '##name English (UK)',
    '##ownname English (UK)',
    '##isocode en_GB',
    '##plural 0',
    '##textdir ltr',
    '##digitsep ,',
    '##decimalsep .',
    '##winlangid 0x0809',
    '',
    '# a comment',
    '##id 0x0000',
    'STR_NULL                                                        :',
    'STR_BUTTON_OK                                                   :OK',
    'STR_TOWN_ROW                                                    :{STRING}: {COMMA} {P house houses}',
  ].join('\n');

  it('reads the header pragmas', () => {
    const pack = parseLangPack(sample);
    expect(pack.name).toBe('English (UK)');
    expect(pack.isoCode).toBe('en_GB');
    expect(pack.pluralForm).toBe(0);
    expect(pack.textDir).toBe('ltr');
    expect(pack.digitSep).toBe(',');
  });

  it('reads the string entries', () => {
    const pack = parseLangPack(sample);
    expect(pack.strings.get('STR_BUTTON_OK')).toBe('OK');
    expect(pack.strings.get('STR_TOWN_ROW')).toBe('{STRING}: {COMMA} {P house houses}');
  });

  it('keeps an empty string as empty, not as missing', () => {
    expect(parseLangPack(sample).strings.get('STR_NULL')).toBe('');
  });

  it('ignores comments and pragmas it does not know', () => {
    // Rejecting `##winlangid` would refuse every real upstream pack.
    const pack = parseLangPack(sample);
    expect(pack.strings.has('# a comment')).toBe(false);
    expect(pack.strings.size).toBe(3);
  });

  it('reads a right-to-left pack', () => {
    expect(parseLangPack('##textdir rtl\nSTR_A :x').textDir).toBe('rtl');
  });

  it('decodes {NBSP} as a digit separator', () => {
    // Several packs group with a non-breaking space; read literally it would
    // print the brace expression.
    expect(parseLangPack('##digitsep {NBSP}\nSTR_A :x').digitSep).toBe(' ');
  });

  it('reads the gender and case name lists', () => {
    const pack = parseLangPack('##gender m f n\n##case nom gen dat\nSTR_A :x');
    expect(pack.genders).toEqual(['m', 'f', 'n']);
    expect(pack.cases).toEqual(['nom', 'gen', 'dat']);
  });

  it('keeps a leading space in the text, which is significant', () => {
    expect(parseLangPack('STR_A : indented').strings.get('STR_A')).toBe(' indented');
  });

  it('handles CRLF line endings', () => {
    const pack = parseLangPack('##plural 6\r\nSTR_A :text\r\n');
    expect(pack.pluralForm).toBe(6);
    expect(pack.strings.get('STR_A')).toBe('text');
  });

  it('takes a non-numeric ##plural as the default rather than NaN', () => {
    expect(parseLangPack('##plural wat\nSTR_A :x').pluralForm).toBe(DEFAULT_PLURAL_FORM);
  });
});

describe('overlayPack', () => {
  it('keeps base strings the overlay omits', () => {
    const base = { ...emptyPack(), strings: new Map([['A', 'base a'], ['B', 'base b']]) };
    const over = { ...emptyPack(), strings: new Map([['B', 'over b']]) };
    const merged = overlayPack(base, over);
    expect(merged.strings.get('A')).toBe('base a');
    expect(merged.strings.get('B')).toBe('over b');
  });
});

describe('str()', () => {
  beforeEach(() => resetPack());

  it('resolves a built-in id', () => {
    expect(str('STR_BUTTON_OK')).toBe('OK');
  });

  it('formats parameters', () => {
    expect(str('STR_SAVELOAD_AGE_MINUTES', 12)).toBe('12 minutes ago');
    expect(str('STR_SAVELOAD_AGE_MINUTES', 1)).toBe('1 minute ago');
  });

  it('renders a missing id as the bracketed id (spec 78 §5)', () => {
    // Not empty (which looks like a layout bug) and not a throw (which takes
    // down a window over cosmetics).
    expect(str('STR_DOES_NOT_EXIST')).toBe('[STR_DOES_NOT_EXIST]');
  });

  it('takes strings from a loaded pack', () => {
    loadPackText('##name Test\n##plural 0\nSTR_BUTTON_OK :Alright');
    expect(str('STR_BUTTON_OK')).toBe('Alright');
  });

  it('falls back to English for ids a loaded pack omits', () => {
    loadPackText('##name Partial\nSTR_BUTTON_OK :Alright');
    expect(str('STR_BUTTON_CANCEL')).toBe('Cancel');
  });

  it('uses the loaded pack plural form for {P}', () => {
    loadPackText([
      '##name Russian-ish',
      '##plural 6',
      'STR_SAVELOAD_AGE_MINUTES :{COMMA} {P минута минуты минут} назад',
    ].join('\n'));
    expect(str('STR_SAVELOAD_AGE_MINUTES', 1)).toBe('1 минута назад');
    expect(str('STR_SAVELOAD_AGE_MINUTES', 3)).toBe('3 минуты назад');
    expect(str('STR_SAVELOAD_AGE_MINUTES', 5)).toBe('5 минут назад');
  });

  it('uses the loaded pack digit separator', () => {
    loadPackText('##name Spaced\n##digitsep {NBSP}\nSTR_N :{COMMA}');
    expect(str('STR_N', 1234567)).toBe('1 234 567');
  });

  it('resetPack restores the built-in English', () => {
    loadPackText('##name Test\nSTR_BUTTON_OK :Alright');
    resetPack();
    expect(str('STR_BUTTON_OK')).toBe('OK');
  });

  it('hasString reports what resolves', () => {
    expect(hasString('STR_BUTTON_OK')).toBe(true);
    expect(hasString('STR_DOES_NOT_EXIST')).toBe(false);
  });

  it('setPack installs a parsed pack directly', () => {
    setPack({ ...emptyPack(), strings: new Map([['STR_BUTTON_OK', 'Da']]) });
    expect(str('STR_BUTTON_OK')).toBe('Da');
  });

  it('contextOf reads the formatting fields off a pack', () => {
    const ctx = contextOf({ ...emptyPack(), pluralForm: 7, digitSep: '.' });
    expect(ctx.pluralForm).toBe(7);
    expect(ctx.digitSep).toBe('.');
  });
});
