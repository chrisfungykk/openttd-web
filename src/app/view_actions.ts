/**
 * View / display command actions (R2).
 *
 * The `view.*` ids: camera moves, the four `_display_opt` label bits
 * (`toolbar_gui.cpp:284-293`, spec 46 §7), the overlay toggles, and V5's
 * generated transparency/invisibility pairs.
 *
 * Extracted from `main.ts` for the same reason `tool_actions.ts` was: the file
 * is at the structure cap H1 set, and a table of "id → flip this bit" is easier
 * to check against upstream's Options dropdown as a table than as thirty lines
 * inside a 200-line object literal.
 */

import { TransparencyOption, DisplayOption } from '../render/transparency';
import type { TransparencyState } from '../render/transparency';

export interface ViewActionDeps {
  transparency: TransparencyState;
  /** ±1 — the camera's own signature, kept literal so a stray 0 will not compile. */
  snapRotate: (dir: 1 | -1) => void;
  toggleIso: () => void;
  zoomStep: (dir: 1 | -1) => void;
  toggleLabels: () => void;
  toggleLinkOverlay: () => void;
  togglePerfHud: () => void;
  toggleRetro: () => void;
  togglePostfx: () => void;
  openSmallmap: () => void;
  openTransparencyToolbar: () => void;
}

/**
 * `view.*` plus the generated `transparency.N` / `invisibility.N` ids.
 *
 * The generated pair count matches `commands_table.ts`'s `transparencySpecs`:
 * nine transparency options, eight of which also have an invisibility toggle
 * (`TransparencyOption.Signs` has no invisible mode upstream either).
 */
export function buildViewActions(d: ViewActionDeps): Record<string, () => void> {
  const t = d.transparency;
  const actions: Record<string, () => void> = {
    'view.map': d.openSmallmap, // U1: the smallmap is a pix window
    'view.rotateCCW': () => d.snapRotate(-1),
    'view.rotateCW': () => d.snapRotate(1),
    'view.iso': () => d.toggleIso(),
    'view.labels': () => d.toggleLabels(), // V2 toggle
    // V5 (spec 46 §7): the four `_display_opt` label bits, individually.
    'view.townNames': () => t.toggleDisplay(DisplayOption.ShowTownNames),
    'view.stationNames': () => t.toggleDisplay(DisplayOption.ShowStationNames),
    'view.signs': () => t.toggleDisplay(DisplayOption.ShowSigns),
    'view.waypointNames': () => t.toggleDisplay(DisplayOption.ShowWaypointNames),
    'view.linkgraph': () => d.toggleLinkOverlay(), // D4 (spec 68)
    'view.transparency': d.openTransparencyToolbar, // V5 (spec 46 §3)
    'view.perf': () => d.togglePerfHud(),
    'view.zoomIn': () => d.zoomStep(-1),
    'view.zoomOut': () => d.zoomStep(+1),
    'view.retro': () => d.toggleRetro(),
    'view.postfx': () => d.togglePostfx(),
    'view.transparencyReset': () => t.resetRestoreAll(),
  };
  for (let i = 0; i < 9; i++) {
    actions[`transparency.${i}`] = (): void => t.toggleTransparency(i as TransparencyOption);
    if (i < 8) {
      actions[`invisibility.${i}`] = (): void =>
        t.toggleInvisibilityWithTransparency(i as TransparencyOption);
    }
  }
  return actions;
}
