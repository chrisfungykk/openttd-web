/**
 * S3 (spec 57) — the `AirportMove` driver over the V3 FTA tables.
 *
 * Oracle values are read off the transcribed graphs, which were themselves
 * transcribed from `src/table/airport_movement.h`; the behaviours pinned here
 * are the two that `aircraft_cmd.cpp:1824-1868` makes load-bearing:
 * arrival is `heading == state`, and a blocked move leaves `pos` alone.
 */

import { describe, expect, it } from 'vitest';
import {
  AHeading, AirportBlocks, BLOCK_AIRPORT_BUSY, BLOCK_NONE, BLOCK_TERM1,
  COUNTRY_FTA, COMMUTER_FTA, INTERNATIONAL_FTA, validateFta,
} from '../../src/sim/data/airport_fta';
import {
  FTA_BY_TYPE, ftaFor, airportMove, findFreeTerminal, findFreeHelipad,
  isTerminalHeading, entryPosition, traverse, TERMINAL_HEADINGS,
} from '../../src/sim/airport_fta_move';

describe('S3 airport FTA driver — graph selection', () => {
  it('maps every airport type to a valid graph', () => {
    // Q1 (spec 93 §4): ten types now, in upstream's AirportTypes order.
    expect(FTA_BY_TYPE).toHaveLength(10);
    for (const fta of FTA_BY_TYPE) expect(validateFta(fta)).toBe(true);
  });

  it('type 0 is the country airfield and unknown types fall back to it', () => {
    expect(ftaFor(0)).toBe(COUNTRY_FTA);
    expect(ftaFor(99)).toBe(COUNTRY_FTA);
    // Renumbered with the table: Commuter 4 → 5, International 3 → 4.
    expect(ftaFor(5)).toBe(COMMUTER_FTA);
    expect(ftaFor(4)).toBe(INTERNATIONAL_FTA);
  });

  it('planes enter at the graph root', () => {
    expect(entryPosition(COUNTRY_FTA)).toBe(0);
    expect(entryPosition(INTERNATIONAL_FTA)).toBe(0);
  });
});

describe('S3 airportMove — arrival is heading == state', () => {
  it('a plane at its terminal node with that terminal as its state has arrived', () => {
    // COUNTRY_FTA pos 2 is the sole TERM1 row (airport_movement.h:424-450).
    const cur = { pos: 2, heading: AHeading.TERM1, held: BLOCK_NONE };
    const r = airportMove(COUNTRY_FTA, cur, new AirportBlocks());
    expect(r).toEqual({ kind: 'arrived', heading: AHeading.TERM1 });
    expect(cur.pos).toBe(2); // an arrival does not move the plane
  });

  it('the same node with a different state walks straight through', () => {
    const cur = { pos: 2, heading: AHeading.TAKEOFF, held: BLOCK_NONE };
    const r = airportMove(COUNTRY_FTA, cur, new AirportBlocks());
    // Single-row node ⇒ unconditional edge to pos 1.
    expect(r).toEqual({ kind: 'moved', from: 2, to: 1 });
    expect(cur.pos).toBe(1);
  });

  it('a TO_ALL row is never itself an arrival', () => {
    // pos 6 has only a TO_ALL row; a plane there with state TO_ALL still moves.
    const cur = { pos: 6, heading: AHeading.TO_ALL, held: BLOCK_NONE };
    const r = airportMove(COUNTRY_FTA, cur, new AirportBlocks());
    expect(r.kind).toBe('moved');
  });

  it('only the head row of a position can be an arrival', () => {
    // COUNTRY_FTA pos 13 lists ENDLANDING (head), TERM2, TO_ALL. A plane there
    // heading for TERM2 takes the TERM2 *exit* to pos 5 — it must not read its
    // own heading off a non-head row and declare itself parked mid-taxiway.
    const cur = { pos: 13, heading: AHeading.TERM2, held: BLOCK_NONE };
    expect(airportMove(COUNTRY_FTA, cur, new AirportBlocks()))
      .toEqual({ kind: 'moved', from: 13, to: 5 });
    // The head row's own heading *is* an arrival.
    const e = { pos: 13, heading: AHeading.ENDLANDING, held: BLOCK_NONE };
    expect(airportMove(COUNTRY_FTA, e, new AirportBlocks()))
      .toEqual({ kind: 'arrived', heading: AHeading.ENDLANDING });
  });
});

describe('S3 airportMove — a blocked move waits on the node', () => {
  it('leaves pos unchanged when the next block is held by someone else', () => {
    const blocks = new AirportBlocks();
    blocks.reserve(BLOCK_AIRPORT_BUSY); // another plane is on the runway
    const cur = { pos: 6, heading: AHeading.TAKEOFF, held: BLOCK_NONE };
    const r = airportMove(COUNTRY_FTA, cur, blocks);
    expect(r).toEqual({ kind: 'blocked', at: 6 });
    expect(cur.pos).toBe(6);
    expect(cur.held).toBe(BLOCK_NONE); // and it reserved nothing
  });

  it('moves once the block frees, taking it', () => {
    const blocks = new AirportBlocks();
    blocks.reserve(BLOCK_AIRPORT_BUSY);
    const cur = { pos: 6, heading: AHeading.TAKEOFF, held: BLOCK_NONE };
    expect(airportMove(COUNTRY_FTA, cur, blocks).kind).toBe('blocked');
    blocks.release(BLOCK_AIRPORT_BUSY);
    expect(airportMove(COUNTRY_FTA, cur, blocks)).toEqual({ kind: 'moved', from: 6, to: 7 });
    expect(cur.held).toBe(BLOCK_AIRPORT_BUSY);
  });

  it('a plane already holding the block is not blocked by itself', () => {
    const blocks = new AirportBlocks();
    // The landing rollout 11 → 12 → 13 holds AIRPORT_BUSY the whole way.
    const cur = { pos: 11, heading: AHeading.ENDLANDING, held: BLOCK_NONE };
    expect(airportMove(COUNTRY_FTA, cur, blocks)).toEqual({ kind: 'moved', from: 11, to: 12 });
    expect(cur.held).toBe(BLOCK_AIRPORT_BUSY);
    // pos 12 wants AIRPORT_BUSY too — the same block it already holds.
    expect(airportMove(COUNTRY_FTA, cur, blocks)).toEqual({ kind: 'moved', from: 12, to: 13 });
    expect(cur.held).toBe(BLOCK_AIRPORT_BUSY);
  });

  it('reports stuck on a position with no rows', () => {
    const cur = { pos: 999, heading: AHeading.TAKEOFF, held: BLOCK_NONE };
    expect(airportMove(COUNTRY_FTA, cur, new AirportBlocks())).toEqual({ kind: 'stuck', at: 999 });
  });
});

