/**
 * U2 oracles — keycode packing + the config string form (spec 48 §1-§2).
 * Ports of hotkeys.cpp ParseCode (:97-113), ParseKeycode (:119-138),
 * KeycodeToString (:163-202), SaveKeycodes (:205-215), against the constants in
 * gfx_type.h:28-106.
 */
import { describe, it, expect } from 'vitest';
import {
  parseCode, parseKeycode, keycodeToString, keycodesToString, parseKeycodes,
  keycodeFromEvent, keycodeLabel,
  WKC_SHIFT, WKC_CTRL, WKC_ALT, WKC_META, WKC_GLOBAL_HOTKEY, WKC_SPECIAL_KEYS,
  WKC_NONE, WKC_ESC, WKC_F1, WKC_F12, WKC_SPACE, WKC_PAUSE, WKC_DELETE,
  WKC_NUM_PLUS, WKC_MINUS, WKC_EQUALS, WKC_SEMICOLON, KEYCODE_NAMES,
} from '../../src/app/keycode';

describe('constants (gfx_type.h:28-106)', () => {
  it('modifier bits and the special mask match upstream', () => {
    expect(WKC_SHIFT).toBe(0x8000);
    expect(WKC_CTRL).toBe(0x4000);
    expect(WKC_ALT).toBe(0x2000);
    expect(WKC_META).toBe(0x1000);
    expect(WKC_GLOBAL_HOTKEY).toBe(0x0800);
    expect(WKC_SPECIAL_KEYS).toBe(0xf800);
  });

  it('base codes match upstream values', () => {
    expect(WKC_ESC).toBe(1);
    expect(WKC_DELETE).toBe(4);
    expect(WKC_SPACE).toBe(32);
    expect(WKC_F1).toBe(33);
    expect(WKC_F12).toBe(44);
    expect(WKC_PAUSE).toBe(46);
    expect(WKC_NUM_PLUS).toBe(141);
    expect(WKC_SEMICOLON).toBe(145);
    expect(WKC_MINUS).toBe(153);
  });

  it('the name table has no duplicate names', () => {
    const names = KEYCODE_NAMES.map(([n]) => n);
    expect(new Set(names).size).toBe(names.length);
  });
});

describe('parseCode (hotkeys.cpp:97-113)', () => {
  it('resolves table names case-insensitively', () => {
    expect(parseCode('F5')).toBe(WKC_F1 + 4);
    expect(parseCode('ctrl')).toBe(WKC_CTRL);
    expect(parseCode('  SPACE ')).toBe(WKC_SPACE);
  });

  it('upper-cases a single letter and passes other ASCII through', () => {
    expect(parseCode('a')).toBe('A'.charCodeAt(0));
    expect(parseCode('Z')).toBe('Z'.charCodeAt(0));
    expect(parseCode('5')).toBe('5'.charCodeAt(0));
  });

  it('rejects unknown multi-character tokens and empties', () => {
    expect(parseCode('NOPE')).toBeNull();
    expect(parseCode('')).toBeNull();
  });
});

describe('parseKeycode (hotkeys.cpp:119-138)', () => {
  it('ORs modifiers onto a base code', () => {
    expect(parseKeycode('CTRL+K')).toBe(WKC_CTRL | 'K'.charCodeAt(0));
    expect(parseKeycode('CTRL+SHIFT+1')).toBe(WKC_CTRL | WKC_SHIFT | '1'.charCodeAt(0));
    expect(parseKeycode('SHIFT+F7')).toBe(WKC_SHIFT | (WKC_F1 + 6));
  });

  it('rejects two base codes (:133-135) and unknown parts', () => {
    expect(parseKeycode('A+B')).toBeNull();
    expect(parseKeycode('CTRL+NOPE')).toBeNull();
    expect(parseKeycode('')).toBeNull();
  });

  it('accepts a modifier-only string (upstream ORs and returns it)', () => {
    expect(parseKeycode('CTRL')).toBe(WKC_CTRL);
  });
});

describe('keycodeToString (hotkeys.cpp:163-202)', () => {
  it('emits modifiers in the fixed GLOBAL, SHIFT, CTRL, ALT, META order', () => {
    const k = WKC_META | WKC_ALT | WKC_CTRL | WKC_SHIFT | WKC_GLOBAL_HOTKEY | 'X'.charCodeAt(0);
    expect(keycodeToString(k)).toBe('GLOBAL+SHIFT+CTRL+ALT+META+X');
  });

  it('names table codes and prints plain characters raw', () => {
    expect(keycodeToString(WKC_F1 + 4)).toBe('F5');
    expect(keycodeToString(WKC_CTRL | 'S'.charCodeAt(0))).toBe('CTRL+S');
    expect(keycodeToString('Q'.charCodeAt(0))).toBe('Q');
  });

  it('round-trips every binding form we ship (in upstream storage order)', () => {
    for (const s of ['CTRL+K', 'SHIFT+F11', 'SHIFT+CTRL+3', 'PAUSE', 'SPACE', 'DEL', 'NUM_PLUS', 'MINUS', 'L']) {
      expect(keycodeToString(parseKeycode(s)!)).toBe(s);
    }
  });

  it('normalises a differently-ordered input to upstream\'s order', () => {
    expect(keycodeToString(parseKeycode('CTRL+SHIFT+3')!)).toBe('SHIFT+CTRL+3');
  });
});

