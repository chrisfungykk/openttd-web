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
}

export interface Menu {
  id: string;
  label: string;
  items: MenuItem[];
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
      items: [
        { id: 'build.land', label: 'Land' },
        { id: 'build.rail', label: 'Rail' },
        { id: 'build.road', label: 'Road' },
        { id: 'build.water', label: 'Water' },
        { id: 'build.air', label: 'Air' },
        sep(),
        { id: 'build.editor', label: 'Editor' },
      ],
    },
    {
      id: 'windows',
      label: 'Windows',
      items: [
        { id: 'win.news', label: 'News' },
        { id: 'win.finances', label: 'Finances' },
        { id: 'win.graphs', label: 'Graphs' },
        { id: 'win.subsidies', label: 'Subsidies' },
        { id: 'win.company', label: 'Company' },
        { id: 'win.costats', label: 'Co Stats' },
        sep(),
        { id: 'win.fleet', label: 'Fleet' },
        { id: 'win.towns', label: 'Towns' },
        { id: 'win.stations', label: 'Stations' },
        { id: 'win.industries', label: 'Industries' },
        sep(),
        { id: 'win.settings', label: 'Settings' },
        { id: 'win.help', label: 'Help' },
      ],
    },
    {
      id: 'view',
      label: 'View',
      items: [
        { id: 'view.map', label: 'Map / Minimap' },
        { id: 'view.rotateCCW', label: 'Rotate left', hotkey: 'Q' },
        { id: 'view.rotateCW', label: 'Rotate right', hotkey: 'E' },
        { id: 'view.iso', label: 'Isometric', hotkey: 'I' },
        { id: 'view.perf', label: 'Perf HUD', hotkey: 'P' },
      ],
    },
    {
      id: 'game',
      label: 'Game',
      items: [
        { id: 'game.save', label: 'Save game', hotkey: 'Ctrl+S' },
        sep(),
        { id: 'game.menu', label: 'Main menu' },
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
