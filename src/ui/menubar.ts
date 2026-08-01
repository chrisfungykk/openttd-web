/**
 * Menubar — DOM renderer for the unified top menu bar (Phase C).
 *
 * Renders the pure model from `menubar_model.ts`, wires click + keyboard
 * navigation (click-outside closes; arrows/Enter/Escape when a menu is open),
 * and maps an activated item id to a hook fn. Plain `src/ui` — no sim-import
 * ban (toolbar.ts precedent; the lint boundary only restricts `src/sim/**` and
 * `src/ui/pix/**`).
 *
 * Left of the menus sit two direct controls (pause / speed) delegating to the
 * Toolbar instance, which calls back via `onControlsChange` (also fired by the
 * Space hotkey) so the button glyphs stay in sync.
 */

import {
  buildMenubarModel,
  keyNav,
  itemIds,
  type Menu,
  type MenubarState,
} from './menubar_model';
import { iconSvg, chevronSvg } from './menubar_icons';
import { layoutMode, menubarCollapsed, type LayoutMode } from './gestures';

export type MenubarHooks = Record<string, () => void>;

export interface MenubarControls {
  togglePause: () => void;
  cycleSpeed: () => void;
  /** current control state, read to render the button glyphs. */
  get: () => { paused: boolean; speed: number };
  /** register a callback fired whenever paused/speed change (e.g. Space key). */
  onChange: (cb: () => void) => void;
}

const NAV_KEYS = new Set([
  'ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'Enter', ' ', 'Escape',
]);

export class Menubar {
  private model: Menu[] = buildMenubarModel();
  private state: MenubarState = { openMenu: null, focusIndex: 0 };
  private root: HTMLElement;
  private menuEls = new Map<string, HTMLElement>();
  private itemEls = new Map<string, HTMLElement[]>(); // menuId -> item row els (incl. separators)
  private pauseBtn!: HTMLButtonElement;
  private speedBtn!: HTMLButtonElement;

  constructor(
    parent: HTMLElement,
    private hooks: MenubarHooks,
    private controls: MenubarControls,
  ) {
    // fail loud in dev if a menu item has no hook
    for (const id of itemIds(this.model)) {
      if (!(id in hooks)) throw new Error(`Menubar: no hook for item '${id}'`);
    }
    this.root = document.createElement('div');
    this.root.className = 'ottd-menubar';
    this.root.setAttribute('role', 'menubar');
    this.build();
    parent.appendChild(this.root);

    document.addEventListener('click', this.onDocClick);
    document.addEventListener('keydown', this.onKeyDown, true);
    this.controls.onChange(() => this.syncControls());
    // U8 (spec 54 §4): the bar carries its layout mode as a class, so the
    // breakpoint behaviour is CSS rather than a second DOM tree.
    this.applyLayout();
    window.addEventListener('resize', () => this.applyLayout());
  }

