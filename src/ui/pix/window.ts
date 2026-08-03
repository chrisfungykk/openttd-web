/**
 * Pixel widget engine — window base + manager.
 * PixWindow lays out an NWidgetPart tree at its origin, draws a caption bar with
 * chrome boxes (close / shade / defsize / sticky / resize) + a bevelled body,
 * routes clicks by hit-test (widget.cpp GetWidgetFromPos rule), and supports
 * title-bar drag and corner resize. PixWindowManager stacks windows, raises on
 * focus, drives them from PixCanvas pointer events, owns the dropdown popup and
 * the hover tooltip. Specs 30-widgets §7,8 and 47-window-system.
 */

import { computeSmallestSize, assignLayout } from './layout';
import type { NWidgetPart, ResolvedWidget } from './types';
import { drawBevel, drawText } from './draw';
import { renderWidget } from './widget';
import type { PixCanvas, PixPointer } from './canvas';
import {
  chromeBoxes, chromeAt, captionTextX, captionTextW,
  CHROME_CLOSE, CHROME_SHADE, CHROME_DEFSIZE, CHROME_STICKY, CHROME_RESIZE,
  TITLE_H, type ChromeBox,
} from './chrome';
import { autoPlace, clampCaption, type Rect, type Screen } from './placement';
import { loadGeometry, saveGeometry, clearGeometry } from './window_store';
import { PixDropdown, type DropdownItem } from './dropdown';
import {
  HoverTracker, tooltipSize, tooltipPosition, drawTooltip,
} from './tooltip';

export { TITLE_H };

const TITLE_COLOUR = '#2a3644';
const TITLE_COLOUR_STICKY = '#37455a';
const BODY_COLOUR = '#1e2733';

let nextWindowSeq = 1;

export interface PixWindowOpts {
  title: string;
  /** Explicit position. Omit (or pass 'auto') to auto-place — spec 47 §2. */
  x?: number | 'auto';
  y?: number | 'auto';
  colour?: string;
  /**
   * Stable key for geometry persistence (spec 47 §3). Windows without one are
   * transient and never persist.
   */
  persistKey?: string;
  /** Content can grow: enables the resize grip. */
  resizable?: boolean;
}

/** V5: modifier state carried alongside a widget click (`_ctrl_pressed`). */
export interface PixClickMods {
  ctrl: boolean;
  shift: boolean;
  /** Click position within the widget. */
  localX: number;
  localY: number;
}

