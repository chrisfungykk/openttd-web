/**
 * Renderer backend selection + perf config (P18b). Pure logic; the renderer build
 * is browser-tier.
 */

import { describe, expect, it } from 'vitest';
import { detectCapabilities, pickBackend, resolvePixelRatio } from '../../src/render/backend';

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
