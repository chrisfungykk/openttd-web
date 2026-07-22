/**
 * Pixel widget engine — NWidgetPart builder helpers + per-type rendering.
 * Builders produce the layout tree consumed by layout.ts; renderWidget draws a
 * positioned leaf using the bevel/text primitives. Spec 30-widgets §1,4.
 */

import type { NWidgetPart, Padding, ResolvedWidget, WidgetType } from './types';
import { drawBevel, drawText } from './draw';

export interface LeafOpts {
  id?: number;
  minWidth?: number;
  minHeight?: number;
  fill?: { x: 0 | 1; y: 0 | 1 };
  pad?: Padding;
  colour?: string;
}

export interface ContainerOpts {
  pad?: Padding;
  space?: number;
  fill?: { x: 0 | 1; y: 0 | 1 };
  colour?: string;
}

function leaf(type: WidgetType, o: LeafOpts, text?: string): NWidgetPart {
  // exactOptionalPropertyTypes: only attach defined keys.
  const p: NWidgetPart = { type, minWidth: o.minWidth ?? 0, minHeight: o.minHeight ?? 14 };
  if (o.id !== undefined) p.id = o.id;
  if (o.fill) p.fill = o.fill;
  if (o.pad) p.pad = o.pad;
  if (o.colour) p.colour = o.colour;
  if (text !== undefined) p.text = text;
  return p;
}

export const label = (text: string, o: LeafOpts = {}): NWidgetPart =>
  leaf('label', o, text);
export const textBtn = (id: number, text: string, o: LeafOpts = {}): NWidgetPart =>
  leaf('textbtn', { ...o, id }, text);
export const imgBtn = (id: number, glyph: string, o: LeafOpts = {}): NWidgetPart =>
  leaf('imgbtn', { ...o, id }, glyph);
export const dropdown = (id: number, text: string, o: LeafOpts = {}): NWidgetPart =>
  leaf('dropdown', { ...o, id }, text);
export const inset = (text: string, o: LeafOpts = {}): NWidgetPart =>
  leaf('inset', o, text);
export const panel = (o: LeafOpts = {}): NWidgetPart => leaf('panel', o);
export const scrollbar = (id: number, o: LeafOpts = {}): NWidgetPart =>
  leaf('scrollbar', { minWidth: 12, minHeight: 12, ...o, id });
export const spacer = (o: LeafOpts = {}): NWidgetPart => leaf('spacer', o);

function container(
  type: 'hcontainer' | 'vcontainer',
  children: NWidgetPart[],
  o: ContainerOpts,
): NWidgetPart {
  const p: NWidgetPart = { type, children };
  if (o.pad) p.pad = o.pad;
  if (o.space !== undefined) p.space = o.space;
  if (o.fill) p.fill = o.fill;
  if (o.colour) p.colour = o.colour;
  return p;
}
export const hbox = (children: NWidgetPart[], o: ContainerOpts = {}): NWidgetPart =>
  container('hcontainer', children, o);
export const vbox = (children: NWidgetPart[], o: ContainerOpts = {}): NWidgetPart =>
  container('vcontainer', children, o);

/** Render a positioned leaf widget (bevel + text as appropriate). */
export function renderWidget(ctx: CanvasRenderingContext2D, w: ResolvedWidget): void {
  const base = w.colour ?? '#243040';
  switch (w.type) {
    case 'panel':
      drawBevel(ctx, w.x, w.y, w.w, w.h, 'raised', base);
      break;
    case 'inset':
    case 'matrix':
      drawBevel(ctx, w.x, w.y, w.w, w.h, 'inset', base);
      if (w.text) drawText(ctx, w.x, w.y, w.w, w.h, w.text, 'left');
      break;
    case 'textbtn':
      drawBevel(ctx, w.x, w.y, w.w, w.h, 'raised', base);
      if (w.text) drawText(ctx, w.x, w.y, w.w, w.h, w.text, 'center');
      break;
    case 'dropdown':
      drawBevel(ctx, w.x, w.y, w.w, w.h, 'raised', base);
      if (w.text) drawText(ctx, w.x, w.y, w.w, w.h, `${w.text}  ▼`, 'left');
      break;
    case 'imgbtn':
      drawBevel(ctx, w.x, w.y, w.w, w.h, 'raised', base);
      if (w.text) drawText(ctx, w.x, w.y, w.w, w.h, w.text, 'center');
      break;
    case 'scrollbar':
      drawBevel(ctx, w.x, w.y, w.w, w.h, 'inset', '#141a22');
      break;
    case 'label':
      if (w.text) drawText(ctx, w.x, w.y, w.w, w.h, w.text, 'center', '#cfe0ee');
      break;
    case 'spacer':
    default:
      break;
  }
}
