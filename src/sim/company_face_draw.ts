/**
 * Company manager face composition — D3, spec 67. Pure: no DOM, no sprite
 * access, no three.js.
 *
 * S4 (spec 58 §7) transcribed the four style tables, the bit accessors, the
 * active-variable mask and the validator, and deferred the *drawing*. This is
 * the twenty lines that were missing: turning a `(style, bits)` pair into an
 * ordered list of sprites with their recolours. Fetching pixels and blitting
 * them stays in the render tier.
 *
 * Upstream: ref/openttd @ 15.3
 *   src/company_gui.cpp:1120-1161          (DrawCompanyManagerFace)
 *   src/company_manager_face.h:104-108     (FaceVar::GetSprite)
 *   src/table/sprites.h:336                (SPR_GRADIENT)
 *   src/table/sprites.h:1595-1603          (PALETTE_TO_* recolour ids)
 */

import { activeFaceVars, faceBits, type FaceVar } from './companies';
import { faceVarsFor } from './data/company_faces';

/** `SPR_GRADIENT` (sprites.h:336) — the background behind every face. */
export const SPR_GRADIENT = 874;

/**
 * `PALETTE_RECOLOUR_START` (sprites.h:1589). `GetColourPalette(colour)` is
 * `PALETTE_RECOLOUR_START + colour` (sprite.h:188), so a recolour sprite id is
 * a *company colour* index plus this base — which is what lets the face reuse
 * our 2CC remap rather than needing a recolour-sprite decoder (spec 67 §2).
 */
export const PALETTE_RECOLOUR_START = 775;

/**
 * The three recolour sprites a palette variable can select
 * (sprites.h:1595-1603). Each is `PALETTE_RECOLOUR_START + Colours` — brown is
 * colour 13, blue 8, green 6 (gfx_type.h:282-302).
 */
export const PALETTE_TO_BROWN = 788;
export const PALETTE_TO_BLUE = 783;
export const PALETTE_TO_GREEN = 781;

/**
 * The company-colour index a recolour sprite id stands for, or null if the id
 * is not one of the sixteen company recolours.
 */
export function recolourToCompanyColour(recolour: number): number | null {
  const c = recolour - PALETTE_RECOLOUR_START;
  return c >= 0 && c < 16 ? c : null;
}

/** `GetBits` order: 0 brown, 1 blue, 2 green (company_gui.cpp:1140-1143). */
const FACE_PALETTES = [PALETTE_TO_BROWN, PALETTE_TO_BLUE, PALETTE_TO_GREEN];

/** One drawn layer: a sprite, and the recolour to draw it through. */
export interface FaceLayer {
  sprite: number;
  /** Recolour sprite id, or null to draw with the sprite's own colours. */
  recolour: number | null;
  /** The variable this layer came from, for the inspector and the tests. */
  varIndex: number;
}

export interface ComposedFace {
  /** Background gradient, drawn first through the company's colour remap. */
  gradient: number;
  /** Face parts in table order — which *is* z-order (spec 67 §1). */
  layers: FaceLayer[];
}

/**
 * `FaceVar::GetSprite` (company_manager_face.h:104-108): the base SpriteID plus
 * the variable's current value. A `length == 0` variable reads zero bits and
 * always draws its base sprite — those are the fixed head layers.
 */
export function faceSprite(bits: number, v: FaceVar): number {
  return v.data + faceBits(bits, v);
}

/**
 * The recolour each *variable index* is drawn through, derived from the palette
 * variables (company_gui.cpp:1132-1147).
 *
 * A palette variable draws nothing itself: its `data` is a mask over variable
 * indices, and its effect is to recolour those variables' sprites. Eye colour is
 * one such variable pointing at the eye sprites.
 */
export function facePalettes(
  bits: number, vars: readonly FaceVar[], active = activeFaceVars(bits, vars),
): Map<number, number> {
  const out = new Map<number, number>();
  for (let i = 0; i < vars.length; i++) {
    if ((active & (1 << i)) === 0) continue;
    const v = vars[i]!;
    if (v.type !== 'palette') continue;
    // Upstream's `default: NOT_REACHED()` is unreachable for a face the
    // validator accepted; a face out of a save can be anything, so clamp.
    const pal = FACE_PALETTES[faceBits(bits, v)] ?? PALETTE_TO_BROWN;
    for (let affected = 0; affected < 32; affected++) {
      if ((v.data & (1 << affected)) !== 0) out.set(affected, pal);
    }
  }
  return out;
}

/**
 * Compose a face into its ordered layer list (`DrawCompanyManagerFace`,
 * company_gui.cpp:1120-1161).
 *
 * Every layer is drawn at the same position — face sprites are full-size
 * bitmaps with their own transparent margins, so compositing is pure overdraw
 * and the whole face is positioned once, by the gradient's dimensions.
 */
export function composeFace(style: number, bits: number): ComposedFace {
  const vars = faceVarsFor(style);
  const active = activeFaceVars(bits, vars);
  const palettes = facePalettes(bits, vars, active);

  const layers: FaceLayer[] = [];
  for (let i = 0; i < vars.length; i++) {
    if ((active & (1 << i)) === 0) continue;
    const v = vars[i]!;
    if (v.type !== 'sprite') continue;
    layers.push({ sprite: faceSprite(bits, v), recolour: palettes.get(i) ?? null, varIndex: i });
  }
  return { gradient: SPR_GRADIENT, layers };
}

/**
 * Every sprite id any valid face can use, for atlas pre-packing — the same
 * closed-set argument as the vehicle sprites (spec 41 §V1c). Bounded by the
 * style tables: each sprite variable contributes `validValues` consecutive ids.
 */
export function faceSpriteIds(): number[] {
  const ids = new Set<number>([SPR_GRADIENT]);
  for (let style = 0; style < 4; style++) {
    for (const v of faceVarsFor(style)) {
      if (v.type !== 'sprite') continue;
      for (let k = 0; k < Math.max(1, v.validValues); k++) ids.add(v.data + k);
    }
  }
  return [...ids].sort((a, b) => a - b);
}
