/**
 * Depot orientation picker (U3, spec 49 §4) — `WID_BRAD_DEPOT_NE/SE/SW/NW`.
 *
 * Four buttons in `DiagDirection` order (NE 0, SE 1, SW 2, NW 3). Our
 * `rail_depot` / `road_depot` tools already take `{dir}`; this window is the
 * missing UI. Ship depots have no orientation upstream, so the water toolbar
 * keeps its plain button.
 */

import { str } from '../lang/strings';
import { PixWindow, type PixWindowManager } from './window';
import { vbox, hbox, label, textBtn } from './widget';

const DIR_BASE = 400;

/** `DiagDirection` (direction_type.h) — the depot's exit direction. */
export const DEPOT_DIRS = [
  { dir: 0, label: 'NE' },
  { dir: 1, label: 'SE' },
  { dir: 2, label: 'SW' },
  { dir: 3, label: 'NW' },
] as const;

export interface DepotPickerHooks {
  /** Tool kind to arm — `rail_depot` or `road_depot`. */
  tool: string;
  title: string;
  setTool: (kind: string, opts?: Record<string, number>) => void;
  onChange?: (dir: number) => void;
}

export function openDepotPicker(
  mgr: PixWindowManager,
  hooks: DepotPickerHooks,
): PixWindow {
  let dir = 0;

  const build = () =>
    vbox(
      [
        label(str('STR_DEPOT_ORIENTATION'), { minWidth: 200, minHeight: 14 }),
        hbox(
          DEPOT_DIRS.map((d) =>
            textBtn(DIR_BASE + d.dir, `${dir === d.dir ? '▣ ' : ''}${d.label}`, {
              minWidth: 46, minHeight: 20,
            }),
          ),
          { space: 2 },
        ),
      ],
      { space: 2, pad: [3, 3, 3, 3] },
    );

  const win = new PixWindow(build(), {
    title: hooks.title,
    persistKey: `depotpicker:${hooks.tool}`,
  });

  const apply = (): void => {
    win.applyContent(build());
    wire();
    hooks.onChange?.(dir);
    hooks.setTool(hooks.tool, { dir });
  };

  function wire(): void {
    for (const d of DEPOT_DIRS) {
      win.setTooltip(DIR_BASE + d.dir, `Depot entrance faces ${d.label}`);
      win.onClick(DIR_BASE + d.dir, () => { dir = d.dir; apply(); });
    }
  }
  wire();

  hooks.setTool(hooks.tool, { dir });
  hooks.onChange?.(dir);

  mgr.add(win);
  return win;
}
