/**
 * Pixel widget engine — canvas overlay + pointer routing.
 * A single <canvas> above the three.js view (z-index 15) and below the HTML
 * overlay windows (z-index 22). The canvas never hit-tests: capture-phase
 * Pointer Event listeners on the *window* ask `setHitTest` whether a window
 * claims the point, and consume the event only then — so clicks elsewhere fall
 * through to the 3D viewport. Browser-tier (CDP smoke).
 *
 * U8 (spec 54 §1): Pointer Events, so touch and pen drive the window stack
 * through the same path as the mouse; `touch-action: none` stops the browser
 * claiming a drag as a scroll gesture.
 */

export interface PixPointer {
  type: 'down' | 'up' | 'move';
  x: number;
  y: number;
  button: number;
  /** V5: ctrl-click is a distinct action upstream (transparency lock). */
  ctrl: boolean;
  shift: boolean;
}

export type PixWheel = (x: number, y: number, deltaY: number) => void;

export class PixCanvas {
  readonly canvas: HTMLCanvasElement;
  readonly ctx: CanvasRenderingContext2D;
  private handlers: Array<(e: PixPointer) => void> = [];
  private wheelHandlers: PixWheel[] = [];
  private hitTest: (x: number, y: number) => boolean = () => false;
  /**
   * U1: while a drag is in progress the canvas keeps the pointer even once the
   * cursor leaves the window's rect — otherwise the per-move pointer-events
   * toggle drops the capture mid-drag and the window sticks to its own edge.
   */
  private captured = false;

  constructor(parent: HTMLElement) {
    this.canvas = document.createElement('canvas');
    this.canvas.id = 'ui-pix';
    Object.assign(this.canvas.style, {
      position: 'absolute',
      left: '0',
      top: '0',
      zIndex: '15',
      // U8: permanently transparent to hit-testing — the window-level capture
      // listeners below decide what the pix UI claims.
      pointerEvents: 'none',
      touchAction: 'none', // the browser must not steal drags as scrolls
    } as CSSStyleDeclaration);
    parent.appendChild(this.canvas);
    this.ctx = this.canvas.getContext('2d')!;
    this.resize();
    window.addEventListener('resize', () => this.resize());

    // Capture the pointer only over claimed (window) regions — or anywhere at
    // all while a drag is running (U1). U8 (spec 54 §1): pointer events, so a
    // touch drives the windows exactly as a mouse does.
    // U8 (spec 54 §1): pointer routing moved off the canvas element onto the
    // window, in the capture phase.
    //
    // The old scheme toggled the canvas's own `pointer-events` on every
    // pointermove and let the canvas receive the event. That works for a mouse,
    // which always moves before it clicks — but a *tap* produces no move, so
    // the toggle had never run for that position and the canvas was still
    // `none` when the tap landed. Toggling it from a capture-phase `pointerdown`
    // does not help either: the browser picks the event target before any
    // listener runs, so the flag only takes effect from the *next* event.
    //
    // Listening on the window instead removes the ordering problem entirely:
    // we hit-test the point ourselves and consume the event when a window
    // claims it. The canvas stays `pointer-events: none` for good.
    const claims = (x: number, y: number): boolean => this.captured || this.hitTest(x, y);
    const forward = (type: PixPointer['type']) => (e: PointerEvent): void => {
      if (!claims(e.clientX, e.clientY)) return;
      for (const h of this.handlers) {
        h({ type, x: e.clientX, y: e.clientY, button: e.button, ctrl: e.ctrlKey, shift: e.shiftKey });
      }
      // Down/up are always consumed. A *move* is consumed only while a drag is
      // in progress (`captured`): that is what stops the camera panning under a
      // window being dragged, without swallowing the hover moves the viewport
      // needs — the tile picker feeds the build ghost and U3's coverage
      // preview off exactly those.
      if (type !== 'move' || this.captured) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener('pointerdown', forward('down'), true);
    window.addEventListener('pointermove', forward('move'), true);
    window.addEventListener('pointerup', forward('up'), true);
    window.addEventListener('pointercancel', forward('up'), true);
    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());

    // UI-I3: wheel over a claimed (window) region scrolls that window's list.
    this.canvas.addEventListener(
      'wheel',
      (e) => {
        if (!this.hitTest(e.clientX, e.clientY)) return;
        e.preventDefault();
        e.stopPropagation();
        for (const h of this.wheelHandlers) h(e.clientX, e.clientY, e.deltaY);
      },
      { passive: false },
    );
  }

  /** Predicate deciding whether a screen point belongs to the pixel UI. */
  setHitTest(fn: (x: number, y: number) => boolean): void {
    this.hitTest = fn;
  }

  /** U1: hold (or release) the pointer for the duration of a drag. */
  setCapture(on: boolean): void {
    this.captured = on;
    if (on) this.canvas.style.pointerEvents = 'auto';
  }

  onPointer(cb: (e: PixPointer) => void): void {
    this.handlers.push(cb);
  }

  onWheel(cb: PixWheel): void {
    this.wheelHandlers.push(cb);
  }

  clear(): void {
    this.ctx.clearRect(0, 0, this.width, this.height);
  }

  resize(): void {
    const dpr = window.devicePixelRatio || 1;
    this.canvas.width = Math.floor(window.innerWidth * dpr);
    this.canvas.height = Math.floor(window.innerHeight * dpr);
    this.canvas.style.width = `${window.innerWidth}px`;
    this.canvas.style.height = `${window.innerHeight}px`;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  get width(): number {
    return window.innerWidth;
  }
  get height(): number {
    return window.innerHeight;
  }
}
