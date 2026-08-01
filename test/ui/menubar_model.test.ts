import { describe, it, expect } from 'vitest';
import {
  buildMenubarModel,
  itemIds,
  toggleMenu,
  closeAll,
  keyNav,
  hotkeyFor,
  type MenubarState,
} from '../../src/ui/menubar_model';

// The DOM layer's hook table must cover every activatable id; encode the same
// exhaustiveness here so a new menu item without a hook fails the oracle.
const HOOK_IDS = new Set([
  'build.land', 'build.rail', 'build.road', 'build.water', 'build.air', 'build.editor',
  'win.news', 'win.newssettings', 'win.finances', 'win.graphs', 'win.subsidies', 'win.company', 'win.costats',
  // S4 (spec 58): company lifecycle windows.
  'win.companycolour', 'win.companyface', 'win.buycompany',
  'win.infrastructure', 'win.fleet', 'win.buildvehicle', 'win.vehicleview',
  'win.timetable', // S5
  'win.depots', 'win.groups', 'win.autoreplace',
  'win.towns', 'win.stations',
  'win.industries', 'win.cargochain', 'win.extraviewport', 'win.settings',
  'win.newgrf', // P1
  'win.spriteinspect', // P2
  'win.goals', 'win.storybook', 'win.league', // P3
  'win.help',
  'view.map', 'view.rotateCCW', 'view.rotateCW', 'view.iso', 'view.labels',
  // V5 (spec 46 §7): the individual _display_opt label bits + the toolbar.
  'view.townNames', 'view.stationNames', 'view.waypointNames', 'view.signs',
  'view.linkgraph', // D4 (spec 68): the viewport cargo-flow overlay
  'view.transparency', 'view.perf',
  'game.tutorial', // P4
  'game.save', 'game.menu',
]);

const closed = (): MenubarState => ({ openMenu: null, focusIndex: 0 });

describe('menubar_model', () => {
  it('1: item ids are unique and every id has a hook', () => {
    const model = buildMenubarModel();
    const ids = itemIds(model);
    expect(new Set(ids).size).toBe(ids.length); // unique
    for (const id of ids) expect(HOOK_IDS.has(id)).toBe(true); // exhaustive
    // and no dangling hook without a model item
    expect(ids.length).toBe(HOOK_IDS.size);
  });

  it('2: toggle opens, second toggle closes, opening B closes A', () => {
    let s = closed();
    s = toggleMenu(s, 'build');
    expect(s.openMenu).toBe('build');
    s = toggleMenu(s, 'build');
    expect(s.openMenu).toBe(null);
    s = toggleMenu(s, 'build');
    s = toggleMenu(s, 'windows');
    expect(s.openMenu).toBe('windows'); // mutual exclusion
  });

  it('3: ArrowDown on a closed bar opens + focuses item 0; cycles, wraps, skips separators', () => {
    const model = buildMenubarModel();
    let r = keyNav(closed(), model, 'ArrowDown');
    expect(r.state.openMenu).toBe('build');
    expect(r.state.focusIndex).toBe(0); // Land
    // Build items: Land(0) Rail(1) Road(2) Water(3) Air(4) sep(5) Editor(6)
    for (let i = 0; i < 4; i++) r = keyNav(r.state, model, 'ArrowDown');
    expect(r.state.focusIndex).toBe(4); // Air
    r = keyNav(r.state, model, 'ArrowDown');
    expect(r.state.focusIndex).toBe(6); // skips separator at 5 → Editor
    r = keyNav(r.state, model, 'ArrowDown');
    expect(r.state.focusIndex).toBe(0); // wraps to Land
  });

  it('3b: ArrowUp on a closed bar opens first menu focused on last item', () => {
    const model = buildMenubarModel();
    const r = keyNav(closed(), model, 'ArrowUp');
    expect(r.state.openMenu).toBe('build');
    expect(r.state.focusIndex).toBe(6); // Editor (last, skipping sep)
  });

  it('4: ArrowRight moves to the next menu (wraps), focus resets to 0', () => {
    const model = buildMenubarModel();
    let s: MenubarState = { openMenu: 'build', focusIndex: 3 };
    let r = keyNav(s, model, 'ArrowRight');
    expect(r.state.openMenu).toBe('windows');
    expect(r.state.focusIndex).toBe(0);
    // wrap: game → build
    s = { openMenu: 'game', focusIndex: 2 };
    r = keyNav(s, model, 'ArrowRight');
    expect(r.state.openMenu).toBe('build');
    // ArrowLeft wraps the other way
    r = keyNav({ openMenu: 'build', focusIndex: 0 }, model, 'ArrowLeft');
    expect(r.state.openMenu).toBe('game');
  });

  it('5: Enter activates the focused item id and closes', () => {
    const model = buildMenubarModel();
    const r = keyNav({ openMenu: 'view', focusIndex: 1 }, model, 'Enter');
    expect(r.activate).toBe('view.rotateCCW');
    expect(r.state.openMenu).toBe(null);
  });

  it('5b: Enter on a separator does nothing', () => {
    const model = buildMenubarModel();
    // Build separator is index 5
    const r = keyNav({ openMenu: 'build', focusIndex: 5 }, model, 'Enter');
    expect(r.activate).toBeUndefined();
  });

  it('6: Escape closes and clears', () => {
    const r = keyNav({ openMenu: 'windows', focusIndex: 4 }, buildMenubarModel(), 'Escape');
    expect(r.state.openMenu).toBe(null);
    expect(closeAll({ openMenu: 'x', focusIndex: 9 }).openMenu).toBe(null);
  });

  it('7: Home/End jump to first/last focusable', () => {
    const model = buildMenubarModel();
    const s: MenubarState = { openMenu: 'windows', focusIndex: 5 };
    expect(keyNav(s, model, 'Home').state.focusIndex).toBe(0);
    // Windows last item is Help (index 13: 6 items, sep, 4 items, sep, 2 items)
    const end = keyNav(s, model, 'End').state.focusIndex;
    expect(model[1]!.items[end]!.id).toBe('win.help');
  });

  it('8: hotkeyFor resolves accelerators; unknown → null', () => {
    const model = buildMenubarModel();
    expect(hotkeyFor(model, 'q')).toBe('view.rotateCCW');
    expect(hotkeyFor(model, 'Ctrl+S')).toBe('game.save');
    expect(hotkeyFor(model, 'P')).toBe('view.perf');
    expect(hotkeyFor(model, 'z')).toBe(null);
  });
});
