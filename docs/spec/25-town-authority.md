# Spec 25 — Town local authority: rating + actions

Upstream: ref/openttd @ 15.3. Canonical after write.

Port of the town local-authority rating (per company) and the player authority
actions. Single-company model uses company id 1 (the `owner = 1` convention).

Sources:
- `src/town.h:82-86` — `have_ratings` (mask), `unwanted[]` (bribe penalty),
  `ratings[]` (int16 per company).
- `src/town_type.h:33-78` — rating range + thresholds + deltas.
- `src/town_cmd.cpp:4040-4068` — `ChangeTownRating`.
- `src/town.h:247-257` — `enum class TownAction`.
- `src/town_cmd.cpp:3397-3399` — `_town_action_costs[]`.
- `src/town_cmd.cpp:3415-3639` — the action effects.
- `src/town_cmd.cpp:3672-3717` — `GetMaskOfTownActions`.
- `src/station_cmd.cpp` — `ModifyStationRatingAround`.
- pricebase.h:67 — `PR_TOWN_ACTION` base 1000000, PCAT_CONSTRUCTION.

## Constants (town_type.h)

```
RATING_MINIMUM=-1000  RATING_MAXIMUM=1000  RATING_INITIAL=500
APPALLING=-400 VERYPOOR=-200 POOR=0 MEDIOCRE=200 GOOD=400
VERYGOOD=600 EXCELLENT=800 OUTSTANDING=1000
TREE_DOWN=-35 TREE_UP=7  TUNNEL_BRIDGE_UP=50 TUNNEL_BRIDGE_DOWN=-250
ROAD_DOWN_INNER=-50 ROAD_DOWN_EDGE=-18  STATION_UP=12 STATION_DOWN=-15
BRIBE_UP=200 BRIBE_MAX=800 BRIBE_DOWN_TO=-50
```
`GetRating(town, company)` = `ratings[company]` if present else `RATING_INITIAL`.

## ChangeTownRating(town, company, add, max) — town_cmd.cpp:4040

```
rating = GetRating(town, company)
if (add < 0) { if (rating > max) { rating += add; if (rating < max) rating = max; } }
else        { if (rating < max) { rating += add; if (rating > max) rating = max; } }
ratings[company] = rating; have_ratings.add(company)
```
`max` bounds the move: a positive `add` only lifts toward `max` (won't overshoot),
a negative `add` only drops toward `max` (won't undershoot). One-sided clamp.

## Actions — enum class TownAction (town.h:247)

`0 AdvertiseSmall, 1 AdvertiseMedium, 2 AdvertiseLarge, 3 RoadRebuild,
 4 BuildStatue, 5 FundBuildings, 6 BuyRights, 7 Bribe`

Cost factors `_town_action_costs[] = [2,4,9,35,48,53,117,175]`
(town_cmd.cpp:3397). Money cost = `price(PR_TOWN_ACTION) × factor >> 8`,
`price(PR_TOWN_ACTION) = computeBase(1000000)` (750000 at game start).

Effects:
- Advertise S/M/L: `modifyStationRatingAround(town.xy, company, radius, amount)` —
  radius `0x40/0x70/0xA0` (64/112/160), amount `10/15/20` (town_cmd.cpp:3415-3443).
- RoadRebuild (3): `town.roadBuildMonths = 6`.
- BuildStatue (4): `town.statues.add(company)`.
- FundBuildings (5): `town.fundBuildingsMonths = 3`.
- BuyRights (6): `town.exclusiveCounter = 12; town.exclusivity = company;
  modifyStationRatingAround(town.xy, company, 130, 17)`.
- Bribe (7): `Chance16(1,14)` (draw `rng.next()`; caught when `next % 14 == 0`).
  Caught → `unwanted[company] = 6`, `ratings[company] = BRIBE_DOWN_TO (-50)`.
  Else → `ChangeTownRating(company, +BRIBE_UP(200), BRIBE_MAX(800))`.
  Uses the shared game RNG — a command, so it only draws when issued (existing
  fixtures never issue town_action → determinism preserved).

## ModifyStationRatingAround(tile, company, amount, radius) — station_cmd.cpp

For each of `company`'s stations with `DistanceManhattan(tile, station.signTile) ≤
radius`, bump every rated goods entry: `ge.rating = clamp_u8(ge.rating + amount)`.

## GetMaskOfTownActions — town_cmd.cpp:3672

An action is available when: affordable (`money ≥ cost`), and the per-action gate
holds — Bribe blocked when `rating ≥ BRIBE_MAX (800)`; BuyRights blocked when
`exclusiveCounter > 0` (already sold). (Setting toggles for bribe/rights are on by
default in our port.)

## Determinism / save

`ratings`/`unwanted`/`statues` are lazily-populated maps/sets (empty by default),
so they are hashed only when non-empty (guarded) and existing fixtures + pinned
hashes are byte-identical. Town actions run through the deterministic command
system (`town_action { town, action }`, company 1); the monthly loop decrements
`roadBuildMonths` / `fundBuildingsMonths` / `exclusiveCounter`. Ratings + counters
round-trip in save.

**Deferred**: automatic rating deltas from construction (tree/road/station/bridge
build+clear — needs a nearest-town hit-test on every relevant command), rating
decay over time, road_build_months road reconstruction visuals, fund_buildings
accelerated growth, unwanted/bribe cooldown gating of other actions, statue tile
object, exclusive-rights blocking of rival pickups.
