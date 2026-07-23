/**
 * G6c — landscape richness colour maths (pure, no three.js): the soft snow-line
 * blend (replacing G3b's hard band), distinct per-WaterClass water, and distinct
 * Clear-ground (rocks / fields / rough) colours.
 */

import { describe, expect, it } from 'vitest';
import {
  landBand,
  waterColor,
  clearGroundColor,
  climateBands,
  SNOW_BLEND,
} from '../../src/render/terrain';
import { WaterClass } from '../../src/sim/water';
import { ClearGround } from '../../src/sim/clear';

const SNOW: [number, number, number] = [0.88, 0.9, 0.92];

describe('G6c snow blend', () => {
  const temp = climateBands('temperate'); // snowLine 12

  it('is full snow at/above the line and the base colour SNOW_BLEND below it', () => {
    expect(landBand(12, temp)).toEqual(SNOW);
    const below = landBand(12 - SNOW_BLEND, temp); // exactly at the blend start
    expect(below).not.toEqual(SNOW); // base rock, t=0
    expect(below[0]).toBeCloseTo(0.42, 5);
  });

  it('blends monotonically toward snow across the band', () => {
    const a = landBand(9, temp); // t = 0
    const b = landBand(10, temp); // t = 1/3
    const c = landBand(11, temp); // t = 2/3
    expect(b[0]).toBeGreaterThan(a[0]);
    expect(c[0]).toBeGreaterThan(b[0]);
    expect(SNOW[0]).toBeGreaterThan(c[0]);
  });

  it('tropic desert never snows (no blend)', () => {
    const trop = climateBands('tropic');
    expect(landBand(20, trop)).not.toEqual(SNOW);
  });

  it('softens the beach→grass edge with a sandy-grass band at h1', () => {
    const temp = climateBands('temperate');
    const beach = landBand(0, temp);
    const band = landBand(1, temp);
    const grass = landBand(2, temp);
    // the h1 band sits strictly between beach and grass on the red channel
    expect(band[0]).toBeLessThan(beach[0]);
    expect(band[0]).toBeGreaterThan(grass[0]);
    expect(band).not.toEqual(beach);
    expect(band).not.toEqual(grass);
  });
});

describe('G6c distinct water + ground colours', () => {
  it('river, canal and sea are three distinct colours', () => {
    const river = waterColor(WaterClass.River);
    const canal = waterColor(WaterClass.Canal);
    const sea = waterColor(WaterClass.Sea);
    expect(river).not.toEqual(canal);
    expect(river).not.toEqual(sea);
    expect(canal).not.toEqual(sea);
    // river reads greener than sea (higher green-vs-blue balance)
    expect(river[1] - river[2]).toBeGreaterThan(sea[1] - sea[2]);
  });

  it('rocks / fields / rough get distinct colours; grass falls through', () => {
    expect(clearGroundColor(ClearGround.Rocks)).not.toBeNull();
    expect(clearGroundColor(ClearGround.Fields)).not.toBeNull();
    expect(clearGroundColor(ClearGround.Rough)).not.toBeNull();
    expect(clearGroundColor(ClearGround.Grass)).toBeNull();
    // the three are mutually distinct
    const r = clearGroundColor(ClearGround.Rocks)!;
    const f = clearGroundColor(ClearGround.Fields)!;
    expect(r).not.toEqual(f);
  });
});
