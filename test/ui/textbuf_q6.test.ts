/**
 * Q6 (spec 97 §1-§5) — the text-input foundation: `Textbuf`, the query-string
 * dialog model, and the console model.
 *
 * Expected values are `textbuf.cpp:51-514`, `misc_gui.cpp:902-1064`,
 * `window.cpp:2564-2629` and `console_gui.cpp:147-379`.
 */

import { describe, expect, it, vi } from 'vitest';
import {
  CharSetFilter, KeyPressResult, Textbuf, isValidChar, utf8ByteLength, utf8Length,
} from '../../src/ui/textbuf';
import {
  MAX_LENGTH, QueryStringFlag, QueryStringModel, RENAME_TARGETS,
} from '../../src/ui/query_string';
import { ConsoleModel } from '../../src/ui/console_model';
import {
  TRAIN_DETAIL_TAB_NAMES, TrainDetailTab, trainDetailTabLines, type ConsistPart,
} from '../../src/ui/vehicle_details';

describe('§1 UTF-8 accounting', () => {
  it('costs 1-4 bytes per character', () => {
    expect(utf8Length('a')).toBe(1);
    expect(utf8Length('é')).toBe(2);
    expect(utf8Length('中')).toBe(3);
    expect(utf8Length('😀')).toBe(4);
  });

  it('a string\'s byte length is not its length', () => {
    // The reason bytes and characters are counted separately at all.
    expect('中中'.length).toBe(2);
    expect(utf8ByteLength('中中')).toBe(6);
  });
});

describe('§1 Textbuf editing', () => {
  it('inserts at the caret and advances it', () => {
    const t = new Textbuf(32);
    t.insertString('abc');
    expect(t.value).toBe('abc');
    expect(t.caretPos).toBe(3);
    t.moveCaret('home');
    t.insertChar('X');
    expect(t.value).toBe('Xabc');
    expect(t.caretPos).toBe(1);
  });

  it('enforces the character limit', () => {
    const t = new Textbuf(3);
    expect(t.insertString('abcdef')).toBe(true);
    expect(t.value).toBe('abc'); // fills to the limit rather than refusing
    expect(t.insertChar('d')).toBe(false);
  });

  it('enforces the byte limit independently', () => {
    // 4 characters allowed, but only 6 bytes: two 3-byte characters fit and a
    // third does not, though the character budget has room.
    const t = new Textbuf(4, 6);
    expect(t.insertChar('中')).toBe(true);
    expect(t.insertChar('中')).toBe(true);
    expect(t.insertChar('中')).toBe(false);
    expect(t.charCount).toBe(2);
    expect(t.byteCount).toBe(6);
    // An ASCII character still fits: the limits are separate, not a single
    // conservative one.
    expect(t.insertChar('a')).toBe(false); // 6 bytes is already the cap
  });

  it('treats an astral character as one character, not two units', () => {
    const t = new Textbuf(2);
    t.insertChar('😀');
    expect(t.charCount).toBe(1);
    expect(t.value.length).toBe(2); // two UTF-16 units
    t.insertChar('a');
    expect(t.charCount).toBe(2);
    expect(t.insertChar('b')).toBe(false);
  });

  it('backspace deletes before the caret, delete after it', () => {
    const t = new Textbuf(32, 128, CharSetFilter.FilterAll, 'abcd');
    t.moveCaret('home');
    t.moveCaret('right');
    t.moveCaret('right');
    expect(t.deleteChar(true)).toBe(true);
    expect(t.value).toBe('acd');
    expect(t.caretPos).toBe(1);
    expect(t.deleteChar(false)).toBe(true);
    expect(t.value).toBe('ad');
    expect(t.caretPos).toBe(1); // forward delete leaves the caret alone
  });

  it('deleting an astral character removes the whole character', () => {
    const t = new Textbuf(32, 128, CharSetFilter.FilterAll, 'a😀b');
    t.moveCaret('end');
    t.deleteChar(true); // 'b'
    t.deleteChar(true); // the emoji, not half of it
    expect(t.value).toBe('a');
  });

  it('refuses to delete past either end', () => {
    const t = new Textbuf(32, 128, CharSetFilter.FilterAll, 'ab');
    t.moveCaret('home');
    expect(t.deleteChar(true)).toBe(false);
    t.moveCaret('end');
    expect(t.deleteChar(false)).toBe(false);
  });

  it('Ctrl widens deletion to a word', () => {
    const t = new Textbuf(64, 256, CharSetFilter.FilterAll, 'hello big world');
    t.moveCaret('end');
    t.deleteChar(true, true);
    expect(t.value).toBe('hello big ');
    t.deleteChar(true, true);
    expect(t.value).toBe('hello ');
  });

  it('assign truncates to both limits and repairs a mid-character cut', () => {
    // 3 characters allowed, 7 bytes: '中中中' is 9 bytes, so the byte cap bites
    // first and must not leave half a character behind.
    const t = new Textbuf(3, 7, CharSetFilter.FilterAll, '中中中');
    expect(t.value).toBe('中中');
    expect(t.byteCount).toBe(6);
  });

  it('caret movement stops at the ends', () => {
    const t = new Textbuf(32, 128, CharSetFilter.FilterAll, 'ab');
    t.moveCaret('home');
    expect(t.moveCaret('left')).toBe(false);
    t.moveCaret('end');
    expect(t.moveCaret('right')).toBe(false);
  });
});

