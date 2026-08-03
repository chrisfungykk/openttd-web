/**
 * Scene construction (R4) — the 3D-tier renderers, built and added to the scene.
 *
 * Extracted from `main.ts` when it hit its structure cap again. This is the
 * block that constructs every static-world renderer, wires the two bits of
 * climate context they need, and hands them back as one record; the frame loop,
 * the tool wiring and the retro tier stay in main.ts because they are about
 * *behaviour* rather than construction.
 *
 * Nothing here reads the sim beyond the map and the two manager references each
 * renderer already takes — it is construction order, not logic.
 */

import * as THREE from 'three/webgpu';
import type { GameMap } from '../sim/map';
import type { GameState } from '../sim/state';
import { TerrainRenderer } from '../render/terrain';
import { TerrainDetailRenderer } from '../render/terrain_detail';
import { WaterRenderer } from '../render/water';
import { TreeRenderer, treeSpeciesForLandscape } from '../render/trees';
import { RailRenderer } from '../render/rail';
import { TrainRenderer } from '../render/trains';
import { RoadRenderer } from '../render/road';
import { HouseRenderer } from '../render/houses';
import { IndustryRenderer } from '../render/industries';
import { CatchmentOverlay } from '../render/catchment';
import { ParticleRenderer } from '../render/particles';

export interface WorldRenderers {
  terrain: TerrainRenderer;
  terrainDetail: TerrainDetailRenderer;
  water: WaterRenderer;
  trees: TreeRenderer;
  rail: RailRenderer;
  trains: TrainRenderer;
  road: RoadRenderer;
  houses: HouseRenderer;
  industries: IndustryRenderer;
  catchment: CatchmentOverlay;
  particles: ParticleRenderer;
}

/**
 * Build every static-world renderer and add it to `scene`.
 *
 * The order is the order they were constructed in before the extraction, which
 * matters only for the scene graph's child order (and so for nothing visible),
 * but is kept so a diff of this against the old block reads as a move.
 */
export function buildWorldRenderers(
  scene: THREE.Scene,
  map: GameMap,
  state: GameState,
): WorldRenderers {
  // V4: the 3D tier's fallback height bands take the sim's derived snow line
  // (real snow/desert comes from per-tile climate state, spec 45 §9).
  const terrain = new TerrainRenderer(map, state.landscape, state.snowLineHeight);
  const terrainDetail = new TerrainDetailRenderer(map); // G6c rock/field/river detail
  const water = new WaterRenderer(map); // G-P5 animated water (TSL)

  const trees = new TreeRenderer(map);
  // R4: street trees have no tile to read a tree type from, so they take the
  // map's own silhouette family — a tropic town is lined with palms.
  trees.climateSpecies = treeSpeciesForLandscape(state.landscape);

  const rail = new RailRenderer(map);
  const trains = new TrainRenderer(map, state.trainManager);
  const road = new RoadRenderer(map, state.roadVehicles);
  const houses = new HouseRenderer(map);
  const industries = new IndustryRenderer(map, state.industryManager);
  // pU (GAP_SCREENS row 1): station-catchment highlight overlay, toggled from
  // the station view (WID_SV_CATCHMENT). Render-only, reads no sim state.
  const catchment = new CatchmentOverlay(map);
  const particles = new ParticleRenderer(map, state.industryManager);

  for (const r of [
    terrain, terrainDetail, water, trees, rail, trains,
    road, houses, industries, catchment, particles,
  ]) {
    scene.add(r.group);
  }

  return {
    terrain, terrainDetail, water, trees, rail, trains,
    road, houses, industries, catchment, particles,
  };
}