export class PixWindow {
  readonly key: string;
  root: NWidgetPart;
  title: string;
  x: number;
  y: number;
  w = 0;
  h = 0;
  colour: string;
  closed = false;
  /** U1: pinned — skipped by closeAll (window.cpp:3045, :3344). */
  sticky = false;
  /** U1: rolled up to just the caption (window.cpp:1023-1042). */
  shaded = false;
  /** U1: the resize grip is only offered when the layout can grow. */
  resizable: boolean;
  readonly persistKey: string | undefined;
  /** Optional custom draw pass, run after the widget leaves (e.g. a chart). */
  postDraw?: ((ctx: CanvasRenderingContext2D, win: PixWindow) => void) | undefined;
  /**
   * UI-I1 live-window hook: recompute the content tree from fresh sim state.
   * Set by the opener; called by PixWindowManager.refresh() on the day boundary
   * (OTTD OnPaint/OnInvalidateData re-read state each draw tick).
   */
  refresh?: () => void;
  /** UI-I3: wheel over this window (deltaY sign scrolls a list). */
  onWheel?: ((deltaY: number) => void) | undefined;
  /** U1: fired after a resize so the opener can re-derive row capacity. */
  onResize?: ((w: number, h: number) => void) | undefined;
  /** Set when the opener asked for automatic placement (spec 47 §2). */
  autoPlaceWanted = false;
  private leaves: ResolvedWidget[] = [];
  /** Smallest content size — the floor for any resize (widget.cpp:2110). */
  private smallestW = 0;
  private smallestH = 0;
  /**
   * User-chosen outer size from a resize-grip drag (upstream pref_width /
   * pref_height, window_gui.h:187-188). 0 = unset; survives content rebuilds so
   * a live refresh cannot undo a resize.
   */
  private userW = 0;
  private userH = 0;
  /** Outer height before shading (upstream unshaded_size, window.cpp:1030). */
  private unshadedH = 0;
  private clickHandlers = new Map<number, () => void>();
  /** UI-I3: click handlers that also receive the click's widget-local coords. */
  private clickAtHandlers = new Map<number, (localX: number, localY: number) => void>();
  /**
   * V5: click handlers that also see the modifier keys — upstream routes
   * ctrl-click to a different action on several widgets (`_ctrl_pressed`,
   * transparency_gui.cpp:76).
   */
  private clickModHandlers = new Map<number, (mods: PixClickMods) => void>();
  /**
   * UI-I3: widgets that respond to a press-drag (e.g. a scrollbar thumb).
   * U1 adds the local X so a 2D body (the smallmap) can drag-scroll too.
   */
  private dragHandlers = new Map<number, (localY: number, localX: number) => void>();
  /** R7 (spec 106 §4): widgets that act on the *release* — a drag-and-drop. */
  private dropHandlers = new Map<number, (localY: number, localX: number) => void>();
  /** U1: dropdown providers per widget id (spec 47 §4). */
  private dropdowns = new Map<number, () => PixDropdownSpec>();
  /** U1: tooltip text per widget id (spec 47 §5). */
  private tooltips = new Map<number, string>();

  constructor(root: NWidgetPart, opts: PixWindowOpts) {
    this.root = root;
    this.title = opts.title;
    this.colour = opts.colour ?? BODY_COLOUR;
    this.resizable = opts.resizable ?? false;
    this.persistKey = opts.persistKey;
    this.key = `pixwin-${nextWindowSeq++}`;
    // Position is finalised by the manager on add() (auto-place needs to know
    // the other windows); until then keep any explicit coordinates.
    this.x = typeof opts.x === 'number' ? opts.x : 0;
    this.y = typeof opts.y === 'number' ? opts.y : 0;
    this.autoPlaceWanted = opts.x === undefined || opts.x === 'auto';
    this.relayout();
  }

  /**
   * Recompute the smallest size from the content tree, apply any user size on
   * top of it, and re-run the layout. Shaded windows keep their outer height at
   * the caption and lay out nothing.
   */
  private relayout(): void {
    const s = computeSmallestSize(this.root);
    this.smallestW = s.w;
    this.smallestH = s.h;
    this.w = Math.max(s.w, this.userW);
    this.unshadedH = Math.max(s.h + TITLE_H, this.userH);
    this.h = this.shaded ? TITLE_H : this.unshadedH;
    this.leaves = this.shaded
      ? []
      : assignLayout(this.root, this.x, this.y + TITLE_H, this.w, this.h - TITLE_H);
  }

  /**
   * UI-I1: replace the content tree (and optional custom draw pass) with a
   * freshly-built one, then re-layout in place (position preserved, size
   * recomputed). `postDraw` is always reassigned — pass undefined to clear a
   * chart pass when a series empties out.
   */
  applyContent(
    root: NWidgetPart,
    postDraw?: (ctx: CanvasRenderingContext2D, win: PixWindow) => void,
  ): void {
    this.root = root;
    this.postDraw = postDraw;
    // The user size (if any) survives — a live refresh must not undo a resize.
    this.relayout();
  }

  widgetRect(id: number): ResolvedWidget | undefined {
    return this.leaves.find((l) => l.id === id);
  }

  containsPoint(px: number, py: number): boolean {
    return px >= this.x && px < this.x + this.w && py >= this.y && py < this.y + this.h;
  }

