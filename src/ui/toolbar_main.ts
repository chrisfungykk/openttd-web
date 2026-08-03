/**
 * Main toolbar — DOM renderer for the upstream icon strip (R2, spec 101).
 *
 * Replaces `menubar.ts`'s four text dropdown heads with the 30-button strip
 * `toolbar_widget.h:14` declares and `toolbar_gui.cpp:1772` arranges. The model
 * (`toolbar_model.ts`) is pure and holds the order, the icons and the dropdown
 * contents; this file turns it into DOM, opens popups, and dispatches through
 * the app's existing `CommandActions` map.
 *
 * The dropdown popup reuses the CSS pattern the menubar established
 * (`.ottd-menu` / `.ottd-menuitem` / `.ottd-menusep`, theme.ts:250-274) rather
 * than inventing a second popup style, so a menu opened from an icon looks
 * exactly like the ones players already saw.
 *
 * Left-to-right the strip is upstream's; the pause and speed *state* still
 * lives on the Toolbar instance, so the two toggle buttons render from
 * `controls.get()` and re-render on `controls.onChange` — the Space hotkey
 * changes the glyph without going through a click.
 */

import { buildToolbarModel, toolbarActionIds, type ToolbarButton } from './toolbar_model';
import { iconSvg } from './menubar_icons';
import { layoutMode, type LayoutMode } from './gestures';

export type ToolbarHooks = Record<string, () => void>;

export interface MainToolbarControls {
  togglePause: () => void;
  cycleSpeed: () => void;
  /** Current control state, read to render the two toggle glyphs. */
  get: () => { paused: boolean; speed: number };
  /** Fired whenever paused/speed change (e.g. the Space hotkey). */
  onChange: (cb: () => void) => void;
}

const NAV_KEYS = new Set(['ArrowDown', 'ArrowUp', 'Home', 'End', 'Enter', ' ', 'Escape']);

export class MainToolbar {
  private model: ToolbarButton[] = buildToolbarModel();
  private root: HTMLElement;
  private btnEls = new Map<string, HTMLElement>();
  private menuEls = new Map<string, HTMLElement>();
  private itemEls = new Map<string, HTMLElement[]>();
  private openId: string | null = null;
  private focusIndex = 0;

  constructor(
    parent: HTMLElement,
    private hooks: ToolbarHooks,
    private controls: MainToolbarControls,
  ) {
    // Fail loud in dev when a button names an action nothing implements. This
    // is the `menubar.ts:55` precedent, and it is the safety net that would
    // have caught Q10's unregistered `rename_vehicle` at boot rather than on a
    // silent click (spec 101 §3).
    for (const id of toolbarActionIds(this.model)) {
      if (!(id in hooks)) throw new Error(`MainToolbar: no hook for action '${id}'`);
    }

    this.root = document.createElement('div');
    this.root.className = 'ottd-toolbar';
    this.root.setAttribute('role', 'toolbar');
    this.root.setAttribute('aria-label', 'Main toolbar');
    this.build();
    parent.appendChild(this.root);

    document.addEventListener('click', this.onDocClick);
    document.addEventListener('keydown', this.onKeyDown, true);
    this.controls.onChange(() => this.syncControls());
    this.applyLayout();
    window.addEventListener('resize', () => this.applyLayout());
  }

