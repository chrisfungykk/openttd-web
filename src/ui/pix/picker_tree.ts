/**
 * Tree picker window (U3, spec 49 §5) — `WID_BT_*`.
 *
 * The per-climate tree-type grid, the random-type button, the three planting
 * modes and plant-many-random (tree_gui.cpp:60-260). Forest modes are
 * editor-only, matching upstream's assert (`:193-201`).
 */

import { str } from '../lang/strings';
import { PixWindow, type PixWindowManager } from './window';
import { vbox, hbox, label, textBtn } from './widget';
import {
  defaultTreePicker, treeTypes, treeGridColumns, toggleType, forestParams,
  modeAvailable, treeToolOpts, PlantMode, TREE_INVALID,
  type Landscape, type TreePickerState,
} from '../pickers/tree_picker';

const TYPE_BASE = 100; // + index within the climate's type list
const RANDOM_TYPE = 10;
const MANY_RANDOM = 11;
const MODE_BASE = 20; // 20..22 → normal / forest small / forest large

export interface TreePickerHooks {
  landscape: () => Landscape;
  editor: () => boolean;
  setTool: (kind: string, opts?: Record<string, number>) => void;
  /** Plant a forest group at the picked tile (the `plant_forest` command). */
  onForest?: (radius: number, count: number, type: number) => void;
  /** Scatter trees across the map (`WID_BT_MANY_RANDOM`, editor only). */
  onManyRandom?: () => void;
  onChange?: (s: TreePickerState) => void;
}

export function openTreePicker(
  mgr: PixWindowManager,
  hooks: TreePickerHooks,
): PixWindow {
  let state = defaultTreePicker();

  const btn = (id: number, text: string, w = 44) =>
    textBtn(id, text, { minWidth: w, minHeight: 18 });

  const build = () => {
    const landscape = hooks.landscape();
    const editor = hooks.editor();
    const types = treeTypes(landscape);
    const cols = treeGridColumns(landscape);
    const grid: ReturnType<typeof hbox>[] = [];
    for (let r = 0; r * cols < types.length; r++) {
      const slice = types.slice(r * cols, r * cols + cols);
      grid.push(hbox(
        slice.map((t, i) => {
          const idx = r * cols + i;
          const sel = state.type === t;
          return btn(TYPE_BASE + idx, `${sel ? '▣' : ''}#${t}`, 46);
        }),
        { space: 1 },
      ));
    }
    const modeBtn = (m: PlantMode, text: string) =>
      btn(MODE_BASE + m, `${state.mode === m ? '▣ ' : ''}${text}`, 62);
    const children = [
      label(str('STR_TREE_TYPE'), { minWidth: 200, minHeight: 14 }),
      ...grid,
      hbox([btn(RANDOM_TYPE, `${state.type === TREE_INVALID ? '▣ ' : ''}Random type`, 194)], { space: 2 }),
      label(str('STR_PLANTING_MODE'), { minHeight: 14 }),
      hbox(
        editor
          ? [modeBtn(PlantMode.Normal, 'Single'), modeBtn(PlantMode.ForestSmall, 'Forest S'), modeBtn(PlantMode.ForestLarge, 'Forest L')]
          : [modeBtn(PlantMode.Normal, 'Single')],
        { space: 2 },
      ),
    ];
    if (editor) {
      children.push(hbox([btn(MANY_RANDOM, 'Plant many randomly', 194)], { space: 2 }));
    }
    return vbox(children, { space: 2, pad: [3, 3, 3, 3] });
  };

  const win = new PixWindow(build(), { title: str('STR_TREE_PLANTING'), persistKey: 'treepicker' });

  const apply = (): void => {
    win.applyContent(build());
    wire();
    hooks.onChange?.(state);
    // In normal mode the tool drags a rect; the forest modes place per click,
    // which the app routes to `plant_forest` (spec 49 §5).
    if (state.mode === PlantMode.Normal) hooks.setTool('tree', treeToolOpts(state));
  };

  function wire(): void {
    const types = treeTypes(hooks.landscape());
    types.forEach((t, i) => {
      win.setTooltip(TYPE_BASE + i, `Plant tree type ${t}`);
      win.onClick(TYPE_BASE + i, () => { state = toggleType(state, t); apply(); });
    });
    win.setTooltip(RANDOM_TYPE, str('STR_PLANT_A_RANDOM_TREE_TYPE'));
    win.onClick(RANDOM_TYPE, () => { state = toggleType(state, TREE_INVALID); apply(); });
    for (const m of [PlantMode.Normal, PlantMode.ForestSmall, PlantMode.ForestLarge]) {
      if (!modeAvailable(m, hooks.editor())) continue;
      win.onClick(MODE_BASE + m, () => {
        state = { ...state, mode: m };
        const f = forestParams(m);
        // Forest modes take over placement: the app plants a group per click.
        if (f) hooks.setTool('tree_forest', { radius: f.radius, count: f.count, type: state.type < 0 ? TREE_INVALID : state.type });
        apply();
      });
    }
    win.setTooltip(MANY_RANDOM, str('STR_SCATTER_TREES_ACROSS_THE_WHOLE_MAP'));
    win.onClick(MANY_RANDOM, () => hooks.onManyRandom?.());
  }
  wire();

  hooks.setTool('tree', treeToolOpts(state));
  hooks.onChange?.(state);

  mgr.add(win);
  return win;
}
