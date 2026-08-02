/**
 * Untrusted game-script sandbox (K8, spec 87).
 *
 * P3 (`gs_host.ts`) built the *host* side of the goal/story-page/league-table
 * API — pure state, no script language attached to it yet (spec 63's own
 * words: "with no script language yet it is recorded so a host can read it",
 * `gs_host.ts:161-163`). This module is the missing piece: it runs a
 * user-supplied script — not a bundled reference script like
 * `scripts/tutorial.ts` — inside an isolated QuickJS runtime and lets it
 * drive that same host API, without being able to reach anything else.
 *
 * Threat model, budget numbers and the determinism argument are spelled out
 * in spec 87; this file is the mechanism. In one sentence: the guest gets
 * exactly the `GS_METHODS` whitelist below (JSON in, JSON out, dispatched
 * through a single bound function so there is one auditable choke point),
 * nothing ambient (no `Date`, no `Math.random`, no timers, no host globals,
 * no imports), and a fixed per-call instruction/memory/stack budget that ends
 * the script with a clear error instead of letting it run away.
 *
 * Mirrors the shape of `../ai/sandbox.ts` (P15b), which sandboxes an AI
 * controller the same way; this one binds a different, narrower API and adds
 * the budget enforcement that P3 explicitly deferred.
 *
 * Opt-in only, like `IndustryManager.enableDynamicOpen` (`industry.ts:176`):
 * nothing in `src/sim` constructs a `ScriptSandbox` on its own. A host
 * (server, tests, or a future UI action) must call `ScriptSandbox.create`
 * explicitly, and a game with no script never touches this module.
 */

import {
  getQuickJS, DefaultIntrinsics,
  type QuickJSContext, type QuickJSHandle, type QuickJSRuntime,
} from 'quickjs-emscripten';
import {
  GameScriptHost, GoalType, StoryElementType, GoalQuestionKind, GLOBAL_COMPANY,
  type DestinationChecker, type LeagueLink,
} from './gs_host';

/**
 * Per-sandbox resource caps (spec 87 §3).
 *
 * `maxSteps` counts QuickJS interrupt-handler invocations, not wall-clock
 * time — see spec 87 §4 for why that's the whole determinism argument.
 * `maxMemoryBytes` and `maxStackBytes` are lifetime caps on the runtime, not
 * per-call: QuickJS's heap doesn't shrink between calls, so budgeting a
 * *total* is the only sound reading of "exhaust memory".
 */
export interface ScriptBudget {
  maxSteps: number;
  maxMemoryBytes: number;
  maxStackBytes: number;
}

/**
 * Upstream's own script budget (`script_settings.ini:45-71`):
 * `script_max_opcode_till_suspend` defaults to 10000 Squirrel opcodes per
 * resume (min 500, max 250000), `script_max_memory_megabytes` defaults to
 * 1024 (min 8, max 8192). This sandbox counts QuickJS interrupt calls, not
 * Squirrel opcodes, and runs one script in a browser tab rather than a
 * native process with its own heap, so the numbers are re-picked for that
 * shape — not copied — while keeping the same *kind* of budget upstream
 * enforces (`script_instance.cpp:581-588,808-810`, `squirrel.cpp:358`).
 */
export const DEFAULT_BUDGET: ScriptBudget = {
  maxSteps: 100_000,
  maxMemoryBytes: 16 * 1024 * 1024,
  maxStackBytes: 512 * 1024,
};

/** Why a script's execution was cut off (spec 87 §5). */
export type ScriptTerminationReason = 'budget' | 'memory' | 'stack' | 'error';

/**
 * Thrown when a script is terminated, for any reason. Once thrown, the
 * sandbox that produced it is dead (`ScriptSandbox.isDead`) and refuses
 * further ticks — mirroring upstream's `is_dead` latch
 * (`script_instance.cpp:93,175,247,268,547`): a crashed script is never
 * resumed, only ever replaced.
 */
export class ScriptTerminatedError extends Error {
  constructor(readonly reason: ScriptTerminationReason, message: string) {
    super(message);
    this.name = 'ScriptTerminatedError';
  }
}

