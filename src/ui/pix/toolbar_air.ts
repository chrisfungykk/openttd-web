/**
 * Airport toolbar (pixel engine, B7). Pick an airport layout type, then place
 * it; open the hangar list.
 *
 * Q1 (spec 93 §4): the type list is no longer a hand-kept copy of the sim's
 * names. It reads `AIRPORT_SPECS` directly and filters by `year` through
 * `availableAirports`, so the toolbar cannot drift out of order with the sim
 * again — which it had, silently, for three ids — and a 1930 game no longer
 * offers an International airport that would not exist for another 60 years.
 */

import { str } from '../lang/strings';
import { PixWindow, type PixWindowManager } from './window';
import { vbox, hbox, label, textBtn } from './widget';
import { availableAirports, type AirportSpec } from '../../sim';

export interface AirToolbarHooks {
  setTool: (kind: string, opts?: Record<string, number>) => void;
  openHangar?: () => void;
}

export interface AirToolbarOpts {
  /** The current calendar year, gating which types are offered. */
  year?: number;
}

/**
 * The types to show. Exported so a test can assert the availability window
 * without standing up a window manager.
 */
export function airportChoices(year: number): AirportSpec[] {
  const avail = availableAirports(year);
  // Every year in the corpus has at least the small airfield or the city one,
  // but a year outside both windows would leave the toolbar empty and
  // unusable. Falling back to the full buildable list is more useful than a
  // blank window, and says so.
  return avail.length > 0 ? avail : availableAirports(0);
}

export function openAirToolbar(
  mgr: PixWindowManager, hooks: AirToolbarHooks, opts: AirToolbarOpts = {},
): PixWindow {
  // Default 1950 rather than 0: a caller that does not pass a year gets the
  // pre-Q1 behaviour of "most types available" instead of only the country
  // airfield, which is what every existing call site expects.
  const year = opts.year ?? 1950;
  const choices = airportChoices(year);

  // Widget ids are `spec.id + 1` — the airport type itself, not a list index,
  // so a filtered list still dispatches the right type.
  const btns = choices.map((s) => textBtn(s.id + 1, s.name, { minWidth: 100, minHeight: 18 }));
  const rows = [];
  for (let i = 0; i < btns.length; i += 2) {
    rows.push(hbox(btns.slice(i, i + 2), { space: 2 }));
  }
  const root = vbox(
    [
      label(str('STR_AIRPORT_TYPE'), { minWidth: 206, minHeight: 16 }),
      ...rows,
      hbox([textBtn(100, str('STR_HANGAR_LIST'), { minWidth: 206, minHeight: 18 })], { space: 2 }),
    ],
    { space: 2, pad: [3, 3, 3, 3] },
  );
  const win = new PixWindow(root, { title: str('STR_AIRPORTS'), x: 20, y: 150 });
  choices.forEach((s) => win.onClick(s.id + 1, () => hooks.setTool('airport', { type: s.id })));
  win.onClick(100, () => hooks.openHangar?.());
  mgr.add(win);
  return win;
}
