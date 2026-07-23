/**
 * Airport taxi-node FSM (V3) — the country airfield's AirportFTA + block model,
 * transcribed from ref/openttd @ 15.3 (14ec60f2):
 *  - FTA rows: airport_movement.h:424-451 (`_airport_fta_country`)
 *  - movement states + blocks: airport.h:61-130
 *
 * A plane sits on a *position* (node); each tick it advances toward the node on
 * the path to its `heading`, gated on a **block** (shared resource). Contention
 * (runway/terminal) emerges from block reservations. Pure/integer, no RNG.
 * Spec docs/spec/32-airports.md §V3.
 */

/** Movement-state headings (airport.h:63-89). */
export enum AHeading {
  TO_ALL = 0, HANGAR = 1, TERM1 = 2, TERM2 = 3, TERM3 = 4, HELIPAD1 = 8, HELIPAD2 = 9,
  TERM4 = 5, TERM5 = 6, TERM6 = 7,
  TAKEOFF = 10, STARTTAKEOFF = 11, ENDTAKEOFF = 12, HELITAKEOFF = 13, FLYING = 14,
  LANDING = 15, ENDLANDING = 16, HELILANDING = 17, HELIENDLANDING = 18, TERMGROUP = 255,
}

/** Airport blocks (airport.h:90-130). NONE = no reservation needed. */
export const BLOCK_TERM1 = 0;
export const BLOCK_TERM2 = 1;
export const BLOCK_TERM3 = 2;
export const BLOCK_HELIPAD1 = 6;
export const BLOCK_HELIPAD2 = 7;
export const BLOCK_AIRPORT_BUSY = 8; // RunwayInOut/RunwayIn — shared taxi+runway (country)
export const BLOCK_RUNWAY_OUT = 9;
export const BLOCK_TAXIWAY = 10;
export const BLOCK_OUTWAY = 11;
export const BLOCK_INWAY = 12;
export const BLOCK_AIRPORT_ENTRANCE = 13;
export const BLOCK_HANGAR2_AREA = 16;
export const BLOCK_PREHELIPAD = 21;
export const BLOCK_TERM4 = 3;
export const BLOCK_TERM5 = 4;
export const BLOCK_TERM6 = 5;
export const BLOCK_TERMGROUP1 = 14;
export const BLOCK_TERMGROUP2 = 15;
export const BLOCK_TG2_ENTER1 = 17;
export const BLOCK_TG2_ENTER2 = 18;
export const BLOCK_TG2_EXIT1 = 19;
export const BLOCK_TG2_EXIT2 = 20;
export const BLOCK_NONE = -1;

export interface FtaRow {
  /** Node the plane is at. */
  pos: number;
  /** Heading this transition serves (AHeading.TO_ALL = fallback). */
  heading: number;
  /** Block that must be free to take this move (BLOCK_NONE = none). */
  block: number;
  /** Node moved to. */
  next: number;
}