  inTitleBar(px: number, py: number): boolean {
    return (
      py >= this.y && py < this.y + TITLE_H && px >= this.x && px < this.x + this.w
    );
  }

  /** U1: the chrome boxes at the window's current geometry (spec 47 §1). */
  chrome(): ChromeBox[] {
    return chromeBoxes(this.x, this.y, this.w, this.h, {
      resizable: this.resizable,
      shaded: this.shaded,
      sticky: this.sticky,
    });
  }

  /** Widget id under a point, or undefined (GetWidgetFromPos + IsInsideBS). */
  hitTest(px: number, py: number): number | undefined {
    if (!this.containsPoint(px, py)) return undefined;
    for (const l of this.leaves) {
      if (
        l.id !== undefined &&
        px >= l.x &&
        px < l.x + l.w &&
        py >= l.y &&
        py < l.y + l.h
      ) {
        return l.id;
      }
    }
    return undefined;
  }

  onClick(id: number, cb: () => void): void {
    this.clickHandlers.set(id, cb);
  }

  /** UI-I3: register a click handler that receives widget-local coords (row hit-test). */
  onClickAt(id: number, cb: (localX: number, localY: number) => void): void {
    this.clickAtHandlers.set(id, cb);
  }

  /** V5: register a click handler that also receives the modifier keys. */
  onClickMod(id: number, cb: (mods: PixClickMods) => void): void {
    this.clickModHandlers.set(id, cb);
  }

  /** UI-I3: register a press-drag handler for a widget (widget-local coords). */
  onDrag(id: number, cb: (localY: number, localX: number) => void): void {
    this.dragHandlers.set(id, cb);
  }

  /**
   * U1: make a widget open a dropdown popup instead of firing a click handler
   * (spec 47 §4). The provider is called at click time so the item list and the
   * current selection are always fresh.
   */
  onDropdown(id: number, provider: () => PixDropdownSpec): void {
    this.dropdowns.set(id, provider);
  }

  dropdownFor(id: number): (() => PixDropdownSpec) | undefined {
    return this.dropdowns.get(id);
  }

  /** U1: register hover text for a widget (spec 47 §5). */
  setTooltip(id: number, text: string): void {
    this.tooltips.set(id, text);
  }

  tooltipFor(id: number): string | undefined {
    return this.tooltips.get(id);
  }

  hasDrag(id: number): boolean {
    return this.dragHandlers.has(id);
  }

  handleClick(id: number, localX = 0, localY = 0, ctrl = false, shift = false): void {
    this.clickHandlers.get(id)?.();
    this.clickAtHandlers.get(id)?.(localX, localY);
    this.clickModHandlers.get(id)?.({ ctrl, shift, localX, localY });
  }

  handleDrag(id: number, localY: number, localX = 0): void {
    this.dragHandlers.get(id)?.(localY, localX);
  }

  /**
   * R7 (spec 106 §4): register the *end* of a widget drag — the drop.
   *
   * `onDrag` fires continuously while the pointer moves, which is what a
   * scrollbar thumb wants. A depot matrix wants the opposite: nothing happens
   * until the button comes up, and then one thing happens, at the row under the
   * pointer (`OnDragDrop`, depot_gui.cpp:1070). A drag that fired per-move
   * would reorder the consist once per pixel.
   *
   * Coordinates are widget-local, matching `onDrag`/`onClickAt`. A drop outside
   * the widget reports coordinates outside its rect rather than being
   * swallowed, so the handler can decide whether "dropped on nothing" means
   * cancel (it usually does) or something else.
   */
  onDrop(id: number, cb: (localY: number, localX: number) => void): void {
    this.dropHandlers.set(id, cb);
  }

  hasDrop(id: number): boolean {
    return this.dropHandlers.has(id);
  }

  handleDrop(id: number, localY: number, localX = 0): void {
    this.dropHandlers.get(id)?.(localY, localX);
  }

