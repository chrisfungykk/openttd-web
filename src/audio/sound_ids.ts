/**
 * J1: the subset of `SoundFx` (upstream `sound_type.h:45-121`) that the sim-event
 * → sound mapping (sound_map.ts) needs. The enum's numeric order matches the
 * upstream one exactly, and doubles as the slot index into the decoded sample
 * pool: `SndCopyToPool` (sound.cpp:153-161) copies `_original_sounds[_sound_idx[i]]`
 * into slot `i`, i.e. `_sound_idx` is the translation *out of* on-disk baseset
 * order and *into* this enum's order, so a pool built the same way is indexable
 * by these values directly.
 *
 * Only the ids J1 actually plays are listed — a subsystem that needs another one
 * (vehicle ambience, industry production loops, …) should add it here with its
 * own `sound_type.h` line cite rather than have this file guess the rest of the
 * table from memory.
 */
export enum SoundFx {
  /** sound_type.h:63 — crashes, disasters, generic destruction. */
  SND_12_EXPLOSION = 16,
  /** sound_type.h:67 — news ticker (news_gui.cpp:707, unconditional per message). */
  SND_16_NEWS_TICKER = 20,
  /** sound_type.h:74 — first vehicle at a station (news_gui.cpp:324-325). */
  SND_1D_APPLAUSE = 27,
  /** sound_type.h:75 — new engine available (news_gui.cpp:336). */
  SND_1E_NEW_ENGINE = 28,
  /** sound_type.h:76 — construction/demolish, non-rail non-water non-bridge. */
  SND_1F_CONSTRUCTION_OTHER = 29,
}
