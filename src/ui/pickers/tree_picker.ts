/**
 * Tree picker model (U3, spec 49 §5) — pure.
 *
 * Upstream's `BuildTreesWindow` (tree_gui.cpp:60-260) is a per-climate grid of
 * tree-type buttons, a "random type" button, three planting modes and a
 * plant-many-random button. The type range comes from `table/tree_land.h:13-14`
 * and the forest-group placement from `tree_cmd.cpp:422-455`.
 */

import { forestOffset } from '../../sim/trees';

/** `_tree_base_by_landscape` / `_tree_count_by_landscape` (tree_land.h:13-14). */
export const TREE_BASE_BY_LANDSCAPE = [0, 12, 20, 32] as const;
export const TREE_COUNT_BY_LANDSCAPE = [12, 8, 12, 9] as const;

/** `TREE_INVALID` — the "random type" selection (tree_map.h). */
export const TREE_INVALID = 0xff;

export type Landscape = 0 | 1 | 2 | 3; // temperate, arctic, tropic, toyland

/** Planting modes (`PlantingMode`, tree_gui.cpp:85-89). */
export enum PlantMode {
  Normal = 0,
  ForestSmall = 1,
  ForestLarge = 2,
}

/** Forest radius/count per mode (tree_gui.cpp:135-136). */
export const FOREST_SMALL = { radius: 5, count: 5 } as const;
export const FOREST_LARGE = { radius: 12, count: 12 } as const;

export interface TreePickerState {
  /** Selected tree type, `TREE_INVALID` for random, or -1 for none selected. */
  type: number;
  mode: PlantMode;
}

export function defaultTreePicker(): TreePickerState {
  return { type: TREE_INVALID, mode: PlantMode.Normal };
}

/** The tree-type range available in a climate. */
export function treeRange(landscape: Landscape): { base: number; count: number } {
  return {
    base: TREE_BASE_BY_LANDSCAPE[landscape],
    count: TREE_COUNT_BY_LANDSCAPE[landscape],
  };
}

/** Every plantable tree type in this climate, in upstream's button order. */
export function treeTypes(landscape: Landscape): number[] {
  const { base, count } = treeRange(landscape);
  return Array.from({ length: count }, (_, i) => base + i);
}

/**
 * Grid width for the type buttons — toyland's 9 types read better as 3×3,
 * everything else is 4 across (tree_gui.cpp:262-264).
 */
export function treeGridColumns(landscape: Landscape): number {
  return treeRange(landscape).count === 9 ? 3 : 4;
}

/** `CmdPlantTree`'s type check (tree_cmd.cpp:511): in-range, or TREE_INVALID. */
export function isPlantableType(type: number, landscape: Landscape): boolean {
  if (type === TREE_INVALID) return true;
  const { base, count } = treeRange(landscape);
  return type >= base && type < base + count;
}

/** Clicking a type toggles it off if already selected (tree_gui.cpp:205-209). */
export function toggleType(s: TreePickerState, type: number): TreePickerState {
  return { ...s, type: s.type === type ? -1 : type };
}

/** Radius + count for the current mode; null in normal mode (no group). */
export function forestParams(mode: PlantMode): { radius: number; count: number } | null {
  if (mode === PlantMode.ForestSmall) return FOREST_SMALL;
  if (mode === PlantMode.ForestLarge) return FOREST_LARGE;
  return null;
}

/**
 * One offset of the quasi-normal distribution `PlaceTreeGroupAroundTile` uses
 * (tree_cmd.cpp:431-436). The implementation lives in `src/sim/trees.ts`
 * because the `plant_forest` command needs it and `src/sim` may not import
 * `src/ui` (the determinism boundary); it is re-exported here so the picker's
 * preview and the command agree by construction.
 */
export { forestOffset };

/** Both offsets of one placement attempt, from two random words. */
export function forestOffsets(
  randX: number, randY: number, radius: number,
): { x: number; y: number } {
  return { x: forestOffset(randX, radius), y: forestOffset(randY, radius) };
}

/**
 * The placement method the current mode uses (tree_gui.cpp:216-222): normal
 * mode drags a rect outside the editor; the forest modes place per click.
 */
export function plantMethod(mode: PlantMode, editor: boolean): 'rect' | 'point' {
  if (mode !== PlantMode.Normal) return 'point';
  return editor ? 'point' : 'rect';
}

/** Forest modes are editor-only upstream (tree_gui.cpp:193-201 asserts it). */
export function modeAvailable(mode: PlantMode, editor: boolean): boolean {
  return mode === PlantMode.Normal || editor;
}

/** The opts our `tree` tool consumes. */
export function treeToolOpts(s: TreePickerState): Record<string, number> {
  return { type: s.type < 0 ? TREE_INVALID : s.type };
}
