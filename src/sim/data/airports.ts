/**
 * Airport specs — the ten upstream originals, in upstream's id order.
 *
 * Upstream: ref/openttd @ 15.3
 *   src/airport.h:28-44                   (AirportTypes — the id values)
 *   src/table/airport_defaults.h:365-376  (AS/AS_ND/AS_GENERIC macros)
 *   src/table/airport_defaults.h:379-390  (_origin_airport_specs)
 *
 * **Q1 renumbered this table** (spec 93 §4). B7 shipped seven entries in an
 * order of our own — `0 Small, 1 City, 2 Metropolitan, 3 International,
 * 4 Commuter, 5 Heliport, 6 Helidepot` — which put our Metropolitan on
 * upstream's Heliport id and vice versa, and omitted intercontinental,
 * helistation and oilrig entirely. The ids are load-bearing in three places
 * (`FTA_BY_TYPE` is positional, `WaterAirManager.airportType` is *saved*, and
 * the air toolbar sends `{ type: i }`), so the renumber comes with a save-load
 * remap — see `LEGACY_AIRPORT_ID_REMAP` below.
 *
 * `numTerminals`/`numHelipads` are ours, not upstream's: upstream derives
 * parking from the FTA graph's terminal groups, and B7's opt-in terminal-gate
 * FSM wants the count directly.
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
  /** `noise_level` — the town noise this airport contributes. */
  noise: number;
  /** `min_year` — the first calendar year the airport may be built. */
  minYear: number;
  /** `max_year` — the last. `MAX_YEAR` for everything but the country field. */
  maxYear: number;
  /** `maint_cost` — monthly infrastructure maintenance factor. */
  maintenanceCost: number;
  /** True for the specs upstream marks `enabled = false` (the oil rig, which
   * worldgen places and the build toolbar never offers). */
  playerBuildable: boolean;
}

/** `CalendarTime::MAX_YEAR` (timer_game_calendar.h) — upstream's open end. */
export const MAX_YEAR = 5000000;

/**
 * Which airport types have a hangar — R5, spec 103 §4.
 *
 * Upstream's `Airport::HasHangar()` (station_base.h:404) is
 * `!GetSpec()->depots.empty()`, and the per-type depot tables live in
 * `table/airport_movement.h`: `_airport_depots_{country, commuter, city,
 * metropolitan, international, intercontinental, helidepot, helistation}` all
 * exist, and there is **no `_airport_depots_heliport`**. So every airport but
 * the Heliport (and the non-buildable oil rig) has one.
 *
 * `CheckIfAircraftNeedsService` (aircraft_cmd.cpp:428) gates the whole depot
 * order on this: a plane whose only reachable airport is a Heliport has nowhere
 * to be serviced, and upstream downgrades its order to a dummy rather than
 * sending it somewhere it cannot land.
 */
export function airportHasHangar(type: number): boolean {
  return type !== 2 /* Heliport */ && type !== 9 /* Oil rig */;
}

/**
 * `_origin_airport_specs` (table/airport_defaults.h:379-390), decoded through
 * the `AS`/`AS_ND` argument order
 * `(ap_name, size_x, size_y, min_year, max_year, catchment, noise, maint_cost, …)`.
 *
 * Index == `AirportTypes` value: 0 AT_SMALL … 9 AT_OILRIG.
 */
