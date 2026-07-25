/**
 * G6d — per-type vehicle silhouettes. Refines the G-P3 vehicle bodies into more
 * recognisable shapes (ship: hull + bow + bridge + funnel + mast; plane:
 * fuselage + nose + wings + tailplane + fin + two engines; road: cab/body +
 * detail + wheels). Each type exposes its `*Parts()` primitive list (so the part
 * count is testable) and a merged single-draw-call geometry. Presentation-only.
 */

import * as THREE from 'three/webgpu';
import { box, cyl, merge } from './models';

/** Train loco: hood + cab + roof + chimney + two bogies (6 parts). */
export function locoParts(): THREE.BufferGeometry[] {
  return [
    box(0.62, 0.2, 0.26, 0x27408b, -0.08, 0.05, 0), // hood
    box(0.24, 0.16, 0.26, 0x1b2c60, 0.28, 0.05, 0), // cab
    box(0.86, 0.05, 0.28, 0x14204a, 0, 0.25, 0), // roof
    cyl(0.05, 0.06, 0.12, 0x101418, -0.28, 0.25, 0, 6), // chimney
    box(0.2, 0.05, 0.28, 0x0c0f14, 0.24, 0, 0), // front bogie
    box(0.2, 0.05, 0.28, 0x0c0f14, -0.24, 0, 0), // rear bogie
  ];
}
export const locoBody = (): THREE.BufferGeometry => merge(locoParts());

/** Train wagon: body + roof + two bogies (4 parts). */
export function wagonParts(): THREE.BufferGeometry[] {
  return [
    box(0.72, 0.16, 0.26, 0x8b5a2b, 0, 0.05, 0),
    box(0.72, 0.04, 0.28, 0x6a4420, 0, 0.21, 0),
    box(0.18, 0.05, 0.28, 0x0c0f14, 0.24, 0, 0),
    box(0.18, 0.05, 0.28, 0x0c0f14, -0.24, 0, 0),
  ];
}
export const wagonBody = (): THREE.BufferGeometry => merge(wagonParts());

/** Ship: tapered bow + hull + white bridge + funnel + mast (5 parts). */
export function shipParts(): THREE.BufferGeometry[] {
  return [
    box(0.5, 0.12, 0.24, 0x8a3428, 0.0, 0.02, 0), // hull midbody
    box(0.16, 0.1, 0.14, 0x7a2c22, 0.32, 0.03, 0), // tapered bow (narrower, forward)
    box(0.24, 0.13, 0.2, 0xe8e8ea, 0.02, 0.14, 0), // bridge / superstructure
    cyl(0.045, 0.05, 0.12, 0xc03028, -0.04, 0.27, 0, 6), // funnel
    box(0.03, 0.18, 0.03, 0xdedede, -0.16, 0.14, 0), // mast
  ];
}
export const shipHull = (): THREE.BufferGeometry => merge(shipParts());

/** Plane: fuselage + nose + swept wings + tailplane + fin + two engines (7 parts). */
export function planeParts(): THREE.BufferGeometry[] {
  return [
    box(0.5, 0.11, 0.12, 0xe6ebf0, 0, 0, 0), // fuselage
    box(0.1, 0.09, 0.1, 0xd0d8e0, 0.28, 0.01, 0), // nose (tapered forward)
    box(0.14, 0.03, 0.5, 0xc6d0da, -0.02, 0.03, 0), // wings
    box(0.1, 0.03, 0.16, 0xc6d0da, -0.2, 0.03, 0), // tailplane
    box(0.08, 0.12, 0.03, 0xb43a3a, -0.21, 0.05, 0), // fin
    box(0.09, 0.06, 0.06, 0x9098a2, -0.02, -0.02, 0.2), // engine (starboard)
    box(0.09, 0.06, 0.06, 0x9098a2, -0.02, -0.02, -0.2), // engine (port)
  ];
}
export const planeBody = (): THREE.BufferGeometry => merge(planeParts());

/** Bus: body + window band + roof + front & rear wheels (5 parts). */
export function busParts(): THREE.BufferGeometry[] {
  return [
    box(0.4, 0.15, 0.2, 0xcf3b2f, 0, 0.04, 0),
    box(0.42, 0.06, 0.22, 0x2a3038, 0, 0.13, 0), // window band
    box(0.4, 0.05, 0.2, 0xe0c040, 0, 0.19, 0), // roof
    box(0.06, 0.06, 0.22, 0x18181c, 0.14, 0, 0), // front axle/wheels
    box(0.06, 0.06, 0.22, 0x18181c, -0.14, 0, 0), // rear axle/wheels
  ];
}
export const busBody = (): THREE.BufferGeometry => merge(busParts());

/** Truck: cab + freight box + wheels (4 parts). */
export function truckParts(): THREE.BufferGeometry[] {
  return [
    box(0.16, 0.14, 0.2, 0x2f6bcf, -0.13, 0.04, 0), // cab
    box(0.26, 0.18, 0.22, 0xb0b6be, 0.08, 0.04, 0), // freight box
    box(0.06, 0.06, 0.22, 0x18181c, -0.13, 0, 0), // front wheels
    box(0.06, 0.06, 0.22, 0x18181c, 0.12, 0, 0), // rear wheels
  ];
}
export const truckBody = (): THREE.BufferGeometry => merge(truckParts());

/** Tram: body + roof + pantograph + wheels (4 parts). */
export function tramParts(): THREE.BufferGeometry[] {
  return [
    box(0.44, 0.16, 0.18, 0x2f9c4a, 0, 0.04, 0),
    box(0.44, 0.05, 0.2, 0x1f6c34, 0, 0.2, 0),
    box(0.03, 0.1, 0.03, 0x303030, 0, 0.25, 0), // pantograph stub
    box(0.06, 0.05, 0.2, 0x18181c, 0, 0, 0), // wheels/trucks
  ];
}
export const tramBody = (): THREE.BufferGeometry => merge(tramParts());
