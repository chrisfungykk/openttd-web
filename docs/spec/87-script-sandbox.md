# 86 — Untrusted-script sandbox (K8)

Upstream: `ref/openttd` @ 15.3, commit `14ec60f2`. Unlike most specs in this
series, K8 is not a port of upstream C++ logic — upstream embeds a
third-party Squirrel VM (`src/3rdparty/squirrel`) and this sim embeds
QuickJS (`quickjs-emscripten`) instead, so there is no line-for-line
translation to do. What *is* taken from upstream is the shape of the budget
model and the "a misbehaving script is killed, never silently resumed"
contract, cited below.

- `src/table/settings/script_settings.ini:45-57` — `script_max_opcode_till_suspend`,
  default 10000, min 500, max 250000 (Squirrel opcodes per resume).
- `src/table/settings/script_settings.ini:59-71` — `script_max_memory_megabytes`,
  default 1024, min 8, max 8192.
- `src/script/script_instance.cpp:581-588` — `Pause()` calls
  `Squirrel::DecreaseOps` to charge the current opcode budget.
- `src/script/script_instance.cpp:808-810` — `GetOpsTillSuspend()`.
- `src/script/script_instance.cpp:93,175,247,268,547` — `is_dead = true` set
  on every crash/overrun path; a dead script is never resumed, only replaced.
- `src/script/squirrel.cpp:358,696-708,797` — `overdrawn_ops`,
  `_ops_till_suspend`: the interpreter counts opcodes, not wall-clock time.
- `src/sim/gs_host.ts:161-163` — P3's own note that the goal/story/league
  host API was built "with no script language yet"; K8 is the script
  language.