/** `_airport_fta_country` (airport_movement.h:424-450), Nothing→BLOCK_NONE. */
export const COUNTRY_FTA: readonly FtaRow[] = [
  { pos: 0, heading: AHeading.HANGAR, block: BLOCK_NONE, next: 1 },
  { pos: 1, heading: AHeading.TERMGROUP, block: BLOCK_AIRPORT_BUSY, next: 0 },
  { pos: 1, heading: AHeading.HANGAR, block: BLOCK_NONE, next: 0 },
  { pos: 1, heading: AHeading.TERM1, block: BLOCK_TERM1, next: 2 },
  { pos: 1, heading: AHeading.TERM2, block: BLOCK_NONE, next: 4 },
  { pos: 1, heading: AHeading.HELITAKEOFF, block: BLOCK_NONE, next: 19 },
  { pos: 1, heading: AHeading.TO_ALL, block: BLOCK_NONE, next: 6 },
  { pos: 2, heading: AHeading.TERM1, block: BLOCK_TERM1, next: 1 },
  { pos: 3, heading: AHeading.TERM2, block: BLOCK_TERM2, next: 5 },
  { pos: 4, heading: AHeading.TERMGROUP, block: BLOCK_AIRPORT_BUSY, next: 0 },
  { pos: 4, heading: AHeading.TERM2, block: BLOCK_NONE, next: 5 },
  { pos: 4, heading: AHeading.HANGAR, block: BLOCK_NONE, next: 1 },
  { pos: 4, heading: AHeading.TAKEOFF, block: BLOCK_NONE, next: 6 },
  { pos: 4, heading: AHeading.HELITAKEOFF, block: BLOCK_NONE, next: 1 },
  { pos: 5, heading: AHeading.TERMGROUP, block: BLOCK_AIRPORT_BUSY, next: 0 },
  { pos: 5, heading: AHeading.TERM2, block: BLOCK_TERM2, next: 3 },
  { pos: 5, heading: AHeading.TO_ALL, block: BLOCK_NONE, next: 4 },
  { pos: 6, heading: AHeading.TO_ALL, block: BLOCK_AIRPORT_BUSY, next: 7 },
  { pos: 7, heading: AHeading.TAKEOFF, block: BLOCK_AIRPORT_BUSY, next: 8 },
  { pos: 8, heading: AHeading.STARTTAKEOFF, block: BLOCK_NONE, next: 9 },
  { pos: 9, heading: AHeading.ENDTAKEOFF, block: BLOCK_NONE, next: 0 },
  { pos: 10, heading: AHeading.FLYING, block: BLOCK_NONE, next: 15 },
  { pos: 10, heading: AHeading.LANDING, block: BLOCK_NONE, next: 11 },
  { pos: 10, heading: AHeading.HELILANDING, block: BLOCK_NONE, next: 20 },
  { pos: 11, heading: AHeading.LANDING, block: BLOCK_AIRPORT_BUSY, next: 12 },
  { pos: 12, heading: AHeading.TO_ALL, block: BLOCK_AIRPORT_BUSY, next: 13 },
  { pos: 13, heading: AHeading.ENDLANDING, block: BLOCK_AIRPORT_BUSY, next: 14 },
  { pos: 13, heading: AHeading.TERM2, block: BLOCK_NONE, next: 5 },
  { pos: 13, heading: AHeading.TO_ALL, block: BLOCK_NONE, next: 14 },
  { pos: 14, heading: AHeading.TO_ALL, block: BLOCK_AIRPORT_BUSY, next: 1 },
  { pos: 15, heading: AHeading.TO_ALL, block: BLOCK_NONE, next: 16 },
  { pos: 16, heading: AHeading.TO_ALL, block: BLOCK_NONE, next: 17 },
  { pos: 17, heading: AHeading.TO_ALL, block: BLOCK_NONE, next: 18 },
  { pos: 18, heading: AHeading.TO_ALL, block: BLOCK_NONE, next: 10 },
  { pos: 19, heading: AHeading.HELITAKEOFF, block: BLOCK_NONE, next: 0 },
  { pos: 20, heading: AHeading.HELILANDING, block: BLOCK_AIRPORT_BUSY, next: 21 },
  { pos: 21, heading: AHeading.HELIENDLANDING, block: BLOCK_AIRPORT_BUSY, next: 1 },
];

const r = (pos: number, heading: number, block: number, next: number): FtaRow => ({ pos, heading, block, next });
const H = AHeading;