  private build(): void {
    const brand = document.createElement('div');
    brand.className = 'ottd-tb-brand';
    brand.setAttribute('aria-hidden', 'true');
    brand.innerHTML = '<span class="dot"></span>';
    this.root.appendChild(brand);

    const strip = document.createElement('div');
    strip.className = 'ottd-tb-strip';
    this.root.appendChild(strip);

    let prevGroup: string | null = null;
    for (const btn of this.model) {
      // Group gap (spec 101 §1): CSS margin only, so no button moves relative
      // to its neighbours and the positional memory parity exists for is kept.
      const wrap = document.createElement('div');
      wrap.className = 'ottd-tb-slot';
      if (prevGroup !== null && btn.group !== prevGroup) wrap.classList.add('gap');
      prevGroup = btn.group;

      const el = document.createElement('button');
      el.className = 'ottd-tb-btn';
      el.type = 'button';
      el.dataset['id'] = btn.id;
      // P4 (spec 64 §5): lets the tutorial resolve a command id to its control.
      el.dataset['cmd'] = btn.action;
      el.dataset['group'] = btn.group;
      el.title = btn.tooltip;
      el.setAttribute('aria-label', btn.tooltip);
      el.innerHTML = iconSvg(btn.icon);
      if (btn.menu) {
        el.setAttribute('aria-haspopup', 'true');
        el.setAttribute('aria-expanded', 'false');
        wrap.classList.add('has-menu');
      }
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        this.onButtonClick(btn);
      });
      // A right-click (or long-press) opens the dropdown for a button whose
      // plain click is the direct action — upstream's toolbar buttons open the
      // menu on press and act on the entry, but a one-entry menu is a worse
      // click than the action itself.
      el.addEventListener('contextmenu', (e) => {
        if (!btn.menu) return;
        e.preventDefault();
        e.stopPropagation();
        this.setOpen(this.openId === btn.id ? null : btn.id);
      });
      wrap.appendChild(el);
      this.btnEls.set(btn.id, el);

      if (btn.menu) {
        const drop = document.createElement('div');
        drop.className = 'ottd-menu ottd-tb-menu';
        drop.setAttribute('role', 'menu');
        // The dropdown is a child of the *toolbar*, not of the slot it belongs
        // to, and is positioned at open time (`placeMenu`). The strip scrolls
        // horizontally (spec 101 §6), and CSS turns `overflow-x: auto` into
        // `overflow-y: auto` as well — a scroll container cannot clip one axis
        // and not the other. A menu inside a slot was therefore clipped to the
        // strip's 30px height: present in the DOM, measurable, and invisible.
        // Hoisting it one level out of the scroll container is the fix.
        const rows: HTMLElement[] = [];
        for (const item of btn.menu) {
          if (item.separator) {
            const s = document.createElement('div');
            s.className = 'ottd-menusep';
            s.setAttribute('role', 'separator');
            drop.appendChild(s);
            rows.push(s);
            continue;
          }
          const row = document.createElement('div');
          row.className = 'ottd-menuitem';
          row.setAttribute('role', 'menuitem');
          row.dataset['cmd'] = item.id;
          const lbl = document.createElement('span');
          lbl.className = 'mb-lbl';
          lbl.textContent = item.label;
          row.appendChild(lbl);
          row.addEventListener('click', (e) => {
            e.stopPropagation();
            this.activate(item.id);
          });
          drop.appendChild(row);
          rows.push(row);
        }
        this.root.appendChild(drop);
        this.menuEls.set(btn.id, drop);
        this.itemEls.set(btn.id, rows);
      }