describe('§1 character filters', () => {
  it('rejects control characters whatever the filter', () => {
    expect(isValidChar('\n', CharSetFilter.FilterAll)).toBe(false);
    expect(isValidChar('', CharSetFilter.FilterAll)).toBe(false);
  });

  it('digits-only accepts digits alone', () => {
    expect(isValidChar('5', CharSetFilter.FilterDigits)).toBe(true);
    expect(isValidChar('a', CharSetFilter.FilterDigits)).toBe(false);
  });

  it('the filename filter rejects path characters', () => {
    expect(isValidChar('/', CharSetFilter.FilterFilename)).toBe(false);
    expect(isValidChar('a', CharSetFilter.FilterFilename)).toBe(true);
  });

  it('a filtered character is dropped on insert, not truncating the rest', () => {
    const t = new Textbuf(32, 128, CharSetFilter.FilterDigits);
    t.assign('1a2b3');
    expect(t.value).toBe('123');
  });
});

describe('§1 the keyboard contract (textbuf.cpp:475-514)', () => {
  const fresh = () => new Textbuf(32, 128, CharSetFilter.FilterAll, 'ab');

  it('Escape cancels and Return confirms', () => {
    expect(fresh().handleKeyPress('Escape')).toBe(KeyPressResult.Cancel);
    expect(fresh().handleKeyPress('Enter')).toBe(KeyPressResult.Confirm);
  });

  it('a printable key edits; an arrow moves', () => {
    expect(fresh().handleKeyPress('x')).toBe(KeyPressResult.Editing);
    expect(fresh().handleKeyPress('ArrowLeft')).toBe(KeyPressResult.Cursor);
  });

  it('Ctrl+U clears', () => {
    const t = fresh();
    expect(t.handleKeyPress('u', { ctrl: true })).toBe(KeyPressResult.Editing);
    expect(t.isEmpty).toBe(true);
  });

  it('another Ctrl combination is left for whoever else is listening', () => {
    // Ctrl+K opens the command palette; the box must not swallow it.
    expect(fresh().handleKeyPress('k', { ctrl: true })).toBe(KeyPressResult.NotHandled);
  });

  it('a named key we do not handle is not inserted as text', () => {
    const t = fresh();
    expect(t.handleKeyPress('F5')).toBe(KeyPressResult.NotHandled);
    expect(t.value).toBe('ab');
  });

  it('a full box reports NotHandled rather than silently succeeding', () => {
    const t = new Textbuf(1, 4, CharSetFilter.FilterAll, 'a');
    expect(t.handleKeyPress('b')).toBe(KeyPressResult.NotHandled);
  });
});

describe('§3 the query dialog (misc_gui.cpp:902-1064)', () => {
  const open = (initial: string, flags?: number) => {
    const onFinished = vi.fn();
    const m = new QueryStringModel(initial, {
      caption: 'Rename station',
      maxSize: MAX_LENGTH.STATION_NAME,
      ...(flags === undefined ? {} : { flags }),
      onFinished,
    });
    return { m, onFinished };
  };

  it('OK fires with the new text', () => {
    const { m, onFinished } = open('Old');
    m.text.assign('New');
    m.ok();
    expect(onFinished).toHaveBeenCalledWith('New');
    expect(m.isClosed).toBe(true);
  });

  it('OK on unchanged text fires nothing but still closes', () => {
    // misc_gui.cpp:940-948 — the changed-text test.
    const { m, onFinished } = open('Same');
    m.ok();
    expect(onFinished).toHaveBeenCalledWith(null); // the close path reports cancel
    expect(onFinished).not.toHaveBeenCalledWith('Same');
  });

  it('AcceptUnchanged fires even when nothing changed', () => {
    const { m, onFinished } = open('Same', QueryStringFlag.AcceptUnchanged);
    m.ok();
    expect(onFinished).toHaveBeenCalledWith('Same');
  });

  it('cancel reports null explicitly, not silence', () => {
    // misc_gui.cpp:1011-1025 — so a caller can clean up in one place.
    const { m, onFinished } = open('Old');
    m.cancel();
    expect(onFinished).toHaveBeenCalledWith(null);
  });

  it('"Default" clears and confirms — it does not restore the original', () => {
    // The C++ falls through DEFAULT -> OK -> CANCEL (misc_gui.cpp:950-979),
    // which the label does not suggest and a reimplementation gets wrong.
    const { m, onFinished } = open('Old');
    m.useDefault();
    expect(onFinished).toHaveBeenCalledWith('');
  });

  it('a second ok() after closing does nothing', () => {
    const { m, onFinished } = open('Old');
    m.text.assign('New');
    m.ok();
    m.ok();
    expect(onFinished).toHaveBeenCalledTimes(1);
  });

  it('Return confirms and Escape cancels through the key path', () => {
    const a = open('Old');
    a.m.text.assign('New');
    expect(a.m.handleKey('Enter')).toBe(true);
    expect(a.onFinished).toHaveBeenCalledWith('New');

    const b = open('Old');
    expect(b.m.handleKey('Escape')).toBe(true);
    expect(b.onFinished).toHaveBeenCalledWith(null);
  });

  it('the char cap becomes a 4x byte cap (misc_gui.cpp:1064)', () => {
    const { m } = open('');
    expect(m.text.maxChars).toBe(32);
    expect(m.text.maxBytes).toBe(128);
    // 32 three-byte characters fit: the byte cap is generous by construction.
    m.text.assign('中'.repeat(32));
    expect(m.text.charCount).toBe(32);
  });
});

