# Provenance

This project is a derivative work of OpenTTD, licensed **GPL-2.0-only** (see LICENSE).
Every ported subsystem is logged here with its upstream source files and the pinned commit.

## Upstream pins

| Repo | Tag | Commit | Cloned |
|---|---|---|---|
| [OpenTTD/OpenTTD](https://github.com/OpenTTD/OpenTTD) | `15.3` | `14ec60f248547d4d062a1160f0fc26d742319888` | 2026-07-20 |
| [OpenLoco/OpenLoco](https://github.com/OpenLoco/OpenLoco) (reference only) | `v26.05` | `e0bbbb3eca50487706ac49d0be83fdb0b8741a05` | 2026-07-20 |

Clones live in `ref/` (gitignored). All `file:line` citations in this repo refer to these pins.

## Ported subsystems

| Date | Subsystem | Our files | Upstream files | Notes |
|---|---|---|---|---|
| 2026-07-20 | Randomizer (PRNG) | `src/sim/random.ts` | `src/core/random_func.cpp:42-68`, `src/core/random_func.hpp:19-22,118-122` | Exact port; oracle fixtures in `test/sim/random.test.ts` |
| 2026-07-20 | Tick constants | `src/sim/tick.ts` | `src/timer/timer_game_tick.h:75`, `src/gfx_type.h:370` | DAY_TICKS=74, MILLISECONDS_PER_TICK=27 |
