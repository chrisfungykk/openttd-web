/**
 * Vehicle orders window (UI2) — the ordered stop list a vehicle follows
 * (order_gui.cpp). Pure presentation: the app formats the order lines (via
 * `src/ui/order_format.ts`) and passes them as strings, honouring the pix
 * no-sim-internals boundary. Interactive add/remove/reorder is the follow-on.
 */

import { PixWindow, type PixWindowManager } from './window';
import { vbox, hbox, label, textBtn } from './widget';
import type { NWidgetPart } from './types';

/** UI-I2 cross-nav actions (e.g. the "Details" button linking to the details pane). */
export interface WindowAction {
  text: string;
  onClick: () => void;
}

export function openOrders(
  mgr: PixWindowManager,
  title: string,
  provider: () => string[],
  actions: WindowAction[] = [],
): PixWindow {
  const build = (): NWidgetPart => {
    const lines = provider();
    const body = (lines.length > 0 ? lines : ['(no orders)']).map((s) =>
      label(s, { minWidth: 280, minHeight: 14 }),
    );
    const children: NWidgetPart[] = [label('Orders', { minWidth: 280, minHeight: 16 })];
    if (actions.length > 0) {
      children.push(
        hbox(
          actions.map((a, i) => textBtn(i + 1, a.text, { minWidth: 80, minHeight: 18 })),
          { space: 2 },
        ),
      );
    }
    children.push(...body);
    return vbox(children, { space: 2, pad: [3, 3, 3, 3] });
  };
  const win = new PixWindow(build(), { title, x: 180, y: 70 });
  win.refresh = (): void => win.applyContent(build());
  actions.forEach((a, i) => win.onClick(i + 1, a.onClick));
  mgr.add(win);
  return win;
}
