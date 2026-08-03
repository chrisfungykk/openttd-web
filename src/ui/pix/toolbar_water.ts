/**
 * Water construction toolbar (pixel engine, U2d): canal / lock / dock / buoy.
 * Buoy is a placeholder (orderable buoys land in B4). Drives build_canal /
 * build_lock / build_dock via the tool FSM. Spec docs/spec/31-build-tools.md §5.
 */

import { str } from '../lang/strings';
import { PixWindow, type PixWindowManager } from './window';
import { vbox, hbox, label, textBtn } from './widget';

export interface WaterToolbarHooks {
  setTool: (kind: string, opts?: Record<string, number>) => void;
  /**
   * R2 (spec 101 §5.3): rivers are an editor tool upstream
   * (`ToolbarScenGenLand`), so the button only appears in the editor. Absent =
   * not in the editor.
   */
  editorMode?: () => boolean;
}

const tb = (id: number, text: string, w = 48) =>
  textBtn(id, text, { minWidth: w, minHeight: 18 });

export function openWaterToolbar(
  mgr: PixWindowManager,
  hooks: WaterToolbarHooks,
): PixWindow {
  // R2 (spec 101 §5.3): `build_aqueduct` (K1) and `build_river` (scenario
  // editor) were both registered commands with no button. The river row is
  // editor-only, as it is upstream.
  const editor = hooks.editorMode?.() ?? false;
  const root = vbox(
    [
      label(str('STR_WATER'), { minWidth: 200, minHeight: 14 }),
      hbox([tb(1, 'Canal'), tb(2, 'Lock'), tb(3, 'Dock'), tb(4, 'Buoy')], { space: 2 }),
      // S6 (spec 60 §2): a two-tile ship depot, along X or Y.
      hbox([tb(5, 'Depot ↔'), tb(6, 'Depot ↕'), tb(7, 'Aqueduct', 72)], { space: 2 }),
      ...(editor ? [hbox([tb(8, 'River', 72)], { space: 2 })] : []),
    ],
    { space: 2, pad: [3, 3, 3, 3] },
  );
  const win = new PixWindow(root, { title: str('STR_WATER_CONSTRUCTION'), x: 20, y: 150 });
  win.onClick(1, () => hooks.setTool('canal'));
  win.onClick(2, () => hooks.setTool('lock', { dir: 0 }));
  win.onClick(3, () => hooks.setTool('dock'));
  win.onClick(4, () => hooks.setTool('buoy'));
  win.onClick(5, () => hooks.setTool('build_ship_depot', { axis: 0 }));
  win.onClick(6, () => hooks.setTool('build_ship_depot', { axis: 1 }));
  win.onClick(7, () => hooks.setTool('aqueduct'));
  if (editor) win.onClick(8, () => hooks.setTool('build_river'));
  mgr.add(win);
  return win;
}
