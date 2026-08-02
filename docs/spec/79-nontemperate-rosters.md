# 79 — Non-temperate industry and cargo rosters (N1)

Upstream: `ref/openttd` @ 15.3, commit `14ec60f2`.

- `src/table/cargo_const.h:57-100` — `_default_cargo`, the 29-entry cargo table.
- `src/table/cargo_const.h:103-110` — `_default_climate_cargo`, the per-climate
  12-slot roster.
- `src/table/build_industry.h:1150-1480` — `_origin_industry_specs`, all 37
  industries with their `clim` (climate availability) field.

## 0. What was missing

We shipped 11 industries and 11 cargoes, all temperate, and `landscape` already
selected terrain art and climate transitions (spec 45). What it did *not* select
was the economy: an arctic map generated coal mines and steel mills, a toyland
map generated oil refineries. The tables exist upstream and are pure data, which
is why this is the run's data-first phase — N5's NewGRF industry work is
climate-general from the first line if the roster is already right.

## 1. The cargo roster is a 12-slot table per climate

`_default_climate_cargo` (`cargo_const.h:103-110`) is `[4][12]`: four landscapes,
twelve slots. A slot holds either a `CargoLabel` or an **integer**, and the
integer is an index into `_default_cargo` — used where two entries share a label
but differ in payment:

| entry | index | why a second entry |
|---|---|---|
| `CT_OIL` (subtropic) | 4 | `initial_payment` 4892, not 4437 |
| `CT_WOOD` (subtropic) | 11 | `initial_payment` 7964, not 5005 |
| void (temperate) | 33 | slot 11 is unused in temperate |
| void (arctic) | 34 | slot 8 is unused in arctic |

So subtropic oil pays **10% more** than temperate oil for the same label, and
subtropic wood pays **59% more**. A port that keys cargo by label alone silently
gives tropic maps the temperate payment and makes the whole subtropic economy
under-reward. That is the trap in this table.

The rosters, by slot:

| # | temperate | arctic | tropic | toyland |
|---|---|---|---|---|
| 0 | passengers | passengers | passengers | passengers |
| 1 | coal | coal | **rubber** | **sugar** |
| 2 | mail | mail | mail | mail |
| 3 | oil | oil | **oil** (idx 4) | **toys** |
| 4 | livestock | livestock | **fruit** | **batteries** |
| 5 | goods | goods | goods | **sweets** |
| 6 | grain | **wheat** | **maize** | **toffee** |
| 7 | wood | wood | **wood** (idx 11) | **cola** |
| 8 | iron ore | *(void, 34)* | **copper ore** | **candyfloss** |
| 9 | steel | **paper** | **water** | **bubbles** |
| 10 | valuables | **gold** | **diamonds** | **plastic** |
| 11 | *(void, 33)* | **food** | **food** | **fizzy drinks** |

Wheat/maize/grain share `bitnum` 6, and valuables/gold/diamonds share 10: the
**bitnum is the climate-independent translation slot** (spec 70 §3), which is how
a NewGRF written for "cargo slot 6" works in every climate. Renaming is not
cosmetic — the payments differ (maize 4322 vs wheat/grain 4778).

## 2. Industry climate availability

Each `MI` row ends with a `clim` field naming the landscapes it appears in.
Grouped:

**All four:** none. **Temperate + arctic + tropic:** oil refinery, oil wells.
**Temperate + arctic:** coal mine, power station, forest, farm.
**Temperate only:** sawmill, factory, steel mill, iron ore mine, oil rig, bank.
**Arctic only:** printing works, paper mill, gold mine.
**Arctic + tropic:** food processing plant, bank (tropic/arctic variant).
**Tropic only:** copper ore mine, diamond mine, fruit plantation, rubber
plantation, water supply, water tower, factory 2, farm 2, lumber mill.
**Toyland only:** candyfloss forest, candy factory, battery farm, cola wells,
toy shop, toy factory, plastic fountains, fizzy drink factory, bubble generator,
toffee quarry, sugar mine.

Two rows are *variants of a temperate industry under a different name*, and this
is what makes the tropic chain work: `factory2` accepts rubber/copper ore/wood
rather than livestock/grain/steel, and `farm2` produces maize only. `bank2`
(tropic/arctic) **accepts** valuables where the temperate bank **produces** them
— an inverted cargo direction under the same building.

`appearCreation` is the `ag1..ag4` group in each row (the second run of four
numbers): the random-worldgen weight per landscape. A zero there is what
actually keeps an industry off a map, and it agrees with `clim` in every row —
we key placement on the weight, as our generator already does.

## 3. Production rates carry over unchanged

Where an industry exists in several climates its rate is one number, not a
per-climate one: coal 15, forest wood 13, farm 10+10, oil wells 12. The tropic
farm2 is a separate *row* with rate 11, not a tropic override of `farm` — which
is why the roster is per-climate rows rather than per-climate fields.

## 4. What this phase does not change

Nothing here alters an existing temperate game. The tables are additive: the
temperate roster is exactly the 11 industries and 11 cargoes we already shipped,
in the same order, with the same numbers. A temperate save loads and continues
byte-identically, which the determinism corpus (temperate-only, verified) proves.

Non-temperate worldgen is behind `enableClimateRosters()`, the same opt-in shape
every mechanic since T1 uses, because it changes what `generate()` places and so
would move the hash of a hypothetical arctic replay.

## 5. Determinism

The tables are constants; the only behavioural change is which specs
`IndustryManager.generate` may choose from, which is driven by the same
`appearCreation` weight lookup as before with a different index. No new RNG
draws, no reordering of existing ones — a temperate map generates the identical
industries it did before this phase.
