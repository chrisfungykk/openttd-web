/**
 * H3 (Roadmap v5, spec 77): autosave cadence and the numbered slot ring.
 *
 * Oracles from upstream: the interval list (`settings_gui.cpp:79-85`), the
 * dropdown's "first entry >= the stored value" resolution (`:498-504`), the
 * pre-incremented ring (`fios.cpp:738-742`), and the deliberate
 * fire-immediately-on-shorten behaviour of `ChangeAutosaveFrequency` without a
 * reset (`openttd.cpp:1305-1317`).
 */

import { describe, it, expect } from 'vitest';
import {
  AutosaveTimer, NumberedSaveName, autosaveDropdownIndex,
  AUTOSAVE_INTERVALS, DEFAULT_AUTOSAVE_MINUTES, DEFAULT_MAX_AUTOSAVES,
  MAX_AUTOSAVE_MINUTES,
} from '../../src/app/autosave';
import { highestAutosaveNumber, describeSlot, ageText, type SlotInfo } from '../../src/app/slots';

const MIN = 60_000;

describe('AUTOSAVE_INTERVALS (settings_gui.cpp:79-85)', () => {
  it('matches upstream\'s offered list', () => {
    expect([...AUTOSAVE_INTERVALS]).toEqual([0, 10, 30, 60, 120]);
  });

  it('defaults to 10 minutes (gui_settings.ini:61)', () => {
    expect(DEFAULT_AUTOSAVE_MINUTES).toBe(10);
  });

  it('keeps 16 numbered slots by default (gui_settings.ini:653)', () => {
    expect(DEFAULT_MAX_AUTOSAVES).toBe(16);
  });
});

describe('autosaveDropdownIndex', () => {
  it('maps each offered interval to its own entry', () => {
    expect(autosaveDropdownIndex(0)).toBe(0);
    expect(autosaveDropdownIndex(10)).toBe(1);
    expect(autosaveDropdownIndex(30)).toBe(2);
    expect(autosaveDropdownIndex(60)).toBe(3);
    expect(autosaveDropdownIndex(120)).toBe(4);
  });

  it('rounds a between-values setting up to the next entry', () => {
    // The stored setting is a free uint32, so 45 is legal and must still show
    // as *some* entry — upstream stops at the first one >= it (:500-503).
    expect(autosaveDropdownIndex(45)).toBe(3); // 60
    expect(autosaveDropdownIndex(1)).toBe(1); // 10
  });

  it('clamps a setting above every entry to the last', () => {
    expect(autosaveDropdownIndex(1440)).toBe(AUTOSAVE_INTERVALS.length - 1);
  });
});

describe('AutosaveTimer', () => {
  it('is on by default and off only at zero minutes', () => {
    expect(new AutosaveTimer(10).enabled).toBe(true);
    expect(new AutosaveTimer(0).enabled).toBe(false);
  });

  it('fires once the interval of real time has passed', () => {
    const t = new AutosaveTimer(10);
    expect(t.tick(0)).toBe(false); // first call is the baseline
    expect(t.tick(5 * MIN)).toBe(false);
    expect(t.tick(10 * MIN)).toBe(true);
  });

  it('restarts the count after firing', () => {
    const t = new AutosaveTimer(10);
    t.tick(0);
    expect(t.tick(10 * MIN)).toBe(true);
    expect(t.tick(15 * MIN)).toBe(false);
    expect(t.tick(20 * MIN)).toBe(true);
  });

  it('never fires when the interval is off', () => {
    const t = new AutosaveTimer(0);
    t.tick(0);
    expect(t.tick(600 * MIN)).toBe(false);
  });

  it('fires once for a huge delta, not once per missed interval', () => {
    // A backgrounded tab returns with hours of delta. An autosave burst would
    // write the same state to every slot in the ring.
    const t = new AutosaveTimer(10);
    t.tick(0);
    expect(t.tick(600 * MIN)).toBe(true);
    expect(t.tick(600 * MIN + 1)).toBe(false);
  });

  it('shortening the interval without a reset can fire immediately (openttd.cpp:1305-1313)', () => {
    const t = new AutosaveTimer(60);
    t.tick(0);
    t.tick(30 * MIN); // half an hour banked, not yet due
    t.setIntervalMinutes(10); // no reset: the elapsed time carries over
    expect(t.tick(30 * MIN + 1)).toBe(true);
  });

  it('shortening the interval with a reset starts the count again', () => {
    const t = new AutosaveTimer(60);
    t.tick(0);
    t.tick(30 * MIN);
    t.setIntervalMinutes(10, true);
    expect(t.tick(30 * MIN + 1)).toBe(false);
    expect(t.tick(40 * MIN + 2)).toBe(true);
  });

  it('clamps the interval to the setting bounds (gui_settings.ini:62-63)', () => {
    const t = new AutosaveTimer(10);
    t.setIntervalMinutes(-5);
    expect(t.minutes).toBe(0);
    t.setIntervalMinutes(99999);
    expect(t.minutes).toBe(MAX_AUTOSAVE_MINUTES);
  });

  it('ignores a backwards clock rather than banking a negative delta', () => {
    const t = new AutosaveTimer(10);
    t.tick(1000 * MIN);
    expect(t.tick(0)).toBe(false);
    expect(t.pendingMs).toBe(0);
  });

  it('keeps counting while the game is paused — the timer is real time', () => {
    // Nothing in the timer consults the pause state; this pins that it is the
    // caller's job not to gate it (main.ts ticks it before the pause check).
    const t = new AutosaveTimer(10);
    t.tick(0);
    expect(t.tick(10 * MIN)).toBe(true);
  });
});