      strip.appendChild(wrap);
    }

    this.syncControls();
  }

  /**
   * A plain click runs the button's action and closes any open menu. A button
   * that *only* makes sense as a menu would be a dead target, so every button
   * has an action (spec 101 §1); the menu is the secondary gesture.
   */
  private onButtonClick(btn: ToolbarButton): void {
    if (this.openId === btn.id) {
      this.setOpen(null);
      return;
    }
    this.setOpen(null);
    this.hooks[btn.action]?.();
  }

  private setOpen(id: string | null): void {
    this.openId = id;
    this.focusIndex = 0;
    // Render *then* place: the menu is `display: none` until `.open` lands, and
    // a display-none element measures 0 wide, so placing first would decide the
    // left/right side from a width that is not the real one.
    this.render();
    if (id !== null) this.placeMenu(id);
  }

  /**
   * Anchor a menu under its button. Needed because the menus live on the
   * toolbar rather than inside the scrolling strip (see `build`), so they
   * cannot inherit their position from a `position: relative` slot — and the
   * strip's scroll offset has to be accounted for, or a menu opened after
   * scrolling lands under the wrong button.
   */
  private placeMenu(id: string): void {
    const drop = this.menuEls.get(id);
    const btn = this.btnEls.get(id);
    if (!drop || !btn) return;
    const bar = this.root.getBoundingClientRect();
    const rect = btn.getBoundingClientRect();
    drop.style.top = `${rect.bottom - bar.top + 4}px`;
    // Flip to right-aligned rather than run off the viewport. Both sides are
    // reset first: a menu placed once near the left edge keeps whichever of
    // `left`/`right` it was given, and at a narrower viewport that stale value
    // is the wrong one — which is exactly how this went wrong the first time.
    //
    // The flip sets `left: auto` rather than clearing it, because clearing the
    // inline value falls back to the stylesheet's `left: 0` — and an absolutely
    // positioned box with *both* offsets resolved stretches between them, so
    // the menu became a 900px-wide band instead of moving.
    drop.style.left = '';
    drop.style.right = '';
    const width = drop.offsetWidth || 210;
    const left = rect.left - bar.left;
    if (left + width <= bar.width) {
      drop.style.left = `${left}px`;
    } else {
      drop.style.left = 'auto';
      drop.style.right = `${Math.max(0, bar.width - (rect.right - bar.left))}px`;
    }
  }

  private activate(id: string): void {
    this.setOpen(null);
    this.hooks[id]?.();
  }

  private render(): void {
    for (const [id, el] of this.btnEls) {
      const open = this.openId === id;
      el.classList.toggle('open', open);
      if (el.hasAttribute('aria-haspopup')) el.setAttribute('aria-expanded', String(open));
    }
    for (const [id, drop] of this.menuEls) {
      drop.classList.toggle('open', this.openId === id);
      const rows = this.itemEls.get(id) ?? [];
      rows.forEach((r, i) => r.classList.toggle('focus', this.openId === id && i === this.focusIndex));
    }
  }

  /** The two stateful buttons: pause shows play-when-paused, speed shows N×. */
  private syncControls(): void {
    const c = this.controls.get();
    const pause = this.btnEls.get('tn.pause');
    if (pause) {
      pause.innerHTML = iconSvg(c.paused ? 'play' : 'pause');
      pause.classList.toggle('active', c.paused);
    }
    const ff = this.btnEls.get('tn.fastforward');
    if (ff) {
      ff.classList.toggle('active', c.speed > 1);
      ff.dataset['speed'] = String(c.speed);
      // The speed multiplier rides the button as a corner badge, so the strip
      // still answers "how fast is this running" without a second control.
      ff.innerHTML = `${iconSvg('fastforward')}<span class="tb-badge">${c.speed}×</span>`;
    }
  }

  private applyLayout(): void {
    const mode: LayoutMode = layoutMode(window.innerWidth);
    this.root.classList.toggle('tb-tablet', mode === 'tablet');
    this.root.classList.toggle('tb-narrow', mode === 'narrow');
    if (this.openId !== null) this.setOpen(null);
  }

  /** QA probe: the layout mode the strip is rendering. */
  get mode(): LayoutMode {
    return layoutMode(window.innerWidth);
  }

  /** QA probe: the button ids in render order. */
  get buttonIds(): string[] {
    return this.model.map((b) => b.id);
  }

  private onDocClick = (): void => {
    if (this.openId !== null) this.setOpen(null);
  };

  private onKeyDown = (e: KeyboardEvent): void => {
    if (this.openId === null || !NAV_KEYS.has(e.key)) return;
    e.preventDefault();
    e.stopPropagation();
    const rows = this.itemEls.get(this.openId) ?? [];
    const focusable = rows
      .map((r, i) => ({ r, i }))
      .filter(({ r }) => !r.classList.contains('ottd-menusep'))
      .map(({ i }) => i);
    if (focusable.length === 0) return;

    switch (e.key) {
      case 'Escape':
        this.setOpen(null);
        return;
      case 'Home':
        this.focusIndex = focusable[0]!;
        break;
      case 'End':
        this.focusIndex = focusable[focusable.length - 1]!;
        break;
      case 'ArrowDown':
      case 'ArrowUp': {
        const dir = e.key === 'ArrowDown' ? 1 : -1;
        const at = focusable.indexOf(this.focusIndex);
        const next = (at + dir + focusable.length) % focusable.length;
        this.focusIndex = focusable[next]!;
        break;
      }
      case 'Enter':
      case ' ': {
        const btn = this.model.find((b) => b.id === this.openId);
        const item = btn?.menu?.[this.focusIndex];
        if (item && !item.separator) this.activate(item.id);
        return;
      }
    }
    this.render();
  };

  destroy(): void {
    document.removeEventListener('click', this.onDocClick);
    document.removeEventListener('keydown', this.onKeyDown, true);
    this.root.remove();
  }
}
