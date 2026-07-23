/**
 * V3 — airport taxi-node FSM (country airfield FTA + block contention). The FTA
 * graph routes a plane from hangar → terminal → runway → air and back, and the
 * shared AirportBusy block serialises taxi/runway use so two planes can't occupy
 * it at once (the real contention that replaces the B7 capacity approximation).
 */

import { describe, expect, it } from 'vitest';
import {
  COUNTRY_FTA, COMMUTER_FTA, CITY_FTA, METROPOLITAN_FTA, HELIPORT_FTA, HELIDEPOT_FTA, INTERNATIONAL_FTA,
  AirportBlocks, ftaRow, ftaAdvance, validateFta, AHeading,
  BLOCK_AIRPORT_BUSY, BLOCK_TERM1, BLOCK_TERM3, BLOCK_HELIPAD1, BLOCK_NONE, type FtaCursor,
} from '../../src/sim/data/airport_fta';

describe('V3 country airport FTA', () => {
  it('heading-specific rows win over the TO_ALL fallback', () => {
    expect(ftaRow(COUNTRY_FTA, 1, AHeading.TERM1)!.next).toBe(2); // TERM1-specific
    expect(ftaRow(COUNTRY_FTA, 1, AHeading.TAKEOFF)!.next).toBe(6); // falls back to TO_ALL
    expect(ftaRow(COUNTRY_FTA, 1, AHeading.TERM1)!.block).toBe(BLOCK_TERM1);
  });

  it('a plane taxis hangar → terminal 1, reserving Term1', () => {
    const blocks = new AirportBlocks();
    const p: FtaCursor = { pos: 0, heading: AHeading.TERM1, held: BLOCK_NONE };
    ftaAdvance(COUNTRY_FTA, p, blocks); // 0 → 1
    expect(p.pos).toBe(1);
    ftaAdvance(COUNTRY_FTA, p, blocks); // 1 → 2, reserve Term1
    expect(p.pos).toBe(2);
    expect(blocks.isFree(BLOCK_TERM1)).toBe(false); // terminal held
  });

  it('a plane routes all the way to takeoff (hangar → air)', () => {
    const blocks = new AirportBlocks();
    const p: FtaCursor = { pos: 0, heading: AHeading.TAKEOFF, held: BLOCK_NONE };
    const seen: number[] = [];
    for (let i = 0; i < 20; i++) {
      if (!ftaAdvance(COUNTRY_FTA, p, blocks)) break;
      seen.push(p.pos);
      if (p.pos === 0) break; // back at hangar node = airborne/left the airport
    }
    // 0→1→6→7→8→9→0 (takeoff path). AirportBusy released by the end.
    expect(seen).toEqual([1, 6, 7, 8, 9, 0]);
    expect(blocks.reserved).toBe(0); // everything released once airborne
  });

  it('AirportBusy serialises two planes: the second waits, then proceeds', () => {
    const blocks = new AirportBlocks();
    // Plane A is taking off — it holds AirportBusy once on the runway (pos 7).
    const a: FtaCursor = { pos: 0, heading: AHeading.TAKEOFF, held: BLOCK_NONE };
    ftaAdvance(COUNTRY_FTA, a, blocks); // 0 → 1
    ftaAdvance(COUNTRY_FTA, a, blocks); // 1 → 6
    ftaAdvance(COUNTRY_FTA, a, blocks); // 6 → 7, reserve AirportBusy
    expect(a.pos).toBe(7);
    expect(a.held).toBe(BLOCK_AIRPORT_BUSY);
    expect(blocks.isFree(BLOCK_AIRPORT_BUSY)).toBe(false);

    // Plane B is landing: 10→11 is free (Nothing) but 11→12 needs AirportBusy.
    const b: FtaCursor = { pos: 10, heading: AHeading.LANDING, held: BLOCK_NONE };
    expect(ftaAdvance(COUNTRY_FTA, b, blocks)).toBe(true);  // 10 → 11
    expect(b.pos).toBe(11);
    expect(ftaAdvance(COUNTRY_FTA, b, blocks)).toBe(false); // 11 → 12 BLOCKED (A holds it)
    expect(b.pos).toBe(11); // held at the runway threshold

    // A finishes taking off and releases AirportBusy.
    for (let i = 0; i < 6 && a.pos !== 0; i++) ftaAdvance(COUNTRY_FTA, a, blocks);
    expect(blocks.isFree(BLOCK_AIRPORT_BUSY)).toBe(true);

    // Now B can proceed onto the runway.
    expect(ftaAdvance(COUNTRY_FTA, b, blocks)).toBe(true); // 11 → 12
    expect(b.pos).toBe(12);
    expect(b.held).toBe(BLOCK_AIRPORT_BUSY);
  });
});

