/**
 * Pointer gesture model (U8, spec 54 §2) — pure.
 *
 * No upstream source: OpenTTD is mouse-and-keyboard only. This is the state
 * machine over active pointer contacts that turns one-finger drags into pans
 * and two-finger pinches into zooms, plus the tap classifier that lets a touch
 * user click a widget without it reading as a zero-length drag.
 */

export interface Contact {
  id: number;
  x: number;
  y: number;
}

/** Scale change below this is treated as two still fingers (spec 54 §2). */
export const PINCH_DEADZONE = 0.02;
/** A contact that moved less than this and left quickly is a tap. */
export const TAP_SLOP = 8;
export const TAP_MS = 250;

export type GesturePhase = 'idle' | 'drag' | 'pinch';

/** What a `move` produced. `null` fields mean "nothing to apply". */
export interface GestureUpdate {
  phase: GesturePhase;
  /** Drag delta since the previous move, in px. */
  dx: number;
  dy: number;
  /**
   * Pinch scale relative to the *start* of the pinch (not the previous move) —
   * >1 is fingers apart. `1` when not pinching.
   */
  scale: number;
}

const dist = (a: Contact, b: Contact): number => Math.hypot(a.x - b.x, a.y - b.y);
const mid = (a: Contact, b: Contact): { x: number; y: number } =>
  ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

export class GestureTracker {
  private contacts = new Map<number, Contact>();
  private lastX = 0;
  private lastY = 0;
  /** Distance between the two contacts when the pinch began. */
  private startDist = 0;
  private downAt = 0;
  private downX = 0;
  private downY = 0;
  private moved = 0;

  get phase(): GesturePhase {
    const n = this.contacts.size;
    if (n === 0) return 'idle';
    return n === 1 ? 'drag' : 'pinch';
  }

  get count(): number {
    return this.contacts.size;
  }

  /** Contact added. Returns the phase after the change. */
  down(c: Contact, now = 0): GesturePhase {
    this.contacts.set(c.id, { ...c });
    if (this.contacts.size === 1) {
      this.lastX = c.x;
      this.lastY = c.y;
      this.downAt = now;
      this.downX = c.x;
      this.downY = c.y;
      this.moved = 0;
    } else if (this.contacts.size === 2) {
      // 1 → 2 starts a pinch: record the baseline distance and midpoint. The
      // pan in progress simply ends; it has already been applied move by move.
      const [a, b] = [...this.contacts.values()];
      this.startDist = Math.max(1, dist(a!, b!));
      const m = mid(a!, b!);
      this.lastX = m.x;
      this.lastY = m.y;
    }
    return this.phase;
  }

  /** Contact moved. Returns the deltas to apply. */
  move(c: Contact): GestureUpdate {
    if (!this.contacts.has(c.id)) return { phase: this.phase, dx: 0, dy: 0, scale: 1 };
    this.contacts.set(c.id, { ...c });
    const n = this.contacts.size;

    if (n === 1) {
      const dx = c.x - this.lastX;
      const dy = c.y - this.lastY;
      this.lastX = c.x;
      this.lastY = c.y;
      this.moved = Math.max(this.moved, Math.hypot(c.x - this.downX, c.y - this.downY));
      return { phase: 'drag', dx, dy, scale: 1 };
    }

    if (n >= 2) {
      const [a, b] = [...this.contacts.values()];
      const d = Math.max(1, dist(a!, b!));
      // Relative to the pinch *start*, so a long gesture cannot accumulate
      // per-move rounding drift (spec 54 §2).
      let scale = d / this.startDist;
      if (Math.abs(scale - 1) < PINCH_DEADZONE) scale = 1;
      const m = mid(a!, b!);
      const dx = m.x - this.lastX;
      const dy = m.y - this.lastY;
      this.lastX = m.x;
      this.lastY = m.y;
      return { phase: 'pinch', dx, dy, scale };
    }

    return { phase: this.phase, dx: 0, dy: 0, scale: 1 };
  }

  /**
   * Contact removed. Returns whether the gesture was a **tap** (a short, still
   * single contact) so the caller can route it as a click.
   */
  up(id: number, now = 0): { phase: GesturePhase; tap: boolean } {
    const had = this.contacts.get(id);
    this.contacts.delete(id);
    const tap = had !== undefined
      && this.contacts.size === 0
      && this.moved <= TAP_SLOP
      && (now - this.downAt) <= TAP_MS;

    if (this.contacts.size === 1) {
      // 2 → 1 ends the pinch and re-bases the drag on the surviving contact.
      // Without this its next move reports a delta from a position it never
      // held, and the view jumps by the gap between the two fingers.
      const rest = [...this.contacts.values()][0]!;
      this.lastX = rest.x;
      this.lastY = rest.y;
    }
    return { phase: this.phase, tap };
  }

  /** Drop every contact (pointer cancel / window blur). */
  clear(): void {
    this.contacts.clear();
  }
}

// ---- responsive layout (spec 54 §4) -------------------------------------

export type LayoutMode = 'wide' | 'tablet' | 'narrow';

export const TABLET_BREAKPOINT = 700;
export const WIDE_BREAKPOINT = 1100;

/** Classify a viewport width. */
export function layoutMode(width: number): LayoutMode {
  if (width >= WIDE_BREAKPOINT) return 'wide';
  if (width >= TABLET_BREAKPOINT) return 'tablet';
  return 'narrow';
}

/** Below the narrow breakpoint the menubar collapses into a sheet. */
export function menubarCollapsed(width: number): boolean {
  return layoutMode(width) === 'narrow';
}

/** Menu labels are hidden below the wide breakpoint (icons only). */
export function menuLabelsHidden(width: number): boolean {
  return layoutMode(width) !== 'wide';
}