  moveTo(x: number, y: number): void {
    this.x = x;
    this.y = y;
    this.relayout();
  }

  /**
   * U1: resize to a new outer size (ResizeWindow, window.cpp:2099-2133) —
   * never below the smallest layout size, then re-run the layout so `fill`
   * widgets grow into the surplus (spec 30 §3).
   */
  resizeTo(w: number, h: number): void {
    if (this.shaded) return;
    this.userW = Math.max(this.smallestW, Math.round(w));
    this.userH = Math.max(this.smallestH + TITLE_H, Math.round(h));
    this.relayout();
    this.onResize?.(this.w, this.h);
  }

  /**
   * U1: shade / unshade (Window::SetShaded, window.cpp:1023-1042). Shading rolls
   * the window up to just the caption, remembering the unshaded height.
   */
  setShaded(shaded: boolean): void {
    if (this.shaded === shaded) return;
    this.shaded = shaded;
    this.relayout();
  }

  /**
   * U1: back to the authored (smallest) size — our reading of the defsize box
   * (window.cpp:698-722), which upstream uses to restore the desc default.
   */
  resetSize(): void {
    this.userW = 0;
    this.userH = 0;
    this.shaded = false;
    this.relayout();
  }

  close(): void {
    this.closed = true;
  }

  draw(ctx: CanvasRenderingContext2D): void {
    drawBevel(ctx, this.x, this.y, this.w, this.h, 'raised', this.colour);
    drawBevel(
      ctx, this.x, this.y, this.w, TITLE_H, 'raised',
      this.sticky ? TITLE_COLOUR_STICKY : TITLE_COLOUR,
    );
    drawText(
      ctx, captionTextX(this.x), this.y, captionTextW(this.w), TITLE_H,
      this.title, 'left', '#e8eef5',
    );
    for (const b of this.chrome()) {
      drawBevel(ctx, b.x, b.y, b.w, b.h, 'raised', '#37475c');
      drawText(ctx, b.x, b.y, b.w, b.h, b.glyph, 'center', '#dbe6f2', 0);
    }
    if (this.shaded) return;
    for (const l of this.leaves) renderWidget(ctx, l);
    this.postDraw?.(ctx, this);
  }
}

/** What a dropdown-enabled widget offers when clicked (spec 47 §4). */
export interface PixDropdownSpec {
  items: DropdownItem[];
  /** Index of the current selection, or -1. */
  selected: number;
  onSelect: (value: number | string, index: number) => void;
}

export class PixWindowManager {
  readonly windows: PixWindow[] = [];
  private dragging: { win: PixWindow; dx: number; dy: number } | null = null;
  /** UI-I3: an in-progress widget drag (scrollbar thumb). */
  private widgetDrag: { win: PixWindow; id: number } | null = null;
  /** R7 (spec 106 §4): the widget a drag-and-drop gesture started on. */
  private widgetDrop: { win: PixWindow; id: number } | null = null;
  /** U1: an in-progress corner resize. */
  private resizing: { win: PixWindow; dx: number; dy: number } | null = null;
  /** U1: the open dropdown popup, if any (spec 47 §4). */
  private dropdown: PixDropdown | null = null;
  /** U1: hover tracking for tooltips (spec 47 §5). */
  private hover = new HoverTracker();
  private hoverText = new Map<string, string>();
  /**
   * Screen metrics for placement. Set by the app so the toolbar/status bar
   * bands are respected (GetMainViewTop/Bottom, window.cpp:2139/:2153).
   */
  screen: Screen = { width: 1280, height: 720, toolbarY: 0, statusY: 720 };

  constructor(private pix: PixCanvas) {
    this.syncScreen();
    pix.setHitTest((x, y) => this.claims(x, y));
    pix.onPointer((e) => this.onPointer(e));
    pix.onWheel((x, y, dy) => {
      if (this.dropdown?.contains(x, y)) {
        this.dropdown.wheel(dy);
        return;
      }
      const w = this.topAt(x, y);
      if (w) w.onWheel?.(dy);
    });
    // Headless callers (the UI-I1 refresh oracle) construct a manager without a
    // DOM, so the resize listener is best-effort.
    if (typeof window !== 'undefined') {
      window.addEventListener('resize', () => this.syncScreen());
    }
  }

