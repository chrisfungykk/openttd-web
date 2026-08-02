/**
 * J1: which sound plays for which `SimEvent` (H1's bus, ../app/events.ts). Pure
 * lookup — no AudioContext, no state — so the table is unit-testable on its own
 * (test/app/audio_j1.test.ts).
 *
 * Upstream reference: ref/openttd @ 15.3 `14ec60f2`.
 *   src/sound.cpp        — `SndPlayTileFx`/`SndPlayVehicleFx`/`SndPlayFx` call sites
 *   src/news_gui.cpp:322-340 — `_news_type_data`, the per-NewsType popup sound
 *   src/news_gui.cpp:707  — `ShowTicker`, the ticker beep every message gets
 */

import { NewsType } from '../sim/news';
import type { SimEvent } from '../app/events';
import { SoundFx } from './sound_ids';

/**
 * Per-NewsType popup sound (news_gui.cpp:322-340 `_news_type_data`). Upstream's
 * `SND_BEGIN` (0) entries mean "no distinct popup sound" — those types still
 * ring the plain ticker beep (news_gui.cpp:707), which is the fallback below,
 * not a gap in this table.
 */
const NEWS_SOUND: Partial<Record<NewsType, SoundFx>> = {
  [NewsType.ArrivalCompany]: SoundFx.SND_1D_APPLAUSE,
  [NewsType.ArrivalOther]: SoundFx.SND_1D_APPLAUSE,
  [NewsType.NewVehicles]: SoundFx.SND_1E_NEW_ENGINE,
};

/**
 * The sound for a bus event, or `undefined` for one that upstream leaves silent.
 *
 * `town-built`/`industry-opened`/`industry-closed` have no call site in
 * `town_cmd.cpp`/`industry_cmd.cpp` for the moment of the change itself (the
 * `SndPlayTileFx` calls in `industry_cmd.cpp` are per-tile ambient production
 * loops, not a "just built" cue) — the audible cue upstream gives the player is
 * the accompanying news item, which the bus already raises as its own `news`
 * event on the same state change.
 */
export function soundForEvent(e: SimEvent): SoundFx | undefined {
  switch (e.kind) {
    case 'news':
      return (e.newsType !== undefined ? NEWS_SOUND[e.newsType] : undefined)
        ?? SoundFx.SND_16_NEWS_TICKER;

    case 'vehicle-crashed':
      // The common crash/explosion id across vehicle types and disasters
      // (aircraft_cmd.cpp:1377, disaster_vehicle.cpp:287/403/646,
      // roadveh_cmd.cpp:570). Train-on-train collision has its own id
      // (SND_13_TRAIN_COLLISION, train_cmd.cpp:3278), but the bus does not
      // distinguish crash cause, so this is the general-purpose one.
      return SoundFx.SND_12_EXPLOSION;

    case 'station-built':
    case 'station-removed':
      // Construction confirm plays per infrastructure type (rail_gui.cpp:99
      // SND_20_CONSTRUCTION_RAIL, dock_gui.cpp:52 SND_02_CONSTRUCTION_WATER,
      // road_gui.cpp:117/airport_gui.cpp:58 this one); demolish shares this same
      // "other" id (terraform_gui.cpp:51). The bus event carries no transport
      // type, so this generic id is the honest default rather than guessing rail.
      return SoundFx.SND_1F_CONSTRUCTION_OTHER;

    case 'town-built':
    case 'industry-opened':
    case 'industry-closed':
      return undefined;
  }
}
