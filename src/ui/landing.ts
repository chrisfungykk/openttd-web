/**
 * Landing / start screen (U1). A modern "transit-console" main menu with the
 * OpenTTD new-game options (seed, map size, landscape) + load-save. Resolves the
 * chosen configuration back to the app, which then boots the world.
 */

import type { LandscapeType } from '../sim/tgp';
// U5 (spec 51 §4): the town/industry density tables + the map-size scaler.
import {
  TOWN_DENSITY_LABELS, INDUSTRY_DENSITY_LABELS, worldgenSummary,
  MIN_START_YEAR, MAX_START_YEAR,
} from './worldgen_options';

/** Roadmap v4 decision #1: dual visual tiers, retro OpenGFX default. */
export type VisualTier = 'retro' | 'modern';

export interface NewGameConfig {
  mode: 'new';
  seed: number;
  size: number;
  landscape: LandscapeType;
  /** T2 opt-in: experimental "New Towns" fan-design layer (tiers + service growth). */
  newTowns?: boolean;
  /** E2 world-gen params (TGP). 0=very flat..4=alpinist / 0=very low..3=high water / 0=very smooth..3=very rough. */
  terrainType?: number;
  seaLevel?: number;
  smoothness?: number;
  /** E2: decoded PNG heightmap (row-major grey 0..255). When set, replaces TGP noise. */
  heightmap?: { grey: Uint8Array; width: number; height: number } | undefined;
  /** V1a: starting presentation tier (retro sprite billboards vs modern 3D). */
  visualTier: VisualTier;
  /** U5 (spec 51 §4): `_num_towns` index (0 very low .. 3 high). */
  townDensity?: number;
  /** U5: `_num_inds` index (0 funding-only .. 5 high). */
  industryDensity?: number;
  /** U5: starting calendar year. */
  startYear?: number;
}
export interface LoadGameConfig {
  mode: 'load';
  file: File;
  /** V1a: starting presentation tier (retro sprite billboards vs modern 3D). */
  visualTier: VisualTier;
}
export type StartConfig = NewGameConfig | LoadGameConfig;


const LANDSCAPES: Array<[LandscapeType, string]> = [
  ['temperate', 'Temperate'],
  ['arctic', 'Arctic'],
  ['tropic', 'Tropical'],
  ['toyland', 'Toyland'],
];
const SIZES = [64, 128, 256, 512];
// G1: 512² is now enabled — the R1 perf pass replaced the per-day full-map scans
// with buildVersion-gated rebuilds (0.017 ms/tick sim soak) and a real GPU is
// available. 4096² + CSM cascades stay owner-GPU-gated (a later G1 budget pass).
const DISABLED_SIZES = new Set<number>();

const TERRAINS = ['Very flat', 'Flat', 'Hilly', 'Mountainous', 'Alpinist'];
const SEA_LEVELS = ['Very low', 'Low', 'Medium', 'High'];
const SMOOTHNESS = ['Very smooth', 'Smooth', 'Rough', 'Very rough'];

const randSeed = (): number => (Math.floor(Math.random() * 0xffffffff) >>> 0);

/**
 * E2: decode a PNG/any raster to a row-major greyscale 0..255 array via an
 * offscreen canvas (the only DOM touch — the sim stays pure). Luminance =
 * 0.299R+0.587G+0.114B, rounded. Downsamples large images to ≤1024 per side.
 */
