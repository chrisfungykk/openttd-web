/**
 * Scenario-editor toolbar (pixel engine, E3): toggle editor mode, hand-place
 * towns + industries, and the free terraform/clear/tree tools. Drives the
 * set_editor_mode / place_town / place_industry commands + the shared land
 * tools via the tool FSM.
 */

import { str } from '../lang/strings';
import { PixWindow, type PixWindowManager } from './window';
import { vbox, hbox, label, textBtn } from './widget';

/** Index-aligned with EDITOR_INDUSTRY_SPECS in app/tools/actions.ts. */
const EDITOR_INDUSTRY_SPECS = [
  'coal_mine', 'power_station', 'sawmill', 'forest', 'oil_refinery',
  'farm', 'factory', 'steel_mill', 'oil_wells', 'bank',
] as const;

export interface EditorToolbarHooks {
  setTool: (kind: string, opts?: Record<string, number>) => void;
  submit: (type: string, payload: Record<string, number | string>) => void;
  isEditor: () => boolean;
}

const tb = (id: number, text: string, w = 60) =>
  textBtn(id, text, { minWidth: w, minHeight: 18 });

export function openEditorToolbar(mgr: PixWindowManager, hooks: EditorToolbarHooks): PixWindow {
  let indSpec = 0;
  const root = vbox(
    [
      label(str('STR_SCENARIO_EDITOR'), { minWidth: 168, minHeight: 14 }),
      hbox([tb(1, hooks.isEditor() ? 'Editor: ON' : 'Editor: OFF', 168)], { space: 2 }),
      hbox([tb(2, 'Place town'), tb(3, 'Place industry', 104)], { space: 2 }),
      hbox([tb(4, `Industry: ${EDITOR_INDUSTRY_SPECS[0]}`, 168)], { space: 2 }),
      hbox([tb(5, 'Raise'), tb(6, 'Lower')], { space: 2 }),
      hbox([tb(7, 'Level'), tb(8, 'Clear')], { space: 2 }),
      hbox([tb(9, 'Trees', 168)], { space: 2 }),
      // S6 (spec 60 §1): the scenario-only decorations.
      hbox([tb(10, 'Transmitter', 82), tb(11, 'Lighthouse', 82)], { space: 2 }),
    ],
    { space: 2, pad: [3, 3, 3, 3] },
  );
  const win = new PixWindow(root, { title: str('STR_SCENARIO_EDITOR'), x: 20, y: 120 });
  win.onClick(1, () => hooks.submit('set_editor_mode', { on: hooks.isEditor() ? 0 : 1 }));
  win.onClick(2, () => hooks.setTool('place_town'));
  win.onClick(3, () => hooks.setTool('place_industry', { spec: indSpec }));
  win.onClick(4, () => { indSpec = (indSpec + 1) % EDITOR_INDUSTRY_SPECS.length; });
  win.onClick(5, () => hooks.setTool('terraform', { up: 1 }));
  win.onClick(6, () => hooks.setTool('terraform', { up: 0 }));
  win.onClick(7, () => hooks.setTool('level', { mode: 0 }));
  win.onClick(8, () => hooks.setTool('clear'));
  win.onClick(9, () => hooks.setTool('tree'));
  // ObjectType.Transmitter = 0, Lighthouse = 1 (sim/objects.ts).
  win.onClick(10, () => hooks.setTool('build_object', { type: 0 }));
  win.onClick(11, () => hooks.setTool('build_object', { type: 1 }));
  mgr.add(win);
  return win;
}
