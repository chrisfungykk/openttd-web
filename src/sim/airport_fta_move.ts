/**
 * Aircraft FTA movement (S3, spec 57) — pure.
 *
 * `AirportMove` (aircraft_cmd.cpp:1824-1868) and the terminal allocation
 * (`:2020-2080`), over the FTA graphs and block primitive transcribed in V3-V3d
 * (`data/airport_fta.ts`).
 *
 * The tables, `ftaRow` and `ftaAdvance` already existed and were unit-tested;
 * what was missing was anything that *drove* them. This is that driver: it owns
 * the per-plane cursor and decides, each tick, whether the plane has arrived
 * somewhere meaningful, can move on, or must wait.
 */

import {
  AHeading, ftaRow, ftaAdvance, AirportBlocks, BLOCK_NONE,
  COUNTRY_FTA, CITY_FTA, METROPOLITAN_FTA, INTERNATIONAL_FTA,
  COMMUTER_FTA, HELIPORT_FTA, HELIDEPOT_FTA,
  BLOCK_TERM1, BLOCK_TERM2, BLOCK_TERM3, BLOCK_TERM4, BLOCK_TERM5, BLOCK_TERM6,
  BLOCK_HELIPAD1, BLOCK_HELIPAD2,
  type FtaRow, type FtaCursor,
} from './data/airport_fta';

export { AHeading, BLOCK_NONE };

/**
 * Airport type id → its FTA graph, in `AIRPORT_SPECS` order.
 *
 * **Q1 reordered this** with the table (spec 93 §4): the ids are now upstream's
 * `AirportTypes` (airport.h:28-44), so the array reads Small, City, Heliport,
 * Metropolitan, International, Commuter, Helidepot, Intercontinental,
 * Helistation, Oil rig. "Small" is upstream's *country* airfield.
 *
 * The last three have no graph of their own yet. Upstream's
 * `_airportfta_intercontinental`, `_airportfta_helistation` and
 * `_airportfta_oilrig` are separate tables; until they are transcribed, each
 * borrows the nearest existing graph — intercontinental the international one
 * (same shape, more terminals), helistation and oil rig the heliport's. That
 * is an approximation and is named as one: an intercontinental airport will
 * accept aircraft and route them correctly, but through 6 terminals rather
 * than 8, and the oil rig's single helipad is upstream's shape anyway.
 */
export const FTA_BY_TYPE: readonly (readonly FtaRow[])[] = [
  COUNTRY_FTA, CITY_FTA, HELIPORT_FTA, METROPOLITAN_FTA,
  INTERNATIONAL_FTA, COMMUTER_FTA, HELIDEPOT_FTA,
  INTERNATIONAL_FTA, // 7 intercontinental — approximated, see above
  HELIPORT_FTA, // 8 helistation
  HELIPORT_FTA, // 9 oil rig
];

/** The graph for an airport type, falling back to the country airfield. */
export function ftaFor(typeId: number): readonly FtaRow[] {
  return FTA_BY_TYPE[typeId] ?? COUNTRY_FTA;
}

/** Terminal headings, in the order `AirportFindFreeTerminal` tries them. */
export const TERMINAL_HEADINGS: readonly number[] = [
  AHeading.TERM1, AHeading.TERM2, AHeading.TERM3,
  AHeading.TERM4, AHeading.TERM5, AHeading.TERM6,
];

/** Helipad headings (`AirportFindFreeHelipad`). */
export const HELIPAD_HEADINGS: readonly number[] = [AHeading.HELIPAD1, AHeading.HELIPAD2];

/**
 * The block a parking heading owns. Upstream reserves the terminal's *own*
 * block (`AirportFindFreeTerminal` walks `_airport_terminal_*` groups, whose
 * entries are the terminal blocks themselves); several graphs also have
 * approach rows heading to `TERMn` that carry `BLOCK_NONE`, so keying off "any
 * row with this heading" would make an occupied terminal look free.
 */
const PARKING_BLOCK: ReadonlyMap<number, number> = new Map([
  [AHeading.TERM1, BLOCK_TERM1], [AHeading.TERM2, BLOCK_TERM2],
  [AHeading.TERM3, BLOCK_TERM3], [AHeading.TERM4, BLOCK_TERM4],
  [AHeading.TERM5, BLOCK_TERM5], [AHeading.TERM6, BLOCK_TERM6],
  [AHeading.HELIPAD1, BLOCK_HELIPAD1], [AHeading.HELIPAD2, BLOCK_HELIPAD2],
]);

