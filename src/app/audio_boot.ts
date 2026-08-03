/**
 * Audio wiring, extracted from `main.ts` (Q5).
 *
 * J1 built the sound bus and J2 the jukebox, both against asset loaders that
 * were never called — Q5 gives them the OpenSFX catalogue and the OpenMSX
 * track set, and that pushed `main.ts` past its structure cap. The cap exists
 * to force exactly this extraction rather than to be raised, so the whole
 * audio boot lives here.
 *
 * Everything degrades silently: a browser may refuse an `AudioContext` before
 * a user gesture, and a clone that has not run `node tools/fetch-assets.mjs`
 * has no assets at all. Neither is worth interrupting the game over — the
 * result is the pre-Q5 behaviour, which was silence.
 */

import { AudioBus } from '../audio/bus';
import { MusicPlayer } from '../audio/music_player';
import { MusicPlaylistModel } from '../audio/music_playlist';
import { OpenMsxMusicSource } from '../audio/music_source';
import type { SimEventBus } from './events';

export interface AudioBootDeps {
  /** Listener position — the camera, read fresh per sound (it moves). */
  getListener: () => { x: number; y: number; z: number };
  getAzimuth: () => number;
  /** Effects gain 0..1, read fresh so a settings change is immediate. */
  getVolume: () => number;
  /** Tile → world, the same mapping the renderers use. */
  tileToWorld: (tile: number) => { x: number; y: number; z: number };
  /** The sim-event bus the sound bus subscribes to. */
  events: SimEventBus;
  /** The element whose first pointerdown unlocks the AudioContext. */
  gestureTarget: { addEventListener: HTMLElement['addEventListener'] };
}

export interface AudioSystem {
  bus: AudioBus;
  musicModel: MusicPlaylistModel;
  musicPlayer: MusicPlayer;
  musicSource: OpenMsxMusicSource;
}

/**
 * Build the audio system and kick off both asset loads.
 *
 * The loads are fire-and-forget: they resolve during play, and until they do
 * the game is simply quiet. Their outcomes are published on `window` for the
 * QA driver, which is the only way to assert "the browser actually decoded
 * this" from outside — there are no speakers in CI.
 */
export function bootAudio(deps: AudioBootDeps): AudioSystem {
  const bus = new AudioBus({
    getListener: deps.getListener,
    getAzimuth: deps.getAzimuth,
    getVolume: deps.getVolume,
    tileToWorld: deps.tileToWorld,
  });
  deps.events.on(bus.handle);
  // Browsers autosuspend a fresh AudioContext until a user gesture unlocks it.
  deps.gestureTarget.addEventListener('pointerdown', () => bus.resume(), { once: true });

  // Q5: the OpenSFX catalogue J1's bus was built against and never received —
  // every effect resolved to silence because nothing called `loadCatalogue`.
  void bus.loadCatalogueFrom().then((loaded) => {
    const w = window as unknown as Record<string, unknown>;
    w['__audioLoaded'] = loaded;
    w['__audioSamples'] = bus.sampleCount;
  });

  // J2's jukebox, now with the source it was built for: OpenMSX (GPLv2). A
  // clone without the assets loads zero tracks and the window keeps reporting
  // "not installed", which is exactly what that status is for.
  //
  // The tracks are standard MIDI — notation, not audio — so this makes the
  // catalogue real without making it *audible*. A synth with an instrument
  // bank is the remaining half, deliberately not bundled: a General MIDI
  // soundfont is tens of megabytes against OpenMSX's 140 KB.
  const musicModel = new MusicPlaylistModel();
  const musicPlayer = new MusicPlayer();
  const musicSource = new OpenMsxMusicSource();
  void musicSource.load().then((n) => {
    if (n > 0) musicPlayer.setSource(musicSource);
    (window as unknown as Record<string, unknown>)['__musicTracks'] = n;
  });
  // The track count only appears once all 31 fetches finish; expose the source
  // itself immediately so a caller can tell "still loading" from "not
  // installed".
  (window as unknown as Record<string, unknown>)['__musicSource'] = musicSource;

  return { bus, musicModel, musicPlayer, musicSource };
}