/** `_airport_fta_commuter` (airport_movement.h:456-501). 3 terminals + 2 helipads. */
export const COMMUTER_FTA: readonly FtaRow[] = [
  r(0, H.HANGAR, BLOCK_NONE, 1), r(0, H.HELITAKEOFF, BLOCK_TAXIWAY, 1), r(0, H.TO_ALL, BLOCK_NONE, 1),
  r(1, H.TERMGROUP, BLOCK_TAXIWAY, 0), r(1, H.HANGAR, BLOCK_NONE, 0), r(1, H.TAKEOFF, BLOCK_NONE, 11), r(1, H.TERM1, BLOCK_TAXIWAY, 10), r(1, H.TERM2, BLOCK_TAXIWAY, 10), r(1, H.TERM3, BLOCK_TAXIWAY, 10), r(1, H.HELIPAD1, BLOCK_TAXIWAY, 10), r(1, H.HELIPAD2, BLOCK_TAXIWAY, 10), r(1, H.HELITAKEOFF, BLOCK_TAXIWAY, 37), r(1, H.TO_ALL, BLOCK_NONE, 0),
  r(2, H.TERMGROUP, BLOCK_AIRPORT_ENTRANCE, 2), r(2, H.HANGAR, BLOCK_NONE, 8), r(2, H.TERM1, BLOCK_NONE, 8), r(2, H.TERM2, BLOCK_NONE, 8), r(2, H.TERM3, BLOCK_NONE, 8), r(2, H.HELIPAD1, BLOCK_NONE, 8), r(2, H.HELIPAD2, BLOCK_NONE, 8), r(2, H.HELITAKEOFF, BLOCK_NONE, 8), r(2, H.TO_ALL, BLOCK_NONE, 2),
  r(3, H.TERM1, BLOCK_TERM1, 8), r(3, H.HANGAR, BLOCK_NONE, 8), r(3, H.TAKEOFF, BLOCK_NONE, 8), r(3, H.TO_ALL, BLOCK_NONE, 3),
  r(4, H.TERM2, BLOCK_TERM2, 9), r(4, H.HANGAR, BLOCK_NONE, 9), r(4, H.TAKEOFF, BLOCK_NONE, 9), r(4, H.TO_ALL, BLOCK_NONE, 4),
  r(5, H.TERM3, BLOCK_TERM3, 10), r(5, H.HANGAR, BLOCK_NONE, 10), r(5, H.TAKEOFF, BLOCK_NONE, 10), r(5, H.TO_ALL, BLOCK_NONE, 5),
  r(6, H.HELIPAD1, BLOCK_HELIPAD1, 6), r(6, H.HANGAR, BLOCK_TAXIWAY, 9), r(6, H.HELITAKEOFF, BLOCK_NONE, 35),
  r(7, H.HELIPAD2, BLOCK_HELIPAD2, 7), r(7, H.HANGAR, BLOCK_TAXIWAY, 10), r(7, H.HELITAKEOFF, BLOCK_NONE, 36),
  r(8, H.TERMGROUP, BLOCK_TAXIWAY, 8), r(8, H.TAKEOFF, BLOCK_TAXIWAY, 9), r(8, H.HANGAR, BLOCK_TAXIWAY, 9), r(8, H.TERM1, BLOCK_TERM1, 3), r(8, H.TO_ALL, BLOCK_TAXIWAY, 9),
  r(9, H.TERMGROUP, BLOCK_TAXIWAY, 9), r(9, H.TAKEOFF, BLOCK_TAXIWAY, 10), r(9, H.HANGAR, BLOCK_TAXIWAY, 10), r(9, H.TERM2, BLOCK_TERM2, 4), r(9, H.HELIPAD1, BLOCK_HELIPAD1, 6), r(9, H.HELITAKEOFF, BLOCK_HELIPAD1, 6), r(9, H.TERM1, BLOCK_TAXIWAY, 8), r(9, H.TO_ALL, BLOCK_TAXIWAY, 10),
  r(10, H.TERMGROUP, BLOCK_TAXIWAY, 10), r(10, H.TERM3, BLOCK_TERM3, 5), r(10, H.HELIPAD1, BLOCK_NONE, 9), r(10, H.HELIPAD2, BLOCK_HELIPAD2, 7), r(10, H.HELITAKEOFF, BLOCK_NONE, 1), r(10, H.TAKEOFF, BLOCK_TAXIWAY, 1), r(10, H.HANGAR, BLOCK_TAXIWAY, 1), r(10, H.TO_ALL, BLOCK_TAXIWAY, 9),
  r(11, H.TO_ALL, BLOCK_OUTWAY, 12),
  r(12, H.TAKEOFF, BLOCK_AIRPORT_BUSY, 13), r(13, H.TO_ALL, BLOCK_AIRPORT_BUSY, 14), r(14, H.STARTTAKEOFF, BLOCK_AIRPORT_BUSY, 15), r(15, H.ENDTAKEOFF, BLOCK_NONE, 0),
  r(16, H.FLYING, BLOCK_NONE, 21), r(16, H.LANDING, BLOCK_INWAY, 17), r(16, H.HELILANDING, BLOCK_NONE, 25),
  r(17, H.LANDING, BLOCK_AIRPORT_BUSY, 18), r(18, H.TO_ALL, BLOCK_AIRPORT_BUSY, 19), r(19, H.TO_ALL, BLOCK_AIRPORT_BUSY, 20), r(20, H.ENDLANDING, BLOCK_INWAY, 2),
  r(21, H.TO_ALL, BLOCK_NONE, 22), r(22, H.TO_ALL, BLOCK_NONE, 23), r(23, H.TO_ALL, BLOCK_NONE, 24), r(24, H.TO_ALL, BLOCK_NONE, 16),
  r(25, H.HELILANDING, BLOCK_PREHELIPAD, 26),
  r(26, H.HELIENDLANDING, BLOCK_PREHELIPAD, 26), r(26, H.HELIPAD1, BLOCK_NONE, 27), r(26, H.HELIPAD2, BLOCK_NONE, 28), r(26, H.HANGAR, BLOCK_NONE, 33),
  r(27, H.TO_ALL, BLOCK_NONE, 29), r(28, H.TO_ALL, BLOCK_NONE, 30),
  r(29, H.TERMGROUP, BLOCK_NONE, 0), r(29, H.HELIPAD1, BLOCK_HELIPAD1, 6),
  r(30, H.TERMGROUP, BLOCK_NONE, 0), r(30, H.HELIPAD2, BLOCK_HELIPAD2, 7),
  r(31, H.HELITAKEOFF, BLOCK_NONE, 0), r(32, H.HELITAKEOFF, BLOCK_NONE, 0),
  r(33, H.TO_ALL, BLOCK_TAXIWAY, 34), r(34, H.TO_ALL, BLOCK_TAXIWAY, 1),
  r(35, H.TO_ALL, BLOCK_HELIPAD1, 31), r(36, H.TO_ALL, BLOCK_HELIPAD2, 32), r(37, H.HELITAKEOFF, BLOCK_NONE, 0),
];

