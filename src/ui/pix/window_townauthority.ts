/**
 * Town authority window (UI3 cont) — the local-authority panel of OTTD's town
 * view (town_gui.cpp): the company's rating + the authority actions
 * (advertise / fund buildings / buy exclusive rights / bribe) as buttons that
 * submit the `town_action` command. Pure presentation — the app supplies the
 * live fact rows + the action callbacks (which enqueue commands).
 */

import { str } from '../lang/strings';
import { PixWindow, type PixWindowManager } from './window';
import { vbox, hbox, label, textBtn } from './widget';
import type { NWidgetPart } from './types';

export interface TownAuthAction {
  text: string;
  onClick: () => void;
}

const WIDTH = 260;

export function openTownAuthority(
  mgr: PixWindowManager,
  title: string,
  provider: () => string[],
  actions: TownAuthAction[],
): PixWindow {
  const build = (): NWidgetPart => {
    const rows = provider();
    const body = (rows.length > 0 ? rows : ['(no data)']).map(
      (s) => label(s, { minWidth: WIDTH, minHeight: 14 }),
    );
    const children: NWidgetPart[] = [label(title, { minWidth: WIDTH, minHeight: 16 }), ...body];
    // Action buttons, two per row.
    for (let i = 0; i < actions.length; i += 2) {
      const pair = actions.slice(i, i + 2).map((a, j) =>
        textBtn(i + j + 1, a.text, { minWidth: 126, minHeight: 18 }),
      );
      children.push(hbox(pair, { space: 2 }));
    }
    return vbox(children, { space: 2, pad: [3, 3, 3, 3] });
  };
  const win = new PixWindow(build(), { title: str('STR_LOCAL_AUTHORITY'), x: 200, y: 90 });
  win.refresh = (): void => win.applyContent(build());
  actions.forEach((a, i) => win.onClick(i + 1, a.onClick));
  mgr.add(win);
  return win;
}
