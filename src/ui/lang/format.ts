/**
 * H4 (Roadmap v5, spec 78 §2/§4): the string formatter.
 *
 * Upstream encodes each `{...}` command as a control character when `strgen`
 * builds the pack, and `FormatString` dispatches on those bytes. We keep the
 * source `{...}` form and parse at format time — the same grammar without the
 * intermediate encoding, which is what lets us read `english.txt` directly.
 *
 * Upstream: `src/strings.cpp:1240-1340` (the command dispatch), `:482-530`
 * (the number formats), `src/strgen/strgen_base.cpp:175-330` (the `{P}`/`{G}`
 * grammar), `src/table/strgen_tables.h:135-160` (the literal-character
 * commands). Pinned at 15.3 `14ec60f2`.
 */

import { determinePluralForm, fitPluralWords } from './plural';
import type { LangPack } from './pack';

/** What a `{...}` slot may be filled with. */
export type StringParam = string | number;

/** The literal-character commands (`strgen_tables.h:135-160`). */
const LITERALS: Record<string, string> = {
  NBSP: ' ',
  COPYRIGHT: '©',
  UP_ARROW: '▲',
  DOWN_ARROW: '▼',
  LEFT_ARROW: '◄',
  RIGHT_ARROW: '►',
  SMALL_LEFT_ARROW: '<',
  SMALL_RIGHT_ARROW: '>',
  CHECKMARK: '✓',
  CROSS: '✗',
  TRAIN: '\u{1f682}',
  LORRY: '\u{1f69b}',
  BUS: '\u{1f68c}',
  PLANE: '✈',
  SHIP: '\u{1f6a2}',
  TOWN_ICON: '⌂',
  CITY_ICON: '\u{1f3d9}',
  // The directional formatting codes (strgen_tables.h:152-160).
  LRM: '‎',
  RLM: '‏',
  LRE: '‪',
  RLE: '‫',
  LRO: '‭',
  RLO: '‮',
  PDF: '‬',
};

/**
 * Group a number's digits with `separator`.
 *
 * `FormatNumber` (strings.cpp:482-508) walks 20 digits from the top and inserts
 * the separator every three *offset from the left*, which comes out the same as
 * grouping from the right. Two behaviours are pinned rather than incidental: a
 * negative sign is emitted before the digits, and zero prints as `0` — upstream
 * guarantees the last digit always prints via its `i == max_digits - 1` clause.
 */
export function formatNumber(value: number, separator: string): string {
  const n = Math.trunc(value);
  const sign = n < 0 ? '-' : '';
  const digits = Math.abs(n).toString();
  if (separator === '') return sign + digits;
  let out = '';
  for (let i = 0; i < digits.length; i++) {
    if (i > 0 && (digits.length - i) % 3 === 0) out += separator;
    out += digits[i];
  }
  return sign + out;
}

/** `FormatBytes` (strings.cpp:537) — SI-prefixed byte counts. */
export function formatBytes(value: number): string {
  const units = ['', 'k', 'M', 'G', 'T', 'P', 'E'];
  let n = Math.max(0, Math.trunc(value));
  let i = 0;
  while (n >= 1024 && i < units.length - 1) {
    n = Math.floor(n / 1024);
    i++;
  }
  return `${n} ${units[i]}B`;
}

/** Split a `{P}`/`{G}` body into words, honouring "quoted phrases". */
export function splitWords(body: string): string[] {
  const out: string[] = [];
  let i = 0;
  while (i < body.length) {
    while (i < body.length && /\s/.test(body[i]!)) i++;
    if (i >= body.length) break;
    if (body[i] === '"') {
      // `ParseWord` (strgen_base.cpp:194-199): quoted, to the next quote.
      const end = body.indexOf('"', i + 1);
      if (end < 0) { out.push(body.slice(i + 1)); break; }
      out.push(body.slice(i + 1, end));
      i = end + 1;
    } else {
      let end = i;
      while (end < body.length && !/\s/.test(body[end]!)) end++;
      out.push(body.slice(i, end));
      i = end;
    }
  }
  return out;
}

/** As much of a pack as the formatter reads. */
export interface FormatContext {
  pluralForm: number;
  digitSep: string;
  genders: string[];
}