function num(v: unknown): number {
  return typeof v === 'number' ? v : Number(v);
}
function str(v: unknown): string {
  return typeof v === 'string' ? v : String(v ?? '');
}
function bool(v: unknown): boolean {
  return v === true;
}
function link(v: unknown): LeagueLink | null {
  if (!v || typeof v !== 'object') return null;
  const l = v as { type?: unknown; target?: unknown };
  return { type: num(l.type), target: num(l.target) };
}

type HostCall = (host: GameScriptHost, checker: DestinationChecker, args: unknown[]) => unknown;

/**
 * The *entire* P3 host surface reachable from a guest script — nothing else.
 * A single dispatch table is the one place that decides what a script can
 * call; the guest-side `gs.*` wrapper is generated from `Object.keys` of this
 * table (see `buildBootstrap` below), so the exposed surface can never drift
 * from this whitelist — there is no second path by which a guest could reach
 * a `GameScriptHost` method (or anything else host-side) that isn't listed
 * here.
 */
const GS_METHODS: Readonly<Record<string, HostCall>> = {
  createGoal: (h, chk, [company, type, dst, text]) =>
    h.createGoal(num(company), num(type) as GoalType, num(dst), str(text), chk),
  removeGoal: (h, _chk, [id]) => h.removeGoal(num(id)),
  setGoalDestination: (h, chk, [id, type, dst]) =>
    h.setGoalDestination(num(id), num(type) as GoalType, num(dst), chk),
  setGoalText: (h, _chk, [id, text]) => h.setGoalText(num(id), str(text)),
  setGoalProgress: (h, _chk, [id, text]) => h.setGoalProgress(num(id), str(text)),
  setGoalCompleted: (h, _chk, [id, completed]) => h.setGoalCompleted(num(id), bool(completed)),
  goalsFor: (h, _chk, [company]) => h.goalsFor(num(company)),
  allGoals: (h) => h.allGoals(),
  askQuestion: (h, _chk, [uniqueId, company, kind, buttonMask, text]) =>
    h.askQuestion(num(uniqueId), num(company), num(kind) as GoalQuestionKind, num(buttonMask), str(text)),
  answerQuestion: (h, _chk, [uniqueId, button]) => h.answerQuestion(num(uniqueId), num(button)),
  createPage: (h, _chk, [company, date, title]) => h.createPage(num(company), num(date), str(title)),
  removePage: (h, _chk, [id]) => h.removePage(num(id)),
  setPageTitle: (h, _chk, [id, title]) => h.setPageTitle(num(id), str(title)),
  setPageDate: (h, _chk, [id, date]) => h.setPageDate(num(id), num(date)),
  addElement: (h, _chk, [page, type, reference, text]) =>
    h.addElement(num(page), num(type) as StoryElementType, num(reference), str(text)),
  updateElement: (h, _chk, [id, reference, text]) => h.updateElement(num(id), num(reference), str(text)),
  removeElement: (h, _chk, [id]) => h.removeElement(num(id)),
  pagesFor: (h, _chk, [company]) => h.pagesFor(num(company)),
  elementsOf: (h, _chk, [page]) => h.elementsOf(num(page)),
  createTable: (h, _chk, [title, header, footer]) => h.createTable(str(title), str(header), str(footer)),
  addLeagueElement: (h, _chk, [table, rating, company, text, score, l]) =>
    h.addLeagueElement(num(table), num(rating), num(company), str(text), str(score), link(l)),
  updateLeagueElementData: (h, _chk, [id, company, text, l]) =>
    h.updateLeagueElementData(num(id), num(company), str(text), link(l)),
  updateLeagueElementScore: (h, _chk, [id, rating, score]) =>
    h.updateLeagueElementScore(num(id), num(rating), str(score)),
  removeLeagueElement: (h, _chk, [id]) => h.removeLeagueElement(num(id)),
  removeTable: (h, _chk, [id]) => h.removeTable(num(id)),
  leagueRows: (h, _chk, [table]) => h.leagueRows(num(table)),
  allTables: (h) => h.allTables(),
  lastButtonPress: (h) => h.lastButtonPress,
};

/** Every method name a guest script may ever invoke — exported for tests/audit. */
export const ALLOWED_GS_METHODS: readonly string[] = Object.freeze(Object.keys(GS_METHODS));

