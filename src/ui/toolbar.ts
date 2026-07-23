/**
 * Main toolbar + bottom status bar + game windows (U1). Mirrors the OpenTTD
 * layout — a top main toolbar of grouped controls and a bottom status bar
 * (date / money / company) — restyled as a modern transit-operations console.
 * Styling lives in the design-system stylesheet (theme.ts).
 */

import { Simulation } from '../sim/simulation';
import { TrainState } from '../sim/train';
import { WindowManager } from './windows';
import { GameMap } from '../sim/map';
import { minimapColor, minimapClickToTile, minimapViewRect, MinimapMode, MINIMAP_MODE_NAMES } from './minimap_modes';
import { tierName } from '../sim/town_tiers';

export interface ToolbarControls {
  paused: boolean;
  /** Game speed multiplier (1 / 2 / 4). */
  speed: number;
}
export interface ToolbarHooks {
  onSave?: () => void;
  onMenu?: () => void;
  onRotateCW?: () => void;
  onRotateCCW?: () => void;
  onIsoReset?: () => void;
  onTogglePerf?: () => void;
  /** UI1 click-to-scroll: centre the main viewport on a minimap-clicked tile. */
  onMinimapClick?: (tileX: number, tileY: number) => void;
  /** UI1 view-box overlay: the camera's current tile footprint (centre + span). */
  getViewBox?: () => { cx: number; cz: number; spanX: number; spanZ: number };
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const money = (n: number): string => `${n < 0 ? '-' : ''}£${Math.abs(Math.round(n)).toLocaleString('en-GB')}`;

export class Toolbar {
  private wm: WindowManager;
  readonly controls: ToolbarControls = { paused: false, speed: 1 };
  private statusEl!: HTMLElement;
  private playBtn!: HTMLButtonElement;
  private speedBtn!: HTMLButtonElement;
  private navButtons = new Map<string, HTMLButtonElement>();

  constructor(
    parent: HTMLElement,
    private sim: Simulation,
    private hooks: ToolbarHooks = {},
  ) {
    this.wm = new WindowManager(parent);
    this.buildToolbar(parent);
    this.buildStatusBar(parent);
  }

  // ---- chrome -----------------------------------------------------------

  private buildToolbar(parent: HTMLElement): void {
    const bar = document.createElement('div');
    bar.className = 'ottd-toolbar';

    // Group 1: simulation control
    const g1 = this.group(bar);
    this.playBtn = this.tbtn(g1, '⏸', 'Pause / Resume  (Space)', () => this.togglePause());
    this.speedBtn = this.tbtn(g1, '»1×', 'Game speed', () => this.cycleSpeed());
    this.speedBtn.style.width = '48px';
    this.speedBtn.style.fontFamily = 'var(--font-mono)';
    this.speedBtn.style.fontSize = '12px';

    // Group 2: subsystem windows
    const g2 = this.group(bar);
    this.nav(g2, 'finances', '💷', 'Finances', () => this.openFinances());
    this.nav(g2, 'trains', '🚆', 'Vehicles', () => this.openTrains());
    this.nav(g2, 'stations', '🚉', 'Stations', () => this.openStations());
    this.nav(g2, 'industries', '🏭', 'Industries', () => this.openIndustries());
    this.nav(g2, 'towns', '🏙', 'Towns', () => this.openTowns());
    this.nav(g2, 'minimap', '🗺', 'Map', () => this.openMinimap());

    // Group 3: camera (rotate 90° / reset to isometric)
    const gCam = this.group(bar);
    this.tbtn(gCam, '⟲', 'Rotate view left  (Q)', () => this.hooks.onRotateCCW?.());
    this.tbtn(gCam, '◇', 'Reset to isometric  (I)', () => this.hooks.onIsoReset?.());
    this.tbtn(gCam, '⟳', 'Rotate view right  (E)', () => this.hooks.onRotateCW?.());

    // Group 4: session
    const g3 = this.group(bar);
    this.tbtn(g3, '📊', 'Performance HUD  (P)', () => this.hooks.onTogglePerf?.());
    this.tbtn(g3, '⭳', 'Save game  (Ctrl+S)', () => this.hooks.onSave?.());
    this.tbtn(g3, '☰', 'Main menu', () => this.hooks.onMenu?.());

    parent.appendChild(bar);
  }