/** The English defaults, for a formatter with no pack loaded. */
export const DEFAULT_CONTEXT: FormatContext = {
  pluralForm: 0,
  digitSep: ',',
  genders: [],
};

/** A pack, as the formatter sees it. */
export function contextOf(pack: LangPack): FormatContext {
  return { pluralForm: pack.pluralForm, digitSep: pack.digitSep, genders: pack.genders };
}

/**
 * Substitute `params` into a pack string.
 *
 * Parameters are consumed left to right. `{P}` and `{G}` are the exception:
 * with no explicit index they read the parameter *last consumed*, which is what
 * makes `{NUM} {P item items}` agree with its own number rather than eating the
 * next one (spec 78 §2). Getting that backwards shifts every later argument.
 */
export function formatString(
  text: string,
  params: readonly StringParam[] = [],
  ctx: FormatContext = DEFAULT_CONTEXT,
): string {
  let out = '';
  let next = 0; // the next unconsumed parameter
  let last = -1; // the one most recently consumed — what a bare {P} reads
  let i = 0;

  const take = (): StringParam | undefined => {
    if (next >= params.length) return undefined;
    last = next;
    return params[next++];
  };

  while (i < text.length) {
    const open = text.indexOf('{', i);
    if (open < 0) { out += text.slice(i); break; }
    out += text.slice(i, open);
    const close = text.indexOf('}', open);
    if (close < 0) { out += text.slice(open); break; } // an unterminated brace is literal
    const body = text.slice(open + 1, close);
    i = close + 1;

    const sp = body.indexOf(' ');
    const cmd = (sp < 0 ? body : body.slice(0, sp)).toUpperCase();
    const rest = sp < 0 ? '' : body.slice(sp + 1);

    if (body === '') { out += '{}'; continue; }

    const literal = LITERALS[cmd];
    if (literal !== undefined) { out += literal; continue; }

    switch (cmd) {
      case 'STRING':
      case 'RAW_STRING': {
        const v = take();
        out += v === undefined ? '' : String(v);
        break;
      }
      case 'NUM': {
        const v = take();
        out += v === undefined ? '' : String(Math.trunc(Number(v)));
        break;
      }
      case 'COMMA': {
        const v = take();
        out += v === undefined ? '' : formatNumber(Number(v), ctx.digitSep);
        break;
      }
      case 'HEX': {
        const v = take();
        out += v === undefined ? '' : `0x${(Math.trunc(Number(v)) >>> 0).toString(16).toUpperCase()}`;
        break;
      }
      case 'BYTES': {
        const v = take();
        out += v === undefined ? '' : formatBytes(Number(v));
        break;
      }
      case 'P':
      case 'PLURAL': {
        out += choose(rest, params, last, (n, words) =>
          words[determinePluralForm(n, ctx.pluralForm)] ?? '', ctx.pluralForm);
        break;
      }
      case 'G':
      case 'GENDER': {
        // `{G}` picks by the parameter's gender. Ours are unrendered — the
        // English pack declares no `##gender`, so every string takes the first
        // word, which is what upstream's own English build produces.
        const words = splitWords(rest);
        out += words[0] ?? '';
        break;
      }
      default:
        // An unknown command renders as itself, so a pack using something we
        // have not ported is visibly odd rather than silently missing text.
        out += `{${body}}`;
        break;
    }
  }
  return out;
}

/**
 * `{P [index] word...}` — pick a word by the count.
 *
 * With a leading integer the count is that parameter (`ParseRelNum`,
 * strgen_base.cpp:175-186); without one it is the parameter last consumed.
 */
function choose(
  rest: string,
  params: readonly StringParam[],
  lastConsumed: number,
  pick: (n: number, words: string[]) => string,
  pluralForm: number,
): string {
  const words = splitWords(rest);
  let idx = lastConsumed;
  if (words.length > 0 && /^\d+$/.test(words[0]!)) {
    idx = Number(words.shift());
  }
  const raw = idx >= 0 && idx < params.length ? params[idx] : undefined;
  const n = Number(raw);
  if (!Number.isFinite(n)) return '(invalid PLURAL parameter)'; // strings.cpp:1250
  return pick(n, fitPluralWords(words, pluralForm));
}
