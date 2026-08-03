/**
 * Save and scenario downloads, extracted from `main.ts` (Q8).
 *
 * Both write a file the browser hands to the user, and both do it the same
 * way — serialise, wrap in a Blob, click a synthetic anchor, revoke the URL.
 * Keeping them together is what stops the second one being a copy of the
 * first with one word changed, which is how they started.
 *
 * `main.ts` is at its structure cap; this is the extraction rather than a
 * raised cap, as with `audio_boot.ts` and `keyboard.ts` before it.
 */

import type { Simulation } from '../sim/simulation';

/** Hand `bytes` to the browser as a download named `filename`. */
function download(bytes: Uint8Array, filename: string): void {
  const blob = new Blob([bytes.buffer as ArrayBuffer], { type: 'application/octet-stream' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  URL.revokeObjectURL(a.href);
}

/** Write the game out as an ordinary save. */
export async function saveGameToFile(sim: Simulation): Promise<void> {
  const { saveGame } = await import('../sim/save');
  download(saveGame(sim), `openttd-web-${Date.now()}.sav.gz`);
}

/**
 * Q8 (spec 99): write the current map out as a **scenario**.
 *
 * The flag is set before serialising and restored afterwards, so the file
 * records `isScenario` without the live game becoming one — a designer who
 * saves and keeps editing is still editing, not playing. Restoring the
 * previous value rather than clearing it matters for the case that looks
 * identical and is not: saving a scenario that was already loaded as one.
 */
export async function saveScenarioToFile(sim: Simulation): Promise<void> {
  const { saveGame } = await import('../sim/save');
  const was = sim.state.isScenario;
  sim.state.isScenario = true;
  const bytes = saveGame(sim);
  sim.state.isScenario = was;
  download(bytes, `scenario-${Date.now()}.scn.gz`);
}
