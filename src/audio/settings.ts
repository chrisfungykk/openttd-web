/**
 * J1: the effects-volume setting. Storage pattern lifted from H3's autosave
 * setting (../app/autosave.ts `loadAutosaveMinutes`/`saveAutosaveMinutes`) —
 * same localStorage-with-fallback shape, a browser has no `openttd.cfg`.
 *
 * Upstream: `music.effect_vol`, `ref/openttd/src/table/settings/
 * multimedia_settings.ini:121-129` — `SLE_UINT8`, default 100, range 0-127.
 * We keep the same 0-127 scale for the persisted value rather than normalising
 * to 0..1 on disk, so the stored number means the same thing upstream's does.
 */

export const MIN_EFFECTS_VOLUME = 0;
export const MAX_EFFECTS_VOLUME = 127;
export const DEFAULT_EFFECTS_VOLUME = 100;

const STORAGE_KEY = 'ottd:effectsVolume';

/** The stored volume (0-127), or the default. A garbage value falls back. */
export function loadEffectsVolume(): number {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw === null) return DEFAULT_EFFECTS_VOLUME;
    const n = Number(raw);
    if (!Number.isFinite(n) || n < MIN_EFFECTS_VOLUME || n > MAX_EFFECTS_VOLUME) {
      return DEFAULT_EFFECTS_VOLUME;
    }
    return Math.trunc(n);
  } catch {
    return DEFAULT_EFFECTS_VOLUME; // private mode / storage disabled
  }
}

/** Persist the volume. A failure to store is not worth interrupting play. */
export function saveEffectsVolume(volume: number): void {
  try {
    localStorage.setItem(STORAGE_KEY, String(Math.trunc(volume)));
  } catch { /* storage disabled */ }
}

/** The 0-127 setting as a WebAudio gain multiplier (0..1). */
export function effectsVolumeGain(volume: number): number {
  return Math.max(0, Math.min(1, volume / MAX_EFFECTS_VOLUME));
}