  /** Refresh the screen rect from the canvas; keep the chrome bands. */
  syncScreen(): void {
    const { toolbarY, statusY } = this.screen;
    this.screen = {
      width: this.pix.width,
      height: this.pix.height,
      toolbarY,
      statusY: Math.min(statusY, this.pix.height),
    };
  }

  /** Set the toolbar/status-bar bands (GetMainViewTop / GetMainViewBottom). */
  setChromeBands(toolbarY: number, statusBarH: number): void {
    this.screen = {
      width: this.pix.width,
      height: this.pix.height,
      toolbarY,
      statusY: Math.max(toolbarY, this.pix.height - statusBarH),
    };
  }

  /** True when the pixel UI owns this point (a window or the open popup). */
  private claims(x: number, y: number): boolean {
    if (this.dropdown?.contains(x, y)) return true;
    return this.windows.some((w) => !w.closed && w.containsPoint(x, y));
  }

  /**
   * Add a window: restore persisted geometry, else auto-place it, then clamp the
   * caption into view (spec 47 §2, §3).
   */
  add(w: PixWindow): PixWindow {
    const stored = w.persistKey ? loadGeometry(w.persistKey) : undefined;
    if (stored) {
      w.sticky = stored.sticky ?? false;
      if (stored.w !== undefined && stored.h !== undefined) w.resizeTo(stored.w, stored.h);
      if (stored.shaded) w.setShaded(true);
      const p = clampCaption(stored.x, stored.y, w.w, TITLE_H, this.screen);
      w.moveTo(p.x, p.y);
    } else if (w.autoPlaceWanted) {
      const rects: Rect[] = this.windows
        .filter((o) => !o.closed)
        .map((o) => ({ x: o.x, y: o.y, w: o.w, h: o.h }));
      const p = autoPlace(w.w, w.h, this.screen, rects);
      const c = clampCaption(p.x, p.y, w.w, TITLE_H, this.screen);
      w.moveTo(c.x, c.y);
    } else {
      const c = clampCaption(w.x, w.y, w.w, TITLE_H, this.screen);
      w.moveTo(c.x, c.y);
    }
    this.windows.push(w);
    return w;
  }

  /** Persist a window's geometry (drag-end, resize-end, shade, sticky). */
  private persist(w: PixWindow): void {
    if (!w.persistKey) return;
    saveGeometry(w.persistKey, {
      x: w.x, y: w.y, w: w.w, h: w.h, sticky: w.sticky, shaded: w.shaded,
    });
  }

  /**
   * Close every non-sticky window (upstream's mass-close skips sticky windows,
   * window.cpp:3045 / :3344).
   */
  closeAll(): void {
    for (const w of this.windows) if (!w.sticky) w.close();
    this.dropdown = null;
  }

  private topAt(x: number, y: number): PixWindow | null {
    for (let i = this.windows.length - 1; i >= 0; i--) {
      const w = this.windows[i];
      if (w && !w.closed && w.containsPoint(x, y)) return w;
    }
    return null;
  }

  private raise(w: PixWindow): void {
    const i = this.windows.indexOf(w);
    if (i >= 0 && i < this.windows.length - 1) {
      this.windows.splice(i, 1);
      this.windows.push(w);
    }
  }

  /** U1: open a dropdown popup under a widget (spec 47 §4). */
  openDropdown(win: PixWindow, id: number, spec: PixDropdownSpec): void {
    const rect = win.widgetRect(id);
    if (!rect || spec.items.length === 0) return;
    this.dropdown = new PixDropdown(
      { x: rect.x, y: rect.y, w: rect.w, h: rect.h },
      spec.items,
      this.screen,
      spec.selected,
      (value, index) => {
        this.dropdown = null;
        spec.onSelect(value, index);
        win.refresh?.();
      },
    );
  }

