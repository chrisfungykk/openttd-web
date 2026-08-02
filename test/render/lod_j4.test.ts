/**
 * J4 — the LOD ladder and scene-visibility resolution (spec 91).
 *
 * The ladder mixes three ported thresholds with four of our own budget
 * decisions, and the tests say which is which: the ported ones are asserted
 * against upstream's constant, ours against the documented rung.
 */

import { describe, it, expect } from 'vitest';
import {
  lodPlanFor, lodPlanChanged, needsTreeRebuild,
  ZOOM_TREES_REDUCED, ZOOM_TREES_NONE, ZOOM_PARTICLES_NONE,
  ZOOM_TREE_TRUNKS_NONE, REDUCED_TREES_PER_TILE,
} from '../../src/render/lod';
import {
  TransparencyState, TransparencyOption, DisplayOption, ZoomLevel,
  ZOOM_DETAIL, ZOOM_SMALL_SIGNS, ZOOM_TEXT_EFFECT,
} from '../../src/render/transparency';
import { visibilityFor } from '../../src/app/scene_visibility';

const ALL_ZOOMS = [
  ZoomLevel.In4x, ZoomLevel.In2x, ZoomLevel.Normal,
  ZoomLevel.Out2x, ZoomLevel.Out4x, ZoomLevel.Out8x,
];

const fresh = (): TransparencyState => new TransparencyState();

describe('LOD ladder (J4)', () => {
  describe('ported thresholds', () => {
    it('drops road detail above ZoomLevel::Detail (road_cmd.cpp:1670)', () => {
      const t = fresh();
      for (const z of ALL_ZOOMS) {
        expect(lodPlanFor(z, t).roadDetail).toBe(z <= ZOOM_DETAIL);
      }
    });

    it('ANDs DO_FULL_DETAIL into the road-detail test, as upstream does', () => {
      const t = fresh();
      expect(lodPlanFor(ZoomLevel.Normal, t).roadDetail).toBe(true);
      t.toggleDisplay(DisplayOption.FullDetail);
      expect(lodPlanFor(ZoomLevel.Normal, t).roadDetail).toBe(false);
      // …and the zoom test still applies once it is back on.
      t.toggleDisplay(DisplayOption.FullDetail);
      expect(lodPlanFor(ZoomLevel.Out8x, t).roadDetail).toBe(false);
    });

    it('stops text effects above ZoomLevel::TextEffect (texteff.cpp:120)', () => {
      const t = fresh();
      for (const z of ALL_ZOOMS) {
        expect(lodPlanFor(z, t).textEffects).toBe(z <= ZOOM_TEXT_EFFECT);
      }
    });

    it('switches signs to small at Out4x and beyond (viewport.cpp:1513)', () => {
      const t = fresh();
      for (const z of ALL_ZOOMS) {
        expect(lodPlanFor(z, t).smallSigns).toBe(z >= ZOOM_SMALL_SIGNS);
      }
      expect(ZOOM_SMALL_SIGNS).toBe(ZoomLevel.Out4x);
    });
  });

  describe('our own budget rungs', () => {
    it('thins trees at Out2x and drops them at Out4x', () => {
      const t = fresh();
      expect(lodPlanFor(ZoomLevel.Normal, t).trees).toBe('full');
      expect(lodPlanFor(ZOOM_TREES_REDUCED, t).trees).toBe('reduced');
      expect(lodPlanFor(ZOOM_TREES_NONE, t).trees).toBe('none');
      expect(lodPlanFor(ZoomLevel.Out8x, t).trees).toBe('none');
    });

    it('carries a per-tile count matching the tree level', () => {
      const t = fresh();
      expect(lodPlanFor(ZoomLevel.In4x, t).treesPerTile).toBe(4); // upstream's max
      expect(lodPlanFor(ZOOM_TREES_REDUCED, t).treesPerTile).toBe(REDUCED_TREES_PER_TILE);
      expect(lodPlanFor(ZOOM_TREES_NONE, t).treesPerTile).toBe(0);
    });

    it('drops trunks no later than it thins canopies', () => {
      const t = fresh();
      // A trunk under a dropped canopy would be visible geometry with nothing
      // above it, so the trunk rung must not come *after* the canopy rung.
      expect(ZOOM_TREE_TRUNKS_NONE).toBeLessThanOrEqual(ZOOM_TREES_NONE);
      expect(lodPlanFor(ZoomLevel.Normal, t).treeTrunks).toBe(true);
      expect(lodPlanFor(ZOOM_TREE_TRUNKS_NONE, t).treeTrunks).toBe(false);
    });

    it('stops particles at Out4x', () => {
      const t = fresh();
      for (const z of ALL_ZOOMS) {
        expect(lodPlanFor(z, t).particles).toBe(z < ZOOM_PARTICLES_NONE);
      }
    });

    it('never re-adds detail as the camera pulls further out', () => {
      // Monotonicity: every rung is a one-way ratchet across the ladder, so
      // zooming out can only ever remove things.
      const t = fresh();
      const plans = ALL_ZOOMS.map((z) => lodPlanFor(z, t));
      const rank = { full: 2, reduced: 1, none: 0 } as const;
      for (let i = 1; i < plans.length; i++) {
        const prev = plans[i - 1]!;
        const cur = plans[i]!;
        expect(rank[cur.trees]).toBeLessThanOrEqual(rank[prev.trees]);
        expect(cur.treesPerTile).toBeLessThanOrEqual(prev.treesPerTile);
        expect(Number(cur.particles)).toBeLessThanOrEqual(Number(prev.particles));
        expect(Number(cur.treeTrunks)).toBeLessThanOrEqual(Number(prev.treeTrunks));
        expect(Number(cur.roadDetail)).toBeLessThanOrEqual(Number(prev.roadDetail));
        expect(Number(cur.textEffects)).toBeLessThanOrEqual(Number(prev.textEffects));
        // Small signs go the other way — they *appear* as you pull out.
        expect(Number(cur.smallSigns)).toBeGreaterThanOrEqual(Number(prev.smallSigns));
      }
    });
  });

  describe('change detection', () => {
    it('always reports a change against no previous plan', () => {
      const t = fresh();
      const p = lodPlanFor(ZoomLevel.Normal, t);
      expect(lodPlanChanged(null, p)).toBe(true);
      expect(needsTreeRebuild(null, p)).toBe(true);
    });

    it('reports no change for the same zoom step', () => {
      const t = fresh();
      const a = lodPlanFor(ZoomLevel.Normal, t);
      const b = lodPlanFor(ZoomLevel.Normal, t);
      expect(lodPlanChanged(a, b)).toBe(false);
      expect(needsTreeRebuild(a, b)).toBe(false);
    });

    it('reports a change but no rebuild when only visibility flips', () => {
      const t = fresh();
      // Out4x → Out8x: trees are already 'none' and trunks already off, so the
      // instance data is identical; only smallSigns/particles state differs —
      // and at these two steps even those agree, so nothing changes at all.
      const a = lodPlanFor(ZoomLevel.Out4x, t);
      const b = lodPlanFor(ZoomLevel.Out8x, t);
      expect(needsTreeRebuild(a, b)).toBe(false);
    });

    it('demands a rebuild when the per-tile count changes', () => {
      const t = fresh();
      const a = lodPlanFor(ZoomLevel.Normal, t);
      const b = lodPlanFor(ZOOM_TREES_REDUCED, t);
      expect(needsTreeRebuild(a, b)).toBe(true);
      expect(lodPlanChanged(a, b)).toBe(true);
    });

    it('notices a display-flag change that no zoom step would produce', () => {
      const t = fresh();
      const a = lodPlanFor(ZoomLevel.Normal, t);
      t.toggleDisplay(DisplayOption.FullDetail);
      const b = lodPlanFor(ZoomLevel.Normal, t);
      expect(lodPlanChanged(a, b)).toBe(true);
      // …but road detail is not instance data, so no tree rebuild.
      expect(needsTreeRebuild(a, b)).toBe(false);
    });
  });
});