  private build(): void {
    // brand mark — small signal-dot logo at far left, before the menus.
    const brand = document.createElement('div');
    brand.className = 'ottd-mb-brand';
    brand.setAttribute('aria-hidden', 'true');
    brand.innerHTML = '<span class="dot"></span>';
    this.root.appendChild(brand);

    // U8 (spec 54 §4): the narrow-width hamburger. It is always in the DOM and
    // CSS decides whether it shows, so there is only ever one menu tree —
    // collapsing must not rebuild (and so lose) the open/focus state.
    const burger = document.createElement('button');
    burger.className = 'ottd-mb-burger';
    burger.setAttribute('aria-label', 'Menu');
    burger.textContent = '☰';
    burger.addEventListener('click', (e) => {
      e.stopPropagation();
      this.root.classList.toggle('mb-sheet-open');
    });
    this.root.appendChild(burger);

    for (const menu of this.model) {
      const head = document.createElement('div');
      head.className = 'ottd-mb-menu';
      head.setAttribute('role', 'menuitem');
      head.setAttribute('aria-haspopup', 'true');
      head.setAttribute('aria-expanded', 'false');
      head.tabIndex = 0;
      const hIco = iconSvg(menu.icon);
      const headLabel = document.createElement('span');
      headLabel.className = 'mb-head-in';
      headLabel.innerHTML = `${hIco}<span class="mb-head-lbl">${menu.label}</span>${chevronSvg()}`;
      head.appendChild(headLabel);
      head.addEventListener('click', (e) => {
        e.stopPropagation();
        this.setOpen(this.state.openMenu === menu.id ? null : menu.id);
      });

      const drop = document.createElement('div');
      drop.className = 'ottd-menu';
      drop.setAttribute('role', 'menu');

      const rows: HTMLElement[] = [];
      menu.items.forEach((item) => {
        if (item.separator) {
          const s = document.createElement('div');
          s.className = 'ottd-menusep';
          s.setAttribute('role', 'separator');
          drop.appendChild(s);
          rows.push(s);
          return;
        }
        const row = document.createElement('div');
        row.className = 'ottd-menuitem';
        row.setAttribute('role', 'menuitem');
        // P4 (spec 64 §5): lets the tutorial resolve a command id to its control.
        row.dataset['cmd'] = item.id;
        const ico = document.createElement('span');
        ico.className = 'mb-slot';
        ico.innerHTML = iconSvg(item.icon);
        row.appendChild(ico);
        const label = document.createElement('span');
        label.className = 'mb-lbl';
        label.textContent = item.label;
        row.appendChild(label);
        if (item.hotkey) {
          const hk = document.createElement('span');
          hk.className = 'hk';
          hk.textContent = item.hotkey;
          row.appendChild(hk);
        }
        row.addEventListener('click', (e) => {
          e.stopPropagation();
          this.activate(item.id);
        });
        drop.appendChild(row);
        rows.push(row);
      });

      head.appendChild(drop);
      this.root.appendChild(head);
      this.menuEls.set(menu.id, head);
      this.itemEls.set(menu.id, rows);
    }

    // right-side controls (pause / speed) — segmented group, pushed right via margin.
    const ctl = document.createElement('div');
    ctl.className = 'ottd-mb-ctl';
    this.pauseBtn = document.createElement('button');
    this.pauseBtn.className = 'ottd-mb-btn pause';
    this.pauseBtn.title = 'Pause / Resume  (Space)';
    this.pauseBtn.addEventListener('click', () => this.controls.togglePause());
    this.speedBtn = document.createElement('button');
    this.speedBtn.className = 'ottd-mb-btn speed';
    this.speedBtn.title = 'Game speed';
    this.speedBtn.addEventListener('click', () => this.controls.cycleSpeed());
    ctl.append(this.pauseBtn, this.speedBtn);
    this.root.appendChild(ctl);
    this.syncControls();
  }

  /** U8: reflect the viewport's layout mode onto the bar (spec 54 §4). */
  private applyLayout(): void {
    const mode: LayoutMode = layoutMode(window.innerWidth);
    this.root.classList.toggle('mb-tablet', mode === 'tablet');
    this.root.classList.toggle('mb-narrow', mode === 'narrow');
    this.root.classList.toggle('mb-collapsed', menubarCollapsed(window.innerWidth));
    // Collapsing closes any open menu: the sheet is a different presentation.
    if (menubarCollapsed(window.innerWidth) && this.state.openMenu !== null) {
      this.setOpen(null);
    }
  }

  /** QA probe: the layout mode the bar is currently rendering. */
  get mode(): LayoutMode {
    return layoutMode(window.innerWidth);
  }

  private setOpen(menuId: string | null): void {
    this.state = { openMenu: menuId, focusIndex: 0 };
    this.render();
  }

  private activate(id: string): void {
    this.state = { openMenu: null, focusIndex: 0 };
    this.render();
    this.hooks[id]?.();
  }

  private render(): void {
    for (const [id, head] of this.menuEls) {
      const open = this.state.openMenu === id;
      head.classList.toggle('open', open);
      head.setAttribute('aria-expanded', String(open));
      const rows = this.itemEls.get(id)!;
      rows.forEach((r, i) => r.classList.toggle('focus', open && i === this.state.focusIndex));
    }
  }

  private syncControls(): void {
    const c = this.controls.get();
    // pause: play glyph when paused (click resumes), pause glyph when running.
    this.pauseBtn.innerHTML = c.paused
      ? '<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 4l13 8-13 8z"/></svg>'
      : '<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/></svg>';
    this.pauseBtn.classList.toggle('paused', c.paused);
    this.speedBtn.textContent = `${c.speed}×`;
    this.speedBtn.classList.toggle('active', c.speed > 1);
    this.speedBtn.dataset.speed = String(c.speed);
  }

  private onDocClick = (): void => {
    if (this.state.openMenu !== null) this.setOpen(null);
  };

  private onKeyDown = (e: KeyboardEvent): void => {
    if (this.state.openMenu === null || !NAV_KEYS.has(e.key)) return;
    e.preventDefault();
    e.stopPropagation();
    const { state, activate } = keyNav(this.state, this.model, e.key);
    this.state = state;
    this.render();
    if (activate) this.hooks[activate]?.();
  };

  destroy(): void {
    document.removeEventListener('click', this.onDocClick);
    document.removeEventListener('keydown', this.onKeyDown, true);
    this.root.remove();
  }
}