/** `_airport_fta_city` (airport_movement.h:507-542). Large: 3 terminals, 1 runway. */
export const CITY_FTA: readonly FtaRow[] = [
  r(0, H.HANGAR, BLOCK_NONE, 1), r(0, H.TAKEOFF, BLOCK_OUTWAY, 1), r(0, H.TO_ALL, BLOCK_NONE, 1),
  r(1, H.TERMGROUP, BLOCK_TAXIWAY, 0), r(1, H.HANGAR, BLOCK_NONE, 0), r(1, H.TERM2, BLOCK_NONE, 6), r(1, H.TERM3, BLOCK_NONE, 6), r(1, H.TO_ALL, BLOCK_NONE, 7),
  r(2, H.TERM1, BLOCK_TERM1, 7), r(2, H.TAKEOFF, BLOCK_OUTWAY, 7), r(2, H.TO_ALL, BLOCK_NONE, 7),
  r(3, H.TERM2, BLOCK_TERM2, 5), r(3, H.TAKEOFF, BLOCK_OUTWAY, 6), r(3, H.TO_ALL, BLOCK_NONE, 6),
  r(4, H.TERM3, BLOCK_TERM3, 5), r(4, H.TAKEOFF, BLOCK_OUTWAY, 5), r(4, H.TO_ALL, BLOCK_NONE, 5),
  r(5, H.TERMGROUP, BLOCK_TAXIWAY, 0), r(5, H.TERM2, BLOCK_TERM2, 3), r(5, H.TERM3, BLOCK_TERM3, 4), r(5, H.TO_ALL, BLOCK_NONE, 6),
  r(6, H.TERMGROUP, BLOCK_TAXIWAY, 0), r(6, H.TERM2, BLOCK_TERM2, 3), r(6, H.TERM3, BLOCK_NONE, 5), r(6, H.HANGAR, BLOCK_NONE, 1), r(6, H.TO_ALL, BLOCK_NONE, 7),
  r(7, H.TERMGROUP, BLOCK_TAXIWAY, 0), r(7, H.TERM1, BLOCK_TERM1, 2), r(7, H.TAKEOFF, BLOCK_OUTWAY, 8), r(7, H.HELITAKEOFF, BLOCK_NONE, 22), r(7, H.HANGAR, BLOCK_NONE, 1), r(7, H.TO_ALL, BLOCK_NONE, 6),
  r(8, H.TO_ALL, BLOCK_OUTWAY, 9), r(9, H.TO_ALL, BLOCK_AIRPORT_BUSY, 10),
  r(10, H.TAKEOFF, BLOCK_AIRPORT_BUSY, 11), r(11, H.STARTTAKEOFF, BLOCK_NONE, 12), r(12, H.ENDTAKEOFF, BLOCK_NONE, 0),
  r(13, H.FLYING, BLOCK_NONE, 18), r(13, H.LANDING, BLOCK_NONE, 14), r(13, H.HELILANDING, BLOCK_NONE, 23),
  r(14, H.LANDING, BLOCK_AIRPORT_BUSY, 15), r(15, H.TO_ALL, BLOCK_AIRPORT_BUSY, 17), r(16, H.TO_ALL, BLOCK_AIRPORT_BUSY, 17), r(17, H.ENDLANDING, BLOCK_INWAY, 7),
  r(18, H.TO_ALL, BLOCK_NONE, 25), r(19, H.TO_ALL, BLOCK_NONE, 20), r(20, H.TO_ALL, BLOCK_NONE, 21), r(21, H.TO_ALL, BLOCK_NONE, 13),
  r(22, H.HELITAKEOFF, BLOCK_NONE, 0), r(23, H.HELILANDING, BLOCK_INWAY, 24), r(24, H.HELIENDLANDING, BLOCK_INWAY, 17),
  r(25, H.TO_ALL, BLOCK_NONE, 20), r(26, H.TO_ALL, BLOCK_NONE, 19), r(27, H.TO_ALL, BLOCK_NONE, 28), r(28, H.TO_ALL, BLOCK_NONE, 19), r(29, H.TO_ALL, BLOCK_NONE, 26),
];

