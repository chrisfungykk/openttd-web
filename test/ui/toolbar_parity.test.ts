/**
 * R2 (spec 101): the main toolbar's button order and dispatch surface.
 *
 * The whole point of replacing the text menubar with the icon strip is that
 * upstream's button *positions* are load-bearing — pause leftmost, the four
 * vehicle lists adjacent, the six build tools in the same slots. A reordering
 * that still "works" has lost the feature. So the order is pinned by id against
 * `toolbar_widget.h:14` / `arrange_all[]` (`toolbar_gui.cpp:1772-1803`), and it
 * fails on any edit that moves a button.
 *
 * The other half is that every id the strip can dispatch must exist in the app's
 * action map. The renderer throws at construction when one does not (spec 101
 * §3) — the same fail-loud rule `menubar.ts` had, and the rule that would have
 * caught Q10's unregistered `rename_vehicle` at boot rather than on a silent
 * click. That check is only as good as the table it reads, which is what the
 * command-table cross-check below verifies.
 */

import { describe, it, expect } from 'vitest';
import {
  buildToolbarModel, toolbarActionIds, groupBoundaries,
} from '../../src/ui/toolbar_model';
import { COMMAND_SPECS } from '../../src/app/commands_table';
import { buildToolActions } from '../../src/app/tool_actions';
import { buildViewActions } from '../../src/app/view_actions';

const model = buildToolbarModel();

/** Upstream's order, `toolbar_widget.h:14`. Do not sort — this IS the test. */
const UPSTREAM_ORDER = [
  'WID_TN_PAUSE', 'WID_TN_FAST_FORWARD', 'WID_TN_SETTINGS', 'WID_TN_SAVE',
  'WID_TN_SMALL_MAP', 'WID_TN_TOWNS', 'WID_TN_SUBSIDIES', 'WID_TN_STATIONS',
  'WID_TN_FINANCES', 'WID_TN_COMPANIES', 'WID_TN_STORY', 'WID_TN_GOAL',
  'WID_TN_GRAPHS', 'WID_TN_LEAGUE', 'WID_TN_INDUSTRIES',
  'WID_TN_TRAINS', 'WID_TN_ROADVEHS', 'WID_TN_SHIPS', 'WID_TN_AIRCRAFT',
  'WID_TN_ZOOM_IN', 'WID_TN_ZOOM_OUT',
  'WID_TN_RAILS', 'WID_TN_ROADS', 'WID_TN_TRAMS', 'WID_TN_WATER', 'WID_TN_AIR',
  'WID_TN_LANDSCAPE',
  'WID_TN_MUSIC_SOUND', 'WID_TN_MESSAGES', 'WID_TN_HELP',
];

describe('toolbar button order (spec 101 §1)', () => {
  it('is upstream\'s arrangement, button for button', () => {
    expect(model.map((b) => b.wid)).toEqual(UPSTREAM_ORDER);
  });

  it('has 30 buttons — the full-width arrangement, no SWITCH_BAR', () => {
    expect(model).toHaveLength(30);
    // WID_TN_SWITCH_BAR is upstream's overflow pager. A browser strip scrolls
    // (spec 101 §6), so it has no counterpart here and must not appear.
    expect(model.map((b) => b.wid)).not.toContain('WID_TN_SWITCH_BAR');
  });

  it('keeps the four vehicle-list buttons adjacent', () => {
    const first = model.findIndex((b) => b.wid === 'WID_TN_TRAINS');
    expect(model.slice(first, first + 4).map((b) => b.wid)).toEqual([
      'WID_TN_TRAINS', 'WID_TN_ROADVEHS', 'WID_TN_SHIPS', 'WID_TN_AIRCRAFT',
    ]);
    expect(model.slice(first, first + 4).every((b) => b.group === 'vehicles')).toBe(true);
  });

  it('keeps the six build tools contiguous, rail first', () => {
    const build = model.filter((b) => b.group === 'build');
    expect(build.map((b) => b.wid)).toEqual([
      'WID_TN_RAILS', 'WID_TN_ROADS', 'WID_TN_TRAMS',
      'WID_TN_WATER', 'WID_TN_AIR', 'WID_TN_LANDSCAPE',
    ]);
    const first = model.findIndex((b) => b.group === 'build');
    expect(model.slice(first, first + 6)).toEqual(build);
  });

  it('draws a gap exactly at each group change', () => {
    // Five boundaries: control|info|vehicles|view|build|meta.
    expect(groupBoundaries(model)).toEqual([4, 15, 19, 21, 27]);
  });

  it('gives every button a unique id and an icon', () => {
    const ids = model.map((b) => b.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const b of model) {
      expect(b.icon, b.id).not.toBe('');
      expect(b.tooltip.length, b.id).toBeGreaterThan(0);
    }
  });

  it('gives every button a click action, dropdown or not', () => {
    // A button whose only behaviour was a dropdown would be a dead target for
    // a plain click; upstream's procs are indexed by widget id, all present.
    for (const b of model) expect(b.action, b.wid).toMatch(/^[a-z]+\.[A-Za-z]+$/);
  });

  it('marks only pause and fast-forward as stateful toggles', () => {
    expect(model.filter((b) => b.toggle).map((b) => b.wid))
      .toEqual(['WID_TN_PAUSE', 'WID_TN_FAST_FORWARD']);
  });
});

