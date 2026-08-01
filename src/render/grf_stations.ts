/**
 * NewGRF station layout → drawable pieces (D8, spec 72 §4).
 *
 * The render tier's half: a parsed station tile layout becomes the same
 * `InfraPiece` list the built-in station art produces, so the retro renderer
 * draws it through the path it already has. Sprites that are the GRF's own
 * resolve to the `grf:<grf>:<index>` atlas key D1 introduced.
 *
 * Three.js-free — this is a projection, not a renderer.
 */

import {
  scanStationSpecs, stationTileLayout,
  type StationSpec, type StationScanRecord,
} from '../sim/newgrf_stations';
import { SPRITE_MODIFIER_CUSTOM_SPRITE } from '../sim/newgrf_layout';
import { grfSpriteKey } from './grf_vehicles';
import type { InfraPiece } from './retro_infra';
import type { GrfAssets } from './grf_assets';

/**
 * A piece keyed by *atlas key* rather than sprite id, because a GRF's own
 * sprite has no global id (spec 65 §8). The retro renderer resolves either.
 */
export interface KeyedPiece {
  key: string;
  kind: 'ground' | 'billboard';
}

/** Where a station tile sits within its station, for layout selection. */
export interface StationTilePos {
  platforms: number;
  length: number;
  platform: number;
  tile: number;
  axis: number;
}

/** One sprite reference → an atlas key, or null when it cannot be drawn. */
function spriteKey(sprite: number, grf: number): string | null {
  if (sprite === 0) return null; // dropped by DODRAW, or simply absent
  if ((sprite & SPRITE_MODIFIER_CUSTOM_SPRITE) !== 0) {
    return grfSpriteKey(grf, (sprite & ~SPRITE_MODIFIER_CUSTOM_SPRITE) >>> 0);
  }
  return String(sprite);
}

export class GrfStationSprites {
  /** Per-GRF station specs, in load order. */
  private specs: Map<number, StationSpec>[] = [];
  private assets: (GrfAssets | null)[] = [];

  /** Replace the whole set — the GRF list is the source of truth. */
  setGrfs(entries: readonly { records: readonly StationScanRecord[]; assets: GrfAssets | null }[]): void {
    this.specs = entries.map((e) => scanStationSpecs(e.records));
    this.assets = entries.map((e) => e.assets);
  }

  /** Does any loaded GRF define station layouts? */
  get active(): boolean {
    return this.specs.some((m) => [...m.values()].some((s) => s.renderdata.length > 0));
  }

  /**
   * The pieces for one station tile, or null to fall back to the built-in art.
   *
   * `specId` is the GRF's **station spec id**, not our station id: upstream a
   * player picks a station *class and type* when building, and that choice is
   * stored per station. Our build command has no such picker, so every station
   * takes spec 0 — the GRF's first — which is what upstream's own default
   * selection resolves to. Wiring a picker is spec 72 §5's deferral.
   *
   * Later GRFs win, as everywhere else in the load order. A spec that yields no
   * drawable piece is treated as no spec at all — a station whose every sprite
   * failed to resolve should draw the default platform, not nothing.
   */
  pieces(specId: number, pos: StationTilePos): KeyedPiece[] | null {
    for (let g = this.specs.length - 1; g >= 0; g--) {
      if (!this.assets[g]) continue;
      const spec = this.specs[g]!.get(specId);
      if (!spec) continue;
      const layout = stationTileLayout(
        spec, pos.platforms, pos.length, pos.platform, pos.tile, pos.axis);
      if (!layout) continue;

      const out: KeyedPiece[] = [];
      const ground = spriteKey(layout.ground.sprite, g);
      if (ground) out.push({ key: ground, kind: 'ground' });
      for (const entry of layout.seq) {
        const key = spriteKey(entry.image.sprite, g);
        if (key) out.push({ key, kind: 'billboard' });
      }
      if (out.length > 0) return out;
    }
    return null;
  }

  /**
   * Every GRF sprite any station layout can draw, for atlas pre-packing — the
   * same closed-set argument as the vehicle sprites (spec 65 §8). Station tiles
   * are static, so this only matters across rebuilds, but the atlas is built
   * once and a tile placed afterwards must find its sprite already in it.
   */
  allSprites(): { grf: number; spriteIndex: number }[] {
    const out: { grf: number; spriteIndex: number }[] = [];
    const seen = new Set<string>();
    for (let g = 0; g < this.specs.length; g++) {
      if (!this.assets[g]) continue;
      for (const spec of this.specs[g]!.values()) {
        for (const layout of spec.renderdata) {
          for (const s of [layout.ground.sprite, ...layout.seq.map((e) => e.image.sprite)]) {
            if ((s & SPRITE_MODIFIER_CUSTOM_SPRITE) === 0) continue;
            const idx = (s & ~SPRITE_MODIFIER_CUSTOM_SPRITE) >>> 0;
            const k = `${g}:${idx}`;
            if (seen.has(k)) continue;
            seen.add(k);
            out.push({ grf: g, spriteIndex: idx });
          }
        }
      }
    }
    return out;
  }

  assetsFor(grf: number): GrfAssets | null {
    return this.assets[grf] ?? null;
  }
}

/** Built-in pieces, re-keyed so both paths speak the same language. */
export function keyedFrom(pieces: readonly InfraPiece[]): KeyedPiece[] {
  return pieces.map((p) => ({ key: String(p.spriteId), kind: p.kind }));
}
