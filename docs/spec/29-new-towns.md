# 29 — New Towns (T2)

> ⚠️ **NON-UPSTREAM fan design.** This subsystem is **not** part of OpenTTD. It
> adapts the energetic2 "New Towns" wiki essay — an alpha proposal (2010) that was
> never implemented. It is opt-in (`newTownsEnabled`, default OFF), kept strictly
> separate from the vanilla-faithful town model (spec 10), and adds **zero RNG**
> draws (deterministic counters only). Enable via the landing "New Towns
> (experimental fan design)" checkbox.
>
> Essay: https://wiki.openttd.org/en/Archive/Community/New%20Towns

## Model

Implemented in `src/sim/town_tiers.ts` (pure) + hooks in `src/sim/town.ts`.

### Population tiers
`townTier(pop)` labels a town by population (essay thresholds):

| Tier | Population |
|---|---|
| Settlement | < 250 |
| Village | < 750 |
| Town | < 1500 |
| City | < 5000 |
| Metropolis | ≥ 5000 |

Purely a label (shown as the Towns-window "Tier" column when enabled). Note this
is distinct from the T1 vanilla `isCity` flag (a founding roll), which the window
shows as a separate "city" badge.

### Service-driven growth
Each town tallies `cargoServedThisMonth` — the cargo units its houses had
transported away (credited in `deliverToStation` when a station catches the
town's pax/mail). `authorityMonthly` rolls it into `cargoServedLastMonth`.
`computeGrowthRate` then multiplies the final rate by `serviceGrowthBonus(...)`:

| Served last month | Growth-rate multiplier |
|---|---|
| 0 | 100% (vanilla pace) |
| < 10 | 90% |
| < 50 | 75% |
| < 200 | 60% |
| ≥ 200 | 50% (2× pace) |

A smaller growth-rate counter = faster growth, so a well-served town grows up to
twice as fast. This **composes** with the T1 model (growth-speed shift + city
halving apply first, then this bonus).

## Determinism
- Zero RNG. Counters are deterministic functions of already-deterministic cargo
  deliveries.
- New per-town counters are hashed only when `newTownsEnabled` (guarded), so
  flag-off play is byte-identical.
- Save v5: per-town `cargoServed{This,Last}Month` + a top-level `newTownsEnabled`
  flag; absent fields restore to 0 / off.

## Deviations from the essay (deferred → roadmap)
The essay's larger mechanics are **not** implemented: town assimilation, territory
claiming, industry "centers", HQ warehouses, per-tier building sets, and the
service/tier feedback on town ratings. Only the two clearly-scoped, low-risk ideas
(tier labels + cargo-service growth) are ported.