  closeDropdown(): void {
    this.dropdown = null;
  }

  /** U1: chrome-box click dispatch (DispatchLeftClickEvent, window.cpp:683-741). */
  private handleChrome(w: PixWindow, box: ChromeBox, ctrl: boolean): void {
    switch (box.id) {
      case CHROME_CLOSE:
        w.close();
        this.hover.cancel(); // the hovered box no longer exists
        if (w.persistKey) clearGeometry(w.persistKey);
        break;
      case CHROME_SHADE:
        w.setShaded(!w.shaded);
        this.persist(w);
        break;
      case CHROME_DEFSIZE:
        w.resetSize();
        if (w.persistKey) clearGeometry(w.persistKey);
        break;
      case CHROME_STICKY:
        w.sticky = !w.sticky;
        // Upstream ctrl-click makes the state the class default (window.cpp:738);
        // ours persists it against the window's key.
        if (ctrl || w.persistKey) this.persist(w);
        break;
      default:
        break;
    }
  }

  private onPointer(e: PixPointer): void {
    if (e.type === 'down') {
      // An open popup swallows the click: inside selects, outside dismisses
      // (upstream closes on focus loss, dropdown.cpp:141-146).
      if (this.dropdown) {
        const dd = this.dropdown;
        if (dd.contains(e.x, e.y)) {
          const idx = dd.itemAt(e.x, e.y);
          if (idx !== null) dd.onSelect(dd.items[idx]!.value, idx);
          return;
        }
        this.dropdown = null;
      }
      const w = this.topAt(e.x, e.y);
      if (!w) return;
      this.raise(w);
      this.hover.cancel();

      if (e.button === 2) {
        // Right-click closes non-sticky windows (RCC_YES_EXCEPT_STICKY,
        // window.cpp:778).
        if (!w.sticky) {
          w.close();
          if (w.persistKey) clearGeometry(w.persistKey);
        }
        return;
      }
      if (e.button !== 0) return;

      const box = chromeAt(w.chrome(), e.x, e.y);
      if (box) {
        if (box.id === CHROME_RESIZE) {
          this.resizing = { win: w, dx: e.x - (w.x + w.w), dy: e.y - (w.y + w.h) };
          this.pix.setCapture(true);
        } else {
          this.handleChrome(w, box, e.ctrl);
        }
        return;
      }
      if (w.inTitleBar(e.x, e.y)) {
        this.dragging = { win: w, dx: e.x - w.x, dy: e.y - w.y };
        this.pix.setCapture(true);
        return;
      }
      const id = w.hitTest(e.x, e.y);
      if (id !== undefined) {
        const provider = w.dropdownFor(id);
        if (provider) {
          this.openDropdown(w, id, provider());
          return;
        }
        const rect = w.widgetRect(id);
        const lx = e.x - (rect?.x ?? 0);
        const ly = e.y - (rect?.y ?? 0);
        // UI-I3: a press on a drag widget (scrollbar) starts a thumb drag;
        // otherwise it's a click (which may still carry local coords).
        // R7: a drop widget (the depot matrix) also captures the pointer, but
        // fires nothing until the release — see `onDrop`. It still gets its
        // click on press, because upstream's depot matrix both selects on click
        // and reorders on drop; the press is the selection.
        if (w.hasDrag(id)) {
          this.widgetDrag = { win: w, id };
          this.pix.setCapture(true);
          w.handleDrag(id, ly, lx);
        } else if (w.hasDrop(id)) {
          this.widgetDrop = { win: w, id };
          this.pix.setCapture(true);
          w.handleClick(id, lx, ly, e.ctrl, e.shift);
        } else {
          w.handleClick(id, lx, ly, e.ctrl, e.shift);
        }
      }
    } else if (e.type === 'move') {
      if (this.dragging) {
        const { win, dx, dy } = this.dragging;
        const p = clampCaption(e.x - dx, e.y - dy, win.w, TITLE_H, this.screen);
        win.moveTo(p.x, p.y);
      } else if (this.resizing) {
        const { win, dx, dy } = this.resizing;
        win.resizeTo(e.x - dx - win.x, e.y - dy - win.y);
      } else if (this.widgetDrag) {
        const { win, id } = this.widgetDrag;
        const rect = win.widgetRect(id);
        win.handleDrag(id, e.y - (rect?.y ?? 0), e.x - (rect?.x ?? 0));
      } else {
        this.trackHover(e.x, e.y);
      }
    } else if (e.type === 'up') {
      if (this.dragging) this.persist(this.dragging.win);
      if (this.resizing) this.persist(this.resizing.win);
      // R7: deliver the drop *before* clearing, at the release point — the row
      // the pointer is over now, not the one it started on.
      if (this.widgetDrop) {
        const { win, id } = this.widgetDrop;
        const rect = win.widgetRect(id);
        win.handleDrop(id, e.y - (rect?.y ?? 0), e.x - (rect?.x ?? 0));
      }
      if (this.dragging || this.resizing || this.widgetDrag || this.widgetDrop) {
        this.pix.setCapture(false);
      }
      this.dragging = null;
      this.widgetDrag = null;
      this.widgetDrop = null;
      this.resizing = null;
    }
  }

