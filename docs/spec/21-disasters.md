# Spec 21 — Disasters

Upstream: ref/openttd @ 15.3 (`14ec60f2`).
- `src/disaster_vehicle.cpp:942-945` — `ResetDisasterDelay` (delay roll)
- `src/disaster_vehicle.cpp:947-954` — daily economy callback (decrement + fire gate)
- `src/disaster_vehicle.cpp:926-939` — `DoDisaster` (year-filtered type selection)
- `src/disaster_vehicle.cpp:915-924` — `_disasters[]` (8 types + year ranges)
- `src/disaster_vehicle.cpp:883-907` — `Disaster_CoalMine_Init` (subsidence)

Canonical for `src/sim/disasters.ts`. Ports the deterministic **scheduler + type
selection** and the subsidence selection draws; the per-disaster moving-vehicle FSMs are a
follow-up.

**Determinism note.** Wiring disasters into the main tick would draw from the shared
game RNG and perturb every existing fixture (a disaster firing mid-run changes hashed
state). So `DisasterManager` owns a dedicated `Randomizer` (seeded from the game seed) and
is **opt-in** — not auto-run in `Simulation.tick`. Live wiring behind a game setting +
dedicated RNG stream is documented deferred; the logic here is fully tested standalone.

## Scheduler

Delay is in days. `rollDelay()` = `(Random() & 0x1FF) + 730` (`GB(Random(),0,9)+730`,
range 730..1241 — disaster_vehicle.cpp:944). Each game day: `--delay`; when it reaches 0,
reroll and — if the `disasters` difficulty setting is on — fire one via `DoDisaster`.
Decrement happens even when disabled (the reroll still occurs).

## Type table (disaster_vehicle.cpp:915-924)

| # | name | year ≥ | year < |
|---|------|--------|--------|
| 0 | zeppeliner | 1930 | 1955 |
| 1 | smallUfo | 1940 | 1970 |
| 2 | airplane | 1960 | 1990 |
| 3 | helicopter | 1970 | 2000 |
| 4 | bigUfo | 2000 | 2100 |
| 5 | smallSubmarine | 1940 | 1965 |
| 6 | bigSubmarine | 1975 | 2010 |
| 7 | coalMine | 1950 | 1985 |

`DoDisaster` builds `available` = types with `minYear ≤ year < maxYear`, and picks
`available[RandomRange(available.size())]` (disaster_vehicle.cpp:931-933). Empty list → no
disaster.

## Coal-mine subsidence (disaster_vehicle.cpp:883-907)

1. `index = GB(Random(), 0, 4)` (0..15) selects among subsidence-capable industries.
2. `dir = GB(Random(), 0, 2)` (0..3) diagonal direction.
3. Clears up to 30 tiles from the industry along `dir` (crater), stopping at map edge.

`pickSubsidence(candidates, rng)` draws `index` then `dir` and returns the chosen industry
id (`candidates[index % len]`) + direction. The 30-tile terrain clear is applied by the
caller (map-tier).

## Gate

Delay roll matches the formula; daily decrement + fire cadence; year gating (e.g. only
zeppeliner is available in 1935, nothing before 1930); type selection stays within the
available set; two same-seed managers produce identical fire sequences; subsidence pick is
deterministic and in-range.

## Deferred (documented)

Per-disaster moving-vehicle FSMs (zeppelin/UFO/planes/subs — targeting + collisions), the
terrain-clear crater application, live wiring behind the `disasters` setting with a
dedicated RNG stream + save state, news messages.
