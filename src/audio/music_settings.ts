/**
 * J2: the music-volume setting. Storage pattern lifted from J1's effects
 * volume (`./settings.ts`), itself lifted from H3's autosave setting
 * (`../app/autosave.ts`) — same localStorage-with-fallback shape, a browser
 * has no `openttd.cfg`.
 *
 * Upstream: `music.music_vol`, `ref/openttd/src/table/settings/
 * multimedia_settings.ini:111-119` — `SLE_UINT8`, default 50, range 0-127.
 * Kept as the same 0-127 scale on disk as `music.effect_vol` is, rather than
 * normalising to 0..1, so the stored number means the same thing upstream's does.
 */

export const MIN_MUSIC_VOLUME = 0;
export const MAX_MUSIC_VOLUME = 127;
export const DEFAULT_MUSIC_VOLUME = 50;

const STORAGE_KEY = 'ottd:musicVolume';

/** The stored volume (0-127), or the default. A garbage value falls back. */
export function loadMusicVolume(): number {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw === null) return DEFAULT_MUSIC_VOLUME;
    const n = Number(raw);
    if (!Number.isFinite(n) || n < MIN_MUSIC_VOLUME || n > MAX_MUSIC_VOLUME) {
      return DEFAULT_MUSIC_VOLUME;
    }
    return Math.trunc(n);
  } catch {
    return DEFAULT_MUSIC_VOLUME; // private mode / storage disabled
  }
}

/** Persist the volume. A failure to store is not worth interrupting play. */
export function saveMusicVolume(volume: number): void {
  try {
    localStorage.setItem(STORAGE_KEY, String(Math.trunc(volume)));
  } catch { /* storage disabled */ }
}

/** The 0-127 setting as a WebAudio gain multiplier (0..1). */
export function musicVolumeGain(volume: number): number {
  return Math.max(0, Math.min(1, volume / MAX_MUSIC_VOLUME));
}
