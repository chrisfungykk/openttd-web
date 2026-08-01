/**
 * Bottom status bar + pause/speed control state.
 *
 * Phase C moved the top build/window strip to the unified menubar (menubar.ts).
 * U1 (spec 47 §6) retired the second window system this file used to host — the
 * six HTML windows (Finances / Vehicles / Industries / Towns / Stations / Map)
 * are all pix windows now, so `WindowManager` and its CSS are gone. What remains
 * is the status bar (upstream's `WC_STATUS_BAR`) and the pause/speed state the
 * menubar drives. Styling lives in the design-system stylesheet (theme.ts).
 */

import { Simulation } from '../sim/simulation';

export interface ToolbarControls {
  paused: boolean;
  /** Game speed multiplier (1 / 2 / 4). */
  speed: number;
}

/** Short month names, shared with U7's newspaper dateline. */
export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const money = (n: number): string =>
  `${n < 0 ? '-' : ''}£${Math.abs(Math.round(n)).toLocaleString('en-GB')}`;

export class Toolbar {
  readonly controls: ToolbarControls = { paused: false, speed: 1 };
  private statusEl!: HTMLElement;
  /** Phase C: the menubar registers here so its pause/speed glyphs stay in sync. */
  private controlsCb: (() => void) | null = null;

  constructor(parent: HTMLElement, private sim: Simulation) {
    this.buildStatusBar(parent);
  }

  /** Phase C: menubar registers a callback fired when paused/speed change. */
  onControlsChange(cb: () => void): void {
    this.controlsCb = cb;
  }

  private buildStatusBar(parent: HTMLElement): void {
    const s = document.createElement('div');
    s.className = 'ottd-status';
    s.innerHTML =
      `<div class="seg left"><span class="date">—</span></div>` +
      `<div class="seg center"><span class="money pos">£0</span></div>` +
      `<div class="seg right"><span class="chip"><span class="dot"></span><span class="run">running</span></span>` +
      `<span class="co">Player Co.</span><span class="fps">0 fps</span></div>`;
    parent.appendChild(s);
    this.statusEl = s;
  }

  togglePause(): void {
    this.controls.paused = !this.controls.paused;
    this.controlsCb?.();
  }

  cycleSpeed(): void {
    this.controls.speed = this.controls.speed >= 4 ? 1 : this.controls.speed * 2;
    this.controlsCb?.();
  }

  /** Cheap per-frame status update. */
  updateStatus(fps: number): void {
    const s = this.sim.state;
    const e = s.economy;
    const day = String(e.day + 1).padStart(2, '0');
    const q = (sel: string): HTMLElement => this.statusEl.querySelector(sel) as HTMLElement;
    q('.date').textContent = `${day} ${MONTHS[e.month] ?? ''} ${e.year}`;
    const m = q('.money');
    m.textContent = money(s.money);
    m.classList.toggle('pos', s.money >= 0);
    m.classList.toggle('neg', s.money < 0);
    q('.fps').textContent = `${fps} fps`;
    const run = q('.run');
    run.textContent = this.controls.paused
      ? 'paused'
      : this.controls.speed > 1
        ? `${this.controls.speed}× fast`
        : 'running';
    q('.chip .dot').style.background = this.controls.paused ? 'var(--amber)' : 'var(--go)';
  }
}
