# Spec 18 — AI / GameScript framework

Concept per upstream OpenTTD AI (`src/ai/`, `src/script/`): companies can be driven by
scripts that observe the game and issue the same `DoCommand`s a human would. Upstream uses
Squirrel; this port uses a deterministic TypeScript API surface (P15a) with a quickjs-wasm
script sandbox as an execution backend (P15b).

**Determinism (project rule 3).** The AI layer lives in `src/ai` (not `src/sim`) so it may
use richer JS, but it must only mutate game state **through commands**, and every decision
must be a pure function of the (deterministic) game state + tick. Given that, replay and
multiplayer lockstep hold: re-running an AI over the same state yields the same commands.
No `Math.random`/`Date`/wall-clock in AI code.

## API surface (`src/ai/api.ts`)

`ScriptApi` exposes read-only deterministic queries + a command emitter:
- `tick`, `companyId`, `money`
- `tileXY(x, y)` — tile index
- `stationIds()`, `roadVehicleIds()` — sorted (deterministic) id lists
- `roadVehicleHasStops(id)` — routing check
- `doCommand(type, payload)` — enqueue a command (executed this tick)

`GameScriptApi` implements it over `GameState` + `CommandQueue`. `doCommand` submits with
`tick = current tick`; the AI runs **before** `CommandQueue.runTick` in the game loop, so
commands land the same tick, in AI order.

## Scheduler (`src/ai/manager.ts`)

`AiController { tick(api) }`. `AiManager` holds `(companyId, controller)` pairs and runs
them in **insertion order** each game tick (`Simulation.ai`, opt-in; null by default so
existing sims are unaffected). Controllers should self-throttle (e.g. act once per game
day) so their commands from the previous action have executed before they observe again.

## Reference AI (`src/ai/bus_ai.ts`)

`BusRouteAi` — a stateless, observation-driven controller that builds a profitable bus
route (the P7-proven geometry) entirely via commands:
1. no stations yet → build the road line + depot + two bay stops;
2. stations exist, no vehicle → `buy_rv` at the depot;
3. vehicle exists, unrouted → `set_rv_stops` between the two stops.
Stateless-by-observation means no AI state needs saving; re-derivation from world state is
inherently replay-safe.

## Gate

Framework: a command issued via `doCommand` reaches the queue and executes. Reference AI:
after running, two stations + one routed vehicle exist; with a passenger source it earns a
profit. Determinism: two AI-driven runs from the same seed hash-identical.

## Deferred (documented — P15b+)

quickjs-wasm sandbox (run a JS AI script string against `ScriptApi`), the full GameScript
(GS) API (goals, story, league), opcode-budget suspend/resume, per-company money/command
authorisation, town/industry-aware route finding, save/load of stateful AIs.