/**
 * The guest-side `gs.*` object: one thin wrapper per whitelisted method (JSON
 * args out, JSON result in, through the single bound `__gs_call`), plus the
 * host's own enums as plain data so a script can write `gs.GoalType.Company`
 * instead of a magic number. `delete Math.random` denies the one intrinsic
 * QuickJS has no flag to omit; `Date` is dropped at the engine level instead
 * (see `create` below) precisely because a flag *does* exist for that one.
 */
function buildBootstrap(): string {
  const wrappers = Object.keys(GS_METHODS).map((name) => `  ${JSON.stringify(name)}: function () {
    return JSON.parse(__gs_call(${JSON.stringify(name)}, JSON.stringify(Array.prototype.slice.call(arguments))));
  },`).join('\n');
  return `
'use strict';
delete Math.random;
globalThis.gs = {
${wrappers}
  GLOBAL_COMPANY: ${GLOBAL_COMPANY},
  GoalType: ${JSON.stringify(GoalType)},
  StoryElementType: ${JSON.stringify(StoryElementType)},
  GoalQuestionKind: ${JSON.stringify(GoalQuestionKind)},
};
Object.freeze(gs.GoalType);
Object.freeze(gs.StoryElementType);
Object.freeze(gs.GoalQuestionKind);
Object.freeze(gs);
`;
}
const BOOTSTRAP = buildBootstrap();