export const AIRPORT_SPECS: readonly AirportSpec[] = [
  // AT_SMALL — upstream calls this the "country" airfield.
  { id: 0, name: 'Small', w: 4, h: 3, numTerminals: 2, numHelipads: 1, catchment: 4, noise: 3, minYear: 0, maxYear: 1959, maintenanceCost: 7, playerBuildable: true },
  { id: 1, name: 'City', w: 6, h: 6, numTerminals: 3, numHelipads: 0, catchment: 5, noise: 5, minYear: 1955, maxYear: MAX_YEAR, maintenanceCost: 24, playerBuildable: true },
  { id: 2, name: 'Heliport', w: 1, h: 1, numTerminals: 0, numHelipads: 1, catchment: 4, noise: 1, minYear: 1963, maxYear: MAX_YEAR, maintenanceCost: 4, playerBuildable: true },
  { id: 3, name: 'Metropolitan', w: 6, h: 6, numTerminals: 3, numHelipads: 0, catchment: 6, noise: 8, minYear: 1980, maxYear: MAX_YEAR, maintenanceCost: 28, playerBuildable: true },
  { id: 4, name: 'International', w: 7, h: 7, numTerminals: 6, numHelipads: 2, catchment: 8, noise: 17, minYear: 1990, maxYear: MAX_YEAR, maintenanceCost: 42, playerBuildable: true },
  { id: 5, name: 'Commuter', w: 5, h: 4, numTerminals: 3, numHelipads: 2, catchment: 4, noise: 4, minYear: 1983, maxYear: MAX_YEAR, maintenanceCost: 20, playerBuildable: true },
  { id: 6, name: 'Helidepot', w: 2, h: 2, numTerminals: 0, numHelipads: 1, catchment: 4, noise: 2, minYear: 1976, maxYear: MAX_YEAR, maintenanceCost: 7, playerBuildable: true },
  { id: 7, name: 'Intercontinental', w: 9, h: 11, numTerminals: 8, numHelipads: 2, catchment: 10, noise: 25, minYear: 2002, maxYear: MAX_YEAR, maintenanceCost: 72, playerBuildable: true },
  { id: 8, name: 'Helistation', w: 4, h: 2, numTerminals: 0, numHelipads: 3, catchment: 4, noise: 3, minYear: 1980, maxYear: MAX_YEAR, maintenanceCost: 14, playerBuildable: true },
  // AT_OILRIG — `AS_GENERIC(..., enabled = false)`.
  { id: 9, name: 'Oil rig', w: 1, h: 1, numTerminals: 0, numHelipads: 1, catchment: 4, noise: 0, minYear: 0, maxYear: 0, maintenanceCost: 0, playerBuildable: false },
];

/**
 * Pre-Q1 airport type id → its id in the table above.
 *
 * B7's order was `Small, City, Metropolitan, International, Commuter,
 * Heliport, Helidepot`. Four ids move: our 2 (Metropolitan) is upstream's 3,
 * our 3 (International) is upstream's 4, our 4 (Commuter) is upstream's 5, and
 * our 5 (Heliport) is upstream's 2. Loading a pre-remap save without this
 * would turn every Metropolitan airport into a Heliport — a 6×6 footprint
 * reinterpreted as 1×1, with aircraft parked on tiles the spec says don't
 * exist. Applied by the save loader below the save version that renumbered.
 */
export const LEGACY_AIRPORT_ID_REMAP: readonly number[] = [
  0, // Small         → Small
  1, // City          → City
  3, // Metropolitan  → Metropolitan
  4, // International → International
  5, // Commuter      → Commuter
  2, // Heliport      → Heliport
  6, // Helidepot     → Helidepot
];

/**
 * The save version that introduced the renumber. Lives here rather than in
 * `save.ts` so `watervehicles.ts` can compare against it without importing the
 * save module (which imports it back).
 */
export const SAVE_VERSION_AIRPORT_RENUMBER = 13;

/** Remap one saved pre-Q1 airport type id. Out-of-range ids fall back to 0. */
export function remapLegacyAirportId(oldId: number): number {
  return LEGACY_AIRPORT_ID_REMAP[oldId] ?? 0;
}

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

/**
 * Whether a player may build this airport type in `year` — `min_year`/
 * `max_year` plus upstream's `enabled` flag. Q1: before this, every type was
 * offered in every year, so a 1930 game could build an International.
 */
export function isAirportAvailable(typeId: number, year: number): boolean {
  const s = AIRPORT_SPECS[typeId];
  if (!s || !s.playerBuildable) return false;
  return year >= s.minYear && year <= s.maxYear;
}

/** The types a player may build in `year`, ascending — for the build toolbar. */
export function availableAirports(year: number): AirportSpec[] {
  return AIRPORT_SPECS.filter((s) => isAirportAvailable(s.id, year));
}
