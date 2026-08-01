/**
 * Company-window models (S4, spec 58) — pure.
 *
 * `WC_BUY_COMPANY` (`misc_gui.cpp` `BuyCompanyWindow`), the company-colour
 * scheme list (`company_gui.cpp` `SelectCompanyLiveryWindow`) and the face
 * editor's control layout (`SelectCompanyManagerFaceWindow`). Everything here
 * is text/geometry only — the pix windows render what these return.
 */

import {
  Colours, LiveryScheme, LS_END, COLOUR_END,
  activeFaceVars, changeFaceBits, isValidFace, scaleFaceBits,
  type Company, type FaceVar,
} from '../sim/companies';
import { FACE_STYLES, faceVarsFor } from '../sim/data/company_faces';
import { COLOUR_GRADIENT } from '../render/palette';

/** `Colours` names in enum order, for the colour dropdown. */
export const COLOUR_NAMES: readonly string[] = [
  'Dark Blue', 'Pale Green', 'Pink', 'Yellow', 'Red', 'Light Blue', 'Green',
  'Dark Green', 'Blue', 'Cream', 'Mauve', 'Purple', 'Orange', 'Brown',
  'Grey', 'White',
];

/**
 * The DOS palette index a colour swatch draws: shade 5 of that `Colours`
 * value's 2CC gradient (`COLOUR_GRADIENT`, palette.cpp:388-391), which is the
 * mid-bright shade upstream uses for the flat company colour. Derived from the
 * ported table rather than restated, so the two cannot drift.
 */
export const COLOUR_PALETTE_INDEX: readonly number[] =
  COLOUR_GRADIENT.map((g) => g[5] ?? 0);

/** `LiveryScheme` names in enum order (`STR_LIVERY_*`). */
export const LIVERY_SCHEME_NAMES: readonly string[] = [
  'Default', 'Steam', 'Diesel', 'Electric', 'Monorail', 'Maglev', 'DMU', 'EMU',
  'Passenger Wagon (Steam)', 'Passenger Wagon (Diesel)', 'Passenger Wagon (Electric)',
  'Passenger Wagon (Monorail)', 'Passenger Wagon (Maglev)', 'Freight Wagon',
  'Bus', 'Truck', 'Passenger Ship', 'Freight Ship',
  'Helicopter', 'Small Plane', 'Large Plane',
  'Passenger Tram', 'Freight Tram',
];

/** The livery window's tab groups (`SelectCompanyLiveryWindow`'s class list). */
export interface LiveryGroup {
  name: string;
  schemes: number[];
}

export const LIVERY_GROUPS: readonly LiveryGroup[] = [
  { name: 'General', schemes: [LiveryScheme.Default] },
  {
    name: 'Trains',
    schemes: [
      LiveryScheme.Steam, LiveryScheme.Diesel, LiveryScheme.Electric,
      LiveryScheme.Monorail, LiveryScheme.Maglev, LiveryScheme.Dmu, LiveryScheme.Emu,
      LiveryScheme.PassengerWagonSteam, LiveryScheme.PassengerWagonDiesel,
      LiveryScheme.PassengerWagonElectric, LiveryScheme.PassengerWagonMonorail,
      LiveryScheme.PassengerWagonMaglev, LiveryScheme.FreightWagon,
    ],
  },
  {
    name: 'Road Vehicles',
    schemes: [LiveryScheme.Bus, LiveryScheme.Truck, LiveryScheme.PassengerTram, LiveryScheme.FreightTram],
  },
  { name: 'Ships', schemes: [LiveryScheme.PassengerShip, LiveryScheme.FreightShip] },
  { name: 'Aircraft', schemes: [LiveryScheme.Helicopter, LiveryScheme.SmallPlane, LiveryScheme.LargePlane] },
];

/** One row of the livery list. */
export interface LiveryRow {
  scheme: number;
  name: string;
  colour1: number;
  colour2: number;
  /** False when the row inherits from LS_DEFAULT rather than setting its own. */
  primaryInUse: boolean;
  secondaryInUse: boolean;
}

/** The rows for one livery tab. */
export function liveryRows(c: Company, group: number): LiveryRow[] {
  const g = LIVERY_GROUPS[group] ?? LIVERY_GROUPS[0]!;
  return g.schemes.map((scheme) => {
    const l = c.livery[scheme]!;
    return {
      scheme,
      name: LIVERY_SCHEME_NAMES[scheme] ?? `Scheme ${scheme}`,
      colour1: l.colour1,
      colour2: l.colour2,
      primaryInUse: l.primaryInUse,
      secondaryInUse: l.secondaryInUse,
    };
  });
}

