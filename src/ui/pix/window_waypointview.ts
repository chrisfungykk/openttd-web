/**
 * Waypoint view window (R7, spec 106 §11) — `WC_WAYPOINT_VIEW`.
 *
 * Upstream: ref/openttd @ 15.3 (`14ec60f2`)
 *   src/waypoint_gui.cpp:201-215  the widget set
 *   src/waypoint_gui.cpp:133-155  OnClick dispatch
 *   src/waypoint_gui.cpp:221-226  the WindowDesc / WC_WAYPOINT_VIEW registration
 *
 * One window serves rail waypoints and buoys upstream, and road waypoints here
 * (R5 added those), because all three are the same thing to an order list: a
 * named point a vehicle can be told to pass through. The window is
 * correspondingly thin — a caption, a location, and the two actions
 * (`WID_W_CENTER_VIEW`, `WID_W_RENAME`).
 *
 * Pure presentation: the app supplies the fact rows and the callbacks, so this
 * file never reads sim state.
 */

import { str } from '../lang/strings';
import { PixWindow, type PixWindowManager } from './window';
import { vbox, hbox, label, textBtn } from './widget';
import type { NWidgetPart } from './types';

const WIDTH = 220;
const CENTER_ID = 1;
const RENAME_ID = 2;

export interface WaypointViewOpts {
  title: string;
  /** Fact rows (kind, location, name) — re-read on refresh. */
  provider: () => string[];
  /** `WID_W_CENTER_VIEW` (waypoint_gui.cpp:133-155). */
  onCenter: () => void;
  /** `WID_W_RENAME` — opens the rename query. */
  onRename: () => void;
}

export function openWaypointView(
  mgr: PixWindowManager,
  opts: WaypointViewOpts,
): PixWindow {
  const build = (): NWidgetPart => {
    const rows = opts.provider();
    const body = (rows.length > 0 ? rows : ['(no waypoint)']).map(
      (s) => label(s, { minWidth: WIDTH, minHeight: 14 }),
    );
    return vbox(
      [
        label(opts.title, { minWidth: WIDTH, minHeight: 16 }),
        ...body,
        hbox(
          [
            textBtn(CENTER_ID, str('STR_BUTTON_LOCATION'), { minWidth: 106, minHeight: 18 }),
            textBtn(RENAME_ID, str('STR_BUTTON_RENAME'), { minWidth: 106, minHeight: 18 }),
          ],
          { space: 2 },
        ),
      ],
      { space: 2, pad: [3, 3, 3, 3] },
    );
  };

  const win = new PixWindow(build(), {
    title: str('STR_WAYPOINT_VIEW_CAPTION'),
    x: 210,
    y: 130,
  });
  win.refresh = (): void => win.applyContent(build());
  win.onClick(CENTER_ID, opts.onCenter);
  win.onClick(RENAME_ID, opts.onRename);
  mgr.add(win);
  return win;
}
