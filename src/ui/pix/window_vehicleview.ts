/**
 * Vehicle-view window (U4, spec 50 §4) — `WID_VV_*`.
 *
 * Upstream's window is a viewport plus an action row (vehicle_gui.cpp,
 * widgets in vehicle_widget.h:14-33). We have no render-to-texture viewport, so
 * the viewport slot is a follow-cam toggle: while it is on, the main camera
 * pins to the vehicle every frame.
 */

import { str } from '../lang/strings';
import { PixWindow, type PixWindowManager } from './window';
import { vbox, hbox, inset, textBtn, spacer } from './widget';
import { drawText } from './draw';
import {
  vehicleActions, vehicleViewLines, vehicleViewTitle,
  type VehType, type VehicleViewState,
} from '../vehicle_view';

const STATUS_ID = 950;
const FOLLOW_ID = 951;
const ACTION_BASE = 960;

const ROW_H = 14;
const WIDTH = 260;

export interface VehicleViewHooks {
  type: VehType;
  /** Live vehicle facts, re-read on refresh; null once the vehicle is gone. */
  state: () => VehicleViewState | null;
  /** An action row button was pressed (`id` from `vehicleActions`). */
  onAction: (id: string) => void;
  /** Follow-cam toggled. */
  onFollow: (on: boolean) => void;
  /** Whether the follow-cam is currently tracking this vehicle. */
  following: () => boolean;
  money: (n: number) => string;
}

export function openVehicleView(
  mgr: PixWindowManager,
  hooks: VehicleViewHooks,
): PixWindow {
  const actions = vehicleActions(hooks.type);
  let live = hooks.state();

  const build = () => {
    const rows: ReturnType<typeof hbox>[] = [];
    for (let i = 0; i < actions.length; i += 2) {
      rows.push(hbox(
        actions.slice(i, i + 2).map((a, j) =>
          textBtn(ACTION_BASE + i + j, a.label, { minWidth: 126, minHeight: 18 }),
        ),
        { space: 2 },
      ));
    }
    return vbox(
      [
        spacer({ minWidth: WIDTH, minHeight: 0 }),
        inset('', { id: STATUS_ID, minWidth: WIDTH, minHeight: 5 * ROW_H }),
        hbox(
          [textBtn(FOLLOW_ID, hooks.following() ? '▣ Following' : 'Follow camera', {
            minWidth: 254, minHeight: 18,
          })],
          { space: 2 },
        ),
        ...rows,
      ],
      { space: 2, pad: [3, 3, 3, 3] },
    );
  };

  const win = new PixWindow(build(), {
    title: live ? vehicleViewTitle(live) : 'Vehicle',
    persistKey: 'vehicleview',
  });

  const apply = (): void => {
    win.applyContent(build(), win.postDraw);
    wire();
  };

  win.refresh = (): void => {
    live = hooks.state();
    if (live) win.title = vehicleViewTitle(live);
  };

  function wire(): void {
    win.setTooltip(FOLLOW_ID, str('STR_KEEP_THE_MAIN_VIEW_CENTRED_ON'));
    win.onClick(FOLLOW_ID, () => {
      hooks.onFollow(!hooks.following());
      apply();
    });
    actions.forEach((a, i) => {
      win.setTooltip(ACTION_BASE + i, a.tooltip);
      win.onClick(ACTION_BASE + i, () => {
        hooks.onAction(a.id);
        win.refresh?.();
      });
    });
  }
  wire();

  win.postDraw = (ctx, w): void => {
    const panel = w.widgetRect(STATUS_ID);
    if (!panel) return;
    const lines = live
      ? vehicleViewLines(live, hooks.money)
      : ['(vehicle no longer exists)'];
    lines.forEach((line, i) => {
      drawText(ctx, panel.x + 2, panel.y + i * ROW_H, panel.w - 4, ROW_H, line, 'left');
    });
  };

  mgr.add(win);
  return win;
}