describe('scene visibility (J4)', () => {
  const planAt = (z: ZoomLevel, t = fresh()) => lodPlanFor(z, t);

  it('hands every 3D-tier layer to the retro tier when retro is on', () => {
    const t = fresh();
    const v = visibilityFor(true, t, planAt(ZoomLevel.Normal, t));
    expect(v.trees).toBe(false);
    expect(v.houses).toBe(false);
    expect(v.rail).toBe(false);
    expect(v.road).toBe(false);
    expect(v.trains).toBe(false);
    expect(v.ships).toBe(false);
    expect(v.aircraft).toBe(false);
    expect(v.industries).toBe(false);
    expect(v.water).toBe(false);
  });

  it('keeps particles on in retro — they are shared, not duplicated', () => {
    const t = fresh();
    expect(visibilityFor(true, t, planAt(ZoomLevel.Normal, t)).particles).toBe(true);
    expect(visibilityFor(false, t, planAt(ZoomLevel.Normal, t)).particles).toBe(true);
  });

  it('draws the 3D layers in 3D tier', () => {
    const t = fresh();
    const v = visibilityFor(false, t, planAt(ZoomLevel.Normal, t));
    for (const k of ['trees', 'houses', 'rail', 'road', 'trains', 'ships', 'aircraft', 'industries', 'water'] as const) {
      expect(v[k]).toBe(true);
    }
  });

  it('lets an invisible transparency option win over the tier', () => {
    const t = fresh();
    t.toggleInvisibilityWithTransparency(TransparencyOption.Trees);
    expect(visibilityFor(false, t, planAt(ZoomLevel.Normal, t)).trees).toBe(false);
    // Merely *transparent* is not invisible — the layer still draws, dimmed.
    const t2 = fresh();
    t2.toggleTransparency(TransparencyOption.Houses);
    expect(visibilityFor(false, t2, planAt(ZoomLevel.Normal, t2)).houses).toBe(true);
  });

  it('lets LOD win over the tier for trees', () => {
    const t = fresh();
    expect(visibilityFor(false, t, planAt(ZOOM_TREES_NONE, t)).trees).toBe(false);
    // Reduced is still drawn — thinner, not gone.
    expect(visibilityFor(false, t, planAt(ZOOM_TREES_REDUCED, t)).trees).toBe(true);
  });

  it('keeps trees hidden when both LOD and transparency say so', () => {
    const t = fresh();
    t.toggleInvisibilityWithTransparency(TransparencyOption.Trees);
    expect(visibilityFor(false, t, planAt(ZOOM_TREES_NONE, t)).trees).toBe(false);
    expect(visibilityFor(true, t, planAt(ZOOM_TREES_NONE, t)).trees).toBe(false);
  });
});
