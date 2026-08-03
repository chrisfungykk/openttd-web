/**
 * H1/H3: the save-slot layer of `startGame`, lifted out of `main.ts`.
 *
 * `main.ts` held the autosave ring, the slot writer, the crash-save hook, the
 * slot-manager window and the `__slots` QA handle as one ~150-line block of
 * closures. None of it needs the renderer, the camera or the scene — it needs
 * the sim, a window manager and a way to open a window, which is what
 * `SlotUiDeps` is.
 *
 * Extracted in R7 when main.ts hit its 2400-line structural cap again. The cap
 * is the thing that makes these modules the place the code goes.
 *
 * Spec: docs/spec/77-autosave-slots.md.
 */

import type { Simulation } from '../sim';
import type { PixWindow, PixWindowManager } from '../ui/pix/window';
import { openListWindow } from '../ui/pix/window_list';
import { openErrorWindow } from '../ui/pix/dialog';
import { str } from '../ui/lang/strings';
import {
  AutosaveTimer, NumberedSaveName, DEFAULT_MAX_AUTOSAVES, AUTOSAVE_INTERVALS,
  autosaveDropdownIndex, loadAutosaveMinutes, saveAutosaveMinutes,
} from './autosave';
import {
  listSlots, putSlot, getSlot, deleteSlot, highestAutosaveNumber, describeSlot,
  requestSlotOnBoot, CRASH_SLOT, type SlotKind, type SlotInfo,
} from './slots';

export interface SlotUiDeps {
  sim: Simulation;
  pixMgr: PixWindowManager;
  /** Open `make()` under `key` unless a live window already holds it. */
  openOnce: (key: string, make: () => PixWindow) => void;
  /** J1: the effects volume, which shares this window's control row. */
  effectsVolume: () => number;
  setEffectsVolume: (v: number) => void;
  maxEffectsVolume: number;
  saveEffectsVolume: (v: number) => void;
}

export interface SlotUi {
  openSaveSlots: () => void;
  autosaveNow: () => Promise<boolean>;
  writeSlot: (id: string, kind: SlotKind) => Promise<boolean>;
  loadSlot: (id: string) => Promise<boolean>;
  timer: AutosaveTimer;
  ring: NumberedSaveName;
}

