/**
 * Company manager face painting (D3, spec 67 §4) — the render tier's half.
 *
 * `composeFace` (sim) says which sprites, in what order, with what recolour;
 * this fetches their pixels from the OpenGFX reader and paints them into a
 * canvas. Every layer is drawn at the same position: face sprites are full-size
 * bitmaps with their own transparent margins, so compositing is pure overdraw
 * (company_gui.cpp:1152-1160).
 */

import { composeFace, recolourToCompanyColour } from '../sim/company_face_draw';
import { spriteToRgba } from './sprite';
import type { GrfAssets } from './grf_assets';

/** One painted layer's pixels, ready to blit. */
export interface PaintedLayer {
  rgba: Uint8Array;
  width: number;
  height: number;
  /** Sprite offsets, so a part lands where the artist put it. */
  xoff: number;
  yoff: number;
}

export interface PaintedFace {
  layers: PaintedLayer[];
  /** The gradient's size, which is what positions the whole face (:1122-1124). */
  width: number;
  height: number;
}

function paintOne(
  assets: GrfAssets, sprite: number, companyColour: number | null,
): PaintedLayer | null {
  const spr = assets.getSprite(sprite);
  if (!spr) return null;
  const off = assets.spriteOffset(sprite);
  return {
    rgba: spriteToRgba(spr, assets.isIndexed(sprite), undefined, companyColour),
    width: spr.width, height: spr.height,
    xoff: off.x, yoff: off.y,
  };
}

/**
 * Paint a face into its layer bitmaps. Returns null when the base set has no
 * face art at all, so the caller can keep its placeholder rather than draw an
 * empty box.
 *
 * `companyColour` recolours the *gradient*; a face part's own recolour comes
 * from its palette variable, and both resolve through the same 2CC remap
 * because a recolour sprite id is a company colour plus 775 (spec 67 §2).
 */
export function paintFace(
  assets: GrfAssets, style: number, bits: number, companyColour: number | null,
): PaintedFace | null {
  const face = composeFace(style, bits);
  const gradient = paintOne(assets, face.gradient, companyColour);
  if (!gradient) return null;

  const layers: PaintedLayer[] = [gradient];
  for (const layer of face.layers) {
    const colour = layer.recolour === null ? null : recolourToCompanyColour(layer.recolour);
    const painted = paintOne(assets, layer.sprite, colour);
    // A missing part is skipped, not fatal: the rest of the face still draws,
    // which is the same tolerance the vehicle path takes (spec 65 §5).
    if (painted) layers.push(painted);
  }
  return { layers, width: gradient.width, height: gradient.height };
}

/**
 * Blit a painted face into a 2D context, centred in `(x, y, w, h)`.
 *
 * The gradient's dimensions define the face's box, and every layer is placed by
 * its own sprite offsets relative to that origin.
 */
export function blitFace(
  ctx: CanvasRenderingContext2D, face: PaintedFace,
  x: number, y: number, w: number, h: number, scale = 1,
): void {
  const originX = Math.round(x + (w - face.width * scale) / 2);
  const originY = Math.round(y + (h - face.height * scale) / 2);
  // The gradient carries the face's own offsets; every part is placed relative
  // to the same origin, so subtract the gradient's to keep them in register.
  const baseX = face.layers[0]!.xoff;
  const baseY = face.layers[0]!.yoff;

  for (const layer of face.layers) {
    if (layer.width === 0 || layer.height === 0) continue;
    const img = ctx.createImageData(layer.width, layer.height);
    img.data.set(layer.rgba);
    // createImageData/putImageData ignores transforms, so compose through an
    // offscreen canvas when scaling or when alpha must blend.
    const off = document.createElement('canvas');
    off.width = layer.width;
    off.height = layer.height;
    off.getContext('2d')!.putImageData(img, 0, 0);
    ctx.drawImage(
      off,
      originX + (layer.xoff - baseX) * scale,
      originY + (layer.yoff - baseY) * scale,
      layer.width * scale, layer.height * scale,
    );
  }
}
