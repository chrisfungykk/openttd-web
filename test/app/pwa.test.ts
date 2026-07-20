/**
 * PWA assets (P18a). Validates the web manifest + service worker are well-formed
 * (the runtime SW/registration are browser infra, verified via the build output).
 */

import { describe, expect, it } from 'vitest';
import manifestRaw from '../../public/manifest.webmanifest?raw';
import swRaw from '../../public/sw.js?raw';

describe('web manifest', () => {
  const manifest = JSON.parse(manifestRaw) as {
    name: string;
    start_url: string;
    display: string;
    icons: { src: string; type: string }[];
  };

  it('has the required installability fields', () => {
    expect(manifest.name).toBeTruthy();
    expect(manifest.start_url).toBeTruthy();
    expect(manifest.display).toBe('standalone');
    expect(manifest.icons.length).toBeGreaterThan(0);
    expect(manifest.icons[0]!.type).toBe('image/svg+xml');
  });
});

describe('service worker', () => {
  it('declares a versioned cache and the lifecycle handlers', () => {
    expect(swRaw).toMatch(/const CACHE = '[^']+'/);
    expect(swRaw).toContain("addEventListener('install'");
    expect(swRaw).toContain("addEventListener('activate'");
    expect(swRaw).toContain("addEventListener('fetch'");
  });
});
