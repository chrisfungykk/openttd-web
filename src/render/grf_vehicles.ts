/**
 * NewGRF vehicle sprite binding (D1, spec 65 §8) — the render tier's view of
 * the sim-side resolver.
 *
 * Owns one `GrfVehicleData` per loaded GRF, in list order, and answers the only
 * question the renderer has: *for this vehicle, which sprite — and out of which
 * file?* A null answer means "no GRF supplies this", which is the fallback path
 * upstream's `Train::GetImage` takes (train_cmd.cpp:494-512) and which leaves
 * our base-set sprite (spec 41) untouched.
 *
 * Three.js-free: this is a lookup layer, and the retro renderer does the drawing.
 */

import {
  resolveVehicleSprite, resolveVehicleSpriteStack, engineColourMap,
  scanVehicleSprites, GrfFeature,
  type ColourMapping, type GrfVehicleData, type VehicleSpriteState,
} from '../sim/newgrf_vehicle_sprites';
import type { ScanRecord } from '../sim/newgrf_act5';
import type { GrfAssets } from './grf_assets';

/** A resolved NewGRF sprite: which GRF, and which of its real sprites. */
export interface GrfSpriteHit {
  /** Index into the loaded-GRF list (its load order). */
  grf: number;
  /** Index among that GRF's real sprites, in file order. */
  spriteIndex: number;
}

/** `RetroVehicle.kind` → the GRF feature that draws it. */
export const FEATURE_FOR_KIND: Record<string, GrfFeature> = {
  train: GrfFeature.Trains,
  road: GrfFeature.RoadVehicles,
  ship: GrfFeature.Ships,
  aircraft: GrfFeature.Aircraft,
};

/**
 * The atlas key for a GRF sprite. Base-set sprites key on their global id
 * (`String(id)`), so the prefix keeps the two spaces from colliding — a GRF's
 * real-sprite index 5 is not global sprite 5.
 */
export function grfSpriteKey(grf: number, spriteIndex: number): string {
  return `grf:${grf}:${spriteIndex}`;
}

export class GrfVehicleSprites {
  /** Per-GRF scan results, in load order. */
  private data: GrfVehicleData[] = [];
  /** The asset readers those indices resolve against, same order. */
  private assets: (GrfAssets | null)[] = [];

  /**
   * Replace the whole set. Called on every GRF list change — the list is the
   * source of truth and the scans are cheap relative to a sprite decode.
   */
  setGrfs(entries: readonly { records: readonly ScanRecord[]; assets: GrfAssets | null }[]): void {
    this.data = entries.map((e) => scanVehicleSprites(e.records));
    this.assets = entries.map((e) => e.assets);
  }

  /** Does any loaded GRF define vehicle sprites at all? */
  get active(): boolean {
    return this.data.some((d) => d.maps.length > 0 && d.sets.size > 0);
  }

  /**
   * Resolve a vehicle. Later GRFs win: the load order is an override chain, the
   * same rule the roster fold (spec 61 §4) and the Action 5 override table
   * (spec 62 §5) already use.
   */
  resolve(v: VehicleSpriteState): GrfSpriteHit | null {
    for (let i = this.data.length - 1; i >= 0; i--) {
      if (!this.assets[i]) continue;
      const idx = resolveVehicleSprite(this.data[i]!, v);
      if (idx !== null) return { grf: i, spriteIndex: idx };
    }
    return null;
  }

  /**
   * D9 (spec 73 §4): every layer a stacking engine draws, innermost first.
   *
   * A non-stacking engine yields the single layer `resolve` would — the loop
   * ends after one pass because register 0x100 is forced to zero — so callers
   * can use this unconditionally.
   */
  resolveStack(v: VehicleSpriteState): (GrfSpriteHit & { pal: number })[] {
    for (let i = this.data.length - 1; i >= 0; i--) {
      if (!this.assets[i]) continue;
      const layers = resolveVehicleSpriteStack(this.data[i]!, v);
      if (layers.length > 0) {
        return layers.map((l) => ({ grf: i, spriteIndex: l.spriteIndex, pal: l.pal }));
      }
    }
    return [];
  }

  /**
   * D9 (spec 73 §3): the recolour `CBID_VEHICLE_COLOUR_MAPPING` asks for, or
   * null when no GRF answers — in which case the company livery applies as it
   * always has.
   */
  colourMap(v: VehicleSpriteState): ColourMapping | null {
    for (let i = this.data.length - 1; i >= 0; i--) {
      if (!this.assets[i]) continue;
      const m = engineColourMap(this.data[i]!, v);
      if (m) return m;
    }
    return null;
  }

  /**
   * Every (grf, spriteIndex) pair any loaded GRF could ever draw, so the atlas
   * can pack them as a closed set up front — the same reason `vehicleSpriteIds`
   * enumerates the base-set vehicle sprites (spec 41 §V1c): a vehicle moves
   * every frame, and the dynamic pass can only look up rects already packed.
   *
   * This is the union of every sprite set a *vehicle-feature* Action 3 map can
   * reach, which is bounded by the GRF's own set table rather than by the fleet.
   */
  allSprites(): GrfSpriteHit[] {
    const out: GrfSpriteHit[] = [];
    for (let i = 0; i < this.data.length; i++) {
      if (!this.assets[i]) continue;
      const d = this.data[i]!;
      if (d.maps.length === 0) continue;
      const features = new Set(d.maps.map((m) => m.feature));
      for (const [key, range] of d.sets) {
        const feature = key >>> 16;
        if (!features.has(feature)) continue;
        for (let e = 0; e < range.count; e++) out.push({ grf: i, spriteIndex: range.first + e });
      }
    }
    return out;
  }

  /** The asset reader a hit resolves against (its decoded pixels live there). */
  assetsFor(grf: number): GrfAssets | null {
    return this.assets[grf] ?? null;
  }
}
