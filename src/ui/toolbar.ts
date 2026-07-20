/**
 * Main toolbar + game windows (finances, trains, stations, towns, minimap).
 * Mirrors upstream main-toolbar ordering for the subsystems present.
 */

import { Simulation } from '../sim/simulation';
import { TrainState } from '../sim/train';
import { WindowManager } from './windows';
import { GameMap, TileType } from '../sim/map';

export class Toolbar {
  private wm: WindowManager;

  constructor(
    parent: HTMLElement,
    private sim: Simulation,
  ) {
    this.wm = new WindowManager(parent);

    const bar = document.createElement('div');
    bar.style.cssText = 'position:absolute;top:8px;left:50%;transform:translateX(-50%);display:flex;gap:6px;' +
      'background:#20262ecc;border:1px solid #47525f;border-radius:8px;padding:6px 10px;z-index:20;' +
      'font:12px system-ui,sans-serif;pointer-events:auto;backdrop-filter:blur(4px);';

    const buttons: Array<[string, () => void]> = [
      ['💰 Finances', () => this.openFinances()],
      ['🚂 Trains', () => this.openTrains()],
      ['🏭 Industries', () => this.openIndustries()],
      ['🏙 Towns', () => this.openTowns()],
      ['🚉 Stations', () => this.openStations()],
      ['🗺 Map', () => this.openMinimap()],
    ];

    for (const [label, onClick] of buttons) {
      const btn = document.createElement('button');
      btn.textContent = label;
      btn.style.cssText = 'background:#2c3542;border:1px solid #47525f;border-radius:5px;color:#cfd8e3;' +
        'padding:4px 10px;cursor:pointer;font:inherit;';
      btn.addEventListener('mouseenter', () => (btn.style.background = '#3a4656'));
      btn.addEventListener('mouseleave', () => (btn.style.background = '#2c3542'));
      btn.addEventListener('click', onClick);
      bar.appendChild(btn);
    }
    parent.appendChild(bar);
  }

  /** Called per game day to refresh open windows. */
  refresh(): void {
    if (this.wm.isOpen('finances')) this.wm.refresh('finances', (b) => this.renderFinances(b));
    if (this.wm.isOpen('trains')) this.wm.refresh('trains', (b) => this.renderTrains(b));
    if (this.wm.isOpen('industries')) this.wm.refresh('industries', (b) => this.renderIndustries(b));
    if (this.wm.isOpen('towns')) this.wm.refresh('towns', (b) => this.renderTowns(b));
    if (this.wm.isOpen('stations')) this.wm.refresh('stations', (b) => this.renderStations(b));
  }

  private openFinances(): void {
    this.wm.open('finances', 'Finances', (b) => this.renderFinances(b), 60, 60);
  }

  private renderFinances(body: HTMLElement): void {
    const s = this.sim.state;
    body.innerHTML =
      `<table style="width:100%">` +
      `<tr><td>Money</td><td style="text-align:right">£${s.money.toLocaleString()}</td></tr>` +
      `<tr><td>Loan</td><td style="text-align:right">£${s.loan.toLocaleString()}</td></tr>` +
      `<tr><td>Max loan</td><td style="text-align:right">£${s.maxLoan.toLocaleString()}</td></tr>` +
      `<tr><td>Date</td><td style="text-align:right">${s.economy.year}-${String(s.economy.month + 1).padStart(2, '0')}-${String(s.economy.day + 1).padStart(2, '0')}</td></tr>` +
      `</table>` +
      `<div style="display:flex;gap:6px;margin-top:8px">` +
      `<button id="loan-up" style="flex:1">Borrow £10,000</button>` +
      `<button id="loan-down" style="flex:1">Repay £10,000</button></div>`;
    body.querySelector('#loan-up')?.addEventListener('click', () => {
      this.sim.commands.submit({ tick: s.tick, type: 'increase_loan', payload: {} });
    });
    body.querySelector('#loan-down')?.addEventListener('click', () => {
      this.sim.commands.submit({ tick: s.tick, type: 'repay_loan', payload: {} });
    });
  }

  private openTrains(): void {
    this.wm.open('trains', 'Trains', (b) => this.renderTrains(b), 100, 100);
  }

