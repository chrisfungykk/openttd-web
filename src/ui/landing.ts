/**
 * Landing / start screen (U1). A modern "transit-console" main menu with the
 * OpenTTD new-game options (seed, map size, landscape) + load-save. Resolves the
 * chosen configuration back to the app, which then boots the world.
 */

import type { LandscapeType } from '../sim/tgp';

export interface NewGameConfig {
  mode: 'new';
  seed: number;
  size: number;
  landscape: LandscapeType;
  /** T2 opt-in: experimental "New Towns" fan-design layer (tiers + service growth). */
  newTowns?: boolean;
}
export interface LoadGameConfig {
  mode: 'load';
  file: File;
}
export type StartConfig = NewGameConfig | LoadGameConfig;

const LANDSCAPES: Array<[LandscapeType, string]> = [
  ['temperate', 'Temperate'],
  ['arctic', 'Arctic'],
  ['tropic', 'Tropical'],
  ['toyland', 'Toyland'],
];
const SIZES = [64, 128, 256, 512];
// 512² is disabled pending the R1 perf pass (per-day full-map rebuilds stutter). Re-enabled by the R1 gate.
const DISABLED_SIZES = new Set([512]);

const randSeed = (): number => (Math.floor(Math.random() * 0xffffffff) >>> 0);

export function showLanding(parent: HTMLElement, onStart: (cfg: StartConfig) => void): HTMLElement {
  const root = document.createElement('div');
  root.className = 'ottd-landing';

  const defaultSeed = randSeed();
  root.innerHTML = `
    <div class="ottd-landing-inner">
      <header class="ottd-brand">
        <div class="mark"></div>
        <div>
          <h1 class="ottd-title">OpenTTD<span style="color:var(--ink-dim)"> Web</span>
            <small>Transport Tycoon · Rebuilt for the browser</small>
          </h1>
        </div>
      </header>
      <p class="ottd-tagline">A faithful, deterministic re-implementation of OpenTTD in TypeScript with
        a 3D presentation. Lay track, run trains, wire signals, and build an empire — every tick reproducible.</p>

      <div class="ottd-cards">
        <section class="ottd-card">
          <h3>New Game</h3>
          <div class="hint">Generate a fresh world from a seed.</div>

          <div class="ottd-field">
            <label>Map seed</label>
            <div class="ottd-seedrow">
              <input id="lg-seed" class="ottd-input" value="${defaultSeed}" inputmode="numeric" />
              <button id="lg-reseed" class="ottd-iconbtn" title="Randomise">⟳</button>
            </div>
          </div>

          <div class="ottd-field">
            <label>Map size</label>
            <div class="row">
              <select id="lg-size" class="ottd-select">
                ${SIZES.map((s) => {
                  const dis = DISABLED_SIZES.has(s);
                  return `<option value="${s}" ${s === 256 ? 'selected' : ''} ${dis ? 'disabled' : ''}>${s} × ${s}${dis ? ' (perf)' : ''}</option>`;
                }).join('')}
              </select>
              <select id="lg-land" class="ottd-select">
                ${LANDSCAPES.map(([v, n], i) => `<option value="${v}" ${i === 0 ? 'selected' : ''}>${n}</option>`).join('')}
              </select>
            </div>
          </div>

          <label class="ottd-field" style="flex-direction:row;align-items:center;gap:8px;cursor:pointer">
            <input type="checkbox" id="lg-newtowns" style="width:15px;height:15px;accent-color:var(--go)" />
            <span style="font-size:13px">New Towns <span style="color:var(--ink-faint);font-size:11px">— experimental fan design (tiers + cargo-driven growth)</span></span>
          </label>

          <button id="lg-start" class="ottd-btn primary block"><span class="icon">▸</span> Generate world</button>
        </section>

        <section class="ottd-card">
          <h3>Continue</h3>
          <div class="hint">Resume a saved game.</div>
          <button id="lg-load" class="ottd-btn block"><span class="icon">⇪</span> Load save file…</button>
          <input id="lg-file" type="file" accept=".sav,.gz,.sav.gz,application/octet-stream" hidden />

          <div style="height:14px"></div>
          <h3 style="font-size:14px">Quick start</h3>
          <div class="hint">Jump straight in with sensible defaults.</div>
          <button id="lg-quick" class="ottd-btn ghost block">◇ 256² Temperate, random seed</button>
        </section>
      </div>

      <div class="ottd-foot">
        <span>GPLv2 derivative · pinned to OpenTTD 15.3</span>
        <span>Controls: drag to orbit · <b>Q/E</b> rotate · <b>I</b> iso · <b>5</b> demo line · <b>Ctrl+S</b> save</span>
      </div>
    </div>`;

  parent.appendChild(root);

  const $ = <T extends HTMLElement>(sel: string): T => root.querySelector(sel) as T;
  const seedInput = $<HTMLInputElement>('#lg-seed');
  const sizeSel = $<HTMLSelectElement>('#lg-size');
  const landSel = $<HTMLSelectElement>('#lg-land');
  const fileInput = $<HTMLInputElement>('#lg-file');

  const dismiss = (cfg: StartConfig): void => {
    root.style.transition = 'opacity .35s ease';
    root.style.opacity = '0';
    setTimeout(() => root.remove(), 360);
    onStart(cfg);
  };

  $('#lg-reseed').addEventListener('click', () => { seedInput.value = String(randSeed()); });

  const newTownsChk = $<HTMLInputElement>('#lg-newtowns');

  const startNew = (seed: number, size: number, landscape: LandscapeType, newTowns = false): void =>
    dismiss({ mode: 'new', seed, size, landscape, newTowns });

  $('#lg-start').addEventListener('click', () => {
    const seed = (Number(seedInput.value) >>> 0) || randSeed();
    let size = Number(sizeSel.value);
    if (DISABLED_SIZES.has(size)) size = 256; // guard: disabled sizes fall back to 256
    startNew(seed, size, landSel.value as LandscapeType, newTownsChk.checked);
  });
  $('#lg-quick').addEventListener('click', () => startNew(randSeed(), 256, 'temperate'));

  $('#lg-load').addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', () => {
    const file = fileInput.files?.[0];
    if (file) dismiss({ mode: 'load', file });
  });

  return root;
}
