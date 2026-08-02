/**
 * J1 (Roadmap v5): sim-event -> sound bus. Covers the parts that do not need a
 * real AudioContext — the mapping table, pan/attenuation maths, and the
 * effects-volume setting's persistence/fallbacks — plus that `AudioBus` itself
 * degrades to a silent no-op when no AudioContext exists (the case in this
 * Node test environment, no vitest jsdom/browser env is configured).
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { NewsType } from '../../src/sim/news';
import type { SimEvent } from '../../src/app/events';
import { soundForEvent } from '../../src/audio/sound_map';
import { SoundFx } from '../../src/audio/sound_ids';
import { computePositional, MAX_AUDIBLE_DISTANCE, PAN_SPREAD } from '../../src/audio/spatial';
import {
  loadEffectsVolume, saveEffectsVolume, effectsVolumeGain,
  MIN_EFFECTS_VOLUME, MAX_EFFECTS_VOLUME, DEFAULT_EFFECTS_VOLUME,
} from '../../src/audio/settings';
import { AudioBus } from '../../src/audio/bus';

const evt = (over: Partial<SimEvent> & Pick<SimEvent, 'kind'>): SimEvent => ({ tick: 0, ...over });

describe('soundForEvent (sound_map.ts)', () => {
  it('plays the applause id for a company\'s own vehicle arriving (news_gui.cpp:324-325)', () => {
    expect(soundForEvent(evt({ kind: 'news', newsType: NewsType.ArrivalCompany }))).toBe(SoundFx.SND_1D_APPLAUSE);
  });

  it('plays the applause id for another company\'s arrival too (same table entry)', () => {
    expect(soundForEvent(evt({ kind: 'news', newsType: NewsType.ArrivalOther }))).toBe(SoundFx.SND_1D_APPLAUSE);
  });

  it('plays the new-engine id for a new-vehicles news item (news_gui.cpp:336)', () => {
    expect(soundForEvent(evt({ kind: 'news', newsType: NewsType.NewVehicles }))).toBe(SoundFx.SND_1E_NEW_ENGINE);
  });

  it('falls back to the plain ticker for a news type with no distinct popup sound', () => {
    expect(soundForEvent(evt({ kind: 'news', newsType: NewsType.Accident }))).toBe(SoundFx.SND_16_NEWS_TICKER);
  });

  it('falls back to the ticker for a news event with no newsType at all', () => {
    expect(soundForEvent(evt({ kind: 'news' }))).toBe(SoundFx.SND_16_NEWS_TICKER);
  });

  it('plays the explosion id for any vehicle crash', () => {
    expect(soundForEvent(evt({ kind: 'vehicle-crashed' }))).toBe(SoundFx.SND_12_EXPLOSION);
  });

  it('plays the generic construction id for station built/removed', () => {
    expect(soundForEvent(evt({ kind: 'station-built' }))).toBe(SoundFx.SND_1F_CONSTRUCTION_OTHER);
    expect(soundForEvent(evt({ kind: 'station-removed' }))).toBe(SoundFx.SND_1F_CONSTRUCTION_OTHER);
  });

  it('is silent for events with no upstream "just happened" cue', () => {
    expect(soundForEvent(evt({ kind: 'town-built' }))).toBeUndefined();
    expect(soundForEvent(evt({ kind: 'industry-opened' }))).toBeUndefined();
    expect(soundForEvent(evt({ kind: 'industry-closed' }))).toBeUndefined();
  });
});

describe('computePositional (spatial.ts)', () => {
  const listener = { x: 0, y: 0, z: 0 };

  it('centers and plays at full gain for a source at the listener', () => {
    const p = computePositional(listener, 0, { x: 0, y: 0, z: 0 });
    expect(p.pan).toBe(0);
    expect(p.gain).toBe(1);
  });

  it('pans right for a source to the camera\'s right at azimuth 0', () => {
    const p = computePositional(listener, 0, { x: PAN_SPREAD / 2, y: 0, z: 0 });
    expect(p.pan).toBeGreaterThan(0);
  });

  it('pans left for a source to the camera\'s left at azimuth 0', () => {
    const p = computePositional(listener, 0, { x: -PAN_SPREAD / 2, y: 0, z: 0 });
    expect(p.pan).toBeLessThan(0);
  });

  it('clamps pan to +-1 beyond the spread, while still within the audible radius', () => {
    const x = MAX_AUDIBLE_DISTANCE - 1; // audible (dist < MAX_AUDIBLE_DISTANCE), but well past PAN_SPREAD
    const right = computePositional(listener, 0, { x, y: 0, z: 0 });
    const left = computePositional(listener, 0, { x: -x, y: 0, z: 0 });
    expect(right.pan).toBe(1);
    expect(left.pan).toBe(-1);
  });

  it('rotates pan with azimuth: the same source reads differently as the camera turns', () => {
    const source = { x: 10, y: 0, z: 0 };
    const facingZ = computePositional(listener, 0, source); // camera's right ~ world +X
    const turned = computePositional(listener, Math.PI / 2, source); // right axis rotated onto +Z
    expect(facingZ.pan).toBeGreaterThan(0);
    expect(turned.pan).toBeCloseTo(0, 5);
  });

  it('attenuates gain linearly with distance up to the audible radius', () => {
    const half = computePositional(listener, 0, { x: 0, y: 0, z: MAX_AUDIBLE_DISTANCE / 2 });
    expect(half.gain).toBeCloseTo(0.5, 5);
  });

  it('is fully inaudible at or beyond the max distance', () => {
    const at = computePositional(listener, 0, { x: 0, y: 0, z: MAX_AUDIBLE_DISTANCE });
    const beyond = computePositional(listener, 0, { x: 0, y: 0, z: MAX_AUDIBLE_DISTANCE * 2 });
    expect(at.gain).toBe(0);
    expect(at.pan).toBe(0);
    expect(beyond.gain).toBe(0);
  });

  it('folds vertical (y) offset into the distance used for attenuation', () => {
    const flat = computePositional(listener, 0, { x: 0, y: 0, z: 10 });
    const withHeight = computePositional(listener, 0, { x: 0, y: 10, z: 10 });
    expect(withHeight.gain).toBeLessThan(flat.gain);
  });
});

// No jsdom is configured for this suite (no vitest.config.*), so there is no
// `localStorage` global by default; install the same minimal fake the other
// app-layer suites use (test/app/hotkeys.test.ts `installStorage`).
function installStorage(): Map<string, string> {
  const data = new Map<string, string>();
  (globalThis as unknown as { localStorage: Storage }).localStorage = {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
    clear: () => data.clear(),
    key: () => null,
    length: 0,
  } as unknown as Storage;
  return data;
}

describe('effects-volume setting (settings.ts)', () => {
  beforeEach(() => {
    installStorage();
  });

  it('defaults to 100 with nothing stored (multimedia_settings.ini:121-129)', () => {
    expect(DEFAULT_EFFECTS_VOLUME).toBe(100);
    expect(MIN_EFFECTS_VOLUME).toBe(0);
    expect(MAX_EFFECTS_VOLUME).toBe(127);
    expect(loadEffectsVolume()).toBe(DEFAULT_EFFECTS_VOLUME);
  });

  it('round-trips a saved value', () => {
    saveEffectsVolume(42);
    expect(loadEffectsVolume()).toBe(42);
  });

  it('truncates a fractional value on save', () => {
    saveEffectsVolume(63.9);
    expect(loadEffectsVolume()).toBe(63);
  });

  it('falls back to the default for a garbage stored value', () => {
    localStorage.setItem('ottd:effectsVolume', 'not-a-number');
    expect(loadEffectsVolume()).toBe(DEFAULT_EFFECTS_VOLUME);
  });

  it('falls back to the default for an out-of-range stored value', () => {
    localStorage.setItem('ottd:effectsVolume', '-5');
    expect(loadEffectsVolume()).toBe(DEFAULT_EFFECTS_VOLUME);
    localStorage.setItem('ottd:effectsVolume', '128');
    expect(loadEffectsVolume()).toBe(DEFAULT_EFFECTS_VOLUME);
  });

  it('falls back to the default when storage throws (private mode)', () => {
    (globalThis as unknown as { localStorage: Storage }).localStorage = {
      getItem: () => { throw new Error('storage disabled'); },
      setItem: () => { throw new Error('storage disabled'); },
      removeItem: () => {},
      clear: () => {},
      key: () => null,
      length: 0,
    } as unknown as Storage;
    expect(loadEffectsVolume()).toBe(DEFAULT_EFFECTS_VOLUME);
  });

  it('does not throw when saving fails (private mode)', () => {
    (globalThis as unknown as { localStorage: Storage }).localStorage = {
      getItem: () => null,
      setItem: () => { throw new Error('storage disabled'); },
      removeItem: () => {},
      clear: () => {},
      key: () => null,
      length: 0,
    } as unknown as Storage;
    expect(() => saveEffectsVolume(50)).not.toThrow();
  });

  it('maps the 0-127 setting onto a 0..1 gain, clamped', () => {
    expect(effectsVolumeGain(0)).toBe(0);
    expect(effectsVolumeGain(127)).toBe(1);
    expect(effectsVolumeGain(-10)).toBe(0);
    expect(effectsVolumeGain(1000)).toBe(1);
  });
});

describe('AudioBus degrades silently with no AudioContext', () => {
  // This Node test environment has no `AudioContext` global at all (no jsdom
  // configured), which is exactly the "browser refused/lacks WebAudio" case
  // the phase brief calls out — the bus must not throw either constructing or
  // driving events through it.
  const opts = {
    getListener: () => ({ x: 0, y: 0, z: 0 }),
    getAzimuth: () => 0,
    getVolume: () => 1,
    tileToWorld: () => ({ x: 0, y: 0, z: 0 }),
  };

  it('constructs without throwing when AudioContext is unavailable', () => {
    expect(() => new AudioBus(opts)).not.toThrow();
  });

  it('handle() is a no-op for every event kind without a catalogue or player', () => {
    const bus = new AudioBus(opts);
    const kinds: SimEvent['kind'][] = [
      'news', 'town-built', 'vehicle-crashed', 'industry-opened', 'industry-closed',
      'station-built', 'station-removed',
    ];
    for (const kind of kinds) {
      expect(() => bus.handle(evt({ kind, tile: 12, newsType: NewsType.NewVehicles }))).not.toThrow();
    }
  });

  it('loadCatalogue on garbage bytes does not throw and leaves the bus silent', () => {
    const bus = new AudioBus(opts);
    expect(() => bus.loadCatalogue(new Uint8Array([1, 2, 3, 4]))).not.toThrow();
    expect(() => bus.handle(evt({ kind: 'vehicle-crashed', tile: 5 }))).not.toThrow();
  });

  it('resume() does not throw with no player', () => {
    const bus = new AudioBus(opts);
    expect(() => bus.resume()).not.toThrow();
  });
});
