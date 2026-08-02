/**
 * H4 (Roadmap v5, spec 78): the string table and the `str()` entry point.
 *
 * Every player-visible string in the tree is currently a TypeScript literal at
 * its use site — an intentional substitution recorded in ROADMAP, and the last
 * structural UI gap. This is the framework that closes it: ids resolve through
 * a pack, a pack can be swapped at runtime, and a missing id degrades visibly
 * rather than silently.
 *
 * The migration itself is incremental by design. `STRINGS` below is the English
 * pack in source form — the same `STR_IDENT: text` pairs upstream's
 * `english.txt` carries, for the ids we have migrated so far. A call site that
 * has not been migrated still holds its literal and is no worse off than
 * before; `MIGRATION.md`-style tracking lives in PROGRESS.
 *
 * Upstream: `src/strings.cpp` (resolution + formatting), `src/lang/english.txt`
 * (the id namespace we mirror). Pinned at 15.3 `14ec60f2`.
 */

import { parseLangPack, emptyPack, type LangPack } from './pack';
import { formatString, contextOf, type StringParam, type FormatContext } from './format';

/**
 * The built-in English strings, keyed by upstream's own ids where one exists.
 *
 * Ids follow upstream naming (`STR_<WINDOW>_<WIDGET>`) so a migrated string can
 * be checked against `english.txt` by name. Where we have a window upstream
 * does not, the id is ours but follows the same shape.
 */
export const ENGLISH_STRINGS: Record<string, string> = {
  // ---- generic ----
  STR_NULL: '',
  STR_EMPTY: '',
  STR_BUTTON_OK: 'OK',
  STR_BUTTON_CANCEL: 'Cancel',
  STR_BUTTON_DEFAULT: 'Default',
  STR_BUTTON_RENAME: 'Rename',
  STR_BUTTON_DELETE: 'Delete',

  // ---- units + money ----
  // The currency symbol is part of the string, as upstream's is: a pack for a
  // language that puts it after the amount can say so.
  STR_CURRENCY: '£{COMMA}',
  STR_UNITS_VELOCITY: '{COMMA} km/h',
  STR_UNITS_WEIGHT: '{COMMA} t',
  STR_UNITS_POWER: '{COMMA} hp',

  // ---- date ----
  STR_MONTH_JAN: 'Jan',
  STR_MONTH_FEB: 'Feb',
  STR_MONTH_MAR: 'Mar',
  STR_MONTH_APR: 'Apr',
  STR_MONTH_MAY: 'May',
  STR_MONTH_JUN: 'Jun',
  STR_MONTH_JUL: 'Jul',
  STR_MONTH_AUG: 'Aug',
  STR_MONTH_SEP: 'Sep',
  STR_MONTH_OCT: 'Oct',
  STR_MONTH_NOV: 'Nov',
  STR_MONTH_DEC: 'Dec',
  STR_DATE_MONTH_YEAR: '{STRING} {NUM}',

  // ---- town directory (UI3) ----
  STR_TOWN_DIRECTORY_CAPTION: 'Town Directory',
  STR_TOWN_DIRECTORY_ROW: '{STRING}: pop {COMMA} · {COMMA} {P house houses} · {STRING}',
  STR_TOWN_GROWING: 'growing',
  STR_TOWN_STABLE: 'stable',
  STR_TOWN_VIEW_POPULATION: 'Population: {COMMA} · {COMMA} {P house houses}',
  STR_TOWN_VIEW_LOCAL_AUTHORITY: 'Local rating: {NUM}',

  // ---- station list / view (UI3) ----
  STR_STATION_LIST_CAPTION: 'Stations',
  STR_STATION_VIEW_CAPTION: 'Station #{NUM}',
  STR_STATION_VIEW_WAITING: '{STRING}: {COMMA} waiting · rating {NUM}%',
  STR_STATION_LIST_ROW: 'Station #{NUM}: {COMMA} waiting',
  STR_STATION_CATCHMENT: 'Catchment',

  // ---- vehicles (U4/pD2) ----
  STR_VEHICLE_LIST_CAPTION: 'Vehicles',
  STR_VEHICLE_NAME_TRAIN: 'Train #{NUM}',
  STR_VEHICLE_NAME_ROAD: 'Road Vehicle #{NUM}',
  STR_VEHICLE_NAME_SHIP: 'Ship #{NUM}',
  STR_VEHICLE_NAME_AIRCRAFT: 'Aircraft #{NUM}',
  STR_VEHICLE_STATUS_RUNNING: 'Running',
  STR_VEHICLE_STATUS_IN_DEPOT: 'In depot',
  STR_VEHICLE_STATUS_CRASHED: 'Crashed',
  STR_VEHICLE_STATUS_BROKEN_DOWN: 'Broken down',
  STR_VEHICLE_STATUS_STOPPED: 'Stopped',
  STR_VEHICLE_DETAILS_CAPTION: 'Vehicle Details',
  STR_VEHICLE_ORDERS: 'Orders',
  STR_VEHICLE_START_STOP: 'Start/Stop',
  STR_VEHICLE_SEND_TO_DEPOT: 'Depot',
  STR_VEHICLE_CLONE: 'Clone',
  STR_VEHICLE_PROFIT_THIS_YEAR: 'Profit this year: {STRING}',
  STR_VEHICLE_PROFIT_LAST_YEAR: 'Profit last year: {STRING}',
  STR_VEHICLE_RELIABILITY: 'Reliability: {NUM}% · {COMMA} {P breakdown breakdowns} since service',

  // ---- errors (the ones a player actually meets) ----
  STR_ERROR_CAN_T_BUILD: 'Can\'t build here',
  STR_ERROR_NOT_ENOUGH_CASH: 'Not enough cash — you need {STRING}',
  STR_ERROR_NO_VEHICLE_TO_VIEW: 'No vehicle to view',
  STR_ERROR_NO_VEHICLE_TO_TIMETABLE: 'No vehicle to timetable',
  STR_ERROR_BUILD_DEPOT_FIRST: 'Build a rail depot first',
  STR_ERROR_SAVE_SLOT_FAILED: 'Could not write the save slot',

  // ---- saved games (H3) ----
  STR_SAVELOAD_CAPTION: 'Saved Games',
  STR_SAVELOAD_SAVE_NOW: 'Save now',
  STR_SAVELOAD_NONE_YET: '(no saved games yet)',
  STR_SAVELOAD_AUTOSAVE_OFF: 'Autosave: off',
  STR_SAVELOAD_AUTOSAVE_EVERY: 'Autosave: {COMMA} min',
  STR_SAVELOAD_AGE_NOW: 'just now',
  STR_SAVELOAD_AGE_MINUTES: '{COMMA} {P minute minutes} ago',
  STR_SAVELOAD_AGE_HOURS: '{COMMA} {P hour hours} ago',
  STR_SAVELOAD_AGE_DAYS: '{COMMA} {P day days} ago',

  // ---- industry / cargo (UI3) ----
  STR_INDUSTRY_VIEW_CAPTION: 'Industry',
  STR_INDUSTRY_VIEW_PRODUCTION: 'Produces {COMMA} {STRING} per month',
  STR_INDUSTRY_VIEW_ACCEPTS: 'Accepts: {STRING}',
  STR_CARGO_CHAIN_CAPTION: 'Cargo Chain',

  // ---- news (U7) ----
  STR_NEWS_HISTORY_CAPTION: 'Message History',
  STR_NEWS_REPORTED: 'Reported {STRING} {NUM}.',
};

