/**
 * Day-night cycle + seasonal tint (G-P5). Pure-ish colour/animation math driving
 * the sun, ambient/hemisphere lights, sky-gradient texture, and fog. Advanced by
 * wall-clock dt (render layer — never touches the deterministic sim), so the sky
 * moves smoothly regardless of game speed or pause. Seasons tint the world by the
 * sim month (spring→summer→autumn→winter).
 */

import * as THREE from 'three/webgpu';

/** Seconds for a full day-night cycle (dawn→noon→dusk→night→dawn). */
const DAY_SECONDS = 150;

interface Keyframe {
  t: number; // phase 0..1
  sunElev: number; // radians above horizon (negative = below → night)
  sun: number; // sun colour
  sunI: number; // sun intensity
  amb: number; // ambient colour
  ambI: number;
  skyTop: number;
  skyHorizon: number;
}

// Phase 0 = midnight. Keyframes interpolated cyclically.
const KEYS: Keyframe[] = [
  { t: 0.0, sunElev: -0.4, sun: 0x2a3a6a, sunI: 0.0, amb: 0x2a3550, ambI: 0.35, skyTop: 0x0b1430, skyHorizon: 0x1c2a4a },
  { t: 0.23, sunElev: -0.05, sun: 0xff8848, sunI: 0.5, amb: 0x5a5570, ambI: 0.4, skyTop: 0x24406e, skyHorizon: 0xe08a54 }, // dawn
  { t: 0.32, sunElev: 0.35, sun: 0xfff0d8, sunI: 1.35, amb: 0xbcd0ea, ambI: 0.42, skyTop: 0x35619c, skyHorizon: 0xbcd3e6 },
  { t: 0.5, sunElev: 0.95, sun: 0xfff6e6, sunI: 1.8, amb: 0xdfeaff, ambI: 0.4, skyTop: 0x3a72b8, skyHorizon: 0xcfe3f2 }, // noon
  { t: 0.68, sunElev: 0.35, sun: 0xfff0d8, sunI: 1.35, amb: 0xbcd0ea, ambI: 0.42, skyTop: 0x35619c, skyHorizon: 0xbcd3e6 },
  { t: 0.77, sunElev: -0.05, sun: 0xff6a3a, sunI: 0.5, amb: 0x5a5570, ambI: 0.4, skyTop: 0x243a68, skyHorizon: 0xd8703e }, // dusk
  { t: 1.0, sunElev: -0.4, sun: 0x2a3a6a, sunI: 0.0, amb: 0x2a3550, ambI: 0.35, skyTop: 0x0b1430, skyHorizon: 0x1c2a4a },
];

// Terrain tint MULTIPLIES the baked grass vertex colours (near-white shifts the
// season). Foliage is the ABSOLUTE canopy colour (replaces the summer green).
const SEASON_TINT: Record<'terrain' | 'foliage', number[]> = {
  //            J        F        M        A        M        J        J        A        S        O        N        D
  terrain: [0xd6e2ff, 0xdce8ff, 0xeef2e2, 0xfafaf0, 0xffffff, 0xffffff, 0xfffef4, 0xfff8e6, 0xf4e2c2, 0xe8caa0, 0xdcd2c0, 0xd2e0ff],
  foliage: [0x4a5a4c, 0x50604e, 0x3f7030, 0x347a2a, 0x2a6a22, 0x1f4d1f, 0x1f4d1f, 0x2c5a24, 0x8a5a1e, 0x9a4a16, 0x6a4a2c, 0x455850],
};

function lerpColor(a: number, b: number, f: number, out: THREE.Color): THREE.Color {
  const ar = (a >> 16) & 255, ag = (a >> 8) & 255, ab = a & 255;
  const br = (b >> 16) & 255, bg = (b >> 8) & 255, bb = b & 255;
  out.setRGB(
    ((ar + (br - ar) * f) / 255),
    ((ag + (bg - ag) * f) / 255),
    ((ab + (bb - ab) * f) / 255),
    THREE.SRGBColorSpace,
  );
  return out;
}

export interface SkyState {
  sunDir: THREE.Vector3;
  sunColor: THREE.Color;
  sunIntensity: number;
  ambColor: THREE.Color;
  ambIntensity: number;
  skyTop: THREE.Color;
  skyHorizon: THREE.Color;
}

export class DayNightCycle {
  private phase = 0.36; // start mid-morning
  private azimuth = 0.6;
  readonly state: SkyState = {
    sunDir: new THREE.Vector3(),
    sunColor: new THREE.Color(),
    ambColor: new THREE.Color(),
    sunIntensity: 1,
    ambIntensity: 0.4,
    skyTop: new THREE.Color(),
    skyHorizon: new THREE.Color(),
  };
  private _t0 = new THREE.Color();

  /** Advance the cycle and recompute the lighting/sky state. */
  update(dtSec: number): SkyState {
    this.phase = (this.phase + dtSec / DAY_SECONDS) % 1;
    this.azimuth += dtSec * (Math.PI * 2) / DAY_SECONDS; // sun sweeps the sky

    // Find bracketing keyframes.
    let i = 0;
    while (i < KEYS.length - 1 && KEYS[i + 1]!.t < this.phase) i++;
    const a = KEYS[i]!;
    const b = KEYS[Math.min(i + 1, KEYS.length - 1)]!;
    const span = Math.max(1e-6, b.t - a.t);
    const f = Math.min(1, Math.max(0, (this.phase - a.t) / span));

    const elev = a.sunElev + (b.sunElev - a.sunElev) * f;
    const s = this.state;
    s.sunDir.set(Math.cos(this.azimuth) * Math.cos(elev), Math.sin(elev), Math.sin(this.azimuth) * Math.cos(elev)).normalize();
    lerpColor(a.sun, b.sun, f, s.sunColor);
    lerpColor(a.amb, b.amb, f, s.ambColor);
    lerpColor(a.skyTop, b.skyTop, f, s.skyTop);
    lerpColor(a.skyHorizon, b.skyHorizon, f, s.skyHorizon);
    s.sunIntensity = a.sunI + (b.sunI - a.sunI) * f;
    s.ambIntensity = a.ambI + (b.ambI - a.ambI) * f;
    return s;
  }

  /** G2: 0 = full day, 1 = full night — drives window/streetlight emissives.
   *  Derived from the sun intensity (low sun ⇒ night). */
  get nightFactor(): number {
    return Math.min(1, Math.max(0, 1 - this.state.sunIntensity * 1.6));
  }

  /** Build a 2×256 equirectangular sky gradient texture from the current state. */
  buildSkyTexture(): THREE.Texture {
    const c = document.createElement('canvas');
    c.width = 2; c.height = 256;
    const ctx = c.getContext('2d')!;
    const g = ctx.createLinearGradient(0, 0, 0, 256);
    g.addColorStop(0.0, '#' + this.state.skyTop.getHexString());
    g.addColorStop(0.6, '#' + this._t0.copy(this.state.skyTop).lerp(this.state.skyHorizon, 0.6).getHexString());
    g.addColorStop(1.0, '#' + this.state.skyHorizon.getHexString());
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 2, 256);
    const tex = new THREE.CanvasTexture(c);
    tex.mapping = THREE.EquirectangularReflectionMapping;
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  /** Seasonal tint for a month (0..11). */
  static seasonTint(month: number, kind: 'terrain' | 'foliage', out: THREE.Color): THREE.Color {
    return out.set(SEASON_TINT[kind][((month % 12) + 12) % 12]!);
  }
}