/** `_airport_fta_metropolitan` (airport_movement.h:548-581). */
export const METROPOLITAN_FTA: readonly FtaRow[] = [
  r(0, H.HANGAR, BLOCK_NONE, 1),
  r(1, H.TERMGROUP, BLOCK_TAXIWAY, 0), r(1, H.HANGAR, BLOCK_NONE, 0), r(1, H.TERM2, BLOCK_NONE, 6), r(1, H.TERM3, BLOCK_NONE, 6), r(1, H.TO_ALL, BLOCK_NONE, 7),
  r(2, H.TERM1, BLOCK_TERM1, 7), r(3, H.TERM2, BLOCK_TERM2, 6), r(4, H.TERM3, BLOCK_TERM3, 5),
  r(5, H.TERMGROUP, BLOCK_TAXIWAY, 0), r(5, H.TERM2, BLOCK_TERM2, 3), r(5, H.TERM3, BLOCK_TERM3, 4), r(5, H.TO_ALL, BLOCK_NONE, 6),
  r(6, H.TERMGROUP, BLOCK_TAXIWAY, 0), r(6, H.TERM2, BLOCK_TERM2, 3), r(6, H.TERM3, BLOCK_NONE, 5), r(6, H.HANGAR, BLOCK_NONE, 1), r(6, H.TO_ALL, BLOCK_NONE, 7),
  r(7, H.TERMGROUP, BLOCK_TAXIWAY, 0), r(7, H.TERM1, BLOCK_TERM1, 2), r(7, H.TAKEOFF, BLOCK_NONE, 8), r(7, H.HELITAKEOFF, BLOCK_NONE, 23), r(7, H.HANGAR, BLOCK_NONE, 1), r(7, H.TO_ALL, BLOCK_NONE, 6),
  r(8, H.TO_ALL, BLOCK_OUTWAY, 9), r(9, H.TO_ALL, BLOCK_RUNWAY_OUT, 10),
  r(10, H.TAKEOFF, BLOCK_RUNWAY_OUT, 11), r(11, H.STARTTAKEOFF, BLOCK_NONE, 12), r(12, H.ENDTAKEOFF, BLOCK_NONE, 0),
  r(13, H.FLYING, BLOCK_NONE, 19), r(13, H.LANDING, BLOCK_NONE, 14), r(13, H.HELILANDING, BLOCK_NONE, 25),
  r(14, H.LANDING, BLOCK_AIRPORT_BUSY, 15), r(15, H.TO_ALL, BLOCK_AIRPORT_BUSY, 16),
  r(16, H.TERMGROUP, BLOCK_AIRPORT_BUSY, 0), r(16, H.ENDLANDING, BLOCK_INWAY, 17),
  r(17, H.TERMGROUP, BLOCK_RUNWAY_OUT, 0), r(17, H.ENDLANDING, BLOCK_INWAY, 18), r(18, H.ENDLANDING, BLOCK_INWAY, 27),
  r(19, H.TO_ALL, BLOCK_NONE, 20), r(20, H.TO_ALL, BLOCK_NONE, 21), r(21, H.TO_ALL, BLOCK_NONE, 22), r(22, H.TO_ALL, BLOCK_NONE, 13),
  r(23, H.TO_ALL, BLOCK_NONE, 24), r(24, H.HELITAKEOFF, BLOCK_NONE, 0), r(25, H.HELILANDING, BLOCK_INWAY, 26), r(26, H.HELIENDLANDING, BLOCK_INWAY, 18),
  r(27, H.TERMGROUP, BLOCK_TAXIWAY, 27), r(27, H.TERM1, BLOCK_TERM1, 2), r(27, H.TO_ALL, BLOCK_NONE, 7),
];

/** `_airport_fta_heliport` (airport_movement.h:746-757). Helicopter-only. */
export const HELIPORT_FTA: readonly FtaRow[] = [
  r(0, H.HELIPAD1, BLOCK_HELIPAD1, 1), r(1, H.HELITAKEOFF, BLOCK_NONE, 0),
  r(2, H.TERMGROUP, BLOCK_AIRPORT_BUSY, 0), r(2, H.HELILANDING, BLOCK_NONE, 3), r(2, H.HELITAKEOFF, BLOCK_NONE, 1),
  r(3, H.HELILANDING, BLOCK_AIRPORT_BUSY, 4),
  r(4, H.HELIENDLANDING, BLOCK_AIRPORT_BUSY, 4), r(4, H.HELIPAD1, BLOCK_HELIPAD1, 0), r(4, H.HELITAKEOFF, BLOCK_NONE, 2),
  r(5, H.TO_ALL, BLOCK_NONE, 6), r(6, H.TO_ALL, BLOCK_NONE, 7), r(7, H.TO_ALL, BLOCK_NONE, 8),
  r(8, H.FLYING, BLOCK_NONE, 5), r(8, H.HELILANDING, BLOCK_HELIPAD1, 2),
];