/** The formatter's live state: the pack in force, and its derived context. */
let pack: LangPack = { ...emptyPack(), strings: new Map(Object.entries(ENGLISH_STRINGS)) };
let ctx: FormatContext = contextOf(pack);

/** The pack currently in force. */
export function currentPack(): LangPack {
  return pack;
}

/** Swap the pack. Ids the new pack omits fall back to the built-in English. */
export function setPack(next: LangPack): void {
  const strings = new Map(Object.entries(ENGLISH_STRINGS));
  for (const [k, v] of next.strings) strings.set(k, v);
  pack = { ...next, strings };
  ctx = contextOf(pack);
}

/** Load a pack from an upstream-format `.txt` and install it. */
export function loadPackText(text: string): LangPack {
  const parsed = parseLangPack(text);
  setPack(parsed);
  return parsed;
}

/** Restore the built-in English pack. */
export function resetPack(): void {
  pack = { ...emptyPack(), strings: new Map(Object.entries(ENGLISH_STRINGS)) };
  ctx = contextOf(pack);
}

/**
 * Resolve and format a string id.
 *
 * A missing id renders as `[STR_THE_ID]` rather than as empty text or a throw
 * (spec 78 §5): empty looks like a layout bug and sends the report to the wrong
 * place, and a throw takes down a window over a cosmetic problem. The bracketed
 * id says what is wrong and where.
 */
export function str(id: string, ...params: StringParam[]): string {
  const text = pack.strings.get(id);
  if (text === undefined) return `[${id}]`;
  return formatString(text, params, ctx);
}

/** Whether an id resolves — for the migration checklist, not for rendering. */
export function hasString(id: string): boolean {
  return pack.strings.has(id);
}

/** Every id the built-in English pack defines. */
export function allStringIds(): string[] {
  return Object.keys(ENGLISH_STRINGS);
}