  /** U1: record what the pointer is over so `draw` can raise a tooltip. */
  private trackHover(x: number, y: number): void {
    if (this.dropdown) {
      this.dropdown.hover = this.dropdown.itemAt(x, y);
      this.hover.cancel();
      return;
    }
    const w = this.topAt(x, y);
    if (!w) {
      this.hover.move(x, y, null, performance.now());
      return;
    }
    const box = chromeAt(w.chrome(), x, y);
    let key: string | null = null;
    let text: string | undefined;
    if (box) {
      key = `${w.key}:c${box.id}`;
      text = box.tooltip;
    } else {
      const id = w.hitTest(x, y);
      if (id !== undefined) {
        text = w.tooltipFor(id);
        if (text !== undefined) key = `${w.key}:w${id}`;
      }
    }
    if (key !== null && text !== undefined) this.hoverText.set(key, text);
    this.hover.move(x, y, key, performance.now());
  }

  /**
   * UI-I1: re-run each open window's live-refresh provider (rebuild leaves from
   * current sim state). Throttled by the caller to the game-day boundary.
   */
  refresh(): void {
    for (const w of this.windows) if (!w.closed) w.refresh?.();
  }

  /**
   * D4 (spec 68 §5): drawn after the clear but before any window — full-screen
   * world overlays (the link-graph flow lines) belong under the UI, not over
   * it, the same layering upstream's viewport overlay has.
   */
  underlay: ((ctx: CanvasRenderingContext2D) => void) | null = null;

  /** Redraw all open windows, then the popup, then the tooltip. Once per frame. */
  draw(): void {
    this.pix.clear();
    this.underlay?.(this.pix.ctx);
    for (const w of this.windows) {
      if (!w.closed) w.draw(this.pix.ctx);
    }
    this.dropdown?.draw(this.pix.ctx);
    // The hovered window may have closed since the pointer last moved (a click
    // on its close box), so re-validate before the tooltip is raised.
    const cursor = this.hover.cursor;
    if (!this.claims(cursor.x, cursor.y)) this.hover.cancel();
    const key = this.hover.poll(performance.now());
    const text = key ? this.hoverText.get(key) : undefined;
    if (text) {
      const size = tooltipSize(text);
      const p = tooltipPosition(this.hover.cursor, size, this.screen);
      drawTooltip(this.pix.ctx, p.x, p.y, size);
    }
  }
}
