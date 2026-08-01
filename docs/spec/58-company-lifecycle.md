# 58 — Company lifecycle: bankruptcy, buyout, face, livery (S4)

Upstream pin: OpenTTD 15.3 (`14ec60f2`). Sources:
`src/economy.cpp:115-139` (`CalculateCompanyAssetValue`),
`:141-159` (`CalculateCompanyValue`), `:161-192` (`CalculateHostileTakeoverValue`),
`:545-635` (`CompanyCheckBankrupt`), `:1986-2011` (`DoAcquireCompany`),
`:2013-2060` (`CmdBuyCompany`), `:316-...` (`ChangeOwnershipOfCompanyItems`),
`src/company_cmd.cpp:690-705` (`CheckTakeoverVehicleLimit`),
`:707-766` (`HandleBankruptcyTakeover`), `:768-781` (`OnTick_Companies`),
`:1057-1070` (`CmdSetCompanyManagerFace`), `:1085-1170` (`CmdSetCompanyColour`),
`:1172-1215` (`CmdRenameCompany`), `:1306-1343` (`CmdGiveMoney`),
`src/company_base.h:99-103` (bankruptcy fields), `src/company_type.h:32`
(`MAX_COMPANIES`), `src/gfx_type.h:282-302` (`Colours`),
`src/livery.h:20-58` (`LiveryScheme`), `src/table/company_face.h` (face vars).

GAP_CODE row 6. Our sim has run single-company since P1: `SimState` owns one
`money`/`loan`/`ledger` and every command implicitly acts as that company. S4
adds the **company registry** the rest of the lifecycle needs, then the
bankruptcy clock, the two valuations, the takeover offer rotation and
`CmdBuyCompany`, plus the face/colour/rename/give-money commands.

Everything lands behind `companiesEnabled` (opt-in, default off). With the flag
off there is exactly one implicit company and the determinism corpus is
byte-identical — same as B7/V6a/S3.

---

## 1. The company registry

`MAX_COMPANIES = 15` (`company_type.h:32`). A company holds:

```
id            0..14
money, loan, maxLoan
isAi          AI-controlled (only AI companies may be hostile-taken-over)
face          {style, bits}
colour        Colours (LS_DEFAULT primary)
livery[]      per-scheme {colour1, colour2, primaryInUse, secondaryInUse}
name          player-set, else generated
monthsOfBankruptcy
bankruptAsked  bitmask of companies already asked to buy this one
bankruptValue  the offer price, frozen when the offer was made
bankruptTimeout
```

`bankruptAsked` is a **CompanyMask**, not a count: upstream sets the bankrupt
company's own bit first (`economy.cpp:596`, "don't ask the owner") and `.Set()`
with no argument means *all bits*, which is the "asked everyone, give up"
sentinel. Both meanings are load-bearing, so we keep the mask.

## 2. Valuations (`economy.cpp:115-192`)

Three distinct numbers, and mixing them up is the classic bug:

```
assetValue(c)   = Σ_stations(owner==c) facilities.Count() * PR_STATION_VALUE * 25
                + Σ_vehicles(owner==c, primary) v.value * 3 >> 1

companyValue(c, includingLoan=true)
                = assetValue - (includingLoan ? loan : 0) + money,  min 1

hostileTakeoverValue(c)
                = assetValue
                + loan                       # investors want their money back
                + max(0, -money)             # a negative balance is a loan too
                + Σ_{q=0..3} max(0, old[q].income + old[q].expenses) * 2
                                             # two years of profit at the last
                                             # four quarters' rate
                , min 1
```

Bankruptcy freezes `companyValue(c, /*includingLoan=*/false)` — the buyer is not
taking on the loan in that path — while a hostile takeover is priced live and
*does* include it. `>> 1` is an arithmetic shift on a positive product, so
`v.value * 3 >> 1` is exactly `floor(1.5 * value)`.

## 3. The bankruptcy clock (`economy.cpp:545-635`)

Run once per company per **month** (`CompaniesGenStatistics`, `:641-646`). The
recovery test comes first:

```
if (money - currentLoan >= -maxLoan):
    monthsOfBankruptcy = 0; bankruptAsked = {}; return
monthsOfBankruptcy++
```

Note the threshold: a company is solvent while its *net* position is no worse
than one full extra loan's worth of debt, not while `money >= 0`.

Then a switch on the running count:

| months | action |
|---|---|
| 0-3, 5, 6, 8, 9 | nothing |
| **4** | "company in trouble" news |
| **7** | freeze `bankruptValue = companyValue(c, false)`; `bankruptAsked = {c}`; `bankruptTimeout = 0` — the company goes up for sale |
| **10+** | delete the company (`CCA_DELETE`, reason `CRR_BANKRUPT`) |

So: warned at 3 months of red, offered for sale at 6, dissolved at 9 — the
numbers are 4/7/10 in the switch because the counter is incremented first.

## 4. Offer rotation (`company_cmd.cpp:707-766`)

Ticked per company (`OnTick_Companies`, one company per tick round-robin), and
only while `bankruptAsked.Any()`:

```
TAKE_OVER_TIMEOUT = 3 * 30 * DAY_TICKS / (MAX_COMPANIES - 1)

if bankruptTimeout != 0:
    bankruptTimeout -= MAX_COMPANIES    # ticked once per MAX_COMPANIES ticks
    if bankruptTimeout > 0: return
    bankruptTimeout = 0
    return                              # offer expired; next tick picks anew
if bankruptAsked.All(): return          # everyone declined
best = the company with the highest old_economy[1].performance_history among
       those with bankruptAsked.None(), not already asked, passing the
       vehicle-limit check
if none: bankruptAsked.Set(); return    # mark "asked all", give up
bankruptAsked.Set(best); bankruptTimeout = TAKE_OVER_TIMEOUT
```

Two details worth keeping: the offer goes to the **best performer first**
(`old_economy[1]` — last completed quarter, not the current one), and a company
that is *itself* going bankrupt is never asked. The `-= MAX_COMPANIES` against a
timeout scaled by `/(MAX_COMPANIES - 1)` is how upstream converts "this company
is ticked every MAX_COMPANIES ticks" into wall-clock quarter/companies.

## 5. `CmdBuyCompany` (`economy.cpp:2013-2060`)

```
c = target; if invalid: error
if hostileTakeover and c.bankruptAsked.Test(me): hostileTakeover = false
if !hostileTakeover and !c.bankruptAsked.Test(me): error   # not offered to you
if hostileTakeover and !c.isAi: error
if target == me: error
if !CheckTakeoverVehicleLimit(me, target): error TOO_MANY_VEHICLES
cost = hostileTakeover ? hostileTakeoverValue(c) : c.bankruptValue
execute: DoAcquireCompany → ChangeOwnershipOfCompanyItems(target, me); delete c
```

A bankruptcy offer that you were asked about always wins over a hostile
takeover flag — the first line silently downgrades it, because you would
otherwise pay the (higher) live price for something already on offer to you.

`CheckTakeoverVehicleLimit` (`company_cmd.cpp:690-705`) sums both companies'
per-type vehicle counts against `max_trains`/`max_roadveh`/`max_ships`/
`max_aircraft` — a takeover that would exceed any limit is refused outright
rather than partially applied.

## 6. Ownership transfer (`economy.cpp:316-...`)

The parts we model:

- **Town ratings**: the new owner takes `max(own, acquired)` where it already
  had a rating, else inherits it outright; the old owner's rating resets to
  `RATING_INITIAL` and its `have_ratings` bit clears.
- **Exclusive transport rights** transfer to the new owner (or are cancelled
  when the company is deleted rather than bought).
- **Subsidies** awarded to the old owner are re-awarded, or deleted on deletion.
- **Vehicles / stations / groups** change owner; groups are renumbered into the
  new owner's free-group id space.
- **Engine-replacement rules** are cleared in *all* cases, even on a buyout —
  upstream is explicit that a copied rule would interfere with the new owner's.

## 7. Face, colour, rename, give-money

- **`CmdSetCompanyManagerFace`** (`:1057-1070`): validate `(style, bits)`
  against the style's `FaceVar` table (each var has `offset`/`length`/
  `valid_values`; a face is valid iff every *active* var's extracted bits are
  `< valid_values`), then store. Face **rendering** is deferred (§9).
- **`CmdSetCompanyColour`** (`:1094-1170`): `scheme < LS_END`, colour
  `< COLOUR_END` or `INVALID_COLOUR`; `LS_DEFAULT` may not be reset to invalid;
  **no two companies may share a primary `LS_DEFAULT` colour**. Setting a
  non-default scheme's colour to `INVALID_COLOUR` clears its `in_use` flag and
  falls back to the default scheme's colour. `LS_DEFAULT.in_use.Primary` is a
  derived bit: set when any scheme is in use, cleared when none is.
- **`CmdRenameCompany`** (`:1172-1215`): empty text resets to the generated
  name; otherwise the name must be unique across companies.
- **`CmdGiveMoney`** (`:1306-1343`): capped at 20 000 000, and only the excess
  over your loan may be sent — `money - currentLoan >= amount`. Off unless the
  `give_money` setting is on.

## 8. `Colours` and `LiveryScheme`

`Colours` (`gfx_type.h:282-302`) is 16 values, `COLOUR_DARK_BLUE` … `COLOUR_WHITE`,
with `INVALID_COLOUR = 0xFF`. `LiveryScheme` (`livery.h:20-58`) is 23 schemes:
default, 13 rail, 2 road, 2 ship, 3 aircraft, 2 tram. Both are transcribed
verbatim because the UI indexes them positionally.

## 9. Deferred, documented

- **Face rendering.** The `FaceVar` tables are transcribed and validated, but
  drawing a face needs the OpenGFX face sprites (0x325-0x38B) composited in the
  right layer order; the buy-company window shows the president's name and a
  placeholder. A retro-renderer concern (RUN P2), not a sim one.
- **AI behaviour.** We have no AI, so a "hostile takeover of an AI company"
  needs an AI-flagged company to exist; the command validates and executes
  correctly against one, but nothing creates AI companies automatically.
  `CompanyCheckBankrupt`'s network branches are likewise not modelled.
- **`CmdCompanyCtrl`'s full action set.** We implement create/delete; the
  network-client, allowlist and password actions have no meaning here.
- **Per-vehicle depreciation.** `v->value` is our current build cost (as in the
  existing `companyValue`), so asset value does not decay with age. Same
  deferral the P12c ledger already carries.
