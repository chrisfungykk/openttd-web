/**
 * Menubar model — pure, DOM-free seam for the unified top menu bar (Phase C).
 *
 * Holds the static menu structure (Build / Windows / View / Game), keyboard/
 * focus navigation, and hotkey resolution. No DOM, no sim imports — the vitest
 * seam. The DOM renderer (`menubar.ts`) maps an activated item id to a hook fn.
 *
 * Separators are modelled as non-focusable items (`separator: true`) so the
 * arrow-key navigation can skip them.
 */

export interface MenuItem {
  /** Stable id; the DOM layer looks up the hook fn by this. Empty for separators. */
  id: string;
  label: string;
  /** Display accelerator, e.g. 'Q', 'Ctrl+S'. Resolved by {@link hotkeyFor}. */
  hotkey?: string;
  /** Non-focusable divider row. */
  separator?: boolean;
  /** Optional icon id (pure data; DOM layer maps to an inline SVG). No DOM here. */
  icon?: string;
}

export interface Menu {
  id: string;
  label: string;
  items: MenuItem[];
  /** Optional icon id for the menu head glyph. Pure data. */
  icon?: string;
}

export interface MenubarState {
  /** id of the open menu, or null when the bar is closed. */
  openMenu: string | null;
  /** focused item index within the open menu (ignored when closed). */
  focusIndex: number;
}

let sepCounter = 0;
const sep = (): MenuItem => ({ id: `sep-${sepCounter++}`, label: '', separator: true });

/**
 * The full menu structure. Item ids are the hook keys the DOM layer resolves.
 * Structure per Phase C plan.
 */
export function buildMenubarModel(): Menu[] {
  sepCounter = 0;
  return [
    {
      id: 'build',
      label: 'Build',
      icon: 'build',
      items: [
        { id: 'build.land', label: 'Land', icon: 'land' },
        { id: 'build.rail', label: 'Rail', icon: 'rail' },
        { id: 'build.road', label: 'Road', icon: 'road' },
        { id: 'build.water', label: 'Water', icon: 'water' },
        { id: 'build.air', label: 'Air', icon: 'air' },
        sep(),
        { id: 'build.editor', label: 'Editor', icon: 'editor' },
      ],
    },
    {
      id: 'windows',
      label: 'Windows',
      icon: 'windows',
      items: [
        { id: 'win.news', label: 'News', icon: 'news' },
        { id: 'win.newssettings', label: 'Message options', icon: 'news' }, // U7
        { id: 'win.finances', label: 'Finances', icon: 'finances' },
        { id: 'win.graphs', label: 'Graphs', icon: 'graphs' },
        { id: 'win.subsidies', label: 'Subsidies', icon: 'subsidies' },
        { id: 'win.company', label: 'Company', icon: 'company' },
        { id: 'win.costats', label: 'Co Stats', icon: 'costats' },
        // S4 (spec 58): company lifecycle.
        { id: 'win.companycolour', label: 'Co Colour', icon: 'company' },
        { id: 'win.companyface', label: 'Co Face', icon: 'company' },
        { id: 'win.buycompany', label: 'Buy Company', icon: 'company' },
      { id: 'win.infrastructure', label: 'Infrastructure', icon: 'infrastructure' },
        sep(),
        { id: 'win.fleet', label: 'Fleet', icon: 'fleet' },
        // U4 (spec 50): the buy-vehicle window + the follow-cam vehicle view.
        { id: 'win.buildvehicle', label: 'New vehicles', icon: 'fleet' },
        { id: 'win.vehicleview', label: 'Vehicle view', icon: 'fleet' },
        // S5 (spec 59): the timetable editor.
        { id: 'win.timetable', label: 'Timetable', icon: 'fleet' },
      { id: 'win.depots', label: 'Depots', icon: 'depots' },
        { id: 'win.groups', label: 'Groups', icon: 'groups' },
        { id: 'win.autoreplace', label: 'Autoreplace', icon: 'autoreplace' },
        { id: 'win.towns', label: 'Towns', icon: 'towns' },
        { id: 'win.stations', label: 'Stations', icon: 'stations' },
        { id: 'win.industries', label: 'Industries', icon: 'industries' },
        // U6 (spec 52): the chain diagram + a second detached view.
        { id: 'win.cargochain', label: 'Industry chains', icon: 'industries' },
        { id: 'win.extraviewport', label: 'Extra viewport', icon: 'map' },
        sep(),
        { id: 'win.settings', label: 'Settings', icon: 'settings' },
        // P1 (spec 61): the NewGRF manager.
        { id: 'win.newgrf', label: 'NewGRF settings', icon: 'settings' },
        // P2 (spec 62): the sprite-override inspector.
        { id: 'win.spriteinspect', label: 'Sprite inspector', icon: 'settings' },
        // P3 (spec 63): the game-script windows.
        { id: 'win.goals', label: 'Goals', icon: 'costats' },
        { id: 'win.storybook', label: 'Story book', icon: 'news' },
        { id: 'win.league', label: 'League table', icon: 'costats' },
        { id: 'win.help', label: 'Help', icon: 'help' },
      ],
    },
    {
      id: 'view',
      label: 'View',
      icon: 'view',
      items: [
        { id: 'view.map', label: 'Map / Minimap', icon: 'map' },
        { id: 'view.rotateCCW', label: 'Rotate left', hotkey: 'Q', icon: 'rotateCCW' },
        { id: 'view.rotateCW', label: 'Rotate right', hotkey: 'E', icon: 'rotateCW' },
        { id: 'view.iso', label: 'Isometric', hotkey: 'I', icon: 'iso' },
        { id: 'view.labels', label: 'Name labels', icon: 'map' },
        sep(),
        // V5 (spec 46 §7): the individual `_display_opt` label bits, mirroring
        // upstream's Options dropdown (toolbar_gui.cpp:284-293).
        { id: 'view.townNames', label: 'Town names displayed', icon: 'towns' },
        { id: 'view.stationNames', label: 'Station names displayed', icon: 'stations' },
        { id: 'view.waypointNames', label: 'Waypoints displayed', icon: 'map' },
        { id: 'view.signs', label: 'Signs displayed', icon: 'map' },
        sep(),
        // D4 (spec 68): the link-graph flow overlay over the main view, the
        // same lines the smallmap's LinkStats mode draws.
        { id: 'view.linkgraph', label: 'Cargo flow overlay', icon: 'map' },
        { id: 'view.transparency', label: 'Transparency options', hotkey: 'Ctrl+X', icon: 'view' },
        { id: 'view.perf', label: 'Perf HUD', hotkey: 'P', icon: 'perf' },
      ],
    },
    {
      id: 'game',
      label: 'Game',
      icon: 'game',
      items: [
        // P4 (spec 64): the built-in tutorial.
        { id: 'game.tutorial', label: 'Tutorial', icon: 'help' },
        { id: 'game.save', label: 'Save game', hotkey: 'Ctrl+S', icon: 'save' },
        sep(),
        { id: 'game.menu', label: 'Main menu', icon: 'menu' },
      ],
    },
  ];
}

