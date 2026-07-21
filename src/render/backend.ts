/**
 * Renderer backend selection + perf config — P18b. Detects GPU capabilities and
 * chooses a backend (WebGPU preferred, WebGL2 fallback), and builds a
 * performance-tuned renderer. The selection + pixel-ratio logic is pure/unit-tested;
 * the renderer itself is browser-tier.
 *
 * The full WebGPU path (three/webgpu + node materials) is a follow-up migration; the
 * current renderer is WebGL2, tuned for performance.
 */

import * as THREE from 'three';

export type RenderBackend = 'webgpu' | 'webgl2';

export interface RenderCapabilities {
  webgpu: boolean;
  webgl2: boolean;
}

/**
 * Probe the current environment for WebGPU + WebGL2 support (safe off the main
 * thread / in Node).
 *
 * NOTE: `webgpu` here is **API presence only** (`navigator.gpu` exists). It is NOT
 * proof that a usable adapter exists — headless Chromium exposes `navigator.gpu`
 * yet `requestAdapter()` returns null (verified on-device 2026-07-21). Before
 * actually selecting the WebGPU backend, confirm an adapter with
 * `detectWebGpuAdapter()`; `resolveBackend()` does this for you.
 */
export function detectCapabilities(): RenderCapabilities {
  const webgpu = typeof navigator !== 'undefined' && 'gpu' in navigator && navigator.gpu !== undefined;
  let webgl2 = false;
  if (typeof document !== 'undefined') {
    try {
      webgl2 = document.createElement('canvas').getContext('webgl2') !== null;
    } catch {
      webgl2 = false;
    }
  }
  return { webgpu, webgl2 };
}

/**
 * Actually attempt to acquire a WebGPU adapter — the truthful "can we render with
 * WebGPU" check. Returns false when `navigator.gpu` is absent, no adapter is
 * available (headless / software), or the request throws.
 */
export async function detectWebGpuAdapter(): Promise<boolean> {
  // lib.dom may not ship WebGPU types; use a minimal local shape.
  const nav =
    typeof navigator !== 'undefined'
      ? (navigator as unknown as { gpu?: { requestAdapter(): Promise<unknown> } })
      : undefined;
  if (!nav || nav.gpu === undefined) return false;
  try {
    const adapter = await nav.gpu.requestAdapter();
    return adapter !== null;
  } catch {
    return false;
  }
}

/** Choose a backend: honour `prefer` when that capability exists, else fall back. */
export function pickBackend(caps: RenderCapabilities, prefer: RenderBackend = 'webgpu'): RenderBackend {
  if (prefer === 'webgpu' && caps.webgpu) return 'webgpu';
  if (prefer === 'webgl2' && caps.webgl2) return 'webgl2';
  if (caps.webgl2) return 'webgl2';
  if (caps.webgpu) return 'webgpu';
  return 'webgl2'; // last resort (three falls back to WebGL1 if needed)
}

/**
 * Truthful backend resolution: probes an actual WebGPU adapter before choosing
 * WebGPU, so a false-positive `navigator.gpu` (headless, no adapter) correctly
 * falls back to WebGL2. Use this once the WebGPU renderer path is wired.
 */
export async function resolveBackend(prefer: RenderBackend = 'webgpu'): Promise<RenderBackend> {
  const caps = detectCapabilities();
  if (prefer === 'webgpu' && caps.webgpu && (await detectWebGpuAdapter())) return 'webgpu';
  if (caps.webgl2) return 'webgl2';
  if (caps.webgpu && (await detectWebGpuAdapter())) return 'webgpu';
  return 'webgl2';
}

/** Cap the device pixel ratio — retina rendering is fill-rate expensive. */
export function resolvePixelRatio(devicePixelRatio: number, cap = 1.5): number {
  return Math.min(Math.max(devicePixelRatio, 1), cap);
}

/** Build a performance-tuned WebGL2 renderer. */
export function createRenderer(): THREE.WebGLRenderer {
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(resolvePixelRatio(window.devicePixelRatio));
  return renderer;
}