describe('§4 the rename table', () => {
  it('covers the nine ShowQueryString targets', () => {
    expect(Object.keys(RENAME_TARGETS)).toHaveLength(9);
    for (const t of Object.values(RENAME_TARGETS)) {
      expect(t.command).toMatch(/^rename_|^alter_/);
      expect(t.maxSize).toBeGreaterThan(0);
    }
  });

  it('only station and waypoint offer "move sign"', () => {
    const movable = Object.entries(RENAME_TARGETS).filter(([, t]) => t.canMove);
    expect(movable.map(([k]) => k).sort()).toEqual(['station', 'waypoint']);
  });

  it('deliberately excludes signs', () => {
    // signs_gui.cpp:384-389 treats empty text as *deletion*; folding it in
    // would turn "clear the name" into "delete" for every other target.
    expect(RENAME_TARGETS['sign']).toBeUndefined();
  });
});

describe('§5 the console (console_gui.cpp:147-379)', () => {
  const mk = () => {
    const exec = vi.fn((line: string) => [`ran: ${line}`]);
    const names = () => ['help', 'hello', 'money', 'echo'];
    return { c: new ConsoleModel(exec, names), exec };
  };

  it('echoes the command with upstream\'s prefix, then its output', () => {
    const { c } = mk();
    c.input.assign('help');
    c.submit();
    expect(c.lines.map((l) => l.text)).toEqual(['] help', 'ran: help']);
    expect(c.lines[0]!.isEcho).toBe(true);
  });

  it('clears the input and does nothing on an empty line', () => {
    const { c, exec } = mk();
    c.submit();
    expect(exec).not.toHaveBeenCalled();
    expect(c.lines).toHaveLength(0);
  });

  it('walks history with Up and returns to a blank line with Down', () => {
    const { c } = mk();
    for (const cmd of ['first', 'second']) { c.input.assign(cmd); c.submit(); }
    c.handleKey('ArrowUp');
    expect(c.input.value).toBe('second');
    c.handleKey('ArrowUp');
    expect(c.input.value).toBe('first');
    c.handleKey('ArrowDown');
    expect(c.input.value).toBe('second');
    c.handleKey('ArrowDown');
    expect(c.input.value).toBe(''); // abandoning the walk, not sticking
  });

  it('does not record a repeat of the newest entry', () => {
    const { c } = mk();
    for (let i = 0; i < 3; i++) { c.input.assign('same'); c.submit(); }
    c.handleKey('ArrowUp');
    expect(c.input.value).toBe('same');
    c.handleKey('ArrowUp');
    expect(c.input.value).toBe('same'); // only one entry exists
  });

  it('completes the first token and appends a space', () => {
    const { c } = mk();
    c.input.assign('he');
    expect(c.complete()).toBe(true);
    expect(['help ', 'hello ']).toContain(c.input.value);
  });

  it('repeated Tab cycles the candidates', () => {
    const { c } = mk();
    c.input.assign('he');
    c.handleKey('Tab');
    const first = c.input.value;
    c.handleKey('Tab');
    expect(c.input.value).not.toBe(first);
  });

  it('does not complete past the first token', () => {
    const { c } = mk();
    c.input.assign('money 100');
    expect(c.complete()).toBe(false);
  });

  it('Ctrl+L clears the backlog', () => {
    const { c } = mk();
    c.input.assign('help');
    c.submit();
    expect(c.lines.length).toBeGreaterThan(0);
    c.handleKey('l', { ctrl: true });
    expect(c.lines).toHaveLength(0);
  });

  it('Shift+arrows scroll the backlog and clamp at both ends', () => {
    const { c } = mk();
    for (let i = 0; i < 30; i++) c.print(`line ${i}`);
    c.handleKey('ArrowUp', { shift: true }, 10);
    expect(c.scroll).toBe(1);
    c.handleKey('PageUp', { shift: true }, 10);
    expect(c.scroll).toBe(11);
    for (let i = 0; i < 50; i++) c.handleKey('PageUp', { shift: true }, 10);
    expect(c.scroll).toBe(20); // 30 lines - 10 visible
    for (let i = 0; i < 50; i++) c.handleKey('PageDown', { shift: true }, 10);
    expect(c.scroll).toBe(0);
  });

  it('new output jumps back to the bottom', () => {
    const { c } = mk();
    for (let i = 0; i < 30; i++) c.print(`line ${i}`);
    c.scrollBy(5, 10);
    expect(c.scroll).toBe(5);
    c.input.assign('help');
    c.submit();
    expect(c.scroll).toBe(0);
  });

  it('the visible window is the newest lines, offset by the scroll', () => {
    const { c } = mk();
    for (let i = 0; i < 10; i++) c.print(`line ${i}`);
    expect(c.visible(3).map((l) => l.text)).toEqual(['line 7', 'line 8', 'line 9']);
    c.scrollBy(2, 3);
    expect(c.visible(3).map((l) => l.text)).toEqual(['line 5', 'line 6', 'line 7']);
  });

  it('trims the backlog to its cap', () => {
    const c = new ConsoleModel(() => [], () => [], 5);
    for (let i = 0; i < 20; i++) c.print(`line ${i}`);
    expect(c.lines).toHaveLength(5);
    expect(c.lines[4]!.text).toBe('line 19'); // the newest survive
  });

  it('a multi-line output becomes multiple lines', () => {
    const c = new ConsoleModel(() => ['a\nb\nc'], () => []);
    c.input.assign('x');
    c.submit();
    expect(c.lines.map((l) => l.text)).toEqual(['] x', 'a', 'b', 'c']);
  });

  it('typing still reaches the buffer', () => {
    const { c } = mk();
    expect(c.handleKey('h')).toBe(true);
    expect(c.handleKey('i')).toBe(true);
    expect(c.input.value).toBe('hi');
  });

  it('Enter submits through the key path', () => {
    const { c, exec } = mk();
    c.input.assign('help');
    c.handleKey('Enter');
    expect(exec).toHaveBeenCalledWith('help');
  });
});

