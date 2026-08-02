/**
 * H4 (Roadmap v5, spec 78 §1): the language-pack reader.
 *
 * Upstream compiles `lang/*.txt` into a binary pack with `strgen`. We read the
 * `.txt` directly: a browser has no build step between the source file and the
 * running game, and the binary encoding would buy nothing. Reading upstream's
 * own grammar means `english.txt` can be lifted unmodified and a translator's
 * file needs no conversion.
 *
 * Upstream: `src/lang/english.txt:1-20` (the header pragmas), `src/strgen/
 * strgen.cpp` (the line grammar), pinned at 15.3 `14ec60f2`.
 */

import { DEFAULT_PLURAL_FORM } from './plural';

export interface LangPack {
  /** English name of the language (`##name`). */
  name: string;
  /** Name in the language itself (`##ownname`). */
  ownName: string;
  /** `en_GB` — what an `<html lang>` attribute gets (`##isocode`). */
  isoCode: string;
  /** Index into the plural-form table (`##plural`, spec 78 §3). */
  pluralForm: number;
  /** Writing direction (`##textdir`). */
  textDir: 'ltr' | 'rtl';
  /** Thousands separator for `{COMMA}` (`##digitsep`). */
  digitSep: string;
  /** Decimal separator (`##decimalsep`). */
  decimalSep: string;
  /** Gender names `{G}` chooses between (`##gender`). */
  genders: string[];
  /** Case names `{STRING.case}` selects (`##case`). */
  cases: string[];
  /** `STR_IDENT` → its text, exactly as written. */
  strings: Map<string, string>;
}

/** An empty pack, for a game that has loaded none. */
export function emptyPack(): LangPack {
  return {
    name: 'English (UK)',
    ownName: 'English (UK)',
    isoCode: 'en_GB',
    pluralForm: DEFAULT_PLURAL_FORM,
    textDir: 'ltr',
    digitSep: ',',
    decimalSep: '.',
    genders: [],
    cases: [],
    strings: new Map(),
  };
}

/**
 * Parse an upstream-format language file.
 *
 * The grammar is: `##pragma value` header lines, `#` comments, and
 * `STR_IDENT<whitespace>:text` entries. Unknown pragmas are ignored rather than
 * rejected — upstream's own files carry `##winlangid` and `##grflangid`, which
 * mean nothing here, and rejecting them would refuse every real pack.
 *
 * Note the parse order: the `##`-pragma test must come *before* the `#`-comment
 * test, since every pragma also starts with `#`.
 */
export function parseLangPack(text: string): LangPack {
  const pack = emptyPack();
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trimEnd();
    if (line.length === 0) continue;

    if (line.startsWith('##')) {
      const sp = line.indexOf(' ');
      const key = (sp < 0 ? line.slice(2) : line.slice(2, sp)).toLowerCase();
      const value = sp < 0 ? '' : line.slice(sp + 1).trim();
      switch (key) {
        case 'name': pack.name = value; break;
        case 'ownname': pack.ownName = value; break;
        case 'isocode': pack.isoCode = value; break;
        case 'plural': {
          const n = Number(value);
          if (Number.isFinite(n)) pack.pluralForm = Math.trunc(n);
          break;
        }
        case 'textdir': pack.textDir = value === 'rtl' ? 'rtl' : 'ltr'; break;
        case 'digitsep': pack.digitSep = decodePragmaValue(value); break;
        case 'decimalsep': pack.decimalSep = decodePragmaValue(value); break;
        case 'gender': pack.genders = value.split(/\s+/).filter(Boolean); break;
        case 'case': pack.cases = value.split(/\s+/).filter(Boolean); break;
        default: break; // winlangid, grflangid, digitsepcur, … — not ours
      }
      continue;
    }

    if (line.startsWith('#')) continue; // a comment, or `##id` (we do not number)

    const colon = line.indexOf(':');
    if (colon < 0) continue; // not an entry; upstream would warn
    const ident = line.slice(0, colon).trim();
    if (ident.length === 0) continue;
    // The text runs to end of line verbatim — leading spaces after the colon
    // are significant (several upstream strings begin with one).
    pack.strings.set(ident, line.slice(colon + 1));
  }
  return pack;
}

/**
 * A pragma value may be a literal, or `{NBSP}` for a non-breaking space —
 * which is what several packs use as their digit separator, and what a plain
 * read would turn into a visible eight-character brace expression.
 */
function decodePragmaValue(value: string): string {
  if (value === '{NBSP}') return ' ';
  return value;
}

/** Merge a translation over a base pack: any id it omits keeps the base text. */
export function overlayPack(base: LangPack, over: LangPack): LangPack {
  const strings = new Map(base.strings);
  for (const [k, v] of over.strings) strings.set(k, v);
  return { ...over, strings };
}
