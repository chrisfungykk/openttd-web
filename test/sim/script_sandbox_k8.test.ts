/**
 * K8 — untrusted-script sandbox. Spec: docs/spec/87-script-sandbox.md.
 *
 * Exercised the way an attacker (or just a buggy script) would: reaching for
 * host/Node globals, an infinite loop against the step budget, unbounded
 * allocation against the memory budget, unbounded recursion against the
 * stack budget, the denied nondeterministic surface (Date/Math.random/
 * timers), and a determinism check proving two independent runs of the same
 * script against the same starting host state land on byte-identical state.
 */

import { describe, expect, it } from 'vitest';
import {
  ScriptSandbox, ScriptTerminatedError, ALLOWED_GS_METHODS, type ScriptBudget,
} from '../../src/sim/script_sandbox';
import { GameScriptHost, type GsHostState } from '../../src/sim/gs_host';

/** Small enough that a runaway script is cut off in well under a second. */
const FAST_BUDGET: ScriptBudget = {
  maxSteps: 3000, maxMemoryBytes: 2 * 1024 * 1024, maxStackBytes: 64 * 1024,
};

describe('script sandbox (K8)', () => {
  it('rejects a script without a tick() function', async () => {
    const host = new GameScriptHost();
    await expect(ScriptSandbox.create(host, 'var x = 1;')).rejects.toThrow(/tick/);
  });

  it('runs a script that drives the P3 goal/story/league API', async () => {
    const host = new GameScriptHost();
    const sandbox = await ScriptSandbox.create(host, `
      function tick(t) {
        if (t === 1) {
          var g = gs.createGoal(gs.GLOBAL_COMPANY, gs.GoalType.None, 0, 'hello');
          gs.setGoalProgress(g.id, '1/2');
        }
      }
    `);
    sandbox.runTick(1);
    expect(host.allGoals()).toHaveLength(1);
    expect(host.allGoals()[0]!.progress).toBe('1/2');
    sandbox.dispose();
  });

  it('validates goal destinations through the caller-supplied checker, not a bypass', async () => {
    const host = new GameScriptHost();
    let tileOk = false;
    const sandbox = await ScriptSandbox.create(
      host,
      `function tick() { gs.createGoal(gs.GLOBAL_COMPANY, gs.GoalType.Tile, 42, 'x'); }`,
      { checker: { tileExists: () => tileOk } },
    );
    sandbox.runTick(1);
    expect(host.allGoals()).toHaveLength(0); // checker said no destination -> refused
    tileOk = true;
    sandbox.runTick(2);
    expect(host.allGoals()).toHaveLength(1); // checker now says yes
    sandbox.dispose();
  });

  describe('escape attempts', () => {
    it('cannot reach any host/Node global', async () => {
      const host = new GameScriptHost();
      const sandbox = await ScriptSandbox.create(host, `
        function tick() {
          var seen = {
            process: typeof process, require: typeof require,
            fetch: typeof fetch, WebAssembly: typeof WebAssembly,
            global: typeof global, module: typeof module, XMLHttpRequest: typeof XMLHttpRequest,
          };
          gs.createGoal(gs.GLOBAL_COMPANY, gs.GoalType.None, 0, JSON.stringify(seen));
        }
      `);
      sandbox.runTick(1);
      const seen = JSON.parse(host.allGoals()[0]!.text) as Record<string, string>;
      expect(seen).toEqual({
        process: 'undefined', require: 'undefined', fetch: 'undefined', WebAssembly: 'undefined',
        global: 'undefined', module: 'undefined', XMLHttpRequest: 'undefined',
      });
      sandbox.dispose();
    });

    it('a classic constructor-chain escape lands back in the same empty sandbox, not the host', async () => {
      const host = new GameScriptHost();
      const sandbox = await ScriptSandbox.create(host, `
        function tick() {
          var leaked = (function () {}).constructor('return this')();
          gs.createGoal(gs.GLOBAL_COMPANY, gs.GoalType.None, 0,
            JSON.stringify({ process: typeof leaked.process, gs: typeof leaked.gs }));
        }
      `);
      sandbox.runTick(1);
      const seen = JSON.parse(host.allGoals()[0]!.text) as Record<string, string>;
      // `leaked` is *some* global object (the guest's own), and it still sees
      // `gs` because that's the same global scope — but nothing host-side.
      expect(seen.process).toBe('undefined');
      expect(seen.gs).toBe('object');
      sandbox.dispose();
    });

    it('cannot invoke any host method outside the P3 whitelist', async () => {
      expect(ALLOWED_GS_METHODS).toContain('createGoal');
      expect(ALLOWED_GS_METHODS).not.toContain('eval');
      expect(ALLOWED_GS_METHODS).not.toContain('readFileSync');
      const host = new GameScriptHost();
      const sandbox = await ScriptSandbox.create(
        host,
        `function tick() { __gs_call('readFileSync', '["/etc/passwd"]'); }`,
      );
      expect(() => sandbox.runTick(1)).toThrow(ScriptTerminatedError);
      expect(sandbox.isDead).toBe(true);
      sandbox.dispose();
    });
  });

  describe('budgets', () => {
    it('terminates an infinite loop instead of hanging the game', async () => {
      const host = new GameScriptHost();
      const sandbox = await ScriptSandbox.create(
        host, 'function tick() { while (true) {} }', { budget: FAST_BUDGET },
      );
      let caught: unknown;
      try {
        sandbox.runTick(1);
      } catch (e) {
        caught = e;
      }
      expect(caught).toBeInstanceOf(ScriptTerminatedError);
      expect((caught as ScriptTerminatedError).reason).toBe('budget');
      expect(sandbox.isDead).toBe(true);
      // A dead sandbox refuses to run again without re-entering the VM.
      expect(() => sandbox.runTick(2)).toThrow(ScriptTerminatedError);
      sandbox.dispose();
    });

    it('terminates unbounded allocation instead of exhausting memory', async () => {
      const host = new GameScriptHost();
      const sandbox = await ScriptSandbox.create(host, `
        function tick() {
          var kept = [];
          while (true) { kept.push(new Array(10000).fill(0)); }
        }
      `, { budget: FAST_BUDGET });
      let caught: unknown;
      try {
        sandbox.runTick(1);
      } catch (e) {
        caught = e;
      }
      expect(caught).toBeInstanceOf(ScriptTerminatedError);
      expect((caught as ScriptTerminatedError).reason).toBe('memory');
      expect(sandbox.isDead).toBe(true);
      sandbox.dispose();
      // Filling the heap to its limit costs seconds, not milliseconds: QuickJS
      // runs a full GC each time an allocation would cross the cap, and only
      // reports `out of memory` once collection fails to free anything. The
      // wall time scales with the host machine, so this needs a budget well
      // above vitest's 5s default — the other budget tests trip an interrupt
      // counter instead and finish in under a second.
    }, 30_000);

    it('terminates unbounded recursion instead of a native stack overflow', async () => {
      const host = new GameScriptHost();
      // A large step budget and a small stack budget, so this reliably hits
      // the stack limit rather than racing the step-interrupt counter.
      const budget: ScriptBudget = { maxSteps: 1_000_000, maxMemoryBytes: 8 * 1024 * 1024, maxStackBytes: 32 * 1024 };
      const sandbox = await ScriptSandbox.create(host, `
        function f(n) { return f(n + 1); }
        function tick() { f(0); }
      `, { budget });
      let caught: unknown;
      try {
        sandbox.runTick(1);
      } catch (e) {
        caught = e;
      }
      expect(caught).toBeInstanceOf(ScriptTerminatedError);
      expect((caught as ScriptTerminatedError).reason).toBe('stack');
      sandbox.dispose();
    });
  });

  describe('denied nondeterministic surface', () => {
    it('has no Date, no working Math.random, and no timers', async () => {
      const host = new GameScriptHost();
      const sandbox = await ScriptSandbox.create(host, `
        function tick() {
          var report = { hasDate: typeof Date !== 'undefined' };
          try { Math.random(); report.randomThrew = false; } catch (e) { report.randomThrew = true; }
          report.setTimeout = typeof setTimeout;
          report.setInterval = typeof setInterval;
          report.performance = typeof performance;
          gs.createGoal(gs.GLOBAL_COMPANY, gs.GoalType.None, 0, JSON.stringify(report));
        }
      `);
      sandbox.runTick(1);
      const report = JSON.parse(host.allGoals()[0]!.text) as Record<string, unknown>;
      expect(report).toEqual({
        hasDate: false, randomThrew: true, setTimeout: 'undefined', setInterval: 'undefined',
        performance: 'undefined',
      });
      sandbox.dispose();
    });
  });

  describe('determinism', () => {
    async function run(): Promise<GsHostState> {
      const host = new GameScriptHost();
      const sandbox = await ScriptSandbox.create(host, `
        var n = 0;
        function tick(t) {
          n += t;
          var g = gs.createGoal(gs.GLOBAL_COMPANY, gs.GoalType.None, 0, 'goal ' + n);
          gs.setGoalProgress(g.id, String(n * 3));
          if (t % 3 === 0) gs.setGoalCompleted(g.id, true);
          if (t % 5 === 0) {
            var p = gs.createPage(gs.GLOBAL_COMPANY, t, 'page ' + t);
            gs.addElement(p.id, gs.StoryElementType.Goal, g.id, '');
          }
        }
      `);
      for (let t = 1; t <= 20; t++) sandbox.runTick(t);
      sandbox.dispose();
      return host.serialize();
    }

    it('the same script against the same starting state produces identical results on two independent runs', async () => {
      const a = await run();
      const b = await run();
      expect(JSON.stringify(a)).toBe(JSON.stringify(b));
      // Sanity: the script actually did something, so this isn't vacuously true.
      expect(a.goals.length).toBeGreaterThan(0);
      expect(a.pages.length).toBeGreaterThan(0);
    });
  });
});
