/**
 * H1: the window-layer's view of the running game.
 *
 * `src/app/main.ts` used to hold every window opener as a closure over its own
 * locals, which is why it grew to 3000 lines. The openers do not need the whole
 * of `startGame` — they need the sim, the map, the window manager, a way to
 * submit a command, and a handful of shared UI objects. That set is this
 * interface, and it is the only thing the extracted modules may reach for.
 *
 * Two fields are *mutable* state the openers both read and write
 * (`highlightStation`, `pendingInsert`); they are accessors rather than plain
 * fields so main.ts keeps ownership of the value while the windows drive it.
 */

import type { Simulation } from '../../sim';
import type { GameMap } from '../../sim/map';
import type { PixWindow, PixWindowManager } from '../../ui/pix/window';
import type { OrbitIsoCamera } from '../../render/camera';
import type { CatchmentOverlay } from '../../render/catchment';

/** The armed order insert-stop (UI-I4): the next station click fills it in. */
export interface PendingInsert {
  train: number;
  at: number;
}

export interface WindowContext {
  sim: Simulation;
  map: GameMap;
  mapSize: number;
  cam: OrbitIsoCamera;
  pixMgr: PixWindowManager;
  catchmentOverlay: CatchmentOverlay;
  /** Open `make()` under `key` unless a live window already holds that key. */
  openOnce: (key: string, make: () => PixWindow) => void;
  /** Enqueue a command at the current tick (the only way to mutate the sim). */
  submitCmd: (type: string, payload: Record<string, number | string>) => void;
  /** Format money the way every window in the set does. */
  money: (n: number) => string;
  /** The station whose catchment is highlighted (`_viewport_highlight_station`). */
  highlightStation: () => number | null;
  setHighlightStation: (id: number | null) => void;
  /** The armed order insert-stop, consumed by main.ts's viewport click handler. */
  setPendingInsert: (p: PendingInsert | null) => void;
  /**
   * Q6 (spec 97 §4): open a rename dialog. Passed in rather than reached
   * through the registry because the registry's openers take at most one
   * argument, and a rename needs three (kind, current name, payload).
   */
  rename: (
    kind: string,
    currentName: string,
    payload: Record<string, number | string>,
  ) => void;
}
