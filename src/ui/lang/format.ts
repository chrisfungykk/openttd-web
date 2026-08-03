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
/**
 * Q7: a date parameter is an object, so `{DATE_*}` can take `{year, month,
 * day}` rather than a packed integer. Upstream converts from
 * `TimerGameCalendar::Date`; our sim has no equivalent to pack into, and a
 * `y-m-d` string is also accepted for callers that already have one.
 */
export type StringParam = string | number | { year: number; month: number; day: number };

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
  /**
   * Q7: `digit_decimal_separator` (language.h:38). Separate from `digitSep`
   * because a language can group with `.` and separate decimals with `,` —
   * conflating them is how a European build renders 1.234 as 1,234.
   */
  decimalSep?: string;
  /** Month names, for the `{DATE_*}` codes. Empty falls back to English. */
  months?: string[];
}

/** The English defaults, for a formatter with no pack loaded. */
export const DEFAULT_CONTEXT: FormatContext = {
  pluralForm: 0,
  digitSep: ',',
  genders: [],
  decimalSep: '.',
};

/** A pack, as the formatter sees it. */
export function contextOf(pack: LangPack): FormatContext {
  return {
    pluralForm: pack.pluralForm,
    digitSep: pack.digitSep,
    genders: pack.genders,
    decimalSep: pack.decimalSep ?? '.',
  };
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
      // ---- Q7 (spec 98 §2): the number, date and cargo codes ----
      case 'DECIMAL': {
        // `SCC_DECIMAL` (strings.cpp:1332-1346): two parameters — the value
        // and the digit count. Zero digits is plain `{COMMA}`; otherwise the
        // value is *split*, not divided, so 1234 with 2 digits reads 12.34.
        const value = Number(params[last + 1] ?? 0);
        const digits = Number(params[last + 2] ?? 0);
        last += 2;
        if (!Number.isFinite(value)) { out += '(invalid DECIMAL parameter)'; break; }
        if (digits === 0) { out += formatNumber(value, ctx.digitSep); break; }
        const divisor = 10 ** digits;
        const whole = Math.trunc(value / divisor);
        const frac = Math.abs(value % divisor);
        out += formatNumber(whole, ctx.digitSep)
          + (ctx.decimalSep ?? '.')
          + String(frac).padStart(digits, '0');
        break;
      }
      case 'DATE_TINY':
      case 'DATE_ISO':
      case 'DATE_SHORT':
      case 'DATE_LONG': {
        // The four date forms (strings.cpp:1482-1498). Ours take a
        // `{year, month, day}` triple rather than upstream's packed date,
        // because our sim has no `TimerGameCalendar::Date` to convert from —
        // the *shapes* are upstream's, the source of the numbers is ours.
        const d = params[++last];
        out += formatDate(cmd, d, ctx);
        break;
      }
      case 'CARGO_LONG':
      case 'CARGO_SHORT':
      case 'CARGO_TINY': {
        // `SCC_CARGO_*` (strings.cpp:1366-1447). Upstream converts by the
        // cargo's `units_volume` against the player's unit settings; we have
        // one unit system, so the three forms differ only in how much they
        // say — which is the visible difference anyway.
        const cargo = String(params[++last] ?? '');
        const amount = Number(params[++last] ?? 0);
        if (cmd === 'CARGO_TINY') out += formatNumber(amount, ctx.digitSep);
        else if (cmd === 'CARGO_SHORT') out += `${formatNumber(amount, ctx.digitSep)} ${cargo}`;
        else out += `${formatNumber(amount, ctx.digitSep)} ${cargo}`;
        break;
      }
      case 'CARGO_LIST': {
        // `SCC_CARGO_LIST` (strings.cpp:1449-1472) — a separator-joined list,
        // or "nothing" when empty, which is a real case rather than a blank.
        const raw = params[++last];
        const list = String(raw ?? '').split(',').map((c) => c.trim()).filter(Boolean);
        out += list.length === 0 ? 'nothing' : list.join(', ');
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


/* ------------------------------------------------------- Q7 (spec 98 §2) */

/** Month abbreviations, when a pack supplies none. */
const DEFAULT_MONTHS = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

/** A date parameter: our `{year, month, day}`, or a `y-m-d` string. */
export interface DateParts {
  year: number;
  /** 0-based, as upstream's `ymd.month` is. */
  month: number;
  day: number;
}

/** Parse whatever a caller passed for a `{DATE_*}` parameter. */
function parseDate(raw: StringParam | undefined): DateParts | null {
  if (raw === undefined) return null;
  if (typeof raw === 'object') return raw as DateParts;
  const m = /^(\d{1,4})-(\d{1,2})-(\d{1,2})$/.exec(String(raw));
  if (!m) return null;
  return { year: Number(m[1]), month: Number(m[2]) - 1, day: Number(m[3]) };
}

/**
 * The four date forms (strings.cpp:565-588).
 *
 * `DATE_TINY` and `DATE_ISO` zero-pad day and month (upstream passes a
 * `ZEROFILL_NUM` width of 2 to both); `DATE_SHORT` is month and year only;
 * `DATE_LONG` spells the day out. The month is **0-based** throughout, which
 * is why every read here adds one and upstream's tables are indexed by
 * `STR_MONTH_JAN + ymd.month`.
 */
function formatDate(cmd: string, raw: StringParam | undefined, ctx: FormatContext): string {
  const d = parseDate(raw);
  if (!d) return '(invalid DATE parameter)';
  const months = ctx.months && ctx.months.length === 12 ? ctx.months : DEFAULT_MONTHS;
  const name = months[Math.min(Math.max(d.month, 0), 11)] ?? '';
  const p2 = (n: number): string => String(n).padStart(2, '0');
  switch (cmd) {
    case 'DATE_ISO': return `${d.year}-${p2(d.month + 1)}-${p2(d.day)}`;
    case 'DATE_TINY': return `${p2(d.day)}-${p2(d.month + 1)}-${d.year}`;
    case 'DATE_SHORT': return `${name} ${d.year}`;
    default: return `${d.day} ${name} ${d.year}`;
  }
}
