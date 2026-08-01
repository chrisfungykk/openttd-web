/**
 * S5 (spec 59 §9) — the timetable window model: the alternating travel/wait
 * rows, the estimated marking, the scheduled column and the button gating.
 */

import { describe, expect, it } from 'vitest';
import {
  timetableRows, timetableSummary, timetableButtons, rowToOrder, formatTicks,
  NO_SPEED_LIMIT, TICKS_PER_SECOND, type TtLeg,
} from '../../src/ui/timetable_window';
import { emptyLeg } from '../../src/sim/timetable_edit';
import { DAY_TICKS } from '../../src/sim/tick';

const leg = (o: Partial<TtLeg> = {}): TtLeg => ({ ...emptyLeg(), ...o });
const full = (travel: number, wait: number): TtLeg =>
  leg({ travelTime: travel, travelTimetabled: true, waitTime: wait, waitTimetabled: true });

describe('S5 formatTicks', () => {
  it('renders whole seconds without a decimal', () => {
    // A game day is only 74 ticks — two GUI seconds — so anything longer is
    // shown in days, and the seconds path covers just the sub-day legs.
    expect(formatTicks(TICKS_PER_SECOND)).toBe('1s');
    // 2 x 37 == 74 == DAY_TICKS exactly, so it is already a day.
    expect(formatTicks(2 * TICKS_PER_SECOND)).toBe('1 days');
  });

  it('renders a partial second to one place', () => {
    expect(formatTicks(TICKS_PER_SECOND + 18)).toMatch(/^1\.5s$/);
  });

  it('switches to days past one', () => {
    expect(formatTicks(DAY_TICKS)).toBe('1 days');
    expect(formatTicks(3 * DAY_TICKS)).toBe('3 days');
  });

  it('renders an unset time as a dash', () => {
    expect(formatTicks(0)).toBe('—');
    expect(formatTicks(-5)).toBe('—');
  });
});

describe('S5 timetableRows', () => {
  it('emits a travel row then a wait row per order', () => {
    const rows = timetableRows([full(74, 37), full(148, 37)], 0, true);
    expect(rows).toHaveLength(4);
    expect(rows.map((r) => r.kind)).toEqual(['travel', 'wait', 'travel', 'wait']);
    expect(rows.map((r) => r.order)).toEqual([0, 0, 1, 1]);
  });

  it('marks a measured time as not timetabled', () => {
    const rows = timetableRows([leg({ travelTime: 74 })], 0, true);
    expect(rows[0]!.timetabled).toBe(false);
    expect(rows[1]!.timetabled).toBe(false);
  });

  it('shows a speed limit only when one is set', () => {
    const withLimit = timetableRows([leg({ maxSpeed: 96 })], 0, true);
    expect(withLimit[0]!.text).toContain('96 km/h');
    const without = timetableRows([leg({ maxSpeed: NO_SPEED_LIMIT })], 0, true);
    expect(without[0]!.text).not.toContain('km/h');
  });

  it('uses stop names where given', () => {
    const rows = timetableRows([full(1, 1), full(1, 1)], 0, true, ['Ambridge', 'Borchester']);
    expect(rows[0]!.text).toContain('Ambridge');
    expect(rows[2]!.text).toContain('Borchester');
  });

  it('carries the scheduled column, blank past an unknown leg', () => {
    const rows = timetableRows([full(100, 10), leg({ travelTime: 50 })], 0, true);
    expect(rows[0]!.scheduled).toBe(100);
    expect(rows[1]!.scheduled).toBe(110);
    expect(rows[2]!.scheduled).toBeNull();
  });
});

describe('S5 timetableSummary', () => {
  it('reports the cycle length when the timetable is complete', () => {
    const lines = timetableSummary([full(74, 37), full(74, 37)], 0, false);
    expect(lines[0]).toContain('will take');
    expect(lines[1]).toContain('on time');
  });

  it('says so when the timetable is incomplete', () => {
    expect(timetableSummary([full(74, 37), leg({ travelTime: 10 })], 0, false)[0])
      .toContain('incomplete');
  });

  it('distinguishes early from late', () => {
    expect(timetableSummary([], 300, false)[1]).toContain('late');
    expect(timetableSummary([], -300, false)[1]).toContain('early');
  });

  it('notes when autofill is running', () => {
    expect(timetableSummary([], 0, true).some((l) => l.includes('Autofilling'))).toBe(true);
    expect(timetableSummary([], 0, false).some((l) => l.includes('Autofilling'))).toBe(false);
  });
});

describe('S5 timetableButtons', () => {
  const legs = [full(74, 37), leg({ noDestination: true, travelTime: 74, travelTimetabled: true })];

  it('offers nothing without a selection', () => {
    const b = timetableButtons(legs, null, false, true);
    expect(b.changeTime).toBe(false);
    expect(b.clearTime).toBe(false);
    expect(b.changeSpeed).toBe(false);
  });

  it('offers speed on a travel row only', () => {
    expect(timetableButtons(legs, 0, false, true).changeSpeed).toBe(true);  // travel
    expect(timetableButtons(legs, 1, false, true).changeSpeed).toBe(false); // wait
  });

  it('never offers speed on aircraft', () => {
    expect(timetableButtons(legs, 0, true, true).changeSpeed).toBe(false);
  });

  it('offers clear-speed only when a limit is set', () => {
    expect(timetableButtons([leg()], 0, false, true).clearSpeed).toBe(false);
    expect(timetableButtons([leg({ maxSpeed: 96 })], 0, false, true).clearSpeed).toBe(true);
  });

  it('refuses a wait on an order that does not stop there', () => {
    // Row 3 is order 1's wait row, and order 1 is a pass-through.
    expect(timetableButtons(legs, 3, false, true).changeTime).toBe(false);
    expect(timetableButtons(legs, 2, false, true).changeTime).toBe(true); // its travel row
  });

  it('offers clear-time only when there is a time to clear', () => {
    expect(timetableButtons([leg()], 0, false, true).clearTime).toBe(false);
    expect(timetableButtons([full(74, 0)], 0, false, true).clearTime).toBe(true);
  });

  it('gates reset-lateness on the timetable having started', () => {
    expect(timetableButtons(legs, 0, false, false).resetLateness).toBe(false);
    expect(timetableButtons(legs, 0, false, true).resetLateness).toBe(true);
  });
});

describe('S5 rowToOrder', () => {
  it('inverts the travel/wait pairing', () => {
    expect(rowToOrder(0)).toEqual({ order: 0, wait: false });
    expect(rowToOrder(1)).toEqual({ order: 0, wait: true });
    expect(rowToOrder(4)).toEqual({ order: 2, wait: false });
    expect(rowToOrder(5)).toEqual({ order: 2, wait: true });
  });
});