async function decodeHeightmap(file: File): Promise<{ grey: Uint8Array; width: number; height: number }> {
  const bmp = await createImageBitmap(file);
  const MAX = 1024;
  const scale = Math.min(1, MAX / Math.max(bmp.width, bmp.height));
  const w = Math.max(1, Math.round(bmp.width * scale));
  const h = Math.max(1, Math.round(bmp.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(bmp, 0, 0, w, h);
  const data = ctx.getImageData(0, 0, w, h).data;
  const grey = new Uint8Array(w * h);
  for (let i = 0; i < grey.length; i++) {
    const p = i * 4;
    grey[i] = Math.round(0.299 * data[p]! + 0.587 * data[p + 1]! + 0.114 * data[p + 2]!);
  }
  return { grey, width: w, height: h };
}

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

      <div class="ottd-field" style="flex-direction:row;align-items:center;gap:10px;margin-bottom:4px">
        <label style="margin:0">Visual tier</label>
        <div class="ottd-seedrow" role="group" aria-label="Visual tier">
          <button type="button" id="lg-tier-retro" class="ottd-btn ghost" aria-pressed="true">◧ Retro (OpenGFX sprites)</button>
          <button type="button" id="lg-tier-modern" class="ottd-btn ghost" aria-pressed="false">◨ Modern (3D)</button>
        </div>
      </div>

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

          <div class="ottd-field">
            <label>Terrain · sea · smoothness</label>
            <div class="row">
              <select id="lg-terrain" class="ottd-select">
                ${TERRAINS.map((n, i) => `<option value="${i}" ${i === 1 ? 'selected' : ''}>${n}</option>`).join('')}
              </select>
              <select id="lg-sea" class="ottd-select">
                ${SEA_LEVELS.map((n, i) => `<option value="${i}" ${i === 0 ? 'selected' : ''}>${n} sea</option>`).join('')}
              </select>
              <select id="lg-smooth" class="ottd-select">
                ${SMOOTHNESS.map((n, i) => `<option value="${i}" ${i === 1 ? 'selected' : ''}>${n}</option>`).join('')}
              </select>
            </div>
          </div>

          <div class="ottd-field">
            <label>Towns · industries · start year</label>
            <div class="row">
              <select id="lg-towns" class="ottd-select">
                ${TOWN_DENSITY_LABELS.slice(0, 4).map((n, i) => `<option value="${i}" ${i === 2 ? 'selected' : ''}>${n} towns</option>`).join('')}
              </select>
              <select id="lg-inds" class="ottd-select">
                ${INDUSTRY_DENSITY_LABELS.slice(0, 6).map((n, i) => `<option value="${i}" ${i === 4 ? 'selected' : ''}>${n}</option>`).join('')}
              </select>
              <input id="lg-year" class="ottd-input" value="1950" inputmode="numeric" style="max-width:90px" />
            </div>
            <div class="hint" id="lg-worldgen-summary"></div>
          </div>

          <label class="ottd-field" style="flex-direction:row;align-items:center;gap:8px;cursor:pointer">
            <input type="checkbox" id="lg-newtowns" style="width:15px;height:15px;accent-color:var(--go)" />
            <span style="font-size:13px">New Towns <span style="color:var(--ink-faint);font-size:11px">— experimental fan design (tiers + cargo-driven growth)</span></span>
          </label>

          <div class="ottd-field">
            <label>Heightmap (optional PNG)</label>
            <div class="row">
              <button id="lg-hm" class="ottd-btn ghost">⛰ Import heightmap…</button>
              <span id="lg-hm-name" style="font-size:11px;color:var(--ink-faint);align-self:center"></span>
            </div>
            <input id="lg-hm-file" type="file" accept="image/png,image/*" hidden />
          </div>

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

  // V1a: visual-tier toggle, retro pre-selected (Roadmap v4 decision #1).
  let visualTier: VisualTier = 'retro';
  const tierRetroBtn = $<HTMLButtonElement>('#lg-tier-retro');
  const tierModernBtn = $<HTMLButtonElement>('#lg-tier-modern');
  const setTier = (tier: VisualTier): void => {
    visualTier = tier;
    tierRetroBtn.classList.toggle('active', tier === 'retro');
    tierRetroBtn.setAttribute('aria-pressed', String(tier === 'retro'));
    tierModernBtn.classList.toggle('active', tier === 'modern');
    tierModernBtn.setAttribute('aria-pressed', String(tier === 'modern'));
  };
  tierRetroBtn.addEventListener('click', () => setTier('retro'));
  tierModernBtn.addEventListener('click', () => setTier('modern'));
  setTier('retro');

  const newTownsChk = $<HTMLInputElement>('#lg-newtowns');
  const terrainSel = $<HTMLSelectElement>('#lg-terrain');
  const seaSel = $<HTMLSelectElement>('#lg-sea');
  const smoothSel = $<HTMLSelectElement>('#lg-smooth');
  const hmFile = $<HTMLInputElement>('#lg-hm-file');
  const hmName = $<HTMLSpanElement>('#lg-hm-name');
  let heightmap: NewGameConfig['heightmap'];

  $('#lg-hm').addEventListener('click', (e) => { e.preventDefault(); hmFile.click(); });
  hmFile.addEventListener('change', () => {
    const f = hmFile.files?.[0];
    if (!f) return;
    hmName.textContent = 'decoding…';
    void decodeHeightmap(f).then((hm) => {
      heightmap = hm;
      hmName.textContent = `${f.name} (${hm.width}×${hm.height})`;
    }).catch(() => { hmName.textContent = 'decode failed'; });
  });

  // U5 (spec 51 §4): the town/industry density + start-year options. The
  // summary shows the *actual* counts `Map::ScaleBySize` yields for the chosen
  // map size, so the number displayed is the number generated.
  const townsSel = $('#lg-towns') as HTMLSelectElement;
  const indsSel = $('#lg-inds') as HTMLSelectElement;
  const yearInput = $('#lg-year') as HTMLInputElement;
  const summaryEl = $('#lg-worldgen-summary');
  const clampYear = (v: number): number =>
    Math.min(Math.max(Number.isFinite(v) ? Math.round(v) : 1950, MIN_START_YEAR), MAX_START_YEAR);
  const refreshSummary = (): void => {
    const size = Number(sizeSel.value);
    summaryEl.textContent = worldgenSummary(
      {
        townDensity: Number(townsSel.value),
        industryDensity: Number(indsSel.value),
        startYear: clampYear(Number(yearInput.value)),
      },
      size, size,
    );
  };
  for (const el of [townsSel, indsSel, sizeSel]) el.addEventListener('change', refreshSummary);
  yearInput.addEventListener('input', refreshSummary);
  yearInput.addEventListener('blur', () => {
    yearInput.value = String(clampYear(Number(yearInput.value)));
    refreshSummary();
  });
  refreshSummary();

  const startNew = (seed: number, size: number, landscape: LandscapeType, newTowns = false): void =>
    dismiss({
      mode: 'new', seed, size, landscape, newTowns,
      terrainType: Number(terrainSel.value),
      seaLevel: Number(seaSel.value),
      smoothness: Number(smoothSel.value),
      townDensity: Number(townsSel.value),
      industryDensity: Number(indsSel.value),
      startYear: clampYear(Number(yearInput.value)),
      heightmap,
      visualTier,
    });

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
    if (file) dismiss({ mode: 'load', file, visualTier });
  });

  return root;
}
