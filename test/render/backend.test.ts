/**
 * Renderer backend selection + perf config (P18b). Pure logic; the renderer build
 * is browser-tier.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  detectCapabilities,
  detectWebGpuAdapter,
  pickBackend,
  resolveBackend,
  resolvePixelRatio,
} from '../../src/render/backend';

// Stub navigator (with or without a gpu.requestAdapter) via vitest's global stub.
function withGpu(requestAdapter: (() => Promise<unknown>) | undefined): void {
  vi.stubGlobal('navigator', requestAdapter === undefined ? {} : { gpu: { requestAdapter } });
}
afterEach(() => vi.unstubAllGlobals());

describe('pickBackend', () => {
  it('prefers WebGPU when available, falls back to WebGL2', () => {
    expect(pickBackend({ webgpu: true, webgl2: true })).toBe('webgpu');
    expect(pickBackend({ webgpu: false, webgl2: true })).toBe('webgl2');
    expect(pickBackend({ webgpu: true, webgl2: false })).toBe('webgpu');
    expect(pickBackend({ webgpu: false, webgl2: false })).toBe('webgl2'); // last resort
  });

  it('honours an explicit preference', () => {
    expect(pickBackend({ webgpu: true, webgl2: true }, 'webgl2')).toBe('webgl2');
    expect(pickBackend({ webgpu: true, webgl2: false }, 'webgl2')).toBe('webgpu'); // preferred unavailable
  });
});

describe('resolvePixelRatio', () => {
  it('caps retina ratios and floors at 1', () => {
    expect(resolvePixelRatio(2)).toBe(1.5);
    expect(resolvePixelRatio(1)).toBe(1);
    expect(resolvePixelRatio(0.5)).toBe(1);
    expect(resolvePixelRatio(1.25)).toBe(1.25);
    expect(resolvePixelRatio(3, 2)).toBe(2);
  });
});

describe('detectCapabilities', () => {
  it('returns a capability object without throwing (headless → false)', () => {
    const caps = detectCapabilities();
    expect(typeof caps.webgpu).toBe('boolean');
    expect(typeof caps.webgl2).toBe('boolean');
  });
});

describe('detectWebGpuAdapter (truthful probe)', () => {
  it('true only when an adapter is actually returned', async () => {
    withGpu(async () => ({ name: 'fake' }));
    expect(await detectWebGpuAdapter()).toBe(true);
  });

  it('false when requestAdapter yields null (headless false-positive)', async () => {
    withGpu(async () => null);
    expect(await detectWebGpuAdapter()).toBe(false);
  });

  it('false when requestAdapter throws', async () => {
    withGpu(async () => {
      throw new Error('no gpu');
    });
    expect(await detectWebGpuAdapter()).toBe(false);
  });

  it('false when navigator.gpu is absent', async () => {
    withGpu(undefined);
    expect(await detectWebGpuAdapter()).toBe(false);
  });
});

describe('resolveBackend', () => {
  it('selects webgpu only with a real adapter', async () => {
    withGpu(async () => ({ name: 'fake' }));
    expect(await resolveBackend('webgpu')).toBe('webgpu');
  });

  it('falls back to webgl2 when navigator.gpu is a false positive (adapter null)', async () => {
    // navigator.gpu present but no adapter → must not pick webgpu.
    withGpu(async () => null);
    expect(await resolveBackend('webgpu')).toBe('webgl2');
  });
});