  private group(bar: HTMLElement): HTMLElement {
    const g = document.createElement('div');
    g.className = 'ottd-tgroup';
    bar.appendChild(g);
    return g;
  }
  private tbtn(g: HTMLElement, glyph: string, tip: string, onClick: () => void): HTMLButtonElement {
    const b = document.createElement('button');
    b.className = 'ottd-tbtn';
    b.textContent = glyph;
    b.dataset['tip'] = tip;
    b.addEventListener('click', onClick);
    g.appendChild(b);
    return b;
  }
  private nav(g: HTMLElement, id: string, glyph: string, tip: string, onClick: () => void): void {
    const b = this.tbtn(g, glyph, tip, onClick);
    this.navButtons.set(id, b);
  }
  private syncNav(): void {
    for (const [id, b] of this.navButtons) b.classList.toggle('active', this.wm.isOpen(id));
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
    this.playBtn.textContent = this.controls.paused ? '▶' : '⏸';
    this.playBtn.classList.toggle('active', this.controls.paused);
  }
  private cycleSpeed(): void {
    this.controls.speed = this.controls.speed >= 4 ? 1 : this.controls.speed * 2;
    this.speedBtn.textContent = `»${this.controls.speed}×`;
    this.speedBtn.classList.toggle('active', this.controls.speed > 1);
  }

  // ---- per-frame + per-day refresh -------------------------------------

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
    run.textContent = this.controls.paused ? 'paused' : this.controls.speed > 1 ? `${this.controls.speed}× fast` : 'running';
    (q('.chip .dot')).style.background = this.controls.paused ? 'var(--amber)' : 'var(--go)';
  }

  /** Refresh open windows (called per game day). */
  refresh(): void {
    for (const id of ['finances', 'trains', 'industries', 'towns', 'stations']) {
      if (this.wm.isOpen(id)) this.wm.refresh(id, (b) => this.renderById(id, b));
    }
  }
  private renderById(id: string, body: HTMLElement): void {
    ({
      finances: () => this.renderFinances(body),
      trains: () => this.renderTrains(body),
      industries: () => this.renderIndustries(body),
      towns: () => this.renderTowns(body),
      stations: () => this.renderStations(body),
    } as Record<string, () => void>)[id]?.();
  }

  // ---- windows ----------------------------------------------------------

  private openFinances(): void {
    this.wm.toggle('finances', 'Finances', (b) => this.renderFinances(b), 70, 70, '💷');
    this.syncNav();
  }
  private renderFinances(body: HTMLElement): void {
    const s = this.sim.state;
    let rating = 0;
    let value = 0;
    try { rating = s.performanceRating().total; value = s.companyValue(); } catch { /* pre-wire safety */ }
    const rows: Array<[string, string, string?]> = [
      ['Bank balance', money(s.money), s.money >= 0 ? 'go' : 'bad'],
      ['Loan', money(s.loan)],
      ['Max loan', money(s.maxLoan)],
      ['Company value', money(value)],
    ];
    body.innerHTML =
      `<table class="ottd-table">` +
      rows.map(([k, v, badge]) =>
        `<tr><td>${k}</td><td class="num">${badge ? `<span class="ottd-badge ${badge}">${v}</span>` : v}</td></tr>`).join('') +
      `</table>` +
      `<div style="margin:12px 2px 6px;display:flex;justify-content:space-between;align-items:center">` +
      `<span style="font-family:var(--font-mono);font-size:10px;letter-spacing:1px;text-transform:uppercase;color:var(--ink-faint)">Performance</span>` +
      `<span style="font-family:var(--font-mono);color:var(--go)">${rating} / 1000</span></div>` +
      `<div class="ottd-meter"><i style="width:${(rating / 1000) * 100}%"></i></div>` +
      `<div class="ottd-winfoot">` +
      `<button class="ottd-btn" id="loan-up">Borrow £10k</button>` +
      `<button class="ottd-btn" id="loan-down">Repay £10k</button></div>`;
    body.querySelector('#loan-up')?.addEventListener('click', () =>
      this.sim.commands.submit({ tick: s.tick, type: 'increase_loan', payload: {} }));
    body.querySelector('#loan-down')?.addEventListener('click', () =>
      this.sim.commands.submit({ tick: s.tick, type: 'repay_loan', payload: {} }));
  }

