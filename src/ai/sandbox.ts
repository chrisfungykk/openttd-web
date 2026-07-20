/**
 * quickjs-wasm AI script sandbox — P15b. Runs an untrusted JS AI script in an
 * isolated QuickJS context, exposing the deterministic ScriptApi as host functions.
 * Spec: docs/spec/18-ai-scripting.md.
 *
 * The script defines a global `tick()` that drives the game via the `api` object.
 * Execution is synchronous and deterministic (no Date/Math.random exposed), so an
 * AI script is replay- and lockstep-safe just like a native controller.
 *
 * This module is intentionally NOT imported by the app entry graph — quickjs is
 * loaded on demand (tests / opt-in), so `vite build` stays free of the wasm asset.
 */

import { getQuickJS, type QuickJSContext, type QuickJSHandle } from 'quickjs-emscripten';
import type { ScriptApi } from './api';

/** JS glue evaluated once to build the `api` global from the host functions. */
const API_BOOTSTRAP = `
globalThis.api = {
  get tick() { return __tick(); },
  get money() { return __money(); },
  tileXY: function (x, y) { return __tileXY(x, y); },
  stationIds: function () { return JSON.parse(__stationIds()); },
  roadVehicleIds: function () { return JSON.parse(__roadVehicleIds()); },
  roadVehicleHasStops: function (id) { return __rvHasStops(id); },
  doCommand: function (type, payload) { __doCommand(type, JSON.stringify(payload || {})); },
};
`;

export class ScriptSandbox {
  private current: ScriptApi | null = null;
  private readonly disposables: QuickJSHandle[] = [];
  private tickFn: QuickJSHandle | null = null;

  private constructor(private readonly vm: QuickJSContext) {}

  /** Load quickjs, wire the host API, and evaluate a script defining `tick()`. */
  static async create(scriptSource: string): Promise<ScriptSandbox> {
    const QuickJS = await getQuickJS();
    const vm = QuickJS.newContext();
    const box = new ScriptSandbox(vm);
    box.bindHostFunctions();
    try {
      box.evalOrThrow(API_BOOTSTRAP, '<bootstrap>');
      box.evalOrThrow(scriptSource, '<ai-script>');

      const tickFn = vm.getProp(vm.global, 'tick');
      if (vm.typeof(tickFn) !== 'function') {
        tickFn.dispose();
        throw new Error('AI script must define a global function tick()');
      }
      box.tickFn = tickFn;
      return box;
    } catch (e) {
      box.dispose(); // free host-function handles before the runtime is torn down
      throw e;
    }
  }

  /** Run the script's tick() with the API bound to `api` for this game tick. */
  runTick(api: ScriptApi): void {
    this.current = api;
    const res = this.vm.callFunction(this.tickFn!, this.vm.undefined);
    if (res.error) {
      const msg = this.vm.dump(res.error);
      res.error.dispose();
      throw new Error(`AI script tick() failed: ${JSON.stringify(msg)}`);
    }
    res.value.dispose();
    this.current = null;
  }

  dispose(): void {
    this.tickFn?.dispose();
    for (const d of this.disposables) d.dispose();
    this.vm.dispose();
  }

  // --- internals ---------------------------------------------------------

  private evalOrThrow(code: string, name: string): void {
    const r = this.vm.evalCode(code, name);
    if (r.error) {
      const msg = this.vm.dump(r.error);
      r.error.dispose();
      throw new Error(`AI ${name} eval failed: ${JSON.stringify(msg)}`);
    }
    r.value.dispose();
  }

  private api(): ScriptApi {
    if (!this.current) throw new Error('host function called outside a tick');
    return this.current;
  }

  private define(name: string, fn: (...args: QuickJSHandle[]) => QuickJSHandle): void {
    const handle = this.vm.newFunction(name, fn);
    this.vm.setProp(this.vm.global, name, handle);
    this.disposables.push(handle);
  }

  private bindHostFunctions(): void {
    const vm = this.vm;
    this.define('__tick', () => vm.newNumber(this.api().tick));
    this.define('__money', () => vm.newNumber(this.api().money));
    this.define('__tileXY', (x, y) => vm.newNumber(this.api().tileXY(vm.getNumber(x), vm.getNumber(y))));
    this.define('__stationIds', () => vm.newString(JSON.stringify(this.api().stationIds())));
    this.define('__roadVehicleIds', () => vm.newString(JSON.stringify(this.api().roadVehicleIds())));
    this.define('__rvHasStops', (id) => (this.api().roadVehicleHasStops(vm.getNumber(id)) ? vm.true : vm.false));
    this.define('__doCommand', (typeH, payloadH) => {
      const type = vm.getString(typeH);
      const payload = JSON.parse(vm.getString(payloadH)) as Record<string, number | string>;
      this.api().doCommand(type, payload);
      return vm.undefined;
    });
  }
}