/** `_airport_fta_helidepot` (airport_movement.h:765-788). Helicopter + hangar. */
export const HELIDEPOT_FTA: readonly FtaRow[] = [
  r(0, H.HANGAR, BLOCK_NONE, 1),
  r(1, H.TERMGROUP, BLOCK_HANGAR2_AREA, 0), r(1, H.HANGAR, BLOCK_NONE, 0), r(1, H.HELIPAD1, BLOCK_HELIPAD1, 14), r(1, H.HELITAKEOFF, BLOCK_NONE, 15), r(1, H.TO_ALL, BLOCK_NONE, 0),
  r(2, H.FLYING, BLOCK_NONE, 3), r(2, H.HELILANDING, BLOCK_PREHELIPAD, 7), r(2, H.HANGAR, BLOCK_NONE, 12), r(2, H.HELITAKEOFF, BLOCK_NONE, 16),
  r(3, H.TO_ALL, BLOCK_NONE, 4), r(4, H.TO_ALL, BLOCK_NONE, 5), r(5, H.TO_ALL, BLOCK_NONE, 6), r(6, H.TO_ALL, BLOCK_NONE, 2),
  r(7, H.HELILANDING, BLOCK_PREHELIPAD, 8),
  r(8, H.HELIENDLANDING, BLOCK_PREHELIPAD, 8), r(8, H.HELIPAD1, BLOCK_NONE, 9), r(8, H.HANGAR, BLOCK_NONE, 12), r(8, H.TO_ALL, BLOCK_NONE, 2),
  r(9, H.TO_ALL, BLOCK_NONE, 10),
  r(10, H.TERMGROUP, BLOCK_NONE, 10), r(10, H.HELIPAD1, BLOCK_HELIPAD1, 14), r(10, H.HANGAR, BLOCK_NONE, 1), r(10, H.TO_ALL, BLOCK_NONE, 14),
  r(11, H.HELITAKEOFF, BLOCK_NONE, 0), r(12, H.TO_ALL, BLOCK_HANGAR2_AREA, 13), r(13, H.TO_ALL, BLOCK_HANGAR2_AREA, 1),
  r(14, H.HELIPAD1, BLOCK_HELIPAD1, 14), r(14, H.HANGAR, BLOCK_NONE, 1), r(14, H.HELITAKEOFF, BLOCK_NONE, 17),
  r(15, H.HELITAKEOFF, BLOCK_NONE, 0), r(16, H.HELITAKEOFF, BLOCK_NONE, 14), r(17, H.TO_ALL, BLOCK_NONE, 11),
];

/** `_airport_fta_international` (airport_movement.h:587-647). Largest: 6 terminals,
 *  2 helipads, dual hangar (TermGroup1/2), enter/exit taxi groups. */