export function createSlotUi(deps: SlotUiDeps): SlotUi {
  const { sim, pixMgr, openOnce } = deps;

  const timer = new AutosaveTimer(loadAutosaveMinutes());
  const ring = new NumberedSaveName('autosave', DEFAULT_MAX_AUTOSAVES);
  // Resume the ring where the last session left it, so a reload does not
  // restart at slot 0 and overwrite the newest autosave (fios.cpp:722-731).
  void listSlots()
    .then((slots) => { ring.number = highestAutosaveNumber(slots); })
    .catch(() => { /* no IndexedDB: slots stay unavailable, the game is fine */ });

  /** Write the current game into `id`. Reports rather than throwing. */
  const writeSlot = async (id: string, kind: SlotKind): Promise<boolean> => {
    try {
      const { saveGame, SAVE_VERSION } = await import('../sim/save');
      const e = sim.state.economy;
      await putSlot({
        id,
        kind,
        bytes: saveGame(sim),
        savedAt: Date.now(),
        gameYear: e.year,
        gameMonth: e.month,
        tick: sim.state.tick,
        version: SAVE_VERSION,
      });
      return true;
    } catch (err) {
      // Quota exhaustion is the common one; the previous slot is untouched.
      console.warn(`save slot ${id} failed`, err);
      return false;
    }
  };

  const autosaveNow = (): Promise<boolean> => writeSlot(ring.filename(), 'autosave');

  // Spec 77 §3: a tab can close without any exit hook running, so the recovery
  // save rides `visibilitychange` — the last event a browser reliably delivers.
  // Its own reserved slot, so it cannot evict a periodic autosave.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') void writeSlot(CRASH_SLOT, 'crash');
  });

  /**
   * Load a slot.
   *
   * A loaded game replaces every renderer, the scene graph, the window stack
   * and the GL context — `startGame` builds all of that once and has no teardown
   * counterpart, so calling it a second time would leave the first game's
   * renderer alive behind the new one. Reloading the page and picking the slot
   * up on the way through `boot` reuses the construction path that is already
   * correct, at the cost of a reload the player is expecting anyway.
   */
  const loadSlot = async (id: string): Promise<boolean> => {
    const slot = await getSlot(id);
    if (!slot) return false;
    requestSlotOnBoot(id);
    location.reload();
    return true;
  };

  /**
   * The slot-manager window (spec 77 §3): every stored slot, newest first, with
   * the game date and how long ago it was written — "autosave3" alone tells a
   * player nothing about which save it is. A row click loads it; the header
   * buttons save now and cycle the interval.
   */
  let slotRows: SlotInfo[] = [];
  const openSaveSlots = (): void => {
    const provider = (): string[] => {
      // The list is async and the provider is not, so a refresh shows what the
      // previous poll fetched and asks for the next — the window refreshes on
      // every day boundary anyway (UI-I1).
      void listSlots().then((s) => { slotRows = s; }).catch(() => { slotRows = []; });
      if (slotRows.length === 0) return [str('STR_SAVELOAD_NONE_YET')];
      return slotRows.map((s) => describeSlot(s));
    };
    openOnce('saveslots', () => openListWindow(pixMgr, provider, {
      title: str('STR_SAVELOAD_CAPTION'),
      width: 380,
      visibleRows: 10,
      persistKey: 'saveslots',
      controls: [
        {
          text: () => str('STR_SAVELOAD_SAVE_NOW'),
          onClick: (): void => {
            void writeSlot(`manual:${Date.now()}`, 'manual').then((ok) => {
              if (!ok) void openErrorWindow(pixMgr, str('STR_ERROR_SAVE_SLOT_FAILED'));
            });
          },
          tooltip: 'Write the current game to a new slot',
        },
        {
          // Cycles the offered intervals (settings_gui.cpp:1420-1424).
          text: () => (timer.enabled
            ? str('STR_SAVELOAD_AUTOSAVE_EVERY', timer.minutes)
            : str('STR_SAVELOAD_AUTOSAVE_OFF')),
          width: 130,
          onClick: (): void => {
            const i = autosaveDropdownIndex(timer.minutes);
            const next = AUTOSAVE_INTERVALS[(i + 1) % AUTOSAVE_INTERVALS.length]!;
            timer.setIntervalMinutes(next);
            saveAutosaveMinutes(next);
          },
          tooltip: 'How often the game autosaves (real time, even when paused)',
        },
        {
          // J1: cycles the effects volume in quarter steps of the upstream
          // 0-127 setting range (multimedia_settings.ini:121-129).
          text: () => `SFX ${Math.round((deps.effectsVolume() / deps.maxEffectsVolume) * 100)}%`,
          width: 90,
          onClick: (): void => {
            const step = Math.round(deps.maxEffectsVolume / 4);
            const cur = deps.effectsVolume();
            const next = (cur + step > deps.maxEffectsVolume) ? 0 : cur + step;
            deps.setEffectsVolume(next);
            deps.saveEffectsVolume(next);
          },
          tooltip: 'Sound effects volume',
        },
        {
          text: () => 'Delete',
          onClick: (): void => {
            const newest = slotRows[0];
            if (newest) void deleteSlot(newest.id);
          },
          tooltip: 'Delete the newest slot',
        },
      ],
      onRowClick: (i: number): void => {
        const s = slotRows[i];
        if (s) void loadSlot(s.id);
      },
    }));
  };

  return { openSaveSlots, autosaveNow, writeSlot, loadSlot, timer, ring };
}
