# Spec 70 — Cargo classes and the NewGRF translation table (D6)

Upstream pin: OpenTTD 15.3 (`14ec60f2`). Sources:
- `src/cargotype.h:49-67` — `CargoClass`, `CargoClasses`
- `src/cargotype.h:85` — `is_freight`
- `src/table/cargo_const.h:51-76` — `_default_cargo`, the `MK` macro
- `src/cargo_type.h:29-39` — the four-character `CargoLabel`s
- `src/cargotype.cpp:45-125` — the two default translation tables
- `src/newgrf_cargo.cpp:80-95` — `GetCargoTranslation`
- `src/newgrf.cpp:521-531` — `GetCargoTranslationTable`
- `src/newgrf/newgrf_act3.cpp:36-65` — `TranslateCargo` (0xFF / 0xFE)
- `src/linkgraph/mcf.cpp:288-290` — what "express" actually means

S1 deferred cargo classes with a specific caveat: *"our `express` is `!freight`,
the same partition for the default cargo set but not NewGRF-general."* D1
deferred the translation table: *"so Action 3 cargo types match raw ids."*

Porting the class bits closes both. It also **fixes a fidelity bug the S1 note
did not anticipate**, see §2.

## 1. `CargoClass` (cargotype.h:49-67)

Sixteen bits. The ones the default set uses:

```
0  Passengers      4  Bulk          6  Liquid        9  Covered
1  Mail            5  PieceGoods    7  Refrigerated  …
2  Express         3  Armoured     14  NonPotable   13  Potable
```

and the eleven default cargoes' class sets (`_default_cargo`,
cargo_const.h:58-76), with their labels (cargo_type.h:29-39):

| cargo | label | classes | freight |
|---|---|---|---|
| passengers | `PASS` | Passengers | false |
| coal | `COAL` | Bulk, NonPotable | true |
| mail | `MAIL` | Mail | false |
| oil | `OIL_` | Liquid, NonPotable | true |
| livestock | `LVST` | PieceGoods, NonPotable | true |
| goods | `GOOD` | **Express** | **true** |
| grain | `GRAI` | Bulk, Potable | true |
| wood | `WOOD` | PieceGoods | true |
| iron ore | `IORE` | Bulk, NonPotable | true |
| steel | `STEL` | PieceGoods | true |
| valuables | `VALU` | Armoured | true |

`is_freight` is a *separate field* (cargotype.h:85), not derived from the
classes, and it feeds one thing: the train freight weight multiplier
(cargotype.cpp:255-259). It is not a routing property.

## 2. The bug this fixes

`express` in the MCF is (mcf.cpp:288-290):

```
express = IsCargoInClass(cargo, Passengers) || IsCargoInClass(cargo, Mail)
        || IsCargoInClass(cargo, Express)
```

S1 approximated that as `!freight`. Look at the table: **goods is
`freight: true` *and* `CargoClass::Express`.** So upstream routes goods by
*time*, and our approximation routes it by *distance*. The S1 note said the
partition was "the same for the default cargo set" — it is not; goods is exactly
the cargo where the two disagree, and it is one of the most-carried cargoes in a
normal game.

This is a real behaviour change to the flow solution, so it lands behind the
same `refreshEnabled` opt-in D2 introduced — a game that has not opted into the
new cargodist behaviour keeps its existing routing byte for byte.

## 3. Translation tables (cargotype.cpp:45-125, newgrf.cpp:521-531)

A NewGRF refers to cargoes by a small index. What that index *means* is decided
by a table, chosen in this order (`GetCargoTranslationTable`):

```
1. the GRF's own cargo_list (Action 0 feature 0x0B), if it has one
2. grf_version < 7  -> the climate-DEPENDENT table  (12 slots, by cargo index)
3. otherwise        -> the climate-INDEPENDENT table (32 slots, by bitnum)
```

Both defaults are arrays of **labels**, built per climate
(`SetupCargoForClimate`, cargotype.cpp:62-107): a slot a climate does not have
holds `CT_INVALID`. Lookup is then `label → cargo`
(`GetCargoTranslation`, newgrf_cargo.cpp:92-94):

```
if cargo < cargo_list.size(): return GetCargoTypeByLabel(cargo_list[cargo])
return INVALID_CARGO
```

The indirection through labels is the point: it is what lets a GRF written for
temperate work in arctic, because it names `GOOD` rather than "slot 5".

We carry only the temperate set, so both default tables are the same eleven
labels — the *dependent* one indexed by cargo index and the *independent* one by
`bitnum`. The two differ once more climates land; keeping them separate now
means that change is data, not code.

## 4. Action 3's special cargo types (newgrf_act3.cpp:36-65)

```
if (feature is Stations or RoadStops) and ctype == 0xFE: SG_DEFAULT_NA
if ctype == 0xFF:                                        SG_PURCHASE
if ctype >= cargo_list.size():                           INVALID_CARGO
if cargo_list[ctype] == CT_INVALID:                      INVALID_CARGO  (wrong climate)
```

`0xFF` is the *purchase list* — the sprite shown in the buy menu, not on any
vehicle — and `0xFE` is the stations' "default, not available". Both are
sentinels that must be checked **before** the table lookup, since 254 and 255 are
also perfectly good table indices.

D1's resolver matched Action 3 cargo ids raw. With the table it matches
*translated* ids, so a GRF's "cargo 5" resolves to whatever `GOOD` is here rather
than to our fifth cargo by declaration order.

## 5. Our binding

`CargoSpec` gains `classes: number` (the bitmask) and keeps `freight` — they are
independent upstream and must stay so here. `isCargoInClass(cargo, class)` and
`isExpressCargo(cargo)` are the accessors; the latter is the mcf.cpp:288-290
disjunction, and `cargodist.ts` takes it instead of `!freight`.

`translateCargo(ctype, table)` implements §3-§4 including the sentinels, and the
D1 vehicle resolver takes an optional table so an Action 3 map's cargo ids are
translated before matching. Without a table it falls back to the climate-
independent default, which is upstream's own fallback.

## 6. Deferred (documented)

- **Action 0 feature 0x0B** (the GRF's *own* cargo definitions, and hence its
  own `cargo_list`): we read a supplied translation table but do not let a GRF
  define new cargoes. That is a cargo-roster change, not a translation one.
- **The climate-dependent/independent split having different content**, which
  needs the non-temperate cargo sets (arctic/tropic/toyland).
- **`SG_PURCHASE` / `SG_DEFAULT_NA` as resolvable groups**: we recognise the
  sentinels and decline to match them, where upstream resolves the purchase-list
  sprite for the buy menu.