describe('toolbar dropdowns', () => {
  it('never leaves a menu with no real entries', () => {
    for (const b of model) {
      if (!b.menu) continue;
      expect(b.menu.filter((m) => !m.separator).length, b.wid).toBeGreaterThan(0);
    }
  });

  it('gives every non-separator entry a label and an action id', () => {
    for (const b of model) {
      for (const m of b.menu ?? []) {
        if (m.separator) {
          expect(m.id).toBe('');
          continue;
        }
        expect(m.label.length, `${b.wid}/${m.id}`).toBeGreaterThan(0);
        expect(m.id, `${b.wid}/${m.label}`).toMatch(/^[a-z]+\.[A-Za-z]+$/);
      }
    }
  });

  it('never repeats an entry within one menu', () => {
    for (const b of model) {
      const ids = (b.menu ?? []).filter((m) => !m.separator).map((m) => m.id);
      expect(new Set(ids).size, b.wid).toBe(ids.length);
    }
  });
});

describe('toolbar dispatch surface (spec 101 §3)', () => {
  /**
   * Every id the strip can dispatch, checked against the union of the command
   * table and the two extracted action modules. The renderer's constructor
   * throws on a missing hook, but only at boot in a browser; this catches it in
   * the suite, where finding it is cheap.
   */
  it('names only ids the app implements', () => {
    const known = new Set<string>(COMMAND_SPECS.map((c) => c.id));
    const noop = (): void => {};
    for (const id of Object.keys(buildToolActions({
      setTool: noop, cancelTool: noop, openFundIndustry: noop, openRoadToolbar: noop,
    }))) known.add(id);
    for (const id of Object.keys(buildViewActions({
      transparency: {
        toggleDisplay: noop, toggleTransparency: noop,
        toggleInvisibilityWithTransparency: noop, resetRestoreAll: noop,
      } as never,
      snapRotate: noop, toggleIso: noop, zoomStep: noop, toggleLabels: noop,
      toggleLinkOverlay: noop, togglePerfHud: noop, toggleRetro: noop,
      togglePostfx: noop, openSmallmap: noop, openTransparencyToolbar: noop,
    }))) known.add(id);

    const missing = toolbarActionIds(model).filter((id) => !known.has(id));
    expect(missing).toEqual([]);
  });

  it('reaches every window the old text menubar reached', () => {
    // The strip is a replacement, not a reduction: anything the four text
    // dropdowns opened must still be one or two clicks away. These are the ids
    // the retired `menubar_model.ts` carried.
    const reachable = new Set(toolbarActionIds(model));
    for (const id of [
      'win.news', 'win.finances', 'win.graphs', 'win.subsidies', 'win.company',
      'win.costats', 'win.companycolour', 'win.companyface', 'win.buycompany',
      'win.infrastructure', 'win.towns', 'win.stations', 'win.industries',
      'win.cargochain', 'win.extraviewport', 'win.settings', 'win.newgrf',
      'win.spriteinspect', 'win.goals', 'win.storybook', 'win.league',
      'win.help', 'win.music', 'win.signs', 'win.newssettings',
      'view.map', 'view.linkgraph', 'view.transparency', 'view.perf',
      'view.townNames', 'view.stationNames', 'view.waypointNames', 'view.signs',
      'game.save', 'game.slots', 'game.menu',
      'build.land', 'build.rail', 'build.road', 'build.water', 'build.air',
      'build.editor',
    ]) {
      expect(reachable.has(id), id).toBe(true);
    }
  });

  it('adds the four per-type vehicle lists', () => {
    const reachable = new Set(toolbarActionIds(model));
    for (const id of ['win.trains', 'win.roadvehs', 'win.ships', 'win.aircraft']) {
      expect(reachable.has(id), id).toBe(true);
    }
  });
});