/** All activatable (non-separator) item ids across the model. */
export function itemIds(model: Menu[]): string[] {
  return model.flatMap((m) => m.items.filter((i) => !i.separator).map((i) => i.id));
}

// ---- state transitions -------------------------------------------------

export function closeAll(_state: MenubarState): MenubarState {
  return { openMenu: null, focusIndex: 0 };
}

/** Toggle a top menu open/closed; opening one closes any other (mutual exclusion). */
export function toggleMenu(state: MenubarState, menuId: string): MenubarState {
  if (state.openMenu === menuId) return { openMenu: null, focusIndex: 0 };
  return { openMenu: menuId, focusIndex: 0 };
}

// ---- navigation helpers ------------------------------------------------

function menuIndex(model: Menu[], id: string | null): number {
  return model.findIndex((m) => m.id === id);
}
function firstFocusable(items: MenuItem[]): number {
  return items.findIndex((i) => !i.separator);
}
function lastFocusable(items: MenuItem[]): number {
  for (let i = items.length - 1; i >= 0; i--) if (!items[i]!.separator) return i;
  return 0;
}
/** Next focusable index from `from` in direction `dir` (+1/-1), wrapping, skipping separators. */
function stepFocus(items: MenuItem[], from: number, dir: number): number {
  const n = items.length;
  let i = from;
  for (let k = 0; k < n; k++) {
    i = (i + dir + n) % n;
    if (!items[i]!.separator) return i;
  }
  return from;
}

/**
 * Keyboard navigation. Returns the next state and, when an item is activated,
 * its id (the DOM layer runs the hook + closes the menu).
 */
export function keyNav(
  state: MenubarState,
  model: Menu[],
  key: string,
): { state: MenubarState; activate?: string } {
  const n = model.length;
  const open = state.openMenu;
  const mIdx = menuIndex(model, open);
  const items = mIdx >= 0 ? model[mIdx]!.items : [];

  switch (key) {
    case 'Escape':
      return { state: closeAll(state) };

    case 'ArrowRight':
    case 'ArrowLeft': {
      const dir = key === 'ArrowRight' ? 1 : -1;
      const base = mIdx >= 0 ? mIdx : 0;
      const next = mIdx >= 0 ? (base + dir + n) % n : 0;
      const nextItems = model[next]!.items;
      return { state: { openMenu: model[next]!.id, focusIndex: firstFocusable(nextItems) } };
    }

    case 'ArrowDown':
    case 'ArrowUp': {
      const dir = key === 'ArrowDown' ? 1 : -1;
      if (mIdx < 0) {
        // Bar closed: open the first menu, focus first (down) or last (up).
        const items0 = model[0]!.items;
        return {
          state: {
            openMenu: model[0]!.id,
            focusIndex: dir === 1 ? firstFocusable(items0) : lastFocusable(items0),
          },
        };
      }
      return { state: { openMenu: open, focusIndex: stepFocus(items, state.focusIndex, dir) } };
    }

    case 'Home':
      if (mIdx < 0) return { state };
      return { state: { openMenu: open, focusIndex: firstFocusable(items) } };
    case 'End':
      if (mIdx < 0) return { state };
      return { state: { openMenu: open, focusIndex: lastFocusable(items) } };

    case 'Enter':
    case ' ': {
      if (mIdx < 0) return { state };
      const item = items[state.focusIndex];
      if (!item || item.separator) return { state };
      return { state: closeAll(state), activate: item.id };
    }

    default:
      return { state };
  }
}

/** Resolve an accelerator key (e.g. 'q', 'Ctrl+S') to an item id, or null. */
export function hotkeyFor(model: Menu[], key: string): string | null {
  const norm = key.trim().toLowerCase();
  for (const menu of model) {
    for (const item of menu.items) {
      if (item.hotkey && item.hotkey.toLowerCase() === norm) return item.id;
    }
  }
  return null;
}