describe('V3 commuter + city FTAs', () => {
  it('all seven transcribed graphs are structurally valid', () => {
    for (const fta of [COUNTRY_FTA, COMMUTER_FTA, CITY_FTA, METROPOLITAN_FTA, HELIPORT_FTA, HELIDEPOT_FTA, INTERNATIONAL_FTA]) {
      expect(validateFta(fta)).toBe(true);
    }
  });

  it('international resolves a TERM1 arrival to its terminal block', () => {
    // State 23 (TermGroup1) heading TERM1 → 4; state 4 reserves Term1.
    expect(ftaRow(INTERNATIONAL_FTA, 23, AHeading.TERM1)!.next).toBe(4);
    expect(ftaRow(INTERNATIONAL_FTA, 4, AHeading.TERM1)!.block).toBe(BLOCK_TERM1);
  });

  it('heliport serialises its pad via AirportBusy + Helipad1', () => {
    const blocks = new AirportBlocks();
    // A helicopter landing: 8→2 (Helipad1 block on entry), 2→3, 3→4 (AirportBusy).
    const p: FtaCursor = { pos: 8, heading: AHeading.HELILANDING, held: BLOCK_NONE };
    ftaAdvance(HELIPORT_FTA, p, blocks); // 8 → 2, reserve Helipad1
    expect(blocks.isFree(BLOCK_HELIPAD1)).toBe(false);
  });

  it('helidepot routes a landing heli through the pre-helipad buffer', () => {
    const blocks = new AirportBlocks();
    const p: FtaCursor = { pos: 2, heading: AHeading.HELILANDING, held: BLOCK_NONE };
    ftaAdvance(HELIDEPOT_FTA, p, blocks); // 2 → 7 (PreHelipad)
    expect(p.pos).toBe(7);
  });

  it('commuter routes a plane to terminal 3 via the taxiway, reserving Term3', () => {
    const blocks = new AirportBlocks();
    const p: FtaCursor = { pos: 0, heading: AHeading.TERM3, held: BLOCK_NONE };
    // 0→1 (single/TO_ALL), 1→10 (TERM3 taxiway), 10→5 (Term3), reserve Term3.
    for (let i = 0; i < 4 && p.pos !== 5; i++) ftaAdvance(COMMUTER_FTA, p, blocks);
    expect(p.pos).toBe(5);
    expect(blocks.isFree(BLOCK_TERM3)).toBe(false);
  });

  it('city serialises the runway via AirportBusy on takeoff', () => {
    const blocks = new AirportBlocks();
    // Plane A on the runway (state 10, holds AirportBusy).
    const a: FtaCursor = { pos: 9, heading: AHeading.TAKEOFF, held: BLOCK_NONE };
    ftaAdvance(CITY_FTA, a, blocks); // 9 → 10 reserve AirportBusy
    expect(a.held).toBe(BLOCK_AIRPORT_BUSY);
    // Plane B landing wants 14→15 (AirportBusy) — blocked while A holds it.
    const b: FtaCursor = { pos: 14, heading: AHeading.LANDING, held: BLOCK_NONE };
    expect(ftaAdvance(CITY_FTA, b, blocks)).toBe(false);
    expect(b.pos).toBe(14);
  });
});
