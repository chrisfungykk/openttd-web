/**
 * H1 (Roadmap v5): structural guards on the app layer.
 *
 * `src/app/main.ts` reached 3080 lines because nothing stopped it growing. The
 * size cap is that stop: a new window opener belongs in
 * `src/app/windows/game_windows.ts`, new boot logic in `boot.ts`, new timing in
 * `loop.ts`. The cap is not a style rule — it is the thing that makes those
 * modules stay the place the code goes.
 *
 * The registry coverage check is the other half: every opener the action map
 * delegates to must exist, which the old `window`-globals arrangement could
 * only discover at runtime, on the click.
 *
 * Sources are read through Vite's `?raw` imports rather than `node:fs`, so the
 * test needs no node typings and runs wherever the suite does.
 */

import { describe, it, expect } from 'vitest';
import mainSrc from '../../src/app/main.ts?raw';
import registrySrc from '../../src/app/windows/game_windows.ts?raw';
import contextSrc from '../../src/app/windows/context.ts?raw';
import bootSrc from '../../src/app/boot.ts?raw';
import loopSrc from '../../src/app/loop.ts?raw';
import eventsSrc from '../../src/app/events.ts?raw';

const lines = (s: string): number => s.split('\n').length;

describe('app module sizes', () => {
  /**
   * main.ts is the shell: boot flow, scene construction, tool wiring, the frame
   * loop's render half. Everything else has a home. 2400 leaves room to work in
   * without leaving room to re-accumulate a second window layer.
   */
  it('main.ts stays under the cap', () => {
    expect(lines(mainSrc)).toBeLessThan(2400);
  });

  it('the extracted modules are each small enough to read in one sitting', () => {
    expect(lines(bootSrc)).toBeLessThan(200);
    expect(lines(loopSrc)).toBeLessThan(200);
    expect(lines(eventsSrc)).toBeLessThan(300);
    expect(lines(contextSrc)).toBeLessThan(100);
  });
});

describe('window registry coverage', () => {
  /** Every `__openX:` key the registry defines. */
  const defined = new Set(
    [...registrySrc.matchAll(/^\s{4}(__\w+):/gm)].map((m) => m[1]!),
  );

  it('defines the openers the QA drivers and menus address', () => {
    // A representative span across the tracks that shipped them (UI3/UI5/pW/pD).
    for (const key of [
      '__openLandInfo', '__openTownView', '__openTownAuthority', '__openStationList',
      '__openStationView', '__openInfrastructure', '__openDepots', '__openRefit',
      '__openGroups', '__openAutoreplace', '__openFleet', '__openOrders',
      '__openVehicleDetails', '__openIndustryView', '__openCompanyStats',
      '__openProfitGraph', '__openCargoGraph', '__openIncomeGraph',
      '__openValueGraph', '__openPerformanceGraph', '__openNewsHistory',
    ]) {
      expect(defined.has(key), `registry is missing ${key}`).toBe(true);
    }
  });

  it('resolves every opener main.ts delegates to through gwin', () => {
    const referenced = [...mainSrc.matchAll(/gwin\['(__\w+)'\]/g)].map((m) => m[1]!);
    expect(referenced.length).toBeGreaterThan(10); // the action map really does use it
    for (const key of new Set(referenced)) {
      expect(defined.has(key), `main.ts calls ${key}, which no opener defines`).toBe(true);
    }
  });

  it('resolves every opener the registry calls on itself', () => {
    const internal = [...registrySrc.matchAll(/\bR\['(__\w+)'\]/g)].map((m) => m[1]!);
    expect(internal.length).toBeGreaterThan(0);
    for (const key of new Set(internal)) {
      expect(defined.has(key), `game_windows.ts calls ${key}, which it does not define`).toBe(true);
    }
  });

  it('keeps the window openers out of main.ts', () => {
    // `Object.assign(window …, { __openFoo: … })` is the pattern H1 removed.
    // `__openDemo` is not one of them: it is the pix engine's own smoke hook,
    // published beside the canvas handles rather than being a game window.
    const inline = [...mainSrc.matchAll(/^\s+(__open\w+): /gm)].map((m) => m[1]!);
    expect(inline).toEqual(['__openDemo']);
  });
});

describe('the extracted modules stay headless', () => {
  it('boot, loop and events touch no renderer', () => {
    for (const [name, src] of [['boot', bootSrc], ['loop', loopSrc], ['events', eventsSrc]] as const) {
      expect(/from 'three/.test(src), `${name}.ts imports three.js`).toBe(false);
    }
  });

  it('loop and events touch no DOM', () => {
    // boot.ts reads `File` (a `StartConfig` carries one), which is a browser
    // type but not a DOM *dependency* — it never queries a document.
    for (const [name, src] of [['loop', loopSrc], ['events', eventsSrc]] as const) {
      expect(/\bdocument\.|\bwindow\./.test(src), `${name}.ts reaches into the DOM`).toBe(false);
    }
  });
});
