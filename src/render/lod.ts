/**
 * J4: the level-of-detail ladder — one place that decides what the scene draws
 * at each zoom step, instead of the single `farLOD` boolean `main.ts` grew.
 *
 * Pure and three-free: this module maps a `ZoomLevel` (plus the display flags)
 * onto a plain description of what should be drawn, and the caller applies it.
 * That makes the ladder testable without a renderer, which is the point —
 * before J4 the only way to check "do trees vanish at Out4x" was to look.
 *
 * ## What is ported and what is ours
 *
 * Upstream gates surprisingly little on zoom. The exhaustive list in the
 * 15.3 tree (`14ec60f2`) is:
 *
 *  - `road_cmd.cpp:1670` — `_cur_dpi->zoom > ZoomLevel::Detail` drops road-side
 *    detail (road works, street furniture);
 *  - `texteff.cpp:120,124` — above `ZoomLevel::TextEffect` floating text is not
 *    drawn at all, and at it the small font is used;
 *  - `viewport.cpp:1513`, `:2272` — at `ZoomLevel::Out4x` and beyond, signs use
 *    their small variant (in both the draw path and the click test).
 *
 * There is **no** zoom gate on trees, on vehicles, or on effect sprites:
 * `tree_cmd.cpp`, `vehicle.cpp` and the effect-vehicle draw path use zoom only
 * for coordinate scaling. Checked by grep across the draw paths rather than
 * assumed from the shape of the other three.
 *
 * That matters because our 3D tier *does* need to shed those layers when
 * zoomed out — a sprite that upstream can draw at 1/8 scale for free is a
 * geometry instance for us, and 40k tree meshes at Out8x is a frame-rate
 * problem upstream does not have. So the tree/vehicle/particle rungs below are
 * **our own budget decisions, labelled as such**, sharing upstream's ladder
 * (`ZoomLevel`) but not claiming an upstream threshold that does not exist.
 * The three real gates keep their citations.
 *
 * Spec: docs/spec/91-lod-ladder.md.
 */

import {
  ZoomLevel, ZOOM_SMALL_SIGNS, ZOOM_TEXT_EFFECT,
  type TransparencyState,
} from './transparency';

/**
 * How much of a layer to draw. `full` and `none` are the two ends; `reduced`
 * means the layer draws a subset — the caller decides what "subset" means for
 * it, since it differs per layer (fewer trees per tile, no trunk geometry).
 */
export type DetailLevel = 'full' | 'reduced' | 'none';

/** Everything the frame loop needs to know about detail at one zoom step. */
export interface LodPlan {
  zoom: ZoomLevel;
  /**
   * Road-side detail: **ported**, `road_cmd.cpp:1670` — `DO_FULL_DETAIL` and
   * `zoom <= ZoomLevel::Detail`.
   */
  roadDetail: boolean;
  /** Floating text effects: **ported**, `texteff.cpp:120`. */
  textEffects: boolean;
  /** Small sign variant: **ported**, `viewport.cpp:1513`. */
  smallSigns: boolean;
  /** Trees. **Ours** — upstream has no tree zoom gate (see the header). */
  trees: DetailLevel;
  /**
   * Trees drawn per tile when `trees === 'reduced'`. Upstream places up to 4
   * (`tree_cmd.cpp`'s count field); this is how many of those we keep.
   */
  treesPerTile: number;
  /** Particles/smoke. **Ours** — no upstream gate on the effect draw path. */
  particles: boolean;
  /**
   * Whether tree trunk geometry is worth drawing. **Ours**: a trunk is a
   * 5-sided cylinder 0.05 units wide, which is comfortably sub-pixel once the
   * canopy above it is a few pixels across, so it is pure instance overhead
   * before it is invisible.
   */
  treeTrunks: boolean;
}

/**
 * Zoom at or beyond which trees thin out, then stop. **Ours** (see header).
 * `Out2x` is deliberately the same rung upstream uses for road detail: it is
 * the first step where a tile is small enough that per-tile decoration reads
 * as texture rather than objects, so shedding both at once keeps the visual
 * change to one moment instead of two.
 */
export const ZOOM_TREES_REDUCED = ZoomLevel.Out2x;
export const ZOOM_TREES_NONE = ZoomLevel.Out4x;
/** Trunks stop one rung *before* the canopies thin. **Ours** — see `treeTrunks`. */
export const ZOOM_TREE_TRUNKS_NONE = ZoomLevel.Out2x;
/** Smoke plumes stop where trees do. **Ours**. */
export const ZOOM_PARTICLES_NONE = ZoomLevel.Out4x;
/** Trees kept per tile at `reduced` — half of upstream's maximum of 4. */
export const REDUCED_TREES_PER_TILE = 2;

/**
 * Build the plan for a zoom step. `transparency` supplies `DO_FULL_DETAIL`,
 * which upstream ANDs into the road-detail test; the tree/particle rungs are
 * zoom-only, since there is no upstream display flag that covers them.
 */
export function lodPlanFor(zoom: ZoomLevel, transparency: TransparencyState): LodPlan {
  const trees: DetailLevel =
    zoom >= ZOOM_TREES_NONE ? 'none'
      : zoom >= ZOOM_TREES_REDUCED ? 'reduced'
        : 'full';
  return {
    zoom,
    roadDetail: transparency.showsRoadDetail(zoom),
    textEffects: zoom <= ZOOM_TEXT_EFFECT,
    smallSigns: zoom >= ZOOM_SMALL_SIGNS,
    trees,
    treesPerTile: trees === 'full' ? 4 : trees === 'reduced' ? REDUCED_TREES_PER_TILE : 0,
    particles: zoom < ZOOM_PARTICLES_NONE,
    treeTrunks: zoom < ZOOM_TREE_TRUNKS_NONE,
  };
}

/**
 * Whether two plans differ in any way a renderer would have to act on. The
 * frame loop rebuilds tree instances when the plan changes, and a rebuild is a
 * full map scan — so it must happen on a real change, not every frame.
 */
export function lodPlanChanged(a: LodPlan | null, b: LodPlan): boolean {
  if (!a) return true;
  return a.roadDetail !== b.roadDetail
    || a.textEffects !== b.textEffects
    || a.smallSigns !== b.smallSigns
    || a.trees !== b.trees
    || a.treesPerTile !== b.treesPerTile
    || a.particles !== b.particles
    || a.treeTrunks !== b.treeTrunks;
}

/**
 * Whether a plan change requires re-instancing the tree layer (as opposed to
 * just flipping visibility). Only the per-tile count and the trunk decision
 * change the instance *data*; everything else is a `visible` write.
 */
export function needsTreeRebuild(a: LodPlan | null, b: LodPlan): boolean {
  if (!a) return true;
  return a.treesPerTile !== b.treesPerTile || a.treeTrunks !== b.treeTrunks;
}