Implementation: `src/sim/script_sandbox.ts`. Tests:
`test/sim/script_sandbox_k8.test.ts`. Precedent this mirrors in shape (not
API): `src/ai/sandbox.ts` (P15b's AI-script QuickJS sandbox) and the opt-in
pattern of `IndustryManager.enableDynamicOpen` (`src/sim/industry.ts:176`).

## 0. Why this is security-relevant, not just a feature

A game script is untrusted input by construction: it ships with a save file,
a scenario, or a multiplayer server a client doesn't control, and it runs on
every machine replaying the game. Three distinct failure modes matter, and
they're independent of each other:

1. **Breakout** — the script reads or writes something outside the P3 host
   surface (host process internals, the DOM in a browser tab, another
   player's data, the filesystem on a Node server).
2. **Hang** — the script runs forever (or long enough to matter) and the
   game/tab/server stops responding.
3. **Desync** — the script observes something that differs between two
   otherwise-identical runs (wall-clock time, `Math.random`, iteration order
   of a JS engine's own internals) and two players/replays diverge even
   though the save and the script bytes are byte-identical.

`ScriptSandbox` exists to make all three structurally hard, not just
policy-discouraged. The sections below say precisely what is and isn't
covered.

## 1. What the guest gets: the whole host surface, and nothing else

The guest's *only* capability is a `gs` object built by `buildBootstrap()`
in `script_sandbox.ts`, generated programmatically from `Object.keys(GS_METHODS)`
— a `Readonly<Record<string, HostCall>>` dispatch table that is, line for
line, the public surface of `GameScriptHost` (`gs_host.ts`): the goal API
(`createGoal`/`removeGoal`/`setGoalDestination`/`setGoalText`/
`setGoalProgress`/`setGoalCompleted`/`goalsFor`/`allGoals`), the question API
(`askQuestion`/`answerQuestion`), the story-page API (`createPage`/
`removePage`/`setPageTitle`/`setPageDate`/`addElement`/`updateElement`/
`removeElement`/`pagesFor`/`elementsOf`), the league-table API
(`createTable`/`addLeagueElement`/`updateLeagueElementData`/
`updateLeagueElementScore`/`removeLeagueElement`/`removeTable`/`leagueRows`/
`allTables`), plus `lastButtonPress` and the `GLOBAL_COMPANY`/`GoalType`/
`StoryElementType`/`GoalQuestionKind` constants as inert data.

This is a *whitelist*, enforced structurally rather than by convention:

- There is exactly one function bound into the guest's global scope,
  `__gs_call(name, jsonArgs)` (`bindHostFunction`). It looks `name` up in
  `GS_METHODS`; an unrecognized name throws instead of falling through to
  anything else. There is no second binding, no prototype-chain path, no
  reflection trick that reaches a `GameScriptHost` method (or any other host
  object) that isn't in the table — the table *is* the only bridge between
  the two worlds.
- Arguments and results cross the boundary as JSON strings
  (`JSON.stringify`/`JSON.parse` on both sides), not as live object handles.
  A script can't get a reference to a host object and call arbitrary methods
  on it through some property it wasn't given — it only ever gets back
  plain data.
- `ALLOWED_GS_METHODS` (the frozen `Object.keys(GS_METHODS)`) is exported
  specifically so a test (or a future audit) can assert the whitelist
  contains exactly what's expected and nothing more, without re-deriving it
  from the implementation by hand.
- Destination validation (`DestinationChecker`, e.g. "does this tile/company/
  industry exist") is still done host-side, by the same `GameScriptHost`
  methods the trusted tutorial scripts use (`scripts/tutorial.ts`) — the
  sandbox doesn't add or remove any host-side validation, it just adds a
  wall around the caller.

Everything else is denied by omission, not by a blocklist:

- **No host globals of any kind.** QuickJS's own default global object has
  no `process`, `require`, `fetch`, `WebAssembly`, `XMLHttpRequest`, DOM, or
  Node builtins to begin with — there is nothing to strip. `runtime.newContext()`
  creates a context with nothing but the ECMAScript intrinsics plus whatever
  this module explicitly adds (`gs`, `__gs_call`).
- **No imports.** No module loader is ever registered on the runtime, so
  `import`/`require` (static or dynamic) can never resolve a module — there
  is nothing for them to find, in this process or any other. (One sharp edge
  here is not cosmetic — see §5.)
- **No filesystem, no network.** Same reasoning: QuickJS ships none of that
  by default, and this module adds none of it back.
- **No timers.** `setTimeout`/`setInterval`/`queueMicrotask` are not QuickJS
  globals; nothing here adds them.

## 2. Denying the two intrinsics that *are* present by default

Plain ECMAScript intrinsics (`Object`, `Array`, `JSON`, `Math`, `Date`,
`Function`, …) come with a fresh QuickJS context whether asked for or not,
because they're required for the language itself to run. Two of them are
sources of nondeterminism and get denied explicitly, by two different
mechanisms, for a documented reason:

- **`Date`** is removed at the engine level: `runtime.newContext({ intrinsics:
  { ...DefaultIntrinsics, Date: false } })`. `typeof Date === 'undefined'` in
  the guest; there's no object to delete-and-recreate, no prototype to walk
  back to it. This is the stronger of the two denials, used because the
  option to do it exists.
- **`Math.random`** has no such flag — `quickjs-emscripten`'s `Intrinsics`
  type doesn't let a caller carve one method out of `Math`. It's denied
  instead at the bootstrap-script level: `delete Math.random` runs before the
  guest's own code, every time (`buildBootstrap`). Calling it afterwards
  throws `TypeError: not a function`, same as calling any other deleted
  property. This is a JS-level denial, not an engine-level one — see §5 for
  why that distinction is called out rather than glossed over.

Both are proven in `test/sim/script_sandbox_k8.test.ts` ("has no Date, no
working Math.random, and no timers").

## 3. Budget model

Three independent caps, all set once at `ScriptSandbox.create()` and fixed
for the sandbox's whole lifetime (`ScriptBudget`, `DEFAULT_BUDGET`):

| field | meaning | default |
|---|---|---|
| `maxSteps` | QuickJS interrupt-handler invocations before the run is killed | 100,000 |
| `maxMemoryBytes` | total heap the QuickJS runtime may allocate, lifetime | 16 MiB |
| `maxStackBytes` | native call-stack budget for the runtime | 512 KiB |

Upstream's own numbers (`script_max_opcode_till_suspend` def=10000,
min=500, max=250000; `script_max_memory_megabytes` def=1024, min=8, max=8192,
both cited above) are the reason this sandbox has *a* budget of *this kind*
at all — a fixed, per-run instruction cap and a fixed memory cap, both
user/host-configurable, both ending execution rather than degrading it. The
concrete numbers are re-picked, not copied: upstream counts native Squirrel
opcodes in a standalone process with its own OS-level heap; this sandbox
counts QuickJS interrupt-handler calls (§4) for one script instance most
likely running inside a browser tab, a much smaller and shorter-lived unit of
work, so the defaults are sized for "one script tick inside one browser
frame budget," not for a whole game turn.

`maxSteps` is charged by `stepCount`, reset to 0 at the start of every
`evalOrThrow`/`runTick` call — so the budget is *per call* (per script load,
and per game tick), matching upstream's own "opcodes till suspend, then
resume for the next slice" framing, except this sandbox doesn't resume a
tick that ran over budget: it kills the whole sandbox (§3.1).

`maxMemoryBytes`/`maxStackBytes` are lifetime caps on the runtime, set once
at `newRuntime()` and never reset — QuickJS's heap does not shrink between
calls, so "did this script exhaust its memory budget" is only a meaningful
question against a running total, not a per-call delta.

### 3.1 Termination is a one-way latch

Any of the three caps firing — or an ordinary uncaught guest exception, or
the QuickJS-internal exception described in §5 — routes through the same
`terminate(reason, message)` call: it sets `this.dead = true` and throws a
`ScriptTerminatedError`. `runTick()` refuses to do anything (throws
immediately) once `isDead` is true, without touching the VM again. This
mirrors upstream's `is_dead` latch (`script_instance.cpp:93,175,247,268,547`):
a script that crashed or overran its budget is never quietly resumed on the
next tick, only ever replaced by constructing a fresh `ScriptSandbox`. A
caller (server, tests, future UI) that wants to "restart" a script after a
budget kill does so explicitly, by creating a new sandbox — never by
clearing the flag on the old one.

`ScriptTerminationReason` distinguishes `'budget'` (step cap),
`'memory'` (heap cap), `'stack'` (native stack cap), and `'error'` (anything
else — a thrown `Error`, a syntax error, an unknown `__gs_call` name, or the
QuickJS-internal exception of §5) so a caller can tell "this script is too
slow" apart from "this script is buggy" apart from "this script tried
something it wasn't allowed to."

## 4. The determinism argument

The hard requirement is: same save + same script ⇒ same result, on every
machine, every run, forever. Three separate things have to hold for that to
be true, and each is argued separately:

1. **The budget check itself must not be a source of divergence.**
   `interruptHandler` is invoked by QuickJS at a fixed point in its own
   bytecode dispatch loop — the same *code path* through the interpreter
   always produces the same *sequence* of interrupt-handler calls, because
   it's counting a property of the bytecode being executed (how many times
   dispatch passes through the check), not elapsed wall-clock time. Running
   the same script on a fast machine and a slow machine calls the handler
   the same number of times either way; only the wall-clock duration
   differs, and wall-clock duration is never observable to the guest (no
   `Date`, no timers — §1, §2) and never fed back into simulation state.
   Concretely: `stepCount` at the moment a script trips `maxSteps` is a
   function of the script's own control flow, not of machine speed.
2. **There is no ambient nondeterministic input inside the sandbox.** §1 and
   §2 enumerate every source upstream or a browser environment normally
   provides — wall clock, random numbers, timers, network/filesystem
   ordering, iteration over external mutable state — and each one is either
   absent by construction (QuickJS ships none of it) or actively denied
   (`Date`, `Math.random`). The only inputs a guest script can observe are:
   its own source text, the arguments `runTick(gameTick)` passes in (an
   explicit `number`, supplied by the caller — never read from a clock), and
   whatever `GS_METHODS` calls return, which is host state the caller
   controls and can replay identically.
3. **Host state changes are ordinary synchronous function calls.** Every
   `gs.*` call is a synchronous round-trip through `__gs_call` into a
   `GameScriptHost` method and back — there is no async scheduling, no
   microtask queue ordering, no promise resolution order for a determinism
   bug to hide in. `ScriptSandbox` exposes no `async` surface to the guest at
   all (only `ScriptSandbox.create` itself is `async`, and that's before any
   guest code runs).

`test/sim/script_sandbox_k8.test.ts`'s determinism test is the executable
form of this argument: the same script, run for the same 20 ticks against
two independently-constructed `GameScriptHost`s, produces byte-identical
`serialize()` output on both runs (`JSON.stringify(a) === JSON.stringify(b)`).

## 5. What this sandbox does NOT protect against (read this before trusting it)

Being honest about the edges matters more here than anywhere else in this
codebase. In no particular order:

1. **A dynamic `import()` call corrupts the QuickJS runtime's internal
   bookkeeping.** Calling `import('anything')` inside a guest script — even
   though no module loader is ever registered, so the import can never
   resolve to real code — leaves this build of `quickjs-emscripten` in a
   state where the *next* `evalCode`/`callFunction` call throws a raw
   `QuickJSUseAfterFree: Lifetime not alive` exception directly, bypassing
   the normal `{ error: handle }` result channel entirely. This is not a
   sandbox escape (nothing loads, no host code runs), but it is a way to
   crash the harness around the sandbox if that harness only checks
   `result.error` and doesn't wrap every VM call in a try/catch.
   `ScriptSandbox` is written defensively against this specific failure
   (`evalOrThrow` and `runTick` both wrap every VM call in `try`/`catch` and
   route anything caught, including this exception, through `terminate('error',
   ...)`) — but it means the `'error'` reason can legitimately mean "an
   internal QuickJS state exception," not only "the guest threw." A caller
   embedding QuickJS directly, without this wrapper, would not be protected.
2. **The `Eval` intrinsic cannot be disabled.** It was tested: setting
   `intrinsics: { Eval: false }` breaks `vm.evalCode()` itself in this build
   — even loading a script consisting of a single top-level function
   declaration fails with `TypeError: eval is not supported`, because this
   build's own global-scope evaluation path depends on the same intrinsic.
   Practically, this means the guest keeps normal access to `Function`,
   indirect `eval`, and the classic `(function(){}).constructor('return
   this')()` escape trick — all exercised in the test suite's "escape
   attempts" block. None of that is a *breakout*, because it only ever
   returns the guest's own (harmless, `Date`-less, `Math.random`-less,
   `gs`-having) global object — there is nothing dangerous to reach even with
   full `Function` access — but it is a capability that, in a different
   embedding, would matter, and it is not something this sandbox suppresses.
3. **CPU-time and heap-byte-count are the only resources budgeted.** A
   script that's within budget on every axis but simply expensive (e.g. many
   cheap `gs.*` calls spread across many ticks) is not capped in aggregate
   across a whole game session — each `runTick`/`evalOrThrow` call gets a
   fresh `maxSteps` allowance. A host embedding this sandbox in a
   multiplayer server still needs its own per-session or per-wall-clock-second
   ceiling if it wants to bound total CPU consumed by one script across a
   long game.
4. **Argument-shape validation is exactly upstream's, no more.** `GS_METHODS`
   coerces JSON-decoded arguments with small helpers (`num`/`str`/`bool`/
   `link`) but does not re-validate ranges, enum membership, or object shape
   beyond what `GameScriptHost`'s own methods already check. A script
   passing nonsense (e.g. an out-of-range enum number) gets whatever
   `GameScriptHost` does with nonsense today — this sandbox adds no extra
   input hardening on top of the host API's existing contract.
5. **This is a same-process, cooperative sandbox, not an OS-level one.**
   QuickJS's memory/stack/step limits bound *the guest's* resource use
   inside the VM; they do not protect against bugs in QuickJS itself, in
   `quickjs-emscripten`'s bindings, or in this module's own glue code. A
   security boundary against a hostile *engine* would need process isolation
   (a worker, a subprocess, a WASM sandbox with its own linear memory) —
   none of which this phase adds. The threat model here is "an untrusted
   *script*, running on a *trusted* engine," not "a hostile engine."
6. **Determinism is only argued for what's in this file's scope.** §4's
   argument covers the sandbox's own inputs and the budget mechanism. It
   does not, by itself, prove that `GameScriptHost` methods are themselves
   deterministic (that's P3's contract, unchanged and unaudited here) or
   that two different QuickJS builds/versions produce bit-identical
   interrupt-handler timing (both runs in the determinism test use the same
   pinned `quickjs-emscripten` dependency version — a save shared across
   mismatched engine versions is out of scope, same as every other
   determinism guarantee in this project being pinned to one build).

## 6. Guard, opt-in

Follows `IndustryManager.enableDynamicOpen` (`industry.ts:176`) in spirit,
adapted to this module having no manager singleton of its own: nothing in
`src/sim` constructs a `ScriptSandbox`. It is only ever created by an
explicit `await ScriptSandbox.create(host, source, options)` call from a
host (server code, tests, or a future UI action) that has already decided to
run a specific script against a specific `GameScriptHost`. A game with no
script attached never imports, never evaluates, and never pays any cost for
this module.
