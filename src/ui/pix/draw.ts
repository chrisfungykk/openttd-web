/**
 * Pixel widget engine — bevel / text drawing to a 2D canvas.
 * Ports ref/openttd widget.cpp:307-340 DrawFrameRect bevel shading (light top-left,
 * dark bottom-right; lowered swaps; darkened dims the interior). Spec 30-widgets §4,6.
 * Browser-tier (CDP smoke only).
 */

export type BevelMode = 'raised' | 'lowered' | 'inset';

/** Scale a #rrggbb toward white (f>0) or black (f<0) by |f| ∈ [0,1]. */
export function shade(hex: string, f: number): string {
  const n = parseInt(hex.slice(1), 16);
  const r = (n >> 16) & 0xff;
  const g = (n >> 8) & 0xff;
  const b = n & 0xff;
  const target = f >= 0 ? 255 : 0;
  const t = Math.abs(f);
  const mix = (c: number): number => Math.round(c + (target - c) * t);
  const to2 = (c: number): string => mix(c).toString(16).padStart(2, '0');
  return `#${to2(r)}${to2(g)}${to2(b)}`;
}

/** The three/four gradient shades of a widget base colour (spec §6). */
export function shades(base: string): {
  light: string;
  medium: string;
  mediumDark: string;
  dark: string;
} {
  return {
    light: shade(base, +0.28), // SHADE_LIGHTEST
    medium: base, // SHADE_LIGHT
    mediumDark: shade(base, -0.16),
    dark: shade(base, -0.32), // SHADE_DARK
  };
}

/**
 * Draw a 1px bevel frame + interior fill (DrawFrameRect). Coordinates are CSS
 * pixels in the ctx's transform. `raised` = light top-left / dark bottom-right;
 * `lowered` swaps; `inset` = lowered with a darkened interior.
 */
export function drawBevel(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  mode: BevelMode,
  base: string,
): void {
  if (w <= 0 || h <= 0) return;
  const s = shades(base);
  const lowered = mode !== 'raised';
  const edgeTL = lowered ? s.dark : s.light;
  const edgeBR = lowered ? s.light : s.dark;
  const interior = mode === 'inset' ? s.mediumDark : s.medium;

  // interior first, then edges over it
  ctx.fillStyle = interior;
  ctx.fillRect(x + 1, y + 1, w - 2, h - 2);
  ctx.fillStyle = edgeTL;
  ctx.fillRect(x, y, w, 1); // top
  ctx.fillRect(x, y, 1, h); // left
  ctx.fillStyle = edgeBR;
  ctx.fillRect(x, y + h - 1, w, 1); // bottom
  ctx.fillRect(x + w - 1, y, 1, h); // right
}

/**
 * Width of a string in the pix font (12px IBM Plex Mono — monospace, so the
 * advance is a constant ~7.22px). Pure, so `layout.ts` can size text widgets
 * without a canvas, the way upstream's `GetStringBoundingBox` does inside
 * `UpdateWidgetSize` (widget.cpp).
 */
export const CHAR_W = 7.22;
export const textWidth = (s: string): number => Math.ceil(s.length * CHAR_W);

export type TextAlign = 'left' | 'center' | 'right';

/** Draw a vertically-centered label inside a rect (IBM Plex Mono). */
export function drawText(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  text: string,
  align: TextAlign = 'center',
  colour = '#e8eef5',
  padX = 4,
): void {
  ctx.save();
  ctx.font = "12px 'IBM Plex Mono', ui-monospace, monospace";
  ctx.textBaseline = 'middle';
  ctx.fillStyle = colour;
  const cy = y + Math.floor(h / 2);
  if (align === 'center') {
    ctx.textAlign = 'center';
    ctx.fillText(text, x + Math.floor(w / 2), cy);
  } else if (align === 'right') {
    ctx.textAlign = 'right';
    ctx.fillText(text, x + w - padX, cy);
  } else {
    ctx.textAlign = 'left';
    ctx.fillText(text, x + padX, cy);
  }
  ctx.restore();
}