describe('SaveKeycodes / ParseHotkeys (hotkeys.cpp:145-153, :205-215)', () => {
  it('joins with commas and round-trips a multi-binding set', () => {
    const codes = [WKC_F1, WKC_PAUSE, WKC_SPACE];
    // Sorted by keycode for a stable store: SPACE(32) < F1(33) < PAUSE(46).
    const s = keycodesToString(codes);
    expect(s).toBe('SPACE,F1,PAUSE');
    expect(parseKeycodes(s).sort((a, b) => a - b)).toEqual([...codes].sort((a, b) => a - b));
  });

  it('drops invalid and empty parts rather than failing the whole entry', () => {
    expect(parseKeycodes('CTRL+K,NOPE,,F3')).toEqual([
      WKC_CTRL | 'K'.charCodeAt(0), WKC_F1 + 2,
    ]);
    expect(parseKeycodes('')).toEqual([]);
  });

  it('drops a modifier-only entry (no base code can never match)', () => {
    expect(parseKeycodes('CTRL')).toEqual([]);
  });
});

// ---- browser event mapping (spec 48 §1.1) ----

const ev = (code: string, over: Partial<Record<string, boolean | string>> = {}) => ({
  code,
  key: (over['key'] as string) ?? '',
  ctrlKey: over['ctrlKey'] === true,
  shiftKey: over['shiftKey'] === true,
  altKey: over['altKey'] === true,
  metaKey: over['metaKey'] === true,
});

describe('keycodeFromEvent', () => {
  it('maps letters, digits and F-keys from the physical code', () => {
    expect(keycodeFromEvent(ev('KeyK'))).toBe('K'.charCodeAt(0));
    expect(keycodeFromEvent(ev('Digit3'))).toBe('3'.charCodeAt(0));
    expect(keycodeFromEvent(ev('F11'))).toBe(WKC_F1 + 10);
  });

  it('is layout/shift proof: Shift+Digit1 is SHIFT+1, not "!"', () => {
    expect(keycodeFromEvent(ev('Digit1', { shiftKey: true, key: '!' })))
      .toBe(WKC_SHIFT | '1'.charCodeAt(0));
    expect(keycodeFromEvent(ev('Equal', { shiftKey: true, key: '+' })))
      .toBe(WKC_SHIFT | WKC_EQUALS);
  });

  it('ORs every modifier', () => {
    expect(keycodeFromEvent(ev('KeyX', { ctrlKey: true, shiftKey: true, altKey: true, metaKey: true })))
      .toBe(WKC_CTRL | WKC_SHIFT | WKC_ALT | WKC_META | 'X'.charCodeAt(0));
  });

  it('maps the named block and the numpad', () => {
    expect(keycodeFromEvent(ev('Escape'))).toBe(WKC_ESC);
    expect(keycodeFromEvent(ev('Space'))).toBe(WKC_SPACE);
    expect(keycodeFromEvent(ev('Delete'))).toBe(WKC_DELETE);
    expect(keycodeFromEvent(ev('NumpadAdd'))).toBe(WKC_NUM_PLUS);
    expect(keycodeFromEvent(ev('Numpad7'))).toBe('7'.charCodeAt(0));
  });

  it('a bare modifier press yields WKC_NONE (never matches a binding)', () => {
    expect(keycodeFromEvent(ev('ShiftLeft', { shiftKey: true }))).toBe(WKC_NONE);
    expect(keycodeFromEvent(ev('ControlRight', { ctrlKey: true }))).toBe(WKC_NONE);
  });

  it('falls back to event.key for an unknown physical code', () => {
    expect(keycodeFromEvent(ev('IntlRo', { key: 'ろ' }))).toBe(WKC_NONE); // non-ASCII → unbindable
    expect(keycodeFromEvent(ev('Unknown', { key: 'j' }))).toBe('J'.charCodeAt(0));
  });
});

describe('keycodeLabel', () => {
  it('title-cases the storage form for display', () => {
    expect(keycodeLabel(parseKeycode('CTRL+K')!)).toBe('Ctrl+K');
    expect(keycodeLabel(parseKeycode('SHIFT+F7')!)).toBe('Shift+F7');
    expect(keycodeLabel(parseKeycode('NUM_PLUS')!)).toBe('Num Plus');
  });
});
