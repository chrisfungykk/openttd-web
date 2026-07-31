/**
 * V3 (spec 44 §4): 3D-tier vehicle livery — resolves a company `Colours` value
 * (gfx_type.h:282-302) to an RGB THREE.Color via the 2CC gradient
 * (`COLOUR_GRADIENT`, palette.cpp:388-391) and the DOS palette, for
 * `InstancePool.setColorAt` (the hook the roadmap flagged as dead).
 *
 * The sim currently models a single player company (multi-company colour
 * state is RUN S4); `PLAYER_COMPANY_COLOUR` pins its colour to DARK_BLUE (0),
 * upstream's first-company default.
 */

import * as THREE from 'three/webgpu';
import { COLOUR_GRADIENT, DOS_PALETTE } from './palette';

/** Upstream first-company default colour (Colours COLOUR_DARK_BLUE = 0). */
export const PLAYER_COMPANY_COLOUR = 0;

/** Shade index used for the body colour (mid-gradient, shade 4 of 8). */
const BODY_SHADE = 4;

const cache = new Map<number, THREE.Color>();

/** Company colour (0-15) → linear THREE.Color of its body shade. */
export function companyColor(colour: number): THREE.Color {
  let c = cache.get(colour);
  if (!c) {
    const idx = COLOUR_GRADIENT[colour]?.[BODY_SHADE] ?? 135;
    c = new THREE.Color(
      DOS_PALETTE[idx * 4]! / 255,
      DOS_PALETTE[idx * 4 + 1]! / 255,
      DOS_PALETTE[idx * 4 + 2]! / 255,
    );
    cache.set(colour, c);
  }
  return c;
}
