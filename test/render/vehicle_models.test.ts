/**
 * G6d — per-type vehicle silhouettes. Geometry-count oracles: each type is a
 * recognisable multi-part shape (not a single box), and the merged single-draw
 * geometry preserves the summed vertex count of its parts.
 */

import { describe, expect, it } from 'vitest';
import {
  shipParts,
  planeParts,
  busParts,
  truckParts,
  tramParts,
  locoParts,
  wagonParts,
  shipHull,
  planeBody,
} from '../../src/render/vehicle_models';

describe('G6d vehicle silhouettes', () => {
  it('each type has the expected part count', () => {
    expect(shipParts().length).toBe(5); // hull, bow, bridge, funnel, mast
    expect(planeParts().length).toBe(7); // fuselage, nose, wings, tailplane, fin, 2 engines
    expect(busParts().length).toBe(5); // body, windows, roof, 2 axles
    expect(truckParts().length).toBe(4); // cab, box, 2 axles
    expect(tramParts().length).toBe(4); // body, roof, pantograph, trucks
    expect(locoParts().length).toBe(6); // hood, cab, roof, chimney, 2 bogies
    expect(wagonParts().length).toBe(4); // body, roof, 2 bogies
  });

  it('every silhouette is multi-part (recognisable, not a plain box)', () => {
    for (const parts of [shipParts(), planeParts(), busParts(), truckParts(), tramParts(), locoParts(), wagonParts()]) {
      expect(parts.length).toBeGreaterThan(1);
    }
  });

  it('the merged geometry preserves the summed vertex count (one draw call)', () => {
    const sum = (arr: { getAttribute(n: string): { count: number } }[]): number =>
      arr.reduce((n, p) => n + p.getAttribute('position').count, 0);
    expect(shipHull().getAttribute('position').count).toBe(sum(shipParts()));
    expect(planeBody().getAttribute('position').count).toBe(sum(planeParts()));
  });
});
