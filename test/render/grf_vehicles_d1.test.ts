/**
 * D1 (spec 65 §8) — the render-tier binding: load-order override, the closed
 * sprite set the atlas packs, and the atlas key space.
 */

import { describe, expect, it } from 'vitest';
import { GrfVehicleSprites, grfSpriteKey, FEATURE_FOR_KIND } from '../../src/render/grf_vehicles';
import { GrfFeature } from '../../src/sim/newgrf_vehicle_sprites';
import type { ScanRecord } from '../../src/sim/newgrf_act5';
import type { GrfAssets } from '../../src/render/grf_assets';

const real = (): ScanRecord => ({ data: new Uint8Array([0]), isRealSprite: true });
const pseudo = (...b: number[]): ScanRecord => ({ data: new Uint8Array(b), isRealSprite: false });
const act1 = (feature: number, sets: number, ents: number): ScanRecord =>
  pseudo(0x01, feature, sets, ents);
const act2real = (groupId: number, sets: number[]): ScanRecord =>
  pseudo(0x02, 0x00, groupId, sets.length, 0, ...sets.flatMap((s) => [s & 0xff, s >> 8]));
const act3 = (ids: number[], def: number): ScanRecord =>
  pseudo(0x03, 0x00, ids.length, ...ids, 0, def & 0xff, def >> 8);

/** A stand-in asset reader — the binding only ever checks it for presence. */
const stubAssets = (): GrfAssets => ({} as GrfAssets);

/** One GRF: `sets` sets of `ents` sprites, engine `engineId` drawn from set 0. */
const grf = (engineId: number, sets = 1, ents = 8): { records: ScanRecord[]; assets: GrfAssets } => ({
  records: [
    act1(0x00, sets, ents), ...Array.from({ length: sets * ents }, real),
    act2real(1, [0]),
    act3([engineId], 1),
  ],
  assets: stubAssets(),
});

const state = (engineId: number, direction = 0): Parameters<GrfVehicleSprites['resolve']>[0] => ({
  feature: GrfFeature.Trains, engineId, direction,
  cargoCount: 0, cargoCap: 10, loading: false,
});

describe('D1 GrfVehicleSprites', () => {
  it('resolves a vehicle to its GRF index and own-sprite index', () => {
    const gv = new GrfVehicleSprites();
    gv.setGrfs([grf(5)]);
    expect(gv.resolve(state(5, 3))).toEqual({ grf: 0, spriteIndex: 3 });
  });

  it('returns null for a vehicle no GRF claims, so the base set draws', () => {
    const gv = new GrfVehicleSprites();
    gv.setGrfs([grf(5)]);
    expect(gv.resolve(state(6))).toBeNull();
  });

  it('lets a later GRF win — load order is an override chain', () => {
    const gv = new GrfVehicleSprites();
    gv.setGrfs([grf(5), grf(5)]);
    expect(gv.resolve(state(5))!.grf).toBe(1);
  });

  it('falls through to an earlier GRF when the later one does not claim it', () => {
    const gv = new GrfVehicleSprites();
    gv.setGrfs([grf(5), grf(9)]);
    expect(gv.resolve(state(5))!.grf).toBe(0);
    expect(gv.resolve(state(9))!.grf).toBe(1);
  });

  it('skips a GRF whose file could not be read as a container', () => {
    const gv = new GrfVehicleSprites();
    gv.setGrfs([grf(5), { records: grf(5).records, assets: null }]);
    expect(gv.resolve(state(5))!.grf).toBe(0);
  });

  it('reports inactive when no GRF defines vehicle sprites', () => {
    const gv = new GrfVehicleSprites();
    expect(gv.active).toBe(false);
    gv.setGrfs([{ records: [act1(0x00, 1, 8)], assets: stubAssets() }]);
    expect(gv.active).toBe(false); // sets but no Action 3
    gv.setGrfs([grf(5)]);
    expect(gv.active).toBe(true);
  });

  it('replaces the whole set on a reload rather than accumulating', () => {
    const gv = new GrfVehicleSprites();
    gv.setGrfs([grf(5)]);
    gv.setGrfs([grf(9)]);
    expect(gv.resolve(state(5))).toBeNull();
    expect(gv.resolve(state(9))).not.toBeNull();
  });
});

describe('D1 allSprites — the closed set the atlas packs', () => {
  it('enumerates every entry of every set a vehicle feature can reach', () => {
    const gv = new GrfVehicleSprites();
    gv.setGrfs([grf(5, 2, 4)]);
    expect(gv.allSprites()).toHaveLength(8);
    expect(gv.allSprites()[0]).toEqual({ grf: 0, spriteIndex: 0 });
    expect(gv.allSprites()[7]).toEqual({ grf: 0, spriteIndex: 7 });
  });

  it('skips sets for features no Action 3 map covers', () => {
    const gv = new GrfVehicleSprites();
    gv.setGrfs([{
      records: [
        act1(0x00, 1, 4), real(), real(), real(), real(),
        act1(0x02, 1, 4), real(), real(), real(), real(),
        act2real(1, [0]), act3([5], 1),
      ],
      assets: stubAssets(),
    }]);
    // Only the train sets — the ship sets have no map, so nothing can draw them.
    expect(gv.allSprites()).toHaveLength(4);
  });

  it('contributes nothing for a GRF with no maps at all', () => {
    const gv = new GrfVehicleSprites();
    gv.setGrfs([{ records: [act1(0x00, 1, 8)], assets: stubAssets() }]);
    expect(gv.allSprites()).toEqual([]);
  });
});

describe('D1 atlas key space', () => {
  it('cannot collide with a base-set global sprite id', () => {
    expect(grfSpriteKey(0, 5)).toBe('grf:0:5');
    expect(grfSpriteKey(0, 5)).not.toBe(String(5));
  });

  it('separates sprites from different GRFs at the same index', () => {
    expect(grfSpriteKey(0, 3)).not.toBe(grfSpriteKey(1, 3));
  });

  it('maps every RetroVehicle kind to its GRF feature', () => {
    expect(FEATURE_FOR_KIND['train']).toBe(GrfFeature.Trains);
    expect(FEATURE_FOR_KIND['road']).toBe(GrfFeature.RoadVehicles);
    expect(FEATURE_FOR_KIND['ship']).toBe(GrfFeature.Ships);
    expect(FEATURE_FOR_KIND['aircraft']).toBe(GrfFeature.Aircraft);
  });
});
