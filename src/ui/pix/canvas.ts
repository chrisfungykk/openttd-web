/**
 * Pixel widget engine — canvas overlay + pointer routing.
 * A single <canvas> above the three.js view (z-index 15) and below the HTML
 * overlay windows (z-index 22). Pointer-events are toggled per-move: the canvas
 * only captures the pointer over regions a window claims (via setHitTest), so
 * clicks elsewhere fall through to the 3D viewport. Browser-tier (CDP smoke).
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
      pointerEvents: 'none',
    } as CSSStyleDeclaration);
    parent.appendChild(this.canvas);
    this.ctx = this.canvas.getContext('2d')!;
    this.resize();
    window.addEventListener('resize', () => this.resize());

    // Capture the pointer only over claimed (window) regions — or anywhere at
    // all while a drag is running (U1).
    window.addEventListener(
      'mousemove',
      (e) => {
        this.canvas.style.pointerEvents =
          this.captured || this.hitTest(e.clientX, e.clientY) ? 'auto' : 'none';
      },
      true,
    );

    const forward = (type: PixPointer['type']) => (e: MouseEvent) => {
      for (const h of this.handlers) {
        h({ type, x: e.clientX, y: e.clientY, button: e.button, ctrl: e.ctrlKey, shift: e.shiftKey });
      }
      if (type !== 'move') {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    this.canvas.addEventListener('mousedown', forward('down'));
    this.canvas.addEventListener('mouseup', forward('up'));
    this.canvas.addEventListener('mousemove', forward('move'));
    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    // A mouseup outside the canvas still has to end the drag.
    window.addEventListener('mouseup', (e) => {
      if (!this.captured) return;
      forward('up')(e);
    });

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
