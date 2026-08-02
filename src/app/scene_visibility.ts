/**
 * J4: which 3D-tier layers are drawn this frame.
 *
 * Three things decide it, and before J4 they were interleaved in one block of
 * `main.ts`:
 *
 *  1. **Tier** — in retro mode (V1a-V1c) the sprite tier draws rail, road,
 *     vehicles, industries, water, trees and houses itself, so the 3D-tier
 *     versions of those step aside entirely (specs 40, 41 §6).
 *  2. **Transparency** — a layer whose `TransparencyOption` is set to
 *     *invisible* stays hidden whatever the other two say. `applyLayerMode`
 *     already wrote `visible = false`; this must fold that in rather than
 *     overwrite it (spec 46 §5).
 *  3. **LOD** — the zoom ladder (`render/lod.ts`, spec 91).
 *
 * Kept out of the frame loop because the interaction between the three is the
 * part that's easy to get wrong — "hidden by the toolbar" and "dropped by
 * distance" must both win over "the tier draws it".
 */

import type { LodPlan } from '../render/lod';
import { TransparencyOption, type TransparencyState } from '../render/transparency';

/** The layer groups whose visibility this owns. */
export interface SceneLayers {
  trees: { visible: boolean };
  houses: { visible: boolean };
  rail: { visible: boolean };
  road: { visible: boolean };
  trains: { visible: boolean };
  ships: { visible: boolean };
  aircraft: { visible: boolean };
  industries: { visible: boolean };
  water: { visible: boolean };
  particles: { visible: boolean };
}

/** The computed answer, so it can be asserted without a three.js scene. */
export interface VisibilityPlan {
  trees: boolean;
  houses: boolean;
  rail: boolean;
  road: boolean;
  trains: boolean;
  ships: boolean;
  aircraft: boolean;
  industries: boolean;
  water: boolean;
  particles: boolean;
}

export function visibilityFor(
  retroOn: boolean,
  transparency: TransparencyState,
  lod: LodPlan,
): VisibilityPlan {
  const solid = !retroOn;
  const shown = (opt: TransparencyOption): boolean => !transparency.isInvisible(opt);
  return {
    trees: solid && lod.trees !== 'none' && shown(TransparencyOption.Trees),
    houses: solid && shown(TransparencyOption.Houses),
    rail: solid,
    road: solid,
    trains: solid,
    ships: solid,
    aircraft: solid,
    industries: solid && shown(TransparencyOption.Industries),
    water: solid,
    // Particles are a shared effect layer rather than a 3D-tier duplicate of
    // something retro draws — the retro tier feeds its own effect sprites from
    // the same source (spec 44) — so only LOD gates them.
    particles: lod.particles,
  };
}

/** Apply a plan to the scene's groups. */
export function applyVisibility(layers: SceneLayers, plan: VisibilityPlan): void {
  layers.trees.visible = plan.trees;
  layers.houses.visible = plan.houses;
  layers.rail.visible = plan.rail;
  layers.road.visible = plan.road;
  layers.trains.visible = plan.trains;
  layers.ships.visible = plan.ships;
  layers.aircraft.visible = plan.aircraft;
  layers.industries.visible = plan.industries;
  layers.water.visible = plan.water;
  layers.particles.visible = plan.particles;
}
