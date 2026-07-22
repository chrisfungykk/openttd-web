/**
 * Pixel widget engine — types + dimension constants.
 * Ports ref/openttd widget_type.h (WidgetType, NWidgetBase fields) and
 * window_gui.h:93-123 (WidgetDimensions::unscaled). Spec docs/spec/30-widgets.md.
 * Presentation-only — no src/sim imports.
 */

export type WidgetType =
  | 'panel' // WWT_PANEL — raised background
  | 'inset' // WWT_INSET — lowered inset
  | 'textbtn' // WWT_TEXTBTN / WWT_PUSHTXTBTN
  | 'imgbtn' // WWT_IMGBTN — sprite/glyph button
  | 'label' // WWT_LABEL — centered text, no bevel
  | 'matrix' // WWT_MATRIX / NWID_MATRIX — list body
  | 'dropdown' // WWT_DROPDOWN
  | 'scrollbar' // NWID_VSCROLLBAR
  | 'hcontainer' // NWID_HORIZONTAL
  | 'vcontainer' // NWID_VERTICAL
  | 'spacer'; // NWID_SPACER

/** Padding order matches upstream RectPadding: [top, right, bottom, left]. */
export type Padding = [number, number, number, number];

/** A node in the NWidgetPart tree (widget_type.h:1097 + part-setters :1148-1393). */
export interface NWidgetPart {
  type: WidgetType;
  /** Widget id for click routing (leaf widgets only). */
  id?: number;
  /** smallest_x at build (leaf). */
  minWidth?: number;
  /** smallest_y at build (leaf). */
  minHeight?: number;
  /** fill_x / fill_y ∈ {0,1} — grow to fill surplus along that axis. */
  fill?: { x: 0 | 1; y: 0 | 1 };
  /** resize_x / resize_y ∈ {0,1} — reserved (U2a is smallest-only sizing). */
  resize?: { x: 0 | 1; y: 0 | 1 };
  /** Padding applied by the parent around this child. */
  pad?: Padding;
  /** Inter-child spacing (PIP inter analog). Container only; default 0. */
  space?: number;
  children?: NWidgetPart[];
  text?: string;
  /** Base CSS colour override (see spec §6). */
  colour?: string;
}

/** A positioned leaf produced by assignLayout — ready to draw / hit-test. */
export interface ResolvedWidget {
  id?: number;
  type: WidgetType;
  x: number;
  y: number;
  w: number;
  h: number;
  text?: string;
  colour?: string;
}

/** WidgetDimensions::unscaled — window_gui.h:93-123 (we run at scale 1). */
export const WD = {
  bevel: { l: 1, t: 1, r: 1, b: 1 },
  imgbtn: { l: 1, t: 1, r: 1, b: 1 },
  inset: { l: 2, t: 1, r: 2, b: 1 },
  framerect: { l: 2, t: 1, r: 2, b: 1 },
  frametext: { l: 6, t: 6, r: 6, b: 6 },
  matrix: { l: 2, t: 3, r: 2, b: 1 },
  dropdowntext: { l: 2, t: 1, r: 2, b: 1 },
  vscrollbar: { l: 2, t: 3, r: 2, b: 3 },
  vsep_normal: 2,
  vsep_wide: 8,
  hsep_normal: 2,
  hsep_wide: 6,
} as const;

// Padding accessors (order = top,right,bottom,left).
export const padTop = (p?: Padding): number => (p ? p[0] : 0);
export const padRight = (p?: Padding): number => (p ? p[1] : 0);
export const padBottom = (p?: Padding): number => (p ? p[2] : 0);
export const padLeft = (p?: Padding): number => (p ? p[3] : 0);
export const padH = (p?: Padding): number => (p ? p[1] + p[3] : 0);
export const padV = (p?: Padding): number => (p ? p[0] + p[2] : 0);

export const isContainer = (t: WidgetType): boolean =>
  t === 'hcontainer' || t === 'vcontainer';
