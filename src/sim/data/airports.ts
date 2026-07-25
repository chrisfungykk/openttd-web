/**
 * Airport layout specs (B7) — footprint + parking capacity per type.
 * Footprints from airport.h / table/airport_defaults.h (representative). Parking
 * capacity (terminals + helipads) feeds the opt-in terminal-gate FSM depth.
 */

export interface AirportSpec {
  id: number;
  name: string;
  w: number;
  h: number;
  numTerminals: number;
  numHelipads: number;
  /** Catchment radius (airport.h AirportSpec::catchment). V6b: per-spec air catchment. */
  catchment: number;
}

export const AIRPORT_SPECS: readonly AirportSpec[] = [
  { id: 0, name: 'Small', w: 4, h: 3, numTerminals: 2, numHelipads: 1, catchment: 4 },
  { id: 1, name: 'City', w: 6, h: 6, numTerminals: 3, numHelipads: 0, catchment: 5 },
  { id: 2, name: 'Metropolitan', w: 6, h: 6, numTerminals: 3, numHelipads: 0, catchment: 6 },
  { id: 3, name: 'International', w: 7, h: 7, numTerminals: 6, numHelipads: 2, catchment: 8 },
  { id: 4, name: 'Commuter', w: 5, h: 4, numTerminals: 3, numHelipads: 2, catchment: 4 },
  { id: 5, name: 'Heliport', w: 1, h: 1, numTerminals: 0, numHelipads: 1, catchment: 4 },
  { id: 6, name: 'Helidepot', w: 2, h: 2, numTerminals: 0, numHelipads: 1, catchment: 4 },
];

/** Aircraft parking capacity of an airport type (terminals + helipads). */
export function airportCapacity(typeId: number): number {
  const s = AIRPORT_SPECS[typeId] ?? AIRPORT_SPECS[0]!;
  return Math.max(1, s.numTerminals + s.numHelipads);
}

/** V6b: per-spec airport catchment radius (clamped to MAX_CATCHMENT = 10). */
export function airportCatchment(typeId: number): number {
  const s = AIRPORT_SPECS[typeId] ?? AIRPORT_SPECS[0]!;
  return Math.min(10, s.catchment);
}
