/**
 * Performance HUD (R1.8) — a small live instrument panel to verify the R1 memory
 * work: fps, sim vs render frame time, draw calls / triangles, three's
 * `renderer.info.memory` (geometries + textures — these should stay flat across
 * game days now the rail/road leak is fixed), JS heap (Chromium-only, guarded),
 * and live instance counts. Throttled to ≤4 Hz. Toggle with the toolbar button
 * or the `P` hotkey. Browser-tier (no vitest); styling uses the theme.ts tokens.
 */

export interface PerfStats {
  fps: number;
  simMs: number;
  renderMs: number;
  drawCalls: number;
  triangles: number;
  geometries: number;
  textures: number;
  heapMB: number | null;
  instances: string;
}

export class PerfHud {
  private el: HTMLDivElement;
  visible = false;
  private last = 0;

  constructor(parent: HTMLElement) {
    this.el = document.createElement('div');
    this.el.style.cssText =
      'position:fixed;top:56px;left:12px;z-index:40;display:none;min-width:184px;' +
      'padding:10px 12px;border-radius:10px;background:rgba(12,18,28,.82);' +
      'border:1px solid var(--line,#24303f);backdrop-filter:blur(8px);' +
      'font-family:var(--font-mono,monospace);font-size:11px;line-height:1.55;color:var(--ink,#cfe);' +
      'box-shadow:0 8px 28px rgba(0,0,0,.4);pointer-events:none';
    parent.appendChild(this.el);
  }

  toggle(): void {
    this.visible = !this.visible;
    this.el.style.display = this.visible ? 'block' : 'none';
  }

  update(s: PerfStats, now: number): void {
    if (!this.visible || now - this.last < 250) return; // ≤4 Hz
    this.last = now;
    const row = (k: string, v: string, warn = false): string =>
      `<div style="display:flex;justify-content:space-between;gap:14px">` +
      `<span style="color:var(--ink-faint,#7c8aa0)">${k}</span>` +
      `<span style="color:${warn ? 'var(--amber,#f2b134)' : 'var(--ink,#cfe)'}">${v}</span></div>`;
    this.el.innerHTML =
      `<div style="font-family:var(--font-display,sans-serif);letter-spacing:1px;text-transform:uppercase;` +
      `font-size:10px;color:var(--go,#3ddc84);margin-bottom:6px">Perf</div>` +
      row('fps', String(s.fps), s.fps < 30) +
      row('sim', `${s.simMs.toFixed(1)} ms`) +
      row('render', `${s.renderMs.toFixed(1)} ms`) +
      row('draws', String(s.drawCalls)) +
      row('tris', s.triangles.toLocaleString('en-GB')) +
      row('geometries', String(s.geometries)) +
      row('textures', String(s.textures)) +
      row('heap', s.heapMB === null ? 'n/a' : `${s.heapMB} MB`) +
      `<div style="margin-top:5px;color:var(--ink-faint,#7c8aa0);font-size:10px">${s.instances}</div>`;
  }
}