describe('S3 traverse — a whole taxi run', () => {
  it('walks the country airfield hangar → runway', () => {
    const cur = { pos: 0, heading: AHeading.TAKEOFF, held: BLOCK_NONE };
    const { path, result } = traverse(COUNTRY_FTA, cur, new AirportBlocks());
    // 0 (HANGAR row, single) → 1 (TO_ALL) → 6 → 7 → 8 → 9 → 0 …
    expect(path.slice(0, 4)).toEqual([0, 1, 6, 7]);
    expect(result.kind).not.toBe('stuck');
  });

  it('stops at the contended node instead of teleporting past it', () => {
    const blocks = new AirportBlocks();
    blocks.reserve(BLOCK_AIRPORT_BUSY);
    const cur = { pos: 0, heading: AHeading.TAKEOFF, held: BLOCK_NONE };
    const { path, result } = traverse(COUNTRY_FTA, cur, blocks);
    expect(path).toEqual([0, 1, 6]);
    expect(result).toEqual({ kind: 'blocked', at: 6 });
  });

  it('a taxiing plane reaches its terminal and then reports arrival', () => {
    const cur = { pos: 1, heading: AHeading.TERM1, held: BLOCK_NONE };
    const { path, result } = traverse(COUNTRY_FTA, cur, new AirportBlocks());
    expect(path).toEqual([1, 2]);
    expect(result).toEqual({ kind: 'arrived', heading: AHeading.TERM1 });
  });
});

describe('S3 terminal allocation', () => {
  it('takes the first free terminal', () => {
    expect(findFreeTerminal(COMMUTER_FTA, new AirportBlocks())).toBe(AHeading.TERM1);
  });

  it('skips an occupied terminal', () => {
    const blocks = new AirportBlocks();
    blocks.reserve(BLOCK_TERM1);
    expect(findFreeTerminal(COMMUTER_FTA, blocks)).toBe(AHeading.TERM2);
  });

  it('returns null when every terminal is taken — the plane queues', () => {
    const blocks = new AirportBlocks();
    // Commuter has 3 terminals (blocks 0-2).
    blocks.reserve(0); blocks.reserve(1); blocks.reserve(2);
    expect(findFreeTerminal(COMMUTER_FTA, blocks)).toBeNull();
  });

  it('never offers a terminal the graph does not have', () => {
    // The country airfield has 2 terminals; TERM3+ must never be returned.
    const blocks = new AirportBlocks();
    const seen: number[] = [];
    for (let i = 0; i < 3; i++) {
      const h = findFreeTerminal(COUNTRY_FTA, blocks);
      if (h === null) break;
      seen.push(h);
      const row = COUNTRY_FTA.find((r) => r.heading === h && r.block !== BLOCK_NONE)!;
      blocks.reserve(row.block);
    }
    expect(seen).toEqual([AHeading.TERM1, AHeading.TERM2]);
  });

  it('helipads are allocated from the helipad group', () => {
    const blocks = new AirportBlocks();
    expect(findFreeHelipad(COMMUTER_FTA, blocks)).toBe(AHeading.HELIPAD1);
    blocks.reserve(6); // BLOCK_HELIPAD1
    expect(findFreeHelipad(COMMUTER_FTA, blocks)).toBe(AHeading.HELIPAD2);
  });

  it('classifies parking headings', () => {
    for (const h of TERMINAL_HEADINGS) expect(isTerminalHeading(h)).toBe(true);
    expect(isTerminalHeading(AHeading.HELIPAD1)).toBe(true);
    expect(isTerminalHeading(AHeading.TAKEOFF)).toBe(false);
    expect(isTerminalHeading(AHeading.HANGAR)).toBe(false);
  });
});

describe('S3 — the international airport queues on its terminal groups', () => {
  it('allocates all six terminals then queues', () => {
    const blocks = new AirportBlocks();
    const taken: number[] = [];
    for (;;) {
      const h = findFreeTerminal(INTERNATIONAL_FTA, blocks);
      if (h === null) break;
      taken.push(h);
      const row = INTERNATIONAL_FTA.find((r) => r.heading === h && r.block !== BLOCK_NONE)!;
      blocks.reserve(row.block);
    }
    expect(taken).toEqual([
      AHeading.TERM1, AHeading.TERM2, AHeading.TERM3,
      AHeading.TERM4, AHeading.TERM5, AHeading.TERM6,
    ]);
  });
});