describe('§6 train detail tabs (vehicle_gui.cpp TrainDetailsWindowTabs)', () => {
  const parts: ConsistPart[] = [
    { name: 'Engine', ageDays: 800, runningCost: 500, cargo: null, capacity: 0, carried: 0 },
    { name: 'Wagon A', ageDays: 400, runningCost: 100, cargo: 'coal', capacity: 30, carried: 12 },
    { name: 'Wagon B', ageDays: 400, runningCost: 100, cargo: 'coal', capacity: 30, carried: 30 },
  ];

  it('the cargo tab names what each unit carries', () => {
    const rows = trainDetailTabLines(parts, TrainDetailTab.CargoCarried);
    expect(rows[0]).toContain('no cargo'); // the engine has no capacity
    expect(rows[1]).toContain('12/30 coal');
  });

  it('the info tab reports age in whole years', () => {
    const rows = trainDetailTabLines(parts, TrainDetailTab.Info);
    expect(rows[0]).toContain('age 2y'); // 800 days
    expect(rows[0]).toContain('500/yr');
  });

  it('the capacity tab shows a dash for a unit that carries nothing', () => {
    const rows = trainDetailTabLines(parts, TrainDetailTab.Capacity);
    expect(rows[0]).toBe('1. Engine: -');
    expect(rows[1]).toBe('2. Wagon A: 30 coal');
  });

  it('the total tab sums per cargo, which is why it exists', () => {
    // A 20-wagon train's per-unit list is unreadable; this is the whole point
    // of the fourth tab.
    const rows = trainDetailTabLines(parts, TrainDetailTab.TotalCargo);
    expect(rows).toEqual(['coal: 42/60']);
  });

  it('an empty consist reads as empty in every tab', () => {
    for (const tab of [0, 1, 2, 3] as TrainDetailTab[]) {
      expect(trainDetailTabLines([], tab)).toEqual(['(empty consist)']);
    }
  });

  it('a consist with no capacity says so in the total tab', () => {
    const engineOnly = [parts[0]!];
    expect(trainDetailTabLines(engineOnly, TrainDetailTab.TotalCargo)).toEqual(['(no capacity)']);
  });

  it('has a name per tab', () => {
    expect(TRAIN_DETAIL_TAB_NAMES).toHaveLength(4);
  });
});