/** Is this heading a terminal or helipad — i.e. somewhere a plane parks? */
export function isTerminalHeading(heading: number): boolean {
  return TERMINAL_HEADINGS.includes(heading) || HELIPAD_HEADINGS.includes(heading);
}

/** What `airportMove` did this tick. */
export type MoveResult =
  /** The plane is at a node matching its state — run that state's handler. */
  | { kind: 'arrived'; heading: number }
  /** The cursor advanced one node. */
  | { kind: 'moved'; from: number; to: number }
  /** The next node's block is taken; the plane waits where it is. */
  | { kind: 'blocked'; at: number }
  /** No transition exists for this (pos, state) — a malformed graph. */
  | { kind: 'stuck'; at: number };

/**
 * One tick of `AirportMove` (aircraft_cmd.cpp:1824-1868).
 *
 * The two properties that matter:
 *  - **arrival is `heading == state`**, not "no more edges" — a plane at TERM1
 *    with state TERM1 has arrived; the same plane with state TAKEOFF walks
 *    straight through;
 *  - **a blocked move leaves `pos` unchanged**, so the plane waits *on the
 *    node*, which is what makes aircraft queue instead of teleport.
 */
export function airportMove(
  fta: readonly FtaRow[], cursor: FtaCursor, blocks: AirportBlocks,
): MoveResult {
  const head = fta.find((r) => r.pos === cursor.pos);
  if (!head) return { kind: 'stuck', at: cursor.pos };

  // Arrived? Upstream tests `apc->layout[v->pos].heading == v->state` (:1834) —
  // the **head** of the position's row list, not any row at it. That distinction
  // is what makes a plane at a junction with a TERM1 *exit* keep taxiing while a
  // plane at the terminal node itself stops.
  if (head.heading === cursor.heading && head.heading !== AHeading.TO_ALL) {
    return { kind: 'arrived', heading: head.heading };
  }

  const row = ftaRow(fta, cursor.pos, cursor.heading);
  if (!row) return { kind: 'stuck', at: cursor.pos };

  const from = cursor.pos;
  if (ftaAdvance(fta, cursor, blocks)) return { kind: 'moved', from, to: cursor.pos };
  return { kind: 'blocked', at: from };
}

/**
 * `AirportFindFreeTerminal` (aircraft_cmd.cpp:2020-2060): take the first
 * terminal whose block is free, and adopt its heading. Returns the heading
 * taken, or null when every terminal is occupied — in which case the caller
 * keeps the plane where it is and retries, which is the queueing behaviour.
 */
export function findFreeTerminal(
  fta: readonly FtaRow[], blocks: AirportBlocks, headings = TERMINAL_HEADINGS,
): number | null {
  for (const heading of headings) {
    const block = PARKING_BLOCK.get(heading);
    if (block === undefined) continue;
    // The terminal exists in this graph only if some row actually reserves its
    // block — that is what distinguishes a two-terminal airfield from a six.
    if (!fta.some((r) => r.block === block)) continue;
    if (blocks.isFree(block)) return heading;
  }
  return null;
}

/** `AirportFindFreeHelipad` — the same walk over the helipad headings. */
export function findFreeHelipad(
  fta: readonly FtaRow[], blocks: AirportBlocks,
): number | null {
  return findFreeTerminal(fta, blocks, HELIPAD_HEADINGS);
}

/** The node a plane enters the graph at when it spawns or lands. */
export function entryPosition(fta: readonly FtaRow[]): number {
  // Upstream planes start at position 0 (the hangar / first node).
  return fta.length > 0 ? (fta[0]!.pos ?? 0) : 0;
}

/**
 * Walk the graph from `start` toward `heading` until the plane arrives, is
 * blocked, or `maxSteps` is exhausted. Returns the node path taken — the
 * oracle's way of asserting a whole traversal rather than one hop.
 */
export function traverse(
  fta: readonly FtaRow[], cursor: FtaCursor, blocks: AirportBlocks, maxSteps = 64,
): { path: number[]; result: MoveResult } {
  const path: number[] = [cursor.pos];
  let result: MoveResult = { kind: 'stuck', at: cursor.pos };
  for (let i = 0; i < maxSteps; i++) {
    result = airportMove(fta, cursor, blocks);
    if (result.kind === 'moved') {
      path.push(result.to);
      continue;
    }
    break;
  }
  return { path, result };
}