  private renderTrains(body: HTMLElement): void {
    const s = this.sim.state;
    const stateNames = ['In depot', 'Moving', 'Stopped', 'Crashed', 'Loading'];
    let html = '<table style="width:100%"><tr><th align="left">#</th><th align="left">State</th><th align="right">Speed</th><th align="left">Cargo</th></tr>';
    for (const t of s.trainManager.trains.values()) {
      const cargo = t.cargo.map((c) => `${c.amount} ${c.type}`).join(', ') || '—';
      html += `<tr><td>${t.id}</td><td>${stateNames[t.state]}</td><td align="right">${t.speed.curSpeed}</td><td>${cargo}</td></tr>`;
    }
    html += '</table>';
    const moving = [...s.trainManager.trains.values()].filter((t) => t.state === TrainState.Moving).length;
    html += `<div style="margin-top:6px;color:#8fa3b0">${s.trainManager.trains.size} trains, ${moving} moving</div>`;
    body.innerHTML = html;
  }

  private openIndustries(): void {
    this.wm.open('industries', 'Industries', (b) => this.renderIndustries(b), 140, 140);
  }

  private renderIndustries(body: HTMLElement): void {
    const s = this.sim.state;
    let html = '<table style="width:100%"><tr><th align="left">Industry</th><th align="right">Production</th></tr>';
    for (const ind of s.industryManager.industries.values()) {
      const prod = ind.spec.produces.map((p, i) => `${ind.rates[i]} ${p.cargo}`).join(', ') || 'accepts only';
      html += `<tr><td>${ind.spec.name}</td><td align="right">${prod}</td></tr>`;
    }
    body.innerHTML = html + '</table>';
  }

  private openTowns(): void {
    this.wm.open('towns', 'Towns', (b) => this.renderTowns(b), 180, 180);
  }

  private renderTowns(body: HTMLElement): void {
    const s = this.sim.state;
    let html = '<table style="width:100%"><tr><th align="left">Town</th><th align="right">Pop.</th><th align="right">Houses</th></tr>';
    for (const t of s.townManager.towns.values()) {
      html += `<tr><td>${t.name}</td><td align="right">${t.population}</td><td align="right">${t.numHouses}</td></tr>`;
    }
    body.innerHTML = html + '</table>';
  }

  private openStations(): void {
    this.wm.open('stations', 'Stations', (b) => this.renderStations(b), 220, 220);
  }

  private renderStations(body: HTMLElement): void {
    const s = this.sim.state;
    let html = '<table style="width:100%"><tr><th align="left">#</th><th align="left">Waiting</th></tr>';
    for (const st of s.stationManager.stations.values()) {
      const waiting = [...st.goods.entries()]
        .filter(([, ge]) => ge.waiting > 0)
        .map(([c, ge]) => `${ge.waiting} ${c} (${Math.round((ge.rating / 255) * 100)}%)`)
        .join(', ') || '—';
      html += `<tr><td>${st.id}</td><td>${waiting}</td></tr>`;
    }
    body.innerHTML = html + '</table>';
  }

  private openMinimap(): void {
    this.wm.open('minimap', 'Map', (b) => this.renderMinimap(b), 260, 120);
  }

  private renderMinimap(body: HTMLElement): void {
    const map: GameMap = this.sim.state.map;
    body.innerHTML = '';
    const canvas = document.createElement('canvas');
    const scale = Math.max(1, Math.floor(256 / map.sizeX));
    canvas.width = map.sizeX * scale;
    canvas.height = map.sizeY * scale;
    canvas.style.cssText = 'image-rendering:pixelated;width:256px;';
    const ctx = canvas.getContext('2d')!;
    const img = ctx.createImageData(canvas.width, canvas.height);

    for (let y = 0; y < map.sizeY; y++) {
      for (let x = 0; x < map.sizeX; x++) {
        const t = map.tileXY(x, y);
        const type = map.getTileType(t);
        let r = 40, g = 90, b = 40;
        if (type === TileType.Water) { r = 30; g = 70; b = 110; }
        else if (type === TileType.Railway || type === TileType.TunnelBridge) { r = 120; g = 120; b = 120; }
        else if (type === TileType.Road) { r = 70; g = 70; b = 75; }
        else if (type === TileType.House) { r = 190; g = 160; b = 110; }
        else if (type === TileType.Industry) { r = 160; g = 120; b = 60; }
        else if (type === TileType.Station) { r = 200; g = 60; b = 60; }
        else if (type === TileType.Trees) { r = 25; g = 70; b = 30; }
        else {
          const h = map.tileHeight(t);
          r = 40 + h * 10; g = 90 + h * 8; b = 40 + h * 5;
        }
        for (let sy = 0; sy < scale; sy++) {
          for (let sx = 0; sx < scale; sx++) {
            const idx = ((y * scale + sy) * canvas.width + x * scale + sx) * 4;
            img.data[idx] = r;
            img.data[idx + 1] = g;
            img.data[idx + 2] = b;
            img.data[idx + 3] = 255;
          }
        }
      }
    }
    ctx.putImageData(img, 0, 0);
    body.appendChild(canvas);
  }
}
