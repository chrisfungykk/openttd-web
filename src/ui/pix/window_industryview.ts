/**
 * Industry view window (UI3) — production + accepted cargo, mirroring OTTD's
 * industry view (industry_gui.cpp). Pure presentation: the app computes the rows.
 */

import { str } from '../lang/strings';
import { PixWindow, type PixWindowManager } from './window';
import { vbox, label } from './widget';
import type { NWidgetPart } from './types';

export function openIndustryView(
  mgr: PixWindowManager,
  title: string,
  provider: () => string[],
): PixWindow {
  const build = (): NWidgetPart => {
    const rows = provider();
    const body = (rows.length > 0 ? rows : ['(no industries)']).map(
      (s) => label(s, { minWidth: 260, minHeight: 14 }),
    );
    return vbox(
      [label(title, { minWidth: 260, minHeight: 16 }), ...body],
      { space: 2, pad: [3, 3, 3, 3] },
    );
  };
  const win = new PixWindow(build(), { title: str('STR_INDUSTRY_VIEW_CAPTION'), x: 200, y: 110 });
  win.refresh = (): void => win.applyContent(build());
  mgr.add(win);
  return win;
}
