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
export const enum AHeading {
  TO_ALL = 0, HANGAR = 1, TERM1 = 2, TERM2 = 3, TAKEOFF = 10, STARTTAKEOFF = 11,
  ENDTAKEOFF = 12, HELITAKEOFF = 13, FLYING = 14, LANDING = 15, ENDLANDING = 16,
  HELILANDING = 17, HELIENDLANDING = 18, TERMGROUP = 255,
}

/** Airport blocks (airport.h:90-130). NONE = no reservation needed. */
export const BLOCK_TERM1 = 0;
export const BLOCK_TERM2 = 1;
export const BLOCK_AIRPORT_BUSY = 8; // shared taxi + runway for the country airport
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