function describeThrown(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/**
 * Runs one untrusted script against one `GameScriptHost`. Construct with
 * `ScriptSandbox.create`, call `runTick` once per game tick, `dispose` when
 * done. A script that misbehaves — budget, memory, stack, or an ordinary
 * uncaught exception — kills the sandbox permanently (`isDead`); the caller
 * must build a new one to try again, it is never silently resumed.
 */
export class ScriptSandbox {
  private dead = false;
  private stepCount = 0;
  private tickFn: QuickJSHandle | null = null;
  private readonly disposables: QuickJSHandle[] = [];

  private constructor(
    private readonly runtime: QuickJSRuntime,
    private readonly vm: QuickJSContext,
    private readonly host: GameScriptHost,
    private readonly checker: DestinationChecker,
    private readonly budget: ScriptBudget,
  ) {}

  get isDead(): boolean {
    return this.dead;
  }

  /**
   * Load `scriptSource` (must define a global `function tick(gameTick) {}`)
   * against `host`, isolated in a fresh QuickJS runtime with `budget` applied
   * from the first line it runs.
   */
  static async create(
    host: GameScriptHost,
    scriptSource: string,
    options: { checker?: DestinationChecker; budget?: ScriptBudget } = {},
  ): Promise<ScriptSandbox> {
    const budget = options.budget ?? DEFAULT_BUDGET;
    const checker = options.checker ?? {};
    const QuickJS = await getQuickJS();

    // `holder.sandbox` is assigned once, below, before the handler is ever
    // *called* — QuickJS only invokes it during evalCode/callFunction, both
    // of which happen after `create` returns this closure's stack frame. A
    // holder object (rather than a reassigned `let`) sidesteps the fact that
    // the instance must exist before its own runtime does.
    const holder: { sandbox?: ScriptSandbox } = {};
    const runtime = QuickJS.newRuntime({
      interruptHandler: () => {
        const sandbox = holder.sandbox!;
        sandbox.stepCount++;
        return sandbox.stepCount > sandbox.budget.maxSteps;
      },
      memoryLimitBytes: budget.maxMemoryBytes,
      maxStackSizeBytes: budget.maxStackBytes,
    });
    // No `Date` at all (not just deleted — the intrinsic itself is omitted),
    // no module loader (registered nowhere, so `import` can never resolve
    // anything), and no other context sees this runtime.
    const vm = runtime.newContext({ intrinsics: { ...DefaultIntrinsics, Date: false } });

    const sandbox = new ScriptSandbox(runtime, vm, host, checker, budget);
    holder.sandbox = sandbox;
    sandbox.bindHostFunction();
    try {
      sandbox.evalOrThrow(BOOTSTRAP, '<bootstrap>');
      sandbox.evalOrThrow(scriptSource, '<script>');
      const tickFn = vm.getProp(vm.global, 'tick');
      if (vm.typeof(tickFn) !== 'function') {
        tickFn.dispose();
        throw new Error('script must define a global function tick(gameTick)');
      }
      sandbox.tickFn = tickFn;
      return sandbox;
    } catch (e) {
      sandbox.dispose();
      throw e;
    }
  }

  /**
   * Run one game tick: calls the guest's `tick(gameTick)` synchronously.
   * `gameTick` is passed as a plain argument — never read from any clock —
   * so the same call with the same host state always does the same thing.
   */
  runTick(gameTick: number): void {
    if (this.dead) this.terminate('error', 'script already terminated; construct a new sandbox to run it again');
    this.stepCount = 0;
    try {
      const arg = this.vm.newNumber(gameTick);
      const r = this.vm.callFunction(this.tickFn!, this.vm.undefined, arg);
      arg.dispose();
      if (r.error) {
        const info = this.classify(r.error);
        r.error.dispose();
        this.terminate(info.reason, info.message);
      }
      r.value.dispose();
    } catch (e) {
      if (e instanceof ScriptTerminatedError) throw e;
      this.terminate('error', `tick(${gameTick}) threw unexpectedly: ${describeThrown(e)}`);
    }
  }

  dispose(): void {
    this.tickFn?.dispose();
    for (const d of this.disposables) d.dispose();
    this.vm.dispose();
    this.runtime.dispose();
  }

  // --- internals ---------------------------------------------------------

  private evalOrThrow(code: string, name: string): void {
    this.stepCount = 0;
    try {
      const r = this.vm.evalCode(code, name, { type: 'global' });
      if (r.error) {
        const info = this.classify(r.error);
        r.error.dispose();
        this.terminate(info.reason, info.message);
      }
      r.value.dispose();
    } catch (e) {
      if (e instanceof ScriptTerminatedError) throw e;
      this.terminate('error', `${name} threw unexpectedly: ${describeThrown(e)}`);
    }
  }

  /** Marks the sandbox dead and throws — the one place execution ever stops. */
  private terminate(reason: ScriptTerminationReason, message: string): never {
    this.dead = true;
    throw new ScriptTerminatedError(reason, message);
  }

  /** Turn a QuickJS exception handle into a `(reason, message)` pair. */
  private classify(handle: QuickJSHandle): { reason: ScriptTerminationReason; message: string } {
    const dumped: unknown = this.vm.dump(handle);
    const rec = (dumped && typeof dumped === 'object') ? dumped as { name?: unknown; message?: unknown } : {};
    const name = typeof rec.name === 'string' ? rec.name : undefined;
    const message = typeof rec.message === 'string' ? rec.message : String(dumped);
    if (name === 'InternalError' && message === 'interrupted') {
      return { reason: 'budget', message: `script exceeded its ${this.budget.maxSteps}-step budget` };
    }
    if (name === 'InternalError' && message === 'out of memory') {
      return { reason: 'memory', message: `script exceeded its ${this.budget.maxMemoryBytes}-byte memory budget` };
    }
    if (name === 'InternalError' && message === 'stack overflow') {
      return { reason: 'stack', message: 'script exceeded its call-stack budget' };
    }
    return { reason: 'error', message: `${name ?? 'Error'}: ${message}` };
  }

  /**
   * The *only* host function bound into the guest global scope. It dispatches
   * strictly through `GS_METHODS` — an unknown name throws instead of doing
   * anything, so there is no way to widen the surface from inside the guest.
   */
  private bindHostFunction(): void {
    const vm = this.vm;
    const fn = vm.newFunction('__gs_call', (nameHandle, argsHandle) => {
      const name = vm.getString(nameHandle);
      const method = GS_METHODS[name];
      if (!method) throw new Error(`unknown host method: ${name}`);
      const args = JSON.parse(vm.getString(argsHandle)) as unknown[];
      const result = method(this.host, this.checker, args);
      return vm.newString(JSON.stringify(result === undefined ? null : result));
    });
    vm.setProp(vm.global, '__gs_call', fn);
    this.disposables.push(fn);
  }
}
