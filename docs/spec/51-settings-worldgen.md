# 51 — Settings tree + worldgen options (U5)

Upstream pin: OpenTTD 15.3 (`14ec60f2`). Sources:
`src/settingentry_gui.h:32-50` (`RestrictionMode`, `SettingFilter`),
`src/settingentry_gui.cpp:176-209` (`IsVisibleByRestrictionMode`),
`:217-247` (`UpdateFilterState`),
`src/settings_internal.h:41-55` (`SettingCategory` bits),
`src/settings_gui.cpp:365-369` (the restrict-mode labels), `:1466-1480`
(mode switching), `:1560-1590` (list rebuild),
`src/genworld_gui.cpp:388-393` (the density option tables), `:430-461`
(the readouts), `:669-745` (the pulldowns + start-date stepper),
`src/town_cmd.cpp:2432-2439` (`GetDefaultTownsForMapSize`), `:2448-2460`
(`GenerateTowns` totals),
`src/industry_cmd.cpp:2360-2376` (`GetNumberOfIndustries`),
`src/map_func.h:340-345` (`Map::ScaleBySize`).

---

## 1. Restriction modes (`settingentry_gui.h:32-39`)

```
RM_BASIC                  0   the "basic" list
RM_ADVANCED               1   the "advanced" list
RM_ALL                    2   everything
RM_CHANGED_AGAINST_DEFAULT 3  only settings differing from their default
RM_CHANGED_AGAINST_NEW    4   only settings differing from the new-game values
```

Each setting carries a `SettingCategory` bitmask (`settings_internal.h:45-52`):

```
SC_BASIC_LIST    = 1<<0
SC_ADVANCED_LIST = 1<<1
SC_EXPERT_LIST   = 1<<2
SC_BASIC    = BASIC|ADVANCED|EXPERT   a basic setting is in every list
SC_ADVANCED = ADVANCED|EXPERT
SC_EXPERT   = EXPERT
```

`IsVisibleByRestrictionMode` (`:176-209`) is then: `RM_ALL` → always;
`RM_BASIC` → `cat & SC_BASIC_LIST`; `RM_ADVANCED` → `cat & SC_ADVANCED_LIST`;
the two `CHANGED` modes → the current value differs from the default (or from
the new-game value). We have one settings object, so `RM_CHANGED_AGAINST_NEW`
would be identical to `RM_CHANGED_AGAINST_DEFAULT` — it is offered but resolves
against the defaults, and §5 records that.

## 2. Filtering (`settingentry_gui.cpp:217-247`)

`UpdateFilterState` runs the *text* filter first and the restriction mode
second, and the ordering matters: a non-empty search string is matched against
the setting's **title and help text** (`:228-231`), and only a setting that
survives that is then tested against the mode. `filterSettings` reproduces both
passes.

Upstream's search is `StringFilter`, a whitespace-split AND over case-insensitive
substrings (`stringfilter_type.h`) — every word must appear somewhere in the
title or the help. Ours is the same rule.

## 3. The tree

Upstream's tree is `SettingsPage` nodes holding `SettingEntry` leaves, folded
and unfolded by clicking a page. Our settings surface is much smaller (the
opt-in mechanics, plus the U5 additions), so the model is a flat list with a
`page` string per entry; the window groups by page and folds per page. The
filter operates on leaves and a page disappears when all of its leaves are
filtered out — which is upstream's `SettingsPage::UpdateFilterState` behaviour
reduced to one level.

## 4. Worldgen options (`genworld_gui.cpp`)

**Town density** `_num_towns` (`:389`): very low / low / normal / high / custom.
The count comes from `GetDefaultTownsForMapSize` (`town_cmd.cpp:2432-2439`):

```
num_initial_towns[4] = {5, 11, 23, 46}          // very low, low, normal, high
total = Map::ScaleBySize(num_initial_towns[difficulty])
```

and `GenerateTowns` (`:2457`) additionally adds `Random() & 7` and scales by the
*land* proportion before clamping to ≥1. We generate towns from an explicit
count, so `townsForDensity` returns the `ScaleBySize` figure and the caller
decides whether to add the random jitter (worldgen does; the landing's preview
does not, so the number shown is the number requested).

**Industry density** `_num_inds` (`:390`): funding-only / minimal / very low /
low / normal / high / custom, with `numof_industry_table`
(`industry_cmd.cpp:2360-2368`):

```
{ 0, 0, 10, 25, 55, 80, 0 }     // none, minimal, very low, low, normal, high, custom
total = min(MAX, Map::ScaleBySize(table[difficulty]))
```

`ID_FUND_ONLY` (0) means *no* industries are generated and none appear later —
the player funds every one.

**`Map::ScaleBySize`** (`map_func.h:340-345`) is the shared scaler:

```
ScaleBySize(n) = CeilDiv(n << (LogX + LogY - 12), 1 << 4)
```

At 64×64 (`LogX+LogY = 12`) that is `CeilDiv(n, 16)`; at 256×256 it is `n`; at
512×512, `4n`. The oracle pins those three.

**Start date** (`:732`) is a stepper clamped to `[MIN_YEAR, MAX_YEAR]` =
`[1, 5000000]` upstream; we clamp to `[1920, 2500]`, which is the range our
engine rosters and date model actually cover (§5).

## 5. Deferred, documented

- **`RM_CHANGED_AGAINST_NEW`** needs a separate `_settings_newgame` object; we
  have one settings object, so the mode is offered but compares against the
  defaults, exactly like `RM_CHANGED_AGAINST_DEFAULT`.
- **Custom town/industry counts** (`CUSTOM_TOWN_NUMBER_DIFFICULTY`, `ID_CUSTOM`)
  need a numeric text field — the same text-entry widget spec 49 §8 and spec 50
  §6 are both waiting on. The four/six preset densities are all selectable.
- **The date picker and textfile viewer** (`WC_SET_DATE`, `WC_TEXTFILE`) are
  separate upstream windows; the start-date stepper covers the one place a date
  is actually chosen in our flow, and we have no README/changelog files to view.
- **Currency / units / language** are `SLE`-backed settings with no consumer in
  this port: money is formatted in one place and there is no translation layer.
- **The full upstream settings corpus.** Upstream exposes hundreds of settings
  from `table/settings/*.ini`. Ours are the flags this port actually has; the
  tree is built to take more as later phases add them.
