/**
 * H4 (Roadmap v5, spec 78 §3): the plural-form table.
 *
 * Upstream: `src/strings.cpp:656-775` (`DeterminePluralForm`) and
 * `src/table/strgen_tables.h:163-190` (`_plural_forms`), pinned at 15.3
 * `14ec60f2`.
 *
 * A language pack's `##plural` header selects one of these forms; the form maps
 * a count to an index within that string's word list. Ported case by case
 * rather than reduced to a general rule, because several of them are not what a
 * general rule would produce (see form 3 and form 11).
 */

/** How many words each form's `{P}` list must supply (strgen_tables.h:174-190). */
export const PLURAL_COUNTS: readonly number[] = [
  2, // 0  special case for 1                             — English, German, Dutch…
  1, // 1  one form                                       — Hungarian, Japanese, Turkish
  2, // 2  special case for 0 and 1                       — French, Brazilian Portuguese
  3, // 3  0, and ending in 1 except 11                   — Latvian
  5, // 4  1, 2, 3-6, 7-10                                — Irish
  3, // 5  ending in 1 except 11; 2-9 except 12-19        — Lithuanian
  3, // 6  ending in 1 except 11; 2-4 except 12-14        — Croatian, Russian, Ukrainian
  3, // 7  1; ending in 2-4 except 12-14                  — Polish
  4, // 8  ending in 01, 02, 03-04                        — Slovenian
  2, // 9  ending in 1 except 11                          — Icelandic
  3, // 10 1; 2-4                                         — Czech, Slovak
  2, // 11 consonant- vs vowel-ending digit               — Korean (not plurality)
  4, // 12 1; 0 and ending 02-10; ending 11-19            — Maltese
  4, // 13 1 and 11; 2 and 12; 3-10 and 13-19             — Scottish Gaelic
  3, // 14 1; 0 and ending 01-19                          — Romanian
];

/** The default form: English (`english.txt:4` — `##plural 0`). */
export const DEFAULT_PLURAL_FORM = 0;

/**
 * Which word of a `{P}` list a count selects, under `pluralForm`.
 *
 * `DeterminePluralForm` (strings.cpp:656-775), case for case.
 */
export function determinePluralForm(count: number, pluralForm: number): number {
  // The *absolute value* decides plurality (strings.cpp:658-659) — −1 items is
  // singular, not plural.
  const n = Math.abs(Math.trunc(count));

  switch (pluralForm) {
    // Two forms: singular used for one only.
    // Danish, Dutch, English, German, Norwegian, Swedish, Estonian, Finnish,
    // Greek, Hebrew, Italian, Portuguese, Spanish, Esperanto.
    case 0:
      return n !== 1 ? 1 : 0;

    // Only one form. Hungarian, Japanese, Turkish.
    case 1:
      return 0;

    // Two forms: singular used for 0 and 1. French, Brazilian Portuguese.
    case 2:
      return n > 1 ? 1 : 0;

    // Three forms: special cases for 0, and numbers ending in 1 except 11.
    // Latvian. Note the cases are OUT OF ORDER — '0' is last, which upstream
    // calls "hysterical reasons" (:685). Tidying it mistranslates every zero.
    case 3:
      return n % 10 === 1 && n % 100 !== 11 ? 0 : n !== 0 ? 1 : 2;

    // Five forms: 1, 2, 3-6, 7-10. Irish.
    case 4:
      return n === 1 ? 0 : n === 2 ? 1 : n < 7 ? 2 : n < 11 ? 3 : 4;

    // Three forms: ending in 1 except 11; 2-9 except ending 12-19. Lithuanian.
    case 5:
      return n % 10 === 1 && n % 100 !== 11 ? 0
        : n % 10 >= 2 && (n % 100 < 10 || n % 100 >= 20) ? 1 : 2;

    // Three forms: ending in 1 except 11; 2-4 except ending 12-14.
    // Croatian, Russian, Ukrainian.
    case 6:
      return n % 10 === 1 && n % 100 !== 11 ? 0
        : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? 1 : 2;

    // Three forms: 1; ending in 2-4 except ending 12-14. Polish.
    case 7:
      return n === 1 ? 0
        : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? 1 : 2;

    // Four forms: ending in 01, 02, 03-04. Slovenian.
    case 8:
      return n % 100 === 1 ? 0 : n % 100 === 2 ? 1 : n % 100 === 3 || n % 100 === 4 ? 2 : 3;

    // Two forms: ending in 1 except 11. Icelandic.
    case 9:
      return n % 10 === 1 && n % 100 !== 11 ? 0 : 1;

    // Three forms: 1; 2-4. Czech, Slovak.
    case 10:
      return n === 1 ? 0 : n >= 2 && n <= 4 ? 1 : 2;

    // Two forms: digits ending with a consonant vs a vowel. Korean has no
    // plural at all — the mechanism is reused to pick the right particle for
    // how the number is *pronounced* (strings.cpp:733-756).
    case 11:
      switch (n % 10) {
        case 0: // yeong
        case 1: // il
        case 3: // sam
        case 6: // yuk
        case 7: // chil
        case 8: // pal
          return 0;
        default: // i, sa, o, gu
          return 1;
      }

    // Four forms: 1; 0 and ending 02-10; ending 11-19. Maltese.
    case 12:
      return n === 1 ? 0
        : n === 0 || (n % 100 > 1 && n % 100 < 11) ? 1
          : n % 100 > 10 && n % 100 < 20 ? 2 : 3;

    // Four forms: 1 and 11; 2 and 12; 3-10 and 13-19. Scottish Gaelic.
    case 13:
      return n === 1 || n === 11 ? 0
        : n === 2 || n === 12 ? 1
          : (n > 2 && n < 11) || (n > 12 && n < 20) ? 2 : 3;

    // Three forms: 1; 0 and ending 01-19. Romanian.
    case 14:
      return n === 1 ? 0 : n === 0 || (n % 100 > 0 && n % 100 < 20) ? 1 : 2;

    // Upstream is NOT_REACHED here; a pack with a bad ##plural is a pack we can
    // still render, so it falls back to the English rule rather than throwing.
    default:
      return n !== 1 ? 1 : 0;
  }
}

/**
 * Pad or truncate a `{P}` word list to what the form requires.
 *
 * Upstream does this at pack-build time, warning rather than failing, so a
 * partially-translated file still compiles (`strgen_base.cpp:252-267`). We have
 * no build step, so it happens at format time — same rule: extra words are
 * dropped, missing ones repeat the last.
 */
export function fitPluralWords(words: string[], pluralForm: number): string[] {
  const expected = PLURAL_COUNTS[pluralForm] ?? PLURAL_COUNTS[DEFAULT_PLURAL_FORM]!;
  if (words.length === expected) return words;
  if (words.length === 0) return new Array(expected).fill('');
  const out = words.slice(0, expected);
  while (out.length < expected) out.push(out[out.length - 1]!);
  return out;
}
