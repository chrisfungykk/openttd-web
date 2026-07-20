# Technical specification

## Layers

```
src/sim/     headless deterministic core   ← no DOM, no three.js (lint-enforced)
src/render/  Three.js presentation          ← reads sim state, never mutates
src/ui/      HTML/CSS overlay windows       ← reads state, submits commands
src/app/     Vite shell, loop, input        ← glue: viewport ↔ sim
src/net/     (P16) lockstep client
server/      (P16) Node dedicated server reusing src/sim
```

## Simulation core (`src/sim`)

- **Deterministic, integer-only.** Same seed + same command log ⇒ byte-identical state on every machine. This is the invariant everything else hangs off: replay, saves, multiplayer lockstep, and CI determinism checks.
- **RNG**: exact port of upstream `Randomizer` (`src/core/random_func.cpp`) — two 32-bit words, identical sequences per seed. Two streams: `random` (game state) and `interactiveRandom` (UI-only), mirroring upstream `_random`/`_interactive_random`. Aspirational fidelity test: same seed ⇒ same generated map as native OpenTTD.
- **Commands**: all state mutation flows through the command queue (mirrors upstream `DoCommand`). Commands are integer-payload, serializable, executed in deterministic order at their scheduled tick, appended to the replay log.
- **Tick model**: fixed timestep, upstream constants — `DAY_TICKS = 74` (`timer_game_tick.h:75`), `MILLISECONDS_PER_TICK = 27` (`gfx_type.h:370`). Subsystem tick handlers run in a fixed registration order mirroring upstream `GameLoop`.
- **Tile array** (P1): identical encoding to upstream (`docs/landscape_grid.html`) — parallel typed arrays `type`, `height`, `m1`, `m2`(u16), `m3`, `m4`, `m5`, `m6`, `m7`, `m8`(u16). Exact fidelity, compact memory, makes the `.sav` importer feasible.
- **State hash**: FNV-1a 32-bit over all deterministic state; used by determinism tests and (P16) desync detection.

## Number discipline (ADR-0003)

- JS `number` (f64) holds exact integers ≤ 2^53.
- uint32 wraparound emulated with `>>> 0` and `Math.imul` where upstream wraps at 32 bits.
- 64-bit upstream math (e.g. `ScaleToLimit`'s u64 multiply) via 16-bit limb splitting or BigInt at porting seams — production hot paths stay BigInt-free.
- Money: plain number, clamped 2^53-safe (deviation from upstream int64 — documented in ADR-0003).
- Bans in `src/sim` (lint-enforced): `Math.random`, `Date.now`, `performance.now`, `new Date`, DOM globals, three.js imports.

## Renderer (`src/render`)

- Three.js; WebGPURenderer when available, WebGL2 fallback maintained throughout.
- Chunked terrain mesh built from tile-corner heights; chunk rebuild on terraform.
- `InstancedMesh` for vehicles/trees/houses; generated geometry for track/road pieces.
- PBR (`MeshStandardMaterial`) from day one; progressive asset fidelity G0→G3.
- Camera: orbitable perspective with isometric-style lock preset.

## Threading

- Pathfinder (YAPF port) synchronous in-tick, like upstream.
- Cargodist link-graph solver async with deterministic join (mirrors upstream thread design).
- Workers optional later; determinism-safe only.

## Dependencies (minimal by policy)

`three`, `vite`, `typescript` (strict), `vitest`, `eslint` (+boundary rules). Later: `fflate` (P13 save compression), `quickjs-emscripten` (P15 script sandbox), `spessasynth_lib` (P17 MIDI).

## Testing

- **Determinism suite** (`test/determinism/`): run sim N ticks twice from same seed+command log → identical hash at checkpoints; pinned snapshot catches cross-machine drift. CI job on every push.
- **Oracle fixtures**: expected values with upstream `file:line` citations (RNG sequences now; payment, terraform costs, accel curves, growth rates as they land).
- **Replay corpus** grows each phase; hard-fail on mismatch.
- Browser QA at phase gates; perf budgets asserted from P1 (frame time, gen time).