describe('NumberedSaveName (fios.cpp:697-742)', () => {
  it('starts at slot 0 on a fresh session — the counter is pre-incremented', () => {
    const ring = new NumberedSaveName('autosave', 16);
    expect(ring.filename()).toBe('autosave0');
    expect(ring.filename()).toBe('autosave1');
  });

  it('wraps at maxSlots, overwriting the oldest', () => {
    const ring = new NumberedSaveName('autosave', 3);
    expect([ring.filename(), ring.filename(), ring.filename(), ring.filename()])
      .toEqual(['autosave0', 'autosave1', 'autosave2', 'autosave0']);
  });

  it('resumes after the slot a previous session left', () => {
    const ring = new NumberedSaveName('autosave', 16, 3);
    expect(ring.filename()).toBe('autosave4');
  });

  it('sends every save to slot 0 when the ring size is zero', () => {
    // Upstream's `++number >= 0` is always true at the setting's minimum. Not a
    // special case in the port either — the arithmetic already says it.
    const ring = new NumberedSaveName('autosave', 0);
    expect([ring.filename(), ring.filename()]).toEqual(['autosave0', 'autosave0']);
  });

  it('honours the prefix', () => {
    expect(new NumberedSaveName('netsave', 4).filename()).toBe('netsave0');
  });

  it('clamps a resized ring to the setting bounds', () => {
    const ring = new NumberedSaveName('autosave', 16);
    ring.setMaxSlots(999);
    expect(ring.slots).toBe(255);
    ring.setMaxSlots(-1);
    expect(ring.slots).toBe(0);
  });
});

describe('slot bookkeeping', () => {
  const slot = (id: string, kind: SlotInfo['kind'], over: Partial<SlotInfo> = {}): SlotInfo => ({
    id, kind, savedAt: 1_000_000, gameYear: 1950, gameMonth: 4, tick: 0,
    version: 11, size: 40_960, ...over,
  });

  it('finds where a resumed ring should continue', () => {
    expect(highestAutosaveNumber([
      slot('autosave0', 'autosave'),
      slot('autosave7', 'autosave'),
      slot('autosave3', 'autosave'),
    ])).toBe(7);
  });

  it('returns -1 with no autosaves, so a fresh ring starts at 0', () => {
    expect(highestAutosaveNumber([])).toBe(-1);
    expect(highestAutosaveNumber([slot('crash', 'crash'), slot('manual:1', 'manual')])).toBe(-1);
  });

  it('ignores slots that are not the numbered ring', () => {
    expect(highestAutosaveNumber([
      slot('autosave2', 'autosave'),
      slot('autosaveX', 'autosave'),
      slot('manual:99', 'manual'),
    ])).toBe(2);
  });

  it('describes a slot by its game date rather than its number alone', () => {
    const text = describeSlot(slot('autosave3', 'autosave'), 1_000_000);
    expect(text).toContain('autosave3');
    expect(text).toContain('May 1950'); // month is 0-based
    expect(text).toContain('auto');
    expect(text).toContain('just now');
  });

  it('marks the recovery slot as such', () => {
    expect(describeSlot(slot('crash', 'crash'), 1_000_000)).toContain('recovery');
  });

  it('reports slot age in the largest sensible unit', () => {
    // H4: through the string table now, so the unit words are spelled out and
    // the plural agrees with the count.
    expect(ageText(5_000)).toBe('just now');
    expect(ageText(1 * MIN)).toBe('1 minute ago');
    expect(ageText(12 * MIN)).toBe('12 minutes ago');
    expect(ageText(3 * 60 * MIN)).toBe('3 hours ago');
    expect(ageText(5 * 24 * 60 * MIN)).toBe('5 days ago');
  });
});
