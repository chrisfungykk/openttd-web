# 98 — Localization: the full migration (Q7)

Upstream: `ref/openttd` @ 15.3, commit `14ec60f2` (PROVENANCE.md).

H4 built the framework — string ids, packs, plural forms — and migrated the
handful of call sites it needed to prove itself. Everything else stayed a
TypeScript literal, which ROADMAP recorded as "the one structural UI gap". Q7
closes it: every user-facing string in `src/ui` resolves through the table, and
a structural test keeps it that way.

---

## §1 — The sweep

**By hand this is unreliable, not merely slow.** ~114 files, and the failure
mode is a missed literal nobody notices until a translator asks why one button
is still English. So `tools/loc-migrate.mjs` does it mechanically and the
*output* is reviewed rather than each edit.

The tool went wrong twice, and both are worth recording because both are
general.

**First: capitalisation is not evidence.** The initial `isCandidate` accepted
any capitalised phrase, and the sweep rewrote `key === 'ArrowUp'` into
`key === str('STR_ARROWUP')` across the console and the text buffer — turning
keyboard *comparisons* into translated labels. A string being capitalised says
nothing about whether it is displayed. The fix is that the tool now checks
**syntactic position**: a literal is migrated only in a label context
(`label(`, `textBtn(id,`, `title:`, `tooltip:`, …) and never on a line that
compares, switches, or annotates a type.

**Second: an over-broad guard hides the thing it guards.** The type-annotation
rule `/:\s*'[^']*'\s*(\||;|,|=>|\))/` also matched `title: 'Error',` — an
object property, not a type — so the corrected tool found *nothing*. Narrowed
to unions (`: 'a' |`), `type`/`interface` lines, and `readonly` fields.

Result: 727 raw candidates → 223 in real label positions → 201 distinct ids
across 50 files, plus 20 the filter rejected for their punctuation
(`Bridge / Tunnel`, `(no signs placed)`) migrated explicitly in
`tools/loc-finish.py`, because a filter's false negatives deserve a list rather
than a loosened rule that would admit real code.

The string table went from **77 ids to 293**.

---

## §2 — The format codes

H4 shipped `{STRING}`, `{NUM}`, `{COMMA}`, `{P}`/`{PLURAL}` and a stub `{G}`.
Q7 adds the rest of what a real pack needs.

### `{DECIMAL}` (strings.cpp:1332-1346)

```cpp
int64_t number = args.GetNextParameter<int64_t>();
int digits = args.GetNextParameter<int>();
if (digits == 0) { FormatCommaNumber(builder, number); break; }
int64_t divisor = PowerOfTen(digits);
int64_t fractional = number % divisor;
number /= divisor;
FormatCommaNumber(builder, number);
fmt::format_to(builder.back_inserter(), "{}{:0{}d}", GetDecimalSeparator(), fractional, digits);
```

It **splits**, it does not divide: 1234 with 2 digits is `12.34`. Two
parameters, not one.

**The decimal separator is a separate field from the group separator**
(`digit_decimal_separator` vs `digit_group_separator`, language.h:33-40), and
conflating them is how a European build renders `1.234` as `1,234`. Our
`FormatContext` now carries both.

### The four date forms (strings.cpp:565-588, 1482-1498)

| Code | Shape | Note |
|---|---|---|
| `DATE_ISO` | `1995-03-07` | day and month zero-padded (`ZEROFILL_NUM`, width 2) |
| `DATE_TINY` | `07-03-1995` | same padding, reversed |
| `DATE_SHORT` | `Mar 1995` | month and year only |
| `DATE_LONG` | `7 Mar 1995` | day spelled out |

The month is **0-based** throughout — upstream indexes `STR_MONTH_JAN +
ymd.month` — which is why every read adds one.

Upstream takes a packed `TimerGameCalendar::Date`; we take `{year, month, day}`
or a `y-m-d` string, because our sim has no equivalent value to pack into. The
*shapes* are upstream's; the source of the numbers is ours.

### `{CARGO_*}` (strings.cpp:1366-1472)

Upstream's three forms differ by converting the amount through the cargo's
`units_volume` against the player's unit settings. We have one unit system, so
ours differ only in how much they say — which is the visible difference anyway.
`{CARGO_LIST}` renders `nothing` when empty, which is a real case rather than a
blank.

### `{G}` — deliberately still a stub

Upstream's gender machinery is a two-pass affair: `{G=DER}` emits an invisible
`SCC_GENDER_INDEX` marker at a string's start, and `{G 0 Der Die Das}` runs a
**dry-run re-format** of the referenced parameter with `_scan_for_gender_data`
set, reads the marker back out of the result, and picks a word by it
(strings.cpp:1191-1236).

That is a real mechanism and it is not portable in isolation: it needs
`##gender` pragmas in packs we do not yet have, and it changes nothing for
English, whose pack declares no genders — upstream's own English build takes
the first word, which is exactly what ours does. Porting the two-pass resolve
before any pack needs it would be speculative work with no way to test it
against a real language. Recorded here as the one framework item Q7 leaves,
with the upstream mechanism written down so it can be ported when a pack
arrives.

`{STRING.case}` is left for the same reason (`SCC_SET_CASE`/`SCC_SWITCH_CASE`,
strings.cpp:1260-1286): it needs `##case` pragmas to select among.

---

## §3 — The language picker

`LANGUAGES` is *metadata*, not loaded packs: a picker that had to load every
language to show its own name would download all of them to render a menu.
English is built in — it *is* `ENGLISH_STRINGS` — so it needs no fetch and can
never fail.

`selectLanguage` leaves the current pack in place when a fetch fails, because
half a UI in a new language is worse than all of it in the old one.

---

## §4 — The structural rule

`test/ui/localization_q7.test.ts` asserts:

1. every id resolves, with no duplicates;
2. **no two ids share a text** — that would be two translation jobs for one
   label;
3. no raw literal sits in a label position anywhere in `src/ui`, outside an
   allowlist;
4. the allowlist names only files that exist, so a stale entry cannot silently
   exempt nothing.

The allowlist is deliberately short, and each entry is a category rather than a
convenience: the string table itself, the format/pack/plural modules (whose
strings are the *syntax*), two developer tools, and the CSS/canvas API strings.

---

## §5 — Determinism

Nothing here touches `src/sim`. The migration is a presentation change; the
replay corpus and every hash are untouched, and the suite proves it — 3528
tests including 3/3 determinism.