  private openTrains(): void {
    this.wm.toggle('trains', 'Vehicles', (b) => this.renderTrains(b), 110, 96, '🚆');
    this.syncNav();
  }
  private renderTrains(body: HTMLElement): void {
    const s = this.sim.state;
    const names = ['In depot', 'Moving', 'Stopped', 'Crashed', 'Loading'];
    const cls = ['', 'go', 'warn', 'bad', 'warn'];
    const trains = [...s.trainManager.trains.values()];
    let html = '<table class="ottd-table"><tr><th>#</th><th>State</th><th class="num">km/h</th><th>Cargo</th></tr>';
    for (const t of trains) {
      const cargo = t.cargo.map((c) => `${c.amount} ${c.type}`).join(', ') || '—';
      html += `<tr><td>${t.id}</td><td><span class="ottd-badge ${cls[t.state] ?? ''}">${names[t.state]}</span></td>` +
        `<td class="num">${t.speed.curSpeed}</td><td>${cargo}</td></tr>`;
    }
    if (trains.length === 0) html += '<tr><td colspan="4" style="color:var(--ink-faint);text-align:center;padding:14px">No vehicles yet — press <b>5</b> for a demo line</td></tr>';
    html += '</table>';
    const moving = trains.filter((t) => t.state === TrainState.Moving).length;
    body.innerHTML = html +
      `<div style="margin-top:8px;color:var(--ink-faint);font-family:var(--font-mono);font-size:11px">` +
      `${trains.length} vehicles · ${moving} moving · ${s.roadVehicles.vehicles.size} road · ${s.waterAir.ships.size + s.waterAir.aircraft.size} water/air</div>`;
  }

  private openIndustries(): void {
    this.wm.toggle('industries', 'Industries', (b) => this.renderIndustries(b), 150, 132, '🏭');
    this.syncNav();
  }
  private renderIndustries(body: HTMLElement): void {
    const s = this.sim.state;
    let html = '<table class="ottd-table"><tr><th>Industry</th><th class="num">Production</th></tr>';
    for (const ind of s.industryManager.industries.values()) {
      const prod = ind.spec.produces.map((p, i) => `${ind.rates[i]} ${p.cargo}`).join(', ') || '<span style="color:var(--ink-faint)">accepts only</span>';
      html += `<tr><td>${ind.spec.name}</td><td class="num">${prod}</td></tr>`;
    }
    body.innerHTML = html + '</table>';
  }

  private openTowns(): void {
    this.wm.toggle('towns', 'Towns', (b) => this.renderTowns(b), 190, 168, '🏙');
    this.syncNav();
  }
  private renderTowns(body: HTMLElement): void {
    const s = this.sim.state;
    const tiers = s.townManager.newTownsEnabled; // T2: show the fan-design tier column
    let html = `<table class="ottd-table"><tr><th>Town</th>${tiers ? '<th>Tier</th>' : ''}<th class="num">Pop.</th><th class="num">Houses</th></tr>`;
    for (const t of s.townManager.towns.values()) {
      const name = t.isCity ? `${t.name} <span class="ottd-badge go">city</span>` : t.name;
      const tierCell = tiers ? `<td>${tierName(t.population)}</td>` : '';
      html += `<tr><td>${name}</td>${tierCell}<td class="num">${t.population.toLocaleString()}</td><td class="num">${t.numHouses}</td></tr>`;
    }
    body.innerHTML = html + '</table>';
  }

  private openStations(): void {
    this.wm.toggle('stations', 'Stations', (b) => this.renderStations(b), 230, 204, '🚉');
    this.syncNav();
  }
  private renderStations(body: HTMLElement): void {
    const s = this.sim.state;
    const stations = [...s.stationManager.stations.values()];
    let html = '<table class="ottd-table"><tr><th>#</th><th>Waiting cargo</th><th class="num">Rating</th></tr>';
    for (const st of stations) {
      const waiting = [...st.goods.entries()].filter(([, ge]) => ge.waiting > 0);
      const best = Math.max(0, ...[...st.goods.values()].map((ge) => (ge.hasRating ? ge.rating : 0)));
      const cargo = waiting.map(([c, ge]) => `${ge.waiting} ${c}`).join(', ') || '—';
      const pct = Math.round((best / 255) * 100);
      html += `<tr><td>${st.id}</td><td>${cargo}</td>` +
        `<td class="num"><div style="display:flex;align-items:center;gap:6px;justify-content:flex-end">` +
        `<div class="ottd-meter" style="width:52px"><i style="width:${pct}%"></i></div>${pct}%</div></td></tr>`;
    }
    if (stations.length === 0) html += '<tr><td colspan="3" style="color:var(--ink-faint);text-align:center;padding:14px">No stations yet</td></tr>';
    body.innerHTML = html + '</table>';
  }

  private openMinimap(): void {
    this.wm.toggle('minimap', 'Map', (b) => this.renderMinimap(b), 260, 120, '🗺');
    this.syncNav();
  }
  private minimapMode: MinimapMode = MinimapMode.Contour;
  private mmOverlay: HTMLCanvasElement | null = null;
  private mmScale = 1;

