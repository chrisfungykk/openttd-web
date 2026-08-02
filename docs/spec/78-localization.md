# 78 — Localization framework (H4)

Upstream: `ref/openttd` @ 15.3, commit `14ec60f2`.

- `src/lang/english.txt:1-20` — the language-pack header pragmas.
- `src/strgen/strgen_base.cpp:173-273` — `{P}`/`{PLURAL}` parsing and the
  untranslated-string padding rule.
- `src/strgen/strgen_base.cpp:275-330` — `{G}` (gender) and `{...case}`.
- `src/strings.cpp:482-530` — `FormatNumber` and the comma/hex/zerofill forms.
- `src/strings.cpp:656-775` — `DeterminePluralForm`: all 15 plural forms.
- `src/strings.cpp:1240-1340` — the `FormatString` command dispatch.
- `src/table/strgen_tables.h:163-190` — `_plural_forms` (form → count).

## 0. What this phase is, and is not

Every player-visible string in the tree is a TypeScript literal at its use site.
That was an intentional substitution (ROADMAP: "we use TS strings, not
`lang/`+string-ids"), and it is the one structural UI gap left. H4 builds the
*framework* — the id table, the pack format, the formatter — and migrates the
core windows. The remaining call sites are a checklist drained through later
runs; a half-migrated tree is the expected end state of this phase, not a defect.

Upstream compiles `lang/*.txt` into a binary pack with `strgen`. We do not: the
pack is the parsed table itself, because a browser has no build step between
`english.txt` and the running game, and a binary encoding would buy nothing. The
*semantics* are what get ported — id resolution, the parameter commands, plural
and gender selection, and the number formats.

## 1. The pack format

An upstream `.txt` pack is a header of `##pragma value` lines, then
`STR_IDENT<padding>:text` lines, with `#` comments and `##id 0xNNNN` markers
setting the id counter. We read exactly that grammar, so `english.txt` can be
lifted from upstream unmodified and a translator's file needs no conversion.

Header pragmas we honour (`english.txt:1-10`):

| pragma | meaning |
|---|---|
| `##name` | English name of the language |
| `##ownname` | name in the language itself |
| `##isocode` | `en_GB` — what a `<html lang>` gets |
| `##plural` | index into the plural-form table (§3) |
| `##textdir` | `ltr` / `rtl` |
| `##digitsep` | thousands separator for `{COMMA}` |
| `##decimalsep` | decimal separator |
| `##gender` | the gender names `{G}` chooses between |
| `##case` | the case names `{STRING.case}` selects |

Unknown pragmas are ignored rather than rejected — upstream's own files carry
pragmas (`winlangid`, `grflangid`) that mean nothing to us.

## 2. Parameter commands

Upstream encodes each command as a control character at pack-build time; we keep
the `{...}` source form and parse at format time, which is the same grammar
without the intermediate encoding. Supported:

| command | behaviour | upstream |
|---|---|---|
| `{STRING}` | the next parameter, as a string | `strings.cpp:1296-1304` |
| `{NUM}` | integer, no separators | `FormatNoCommaNumber`, `:517` |
| `{COMMA}` | integer with the pack's digit separator | `FormatCommaNumber`, `:510` |
| `{HEX}` | `0x` + uppercase hex | `FormatHexNumber`, `:527` |
| `{BYTES}` | SI-prefixed byte count | `FormatBytes`, `:537` |
| `{P ...}` / `{PLURAL ...}` | pick a word by the plural form | `:1240-1252` |
| `{G ...}` | pick a word by the parameter's gender | `EmitGender`, `:275` |
| `{RAW_STRING}` | a parameter that is itself a string, unformatted | `:1292` |
| `{NBSP}`, `{COPYRIGHT}`, arrows, `{TRAIN}`… | literal characters | `strgen_tables.h:135-160` |

**Positional parameters.** `{P 0 …}` may name which argument it reads
(`ParseRelNum`, `strgen_base.cpp:175-186`); without an index it uses the *last
consumed* parameter, which is why `{NUM} {P item items}` works — the `{P}` reads
the number `{NUM}` just consumed rather than taking one of its own. Getting this
backwards makes every plural in the file read the wrong argument.

## 3. Plural forms

`##plural` selects one of 15 forms (`strgen_tables.h:174-190`), and
`DeterminePluralForm` (`strings.cpp:656-775`) maps a count to an index within
it. Ported exactly, including:

- The **absolute value** decides (`:659`) — −1 items is singular, not plural.
- Form 3 (Latvian) has its cases **out of order**: `0` is last, not first. The
  upstream comment calls this "hysterical reasons" (`:685`); a tidied-up version
  would silently mistranslate every Latvian zero.
- Form 11 (Korean) is not plurality at all — Korean has no plural, and the
  mechanism is reused to pick a particle by how the digit is *pronounced*
  (`:733-756`). Its two cases are consonant-ending and vowel-ending digits.

English is form 0: `n != 1 ? 1 : 0`.

**A pack with the wrong number of plural words is not fatal.** Upstream pads or
truncates the list to the form's `plural_count` and warns
(`strgen_base.cpp:252-267`), because a partially-translated file must still
compile. We do the same, at format time.

## 4. Number formatting

`FormatNumber` (`strings.cpp:482-508`) walks 20 digits from the top, suppressing
leading zeros, and inserts the separator every three digits *offset from the
left* (`thousands_offset = (max_digits - 1) % 3`). The result is identical to
grouping from the right, which is how ours is written — but the pinned behaviour
is: a negative sign is emitted before the digits, and `0` prints as `0` rather
than as an empty string (the `i == max_digits - 1` clause is what guarantees the
last digit always prints).

The separator comes from the *pack*, not from the browser's locale
(`FormatCommaNumber`, `:512-514`). A player running an English pack sees English
grouping whatever their OS is set to, which is what makes a screenshot
reproducible.

## 5. Missing strings

A missing id renders as the id itself in brackets — `[STR_NOT_TRANSLATED]` —
rather than as an empty string or a thrown error. An empty string looks like a
layout bug and sends a bug report to the wrong place; a throw takes down a
window over a cosmetic problem. The bracketed id says exactly what is wrong and
where.

Upstream's equivalent is that `strgen` refuses to build a pack with a missing
id at all; we have no build step, so the check happens at render time and
degrades instead.

## 6. Determinism

`src/sim` gains nothing. Strings are presentation: the sim records typed events
(spec 53's `NewsType`, the command results), and the UI turns those into text.
No formatter output ever re-enters the sim, so the hash is untouched.
