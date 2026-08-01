# 64 — Built-in tutorial (P4)

Upstream pin: OpenTTD 15.3 (`14ec60f2`). Sources:
`src/goal.cpp:60-320` and `src/story.cpp:200-460` (the host commands the
tutorial drives — ported in P3, spec 63),
`src/script/api/script_goal.hpp`, `script_story_page.hpp` (the API shape a
script sees), `bin/ai/`+`bin/game/` (upstream ships its tutorial as a *game
script*, not as engine code).

P4, the last roadmap phase. U7 gave us contextual onboarding hints — a priority
ladder of six rules, the first matching one shown. That closes the "what do I do
now?" gap but not the "walk me through it" one: a hint has no memory, no order
and no notion of having been *completed*.

P3 built the game-script host. The tutorial is the first thing to use it: a
built-in script that posts goals and a story page, watches the world, and
advances as the player does each step. Written in TypeScript against the host
API rather than in a scripting language — upstream ships its tutorial as a game
script precisely because the host API is enough, and the same holds here.

---

## 1. Why a script and not more hints

The U7 hint ladder is stateless by design: it reads a snapshot and picks a rule.
That is right for "you have no depots" but wrong for a tutorial, which needs:

- **order** — step 3 follows step 2 even if the player accidentally satisfies
  step 4 first;
- **memory** — a completed step stays completed when the player demolishes what
  they built;
- **a record** — the goals list and story book *are* the tutorial's UI, so it
  needs no window of its own.

So the tutorial is a state machine over the P3 host, and the hint ladder stays
exactly as it was for the free-play case.

## 2. The steps

Each step is `{ id, title, body, done(world) }`. The world snapshot extends
U7's:

```
railTiles, stations, depots, vehicles, vehiclesWithOrders, lastQuarterIncome
```

with what the later steps need (`trainsMoving`, `cargoDelivered`). The steps:

| # | id | goal text | complete when |
|---|---|---|---|
| 1 | `lay-track` | Lay at least 8 tiles of track | `railTiles >= 8` |
| 2 | `two-stations` | Build a station at each end | `stations >= 2` |
| 3 | `build-depot` | Add a depot beside the line | `depots >= 1` |
| 4 | `buy-train` | Buy a train in the depot | `vehicles >= 1` |
| 5 | `give-orders` | Order it to visit both stations | `vehiclesWithOrders >= 1` |
| 6 | `earn` | Deliver cargo and turn a profit | `lastQuarterIncome > 0` |

Thresholds are deliberately low: the tutorial teaches the *sequence*, and a
player who builds a sprawling network still finishes step 1.

## 3. Advancing

The tutorial ticks on the same monthly boundary the rest of the sim uses, and
each tick:

```
if the current step's done(world):
    mark its goal completed
    post the next step's goal
    append a story-page element recording what was achieved
```

A step is **latching**: once completed it stays completed, because the goal
carries the state, not the predicate. That is what makes demolishing the track
after step 1 harmless.

Progress text on the active goal is the step's own — "3 / 8 tiles" — recomputed
each tick, which is exactly the pattern `CmdSetGoalProgress` exists for.

## 4. The story page

One page, `Getting Started`, created with the tutorial. Each completed step
appends a `SPET_TEXT` element, so the page becomes a record of what the player
did. The active step is also a `SPET_GOAL` element, which (spec 63 §3) renders
the goal's *live* text — so the page updates itself as the goal's progress
changes without the tutorial touching it.

## 5. Highlights

`ui/onboarding.ts` gains an optional `highlight` on a hint: a command id whose
toolbar button the overlay outlines. The tutorial supplies one per step
(`build.rail`, `win.buildvehicle`, …), so "open the rail toolbar" points at the
actual control rather than describing it.

The highlight is presentation-only — a css class on a resolved element — so a
missing target degrades to the hint text alone.

## 6. Starting and stopping

The tutorial is **opt-in**: `state.tutorialEnabled`, off by default, so the
determinism corpus and every existing save are untouched. Starting it posts step
1's goal and the story page; stopping it removes both, leaving no residue.

## 7. Deferred, documented

- **A real script sandbox.** The tutorial is TypeScript calling the host API
  directly. Running *user* scripts needs isolation (a worker with a message
  API), which is a phase of its own.
- **Upstream's tutorial content.** OpenTTD's shipped tutorial script has its own
  wording and step list; ours teaches the same sequence but is written for this
  build's controls.
- **Branching.** Steps are linear. A tutorial that adapts to what the player
  already knows needs a graph, and the goal list would have to show only the
  reachable branch.
- **Voice/animation.** Upstream has neither; noted only because "tutorial"
  invites the question.