export const INTERNATIONAL_FTA: readonly FtaRow[] = [
  r(0, H.HANGAR, BLOCK_NONE, 2), r(0, H.TERMGROUP, BLOCK_TERMGROUP1, 0), r(0, H.TERMGROUP, BLOCK_TG2_ENTER1, 1), r(0, H.HELITAKEOFF, BLOCK_AIRPORT_ENTRANCE, 2), r(0, H.TO_ALL, BLOCK_NONE, 2),
  r(1, H.HANGAR, BLOCK_NONE, 3), r(1, H.TERMGROUP, BLOCK_HANGAR2_AREA, 1), r(1, H.HELITAKEOFF, BLOCK_HANGAR2_AREA, 3), r(1, H.TO_ALL, BLOCK_NONE, 3),
  r(2, H.TERMGROUP, BLOCK_AIRPORT_ENTRANCE, 0), r(2, H.HANGAR, BLOCK_NONE, 0), r(2, H.TERM4, BLOCK_NONE, 12), r(2, H.TERM5, BLOCK_NONE, 12), r(2, H.TERM6, BLOCK_NONE, 12), r(2, H.HELIPAD1, BLOCK_NONE, 12), r(2, H.HELIPAD2, BLOCK_NONE, 12), r(2, H.HELITAKEOFF, BLOCK_NONE, 51), r(2, H.TO_ALL, BLOCK_NONE, 23),
  r(3, H.TERMGROUP, BLOCK_HANGAR2_AREA, 0), r(3, H.HANGAR, BLOCK_NONE, 1), r(3, H.HELITAKEOFF, BLOCK_NONE, 52), r(3, H.TO_ALL, BLOCK_NONE, 18),
  r(4, H.TERM1, BLOCK_TERM1, 23), r(4, H.HANGAR, BLOCK_AIRPORT_ENTRANCE, 23), r(4, H.TO_ALL, BLOCK_NONE, 23),
  r(5, H.TERM2, BLOCK_TERM2, 24), r(5, H.HANGAR, BLOCK_AIRPORT_ENTRANCE, 24), r(5, H.TO_ALL, BLOCK_NONE, 24),
  r(6, H.TERM3, BLOCK_TERM3, 25), r(6, H.HANGAR, BLOCK_AIRPORT_ENTRANCE, 25), r(6, H.TO_ALL, BLOCK_NONE, 25),
  r(7, H.TERM4, BLOCK_TERM4, 16), r(7, H.HANGAR, BLOCK_HANGAR2_AREA, 16), r(7, H.TO_ALL, BLOCK_NONE, 16),
  r(8, H.TERM5, BLOCK_TERM5, 17), r(8, H.HANGAR, BLOCK_HANGAR2_AREA, 17), r(8, H.TO_ALL, BLOCK_NONE, 17),
  r(9, H.TERM6, BLOCK_TERM6, 18), r(9, H.HANGAR, BLOCK_HANGAR2_AREA, 18), r(9, H.TO_ALL, BLOCK_NONE, 18),
  r(10, H.HELIPAD1, BLOCK_HELIPAD1, 10), r(10, H.HANGAR, BLOCK_HANGAR2_AREA, 16), r(10, H.HELITAKEOFF, BLOCK_NONE, 47),
  r(11, H.HELIPAD2, BLOCK_HELIPAD2, 11), r(11, H.HANGAR, BLOCK_HANGAR2_AREA, 17), r(11, H.HELITAKEOFF, BLOCK_NONE, 48),
  r(12, H.TO_ALL, BLOCK_TG2_ENTER1, 13), r(13, H.TO_ALL, BLOCK_TG2_ENTER1, 14), r(14, H.TO_ALL, BLOCK_TG2_ENTER2, 15), r(15, H.TO_ALL, BLOCK_TG2_ENTER2, 16),
  r(16, H.TERMGROUP, BLOCK_TERMGROUP2, 0), r(16, H.TERM4, BLOCK_TERM4, 7), r(16, H.HELIPAD1, BLOCK_HELIPAD1, 10), r(16, H.HELITAKEOFF, BLOCK_HELIPAD1, 10), r(16, H.TO_ALL, BLOCK_NONE, 17),
  r(17, H.TERMGROUP, BLOCK_TERMGROUP2, 0), r(17, H.TERM5, BLOCK_TERM5, 8), r(17, H.TERM4, BLOCK_NONE, 16), r(17, H.HELIPAD1, BLOCK_NONE, 16), r(17, H.HELIPAD2, BLOCK_HELIPAD2, 11), r(17, H.HELITAKEOFF, BLOCK_HELIPAD2, 11), r(17, H.TO_ALL, BLOCK_NONE, 18),
  r(18, H.TERMGROUP, BLOCK_TERMGROUP2, 0), r(18, H.TERM6, BLOCK_TERM6, 9), r(18, H.TAKEOFF, BLOCK_NONE, 19), r(18, H.HANGAR, BLOCK_HANGAR2_AREA, 3), r(18, H.TO_ALL, BLOCK_NONE, 17),
  r(19, H.TO_ALL, BLOCK_TG2_EXIT1, 20), r(20, H.TO_ALL, BLOCK_TG2_EXIT1, 21), r(21, H.TO_ALL, BLOCK_TG2_EXIT2, 22), r(22, H.TO_ALL, BLOCK_TG2_EXIT2, 26),
  r(23, H.TERMGROUP, BLOCK_TERMGROUP1, 0), r(23, H.TERM1, BLOCK_TERM1, 4), r(23, H.HANGAR, BLOCK_AIRPORT_ENTRANCE, 2), r(23, H.TO_ALL, BLOCK_NONE, 24),
  r(24, H.TERMGROUP, BLOCK_TERMGROUP1, 0), r(24, H.TERM2, BLOCK_TERM2, 5), r(24, H.TERM1, BLOCK_NONE, 23), r(24, H.HANGAR, BLOCK_NONE, 23), r(24, H.TO_ALL, BLOCK_NONE, 25),
  r(25, H.TERMGROUP, BLOCK_TERMGROUP1, 0), r(25, H.TERM3, BLOCK_TERM3, 6), r(25, H.TAKEOFF, BLOCK_NONE, 26), r(25, H.TO_ALL, BLOCK_NONE, 24),
  r(26, H.TERMGROUP, BLOCK_TAXIWAY, 0), r(26, H.TAKEOFF, BLOCK_NONE, 27), r(26, H.TO_ALL, BLOCK_NONE, 25),
  r(27, H.TO_ALL, BLOCK_OUTWAY, 28), r(28, H.TAKEOFF, BLOCK_OUTWAY, 29), r(29, H.TO_ALL, BLOCK_RUNWAY_OUT, 30), r(30, H.STARTTAKEOFF, BLOCK_NONE, 31), r(31, H.ENDTAKEOFF, BLOCK_NONE, 0),
  r(32, H.FLYING, BLOCK_NONE, 37), r(32, H.LANDING, BLOCK_NONE, 33), r(32, H.HELILANDING, BLOCK_NONE, 41),
  r(33, H.LANDING, BLOCK_AIRPORT_BUSY, 34), r(34, H.TO_ALL, BLOCK_AIRPORT_BUSY, 35), r(35, H.TO_ALL, BLOCK_AIRPORT_BUSY, 36),
  r(36, H.ENDLANDING, BLOCK_INWAY, 36), r(36, H.TERMGROUP, BLOCK_TERMGROUP1, 0), r(36, H.TERMGROUP, BLOCK_TG2_ENTER1, 1), r(36, H.TERM4, BLOCK_NONE, 12), r(36, H.TERM5, BLOCK_NONE, 12), r(36, H.TERM6, BLOCK_NONE, 12), r(36, H.TO_ALL, BLOCK_NONE, 2),
  r(37, H.TO_ALL, BLOCK_NONE, 38), r(38, H.TO_ALL, BLOCK_NONE, 39), r(39, H.TO_ALL, BLOCK_NONE, 40), r(40, H.TO_ALL, BLOCK_NONE, 32),
  r(41, H.HELILANDING, BLOCK_PREHELIPAD, 42),
  r(42, H.HELIENDLANDING, BLOCK_PREHELIPAD, 42), r(42, H.HELIPAD1, BLOCK_NONE, 43), r(42, H.HELIPAD2, BLOCK_NONE, 44), r(42, H.HANGAR, BLOCK_NONE, 49),
  r(43, H.TO_ALL, BLOCK_NONE, 45), r(44, H.TO_ALL, BLOCK_NONE, 46),
  r(45, H.TERMGROUP, BLOCK_NONE, 0), r(45, H.HELIPAD1, BLOCK_HELIPAD1, 10),
  r(46, H.TERMGROUP, BLOCK_NONE, 0), r(46, H.HELIPAD2, BLOCK_HELIPAD2, 11),
  r(47, H.HELITAKEOFF, BLOCK_NONE, 0), r(48, H.HELITAKEOFF, BLOCK_NONE, 0),
  r(49, H.TO_ALL, BLOCK_HANGAR2_AREA, 50), r(50, H.TO_ALL, BLOCK_HANGAR2_AREA, 3),
  r(51, H.HELITAKEOFF, BLOCK_NONE, 0), r(52, H.HELITAKEOFF, BLOCK_NONE, 0),
];

