/**
 * Link-graph overlay painting (D4, spec 68 §5) — the canvas half, shared by the
 * smallmap and the main viewport.
 *
 * S2 painted this inline in the smallmap window. D4 draws the same lines over
 * the viewport, so the painter moves here rather than being written twice —
 * which is what upstream's single `LinkGraphOverlay`, shared between the
 * smallmap and the main window, amounts to.
 *
 * Upstream: ref/openttd @ 15.3
 *   src/linkgraph/linkgraph_gui.cpp:297-316 (DrawContent)
 *   src/linkgraph/linkgraph_gui.cpp:322-345 (DrawStationDots)
 */

import { linkOffset, type OverlayDot, type OverlayLine } from './linkgraph_overlay';
import { DOS_PALETTE } from '../render/palette';

/** DOS palette index → a CSS colour (the overlay's link colours). */
export function paletteCss(index: number): string {
  const i = index * 4;
  const r = DOS_PALETTE[i] ?? 255;
  const g = DOS_PALETTE[i + 1] ?? 255;
  const b = DOS_PALETTE[i + 2] ?? 255;
  return `rgb(${r},${g},${b})`;
}

/**
 * Paint the flow lines. Each link is drawn twice: a grey base line, then the
 * coloured one offset 90° to the dominant direction so the two directions of a
 * bidirectional link cannot hide each other (linkgraph_gui.cpp:302-315).
 *
 * Coordinates are already in the target surface's pixels — the smallmap maps
 * tiles through its own scale, the viewport through `projectToScreen`.
 */
export function paintLinkLines(
  ctx: CanvasRenderingContext2D, lines: readonly OverlayLine[], width: number,
): void {
  for (const line of lines) {
    ctx.lineWidth = width;
    ctx.setLineDash([]);
    ctx.strokeStyle = 'rgba(60,64,70,0.9)';
    ctx.beginPath();
    ctx.moveTo(line.ax, line.ay);
    ctx.lineTo(line.bx, line.by);
    ctx.stroke();
    const off = linkOffset(line.ax, line.ay, line.bx, line.by, width);
    ctx.strokeStyle = paletteCss(line.colour);
    // A shared link — several cargoes on one pair — is dashed (:303).
    ctx.setLineDash(line.dashed ? [width * 4, width * 4] : []);
    ctx.beginPath();
    ctx.moveTo(line.ax + off.dx, line.ay + off.dy);
    ctx.lineTo(line.bx + off.dx, line.by + off.dy);
    ctx.stroke();
  }
  ctx.setLineDash([]);
}

/**
 * Paint the station dots (`DrawStationDots`, :322-345). The radius already
 * carries the supply scaling; this only places the squares.
 */
export function paintLinkDots(
  ctx: CanvasRenderingContext2D, dots: readonly OverlayDot[],
): void {
  for (const dot of dots) {
    ctx.fillStyle = '#e8eef5';
    ctx.strokeStyle = 'rgba(30,34,40,0.95)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.rect(dot.x - dot.r / 2, dot.y - dot.r / 2, dot.r, dot.r);
    ctx.fill();
    ctx.stroke();
  }
}