  /** UI1: redraw only the view-box on the overlay (map image untouched). */
  private drawMinimapView(): void {
    const overlay = this.mmOverlay;
    const vb = this.hooks.getViewBox?.();
    if (!overlay || !vb) return;
    const map = this.sim.state.map;
    const ctx = overlay.getContext('2d')!;
    ctx.clearRect(0, 0, overlay.width, overlay.height);
    const r = minimapViewRect(vb.cx, vb.cz, vb.spanX, vb.spanZ, map.sizeX, map.sizeY, overlay.width, overlay.height);
    if (r.w > 0 && r.h > 0) {
      ctx.strokeStyle = 'rgba(255,255,255,0.9)';
      ctx.lineWidth = Math.max(1, this.mmScale);
      ctx.strokeRect(r.x + 0.5, r.y + 0.5, Math.max(1, r.w - 1), Math.max(1, r.h - 1));
    }
  }

  /** UI1: per-frame hook — refresh the live view-box while the minimap is open. */
  updateMinimapView(): void {
    if (this.mmOverlay && this.mmOverlay.isConnected) this.drawMinimapView();
  }

  private renderMinimap(body: HTMLElement): void {
    const map: GameMap = this.sim.state.map;
    body.innerHTML = '';

    // UI1: 7 view-mode selector — click to cycle (contour/vehicles/industry/…).
    const modeBtn = document.createElement('button');
    modeBtn.className = 'ottd-btn ghost';
    modeBtn.style.cssText = 'margin-bottom:6px;font-size:11px';
    modeBtn.textContent = `Mode: ${MINIMAP_MODE_NAMES[this.minimapMode]}`;
    modeBtn.addEventListener('click', () => {
      this.minimapMode = (this.minimapMode + 1) % MINIMAP_MODE_NAMES.length;
      this.renderMinimap(body);
    });
    body.appendChild(modeBtn);

    const canvas = document.createElement('canvas');
    const scale = Math.max(1, Math.floor(256 / map.sizeX));
    canvas.width = map.sizeX * scale;
    canvas.height = map.sizeY * scale;
    canvas.style.cssText = 'image-rendering:pixelated;width:100%;border:1px solid var(--line);border-radius:6px;display:block';
    const ctx = canvas.getContext('2d')!;
    const img = ctx.createImageData(canvas.width, canvas.height);
    for (let y = 0; y < map.sizeY; y++) {
      for (let x = 0; x < map.sizeX; x++) {
        const t = map.tileXY(x, y);
        const [r, g, b] = minimapColor(map, t, this.minimapMode);
        for (let sy = 0; sy < scale; sy++) {
          for (let sx = 0; sx < scale; sx++) {
            const idx = ((y * scale + sy) * canvas.width + x * scale + sx) * 4;
            img.data[idx] = r; img.data[idx + 1] = g; img.data[idx + 2] = b; img.data[idx + 3] = 255;
          }
        }
      }
    }
    ctx.putImageData(img, 0, 0);

    // UI1: a stacked overlay canvas draws the live "current view" box each frame
    // (updateMinimapView), so it tracks the camera without repainting the map.
    const wrap = document.createElement('div');
    wrap.style.cssText = 'position:relative;line-height:0';
    canvas.style.cursor = 'crosshair';
    wrap.appendChild(canvas);
    const overlay = document.createElement('canvas');
    overlay.width = canvas.width;
    overlay.height = canvas.height;
    overlay.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;image-rendering:pixelated';
    wrap.appendChild(overlay);
    this.mmOverlay = overlay;
    this.mmScale = scale;
    this.drawMinimapView();

    // UI1 click + drag-to-scroll: map a pointer position on the stretched canvas
    // back to a tile and centre the main viewport there; dragging scrolls live.
    const scrollToEvent = (e: MouseEvent): void => {
      const rect = canvas.getBoundingClientRect();
      const { tileX, tileY } = minimapClickToTile(
        e.clientX - rect.left, e.clientY - rect.top, rect.width, rect.height, map.sizeX, map.sizeY,
      );
      this.hooks.onMinimapClick?.(tileX, tileY);
    };
    let dragging = false;
    canvas.addEventListener('mousedown', (e) => { dragging = true; scrollToEvent(e); e.preventDefault(); });
    window.addEventListener('mousemove', (e) => { if (dragging) scrollToEvent(e); });
    window.addEventListener('mouseup', () => { dragging = false; });
    body.appendChild(wrap);
    const legend = document.createElement('div');
    legend.style.cssText = 'margin-top:8px;font-family:var(--font-mono);font-size:10px;color:var(--ink-faint);letter-spacing:.5px';
    legend.textContent = `${map.sizeX}×${map.sizeY} · seed ${this.sim.state.seed.toString(16)}`;
    body.appendChild(legend);
  }
}