/** The colour dropdown's items — every `Colours` value, plus "Default" where allowed. */
export function colourOptions(allowDefault: boolean): { value: number; label: string }[] {
  const out: { value: number; label: string }[] = [];
  if (allowDefault) out.push({ value: 0xff, label: 'Default' });
  for (let i = 0; i < COLOUR_END; i++) {
    out.push({ value: i, label: COLOUR_NAMES[i] ?? `Colour ${i}` });
  }
  return out;
}

/* ------------------------------------------------------------ buy company */

/** What the buy-company dialog needs to render. */
export interface BuyCompanyView {
  targetId: number;
  /** The displayed company name — the player's, else a generated one. */
  name: string;
  /** The president's face, for the portrait panel. */
  face: { style: number; bits: number };
  /** The offer price. */
  price: number;
  /** True when this is a hostile bid (priced live) rather than a bankruptcy offer. */
  hostile: boolean;
  /** The question text, matching `STR_BUY_COMPANY_MESSAGE` / the takeover one. */
  question: string;
}

export function companyDisplayName(c: Company): string {
  return c.name !== '' ? c.name : `Company ${c.id + 1}`;
}

/**
 * `BuyCompanyWindow`'s content (`misc_gui.cpp`). The bankruptcy wording asks
 * whether you want to take the company over at the frozen price; the hostile
 * one warns that you are buying it out from under its owner.
 */
export function buyCompanyView(target: Company, price: number, hostile: boolean): BuyCompanyView {
  const name = companyDisplayName(target);
  return {
    targetId: target.id,
    name,
    face: { ...target.face },
    price,
    hostile,
    question: hostile
      ? `Do you want to buy out ${name} for ${formatMoney(price)}?`
      : `${name} is in financial trouble. Take it over for ${formatMoney(price)}?`,
  };
}

/** The window's money formatting — the same shape the rest of the UI uses. */
export function formatMoney(v: number): string {
  const neg = v < 0;
  const s = Math.abs(Math.trunc(v)).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${neg ? '-' : ''}£${s}`;
}

/* --------------------------------------------------------------- face edit */

/** One face-editor control, in the order the UI lays them out. */
export interface FaceControl {
  /** Index into the style's variable table — what `changeFaceBits` needs. */
  index: number;
  /** UI slot (`FaceVar::position`); controls are sorted by this. */
  position: number;
  /** The feature's own `STR_FACE_*` label — per row, not per slot. */
  label: string;
  kind: 'sprite' | 'palette' | 'toggle';
  /** Current value. */
  value: number;
  /** Number of distinct values, for the ±/wrap arrows. */
  validValues: number;
}

/**
 * The controls a face editor shows for `(style, bits)`: the style's *active*
 * variables (a hidden feature contributes no control), sorted by UI position.
 *
 * Zero-length variables are the fixed base layers — always drawn, never
 * editable — so they carry no control.
 */
export function faceControls(style: number, bits: number, activeMask: number): FaceControl[] {
  const vars = faceVarsFor(style);
  const out: FaceControl[] = [];
  for (let i = 0; i < vars.length; i++) {
    if ((activeMask & (1 << i)) === 0) continue;
    const v = vars[i]!;
    if (v.length === 0) continue;
    out.push({
      index: i,
      position: v.position,
      label: v.name ?? '',
      kind: v.type,
      value: (bits >>> v.offset) & ((1 << v.length) - 1),
      validValues: v.validValues,
    });
  }
  // Stable sort by UI slot; ties keep table order, which is the draw order.
  return out.sort((a, b) => a.position - b.position || a.index - b.index);
}

/** The style picker's labels. */
export function faceStyleNames(): string[] {
  return FACE_STYLES.map((s) => s.name);
}

/**
 * Re-exported so the pix windows need only this module — `src/ui/pix` is
 * presentation-only and may not reach into `src/sim` internals (lint-enforced).
 */
export {
  faceVarsFor, Colours, LiveryScheme, LS_END,
  activeFaceVars, changeFaceBits, isValidFace, scaleFaceBits,
};
export type { FaceVar, Company };
