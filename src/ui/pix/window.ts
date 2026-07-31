/**
 * Pixel widget engine — window base + manager.
 * PixWindow lays out an NWidgetPart tree at its origin, draws a caption bar +
 * bevelled body, routes clicks by hit-test (widget.cpp GetWidgetFromPos rule),
 * and supports title-bar drag. PixWindowManager stacks windows, raises on focus,
 * and drives them from PixCanvas pointer events. Spec 30-widgets §7,8.
 */

import { computeSmallestSize, assignLayout } from './layout';
import type { NWidgetPart, ResolvedWidget } from './types';
import { drawBevel, drawText } from './draw';
import { renderWidget } from './widget';
import type { PixCanvas, PixPointer } from './canvas';

const TITLE_H = 16;
const TITLE_COLOUR = '#2a3644';
const BODY_COLOUR = '#1e2733';

let nextWindowSeq = 1;

export interface PixWindowOpts {
  title: string;
  x: number;
  y: number;
  colour?: string;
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
  private leaves: ResolvedWidget[] = [];
  private clickHandlers = new Map<number, () => void>();
  /** UI-I3: click handlers that also receive the click's widget-local coords. */
  private clickAtHandlers = new Map<number, (localX: number, localY: number) => void>();
  /**
   * V5: click handlers that also see the modifier keys — upstream routes
   * ctrl-click to a different action on several widgets (`_ctrl_pressed`,
   * transparency_gui.cpp:76).
   */
  private clickModHandlers = new Map<number, (mods: PixClickMods) => void>();
  /** UI-I3: widgets that respond to a press-drag (e.g. a scrollbar thumb). */
  private dragHandlers = new Map<number, (localY: number) => void>();

  constructor(root: NWidgetPart, opts: PixWindowOpts) {
    this.root = root;
    this.title = opts.title;
    this.x = opts.x;
    this.y = opts.y;
    this.colour = opts.colour ?? BODY_COLOUR;
    this.key = `pixwin-${nextWindowSeq++}`;
    this.relayout();
  }

  private relayout(): void {
    const s = computeSmallestSize(this.root);
    this.w = s.w;
    this.h = s.h + TITLE_H;
    this.leaves = assignLayout(this.root, this.x, this.y + TITLE_H, s.w, s.h);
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

  /** UI-I3: register a press-drag handler for a widget (localY within the widget). */
  onDrag(id: number, cb: (localY: number) => void): void {
    this.dragHandlers.set(id, cb);
  }

  hasDrag(id: number): boolean {
    return this.dragHandlers.has(id);
  }

  handleClick(id: number, localX = 0, localY = 0, ctrl = false, shift = false): void {
    this.clickHandlers.get(id)?.();
    this.clickAtHandlers.get(id)?.(localX, localY);
    this.clickModHandlers.get(id)?.({ ctrl, shift, localX, localY });
  }

  handleDrag(id: number, localY: number): void {
    this.dragHandlers.get(id)?.(localY);
  }

  moveTo(x: number, y: number): void {
    this.x = x;
    this.y = y;
    this.relayout();
  }

  close(): void {
    this.closed = true;
  }

  draw(ctx: CanvasRenderingContext2D): void {
    drawBevel(ctx, this.x, this.y, this.w, this.h, 'raised', this.colour);
    drawBevel(ctx, this.x, this.y, this.w, TITLE_H, 'raised', TITLE_COLOUR);
    drawText(ctx, this.x + 2, this.y, this.w - 4, TITLE_H, this.title, 'left', '#e8eef5');
    for (const l of this.leaves) renderWidget(ctx, l);
    this.postDraw?.(ctx, this);
  }
}

export class PixWindowManager {
  readonly windows: PixWindow[] = [];
  private dragging: { win: PixWindow; dx: number; dy: number } | null = null;
  /** UI-I3: an in-progress widget drag (scrollbar thumb). */
  private widgetDrag: { win: PixWindow; id: number } | null = null;

  constructor(private pix: PixCanvas) {
    pix.setHitTest((x, y) => this.windows.some((w) => !w.closed && w.containsPoint(x, y)));
    pix.onPointer((e) => this.onPointer(e));
    pix.onWheel((x, y, dy) => {
      const w = this.topAt(x, y);
      if (w) w.onWheel?.(dy);
    });
  }

  add(w: PixWindow): PixWindow {
    this.windows.push(w);
    return w;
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

  private onPointer(e: PixPointer): void {
    if (e.type === 'down') {
      const w = this.topAt(e.x, e.y);
      if (!w) return;
      this.raise(w);
      if (e.button === 0 && w.inTitleBar(e.x, e.y)) {
        this.dragging = { win: w, dx: e.x - w.x, dy: e.y - w.y };
        return;
      }
      if (e.button === 0) {
        const id = w.hitTest(e.x, e.y);
        if (id !== undefined) {
          const rect = w.widgetRect(id);
          const lx = e.x - (rect?.x ?? 0);
          const ly = e.y - (rect?.y ?? 0);
          // UI-I3: a press on a drag widget (scrollbar) starts a thumb drag;
          // otherwise it's a click (which may still carry local coords).
          if (w.hasDrag(id)) {
            this.widgetDrag = { win: w, id };
            w.handleDrag(id, ly);
          } else {
            w.handleClick(id, lx, ly, e.ctrl, e.shift);
          }
        }
      }
    } else if (e.type === 'move') {
      if (this.dragging) {
        this.dragging.win.moveTo(e.x - this.dragging.dx, e.y - this.dragging.dy);
      } else if (this.widgetDrag) {
        const { win, id } = this.widgetDrag;
        const rect = win.widgetRect(id);
        win.handleDrag(id, e.y - (rect?.y ?? 0));
      }
    } else if (e.type === 'up') {
      this.dragging = null;
      this.widgetDrag = null;
    }
  }

  /**
   * UI-I1: re-run each open window's live-refresh provider (rebuild leaves from
   * current sim state). Throttled by the caller to the game-day boundary.
   */
  refresh(): void {
    for (const w of this.windows) if (!w.closed) w.refresh?.();
  }

  /** Redraw all open windows. Call once per frame. */
  draw(): void {
    this.pix.clear();
    for (const w of this.windows) {
      if (!w.closed) w.draw(this.pix.ctx);
    }
  }
}