/** Structural validity: every `next` points to a defined state (catches
 *  transcription typos), and the core FLYING + a takeoff (plane or heli) exist. */
export function validateFta(fta: readonly FtaRow[]): boolean {
  const states = new Set(fta.map((x) => x.pos));
  for (const row of fta) if (!states.has(row.next)) return false;
  const hasFlying = fta.some((x) => x.heading === AHeading.FLYING);
  const hasTakeoff = fta.some((x) => x.heading === AHeading.TAKEOFF || x.heading === AHeading.HELITAKEOFF);
  return hasFlying && hasTakeoff;
}

/** Reserved-block bitset for one airport station. */
export class AirportBlocks {
  reserved = 0;
  isFree(block: number): boolean { return block === BLOCK_NONE || (this.reserved & (1 << block)) === 0; }
  reserve(block: number): void { if (block !== BLOCK_NONE) this.reserved |= 1 << block; }
  release(block: number): void { if (block !== BLOCK_NONE) this.reserved &= ~(1 << block); }
}

/** A plane's FTA cursor. `held` = the block it currently occupies (or NONE). */
export interface FtaCursor { pos: number; heading: number; held: number; }

/**
 * The transition row for (pos, heading). A single-row position advances
 * unconditionally (aircraft_cmd.cpp:1846); a multi-row position takes the
 * heading-specific row, else the TO_ALL fallback (aircraft_cmd.cpp:1856-1865).
 */
export function ftaRow(fta: readonly FtaRow[], pos: number, heading: number): FtaRow | null {
  const rows = fta.filter((r) => r.pos === pos);
  if (rows.length === 0) return null;
  if (rows.length === 1) return rows[0]!; // only one choice → unconditional
  let fallback: FtaRow | null = null;
  for (const r of rows) {
    if (r.heading === heading) return r;
    if (r.heading === AHeading.TO_ALL) fallback = r;
  }
  return fallback;
}

/**
 * Try to advance the cursor one node toward its heading. Returns true if it
 * moved (reserving the move's block, releasing the previously-held one); false
 * if the required block is taken by another plane (the plane waits).
 */
export function ftaAdvance(fta: readonly FtaRow[], cur: FtaCursor, blocks: AirportBlocks): boolean {
  const row = ftaRow(fta, cur.pos, cur.heading);
  if (!row) return false;
  const b = row.block;
  if (b !== BLOCK_NONE && b !== cur.held && !blocks.isFree(b)) return false; // contended → wait
  if (cur.held !== BLOCK_NONE && cur.held !== b) blocks.release(cur.held);
  if (b !== BLOCK_NONE) blocks.reserve(b);
  cur.held = b;
  cur.pos = row.next;
  return true;
}
