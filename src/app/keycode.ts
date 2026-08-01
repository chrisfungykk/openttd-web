/**
 * Keycodes (U2) — a port of upstream's `WindowKeyCodes` packing plus the
 * string form its config files use.
 *
 * Upstream: `src/gfx_type.h:28-106` (the enum), `src/hotkeys.cpp:35-91`
 * (`_keycode_to_name`), `:97-138` (`ParseCode` / `ParseKeycode`), `:163-215`
 * (`KeycodeToString` / `SaveKeycodes`). Spec docs/spec/48 §1-§2.
 *
 * Pure — no DOM types beyond the structural `KeyEventLike` shape, so the whole
 * module is unit-testable without a browser.
 */

/** Modifier bits (gfx_type.h:30-37). */
export const WKC_SHIFT = 0x8000;
export const WKC_CTRL = 0x4000;
export const WKC_ALT = 0x2000;
export const WKC_META = 0x1000;
/** Fake bit marking a binding as global (gfx_type.h:35). */
export const WKC_GLOBAL_HOTKEY = 0x0800;
export const WKC_SPECIAL_KEYS =
  WKC_SHIFT | WKC_CTRL | WKC_ALT | WKC_META | WKC_GLOBAL_HOTKEY;

/** Base codes (gfx_type.h:40-106). */
export const WKC_NONE = 0;
export const WKC_ESC = 1;
export const WKC_BACKSPACE = 2;
export const WKC_INSERT = 3;
export const WKC_DELETE = 4;
export const WKC_PAGEUP = 5;
export const WKC_PAGEDOWN = 6;
export const WKC_END = 7;
export const WKC_HOME = 8;
export const WKC_LEFT = 9;
export const WKC_UP = 10;
export const WKC_RIGHT = 11;
export const WKC_DOWN = 12;
export const WKC_RETURN = 13;
export const WKC_TAB = 14;
export const WKC_SPACE = 32;
export const WKC_F1 = 33;
export const WKC_F12 = 44;
export const WKC_BACKQUOTE = 45;
export const WKC_PAUSE = 46;
export const WKC_NUM_DIV = 138;
export const WKC_NUM_MUL = 139;
export const WKC_NUM_MINUS = 140;
export const WKC_NUM_PLUS = 141;
export const WKC_NUM_ENTER = 142;
export const WKC_NUM_DECIMAL = 143;
export const WKC_SLASH = 144;
export const WKC_SEMICOLON = 145;
export const WKC_EQUALS = 146;
export const WKC_L_BRACKET = 147;
export const WKC_BACKSLASH = 148;
export const WKC_R_BRACKET = 149;
export const WKC_SINGLEQUOTE = 150;
export const WKC_COMMA = 151;
export const WKC_PERIOD = 152;
export const WKC_MINUS = 153;

/**
 * `_keycode_to_name` (hotkeys.cpp:35-91), minus the deprecated punctuation
 * aliases — order matters: `keycodeToString` returns the *first* name matching
 * a code, exactly as upstream's linear scan does (:190-197).
 */
export const KEYCODE_NAMES: ReadonlyArray<readonly [string, number]> = [
  ['SHIFT', WKC_SHIFT],
  ['CTRL', WKC_CTRL],
  ['ALT', WKC_ALT],
  ['META', WKC_META],
  ['GLOBAL', WKC_GLOBAL_HOTKEY],
  ['ESC', WKC_ESC],
  ['BACKSPACE', WKC_BACKSPACE],
  ['INS', WKC_INSERT],
  ['DEL', WKC_DELETE],
  ['PAGEUP', WKC_PAGEUP],
  ['PAGEDOWN', WKC_PAGEDOWN],
  ['END', WKC_END],
  ['HOME', WKC_HOME],
  ['RETURN', WKC_RETURN],
  ['SPACE', WKC_SPACE],
  ['F1', WKC_F1],
  ['F2', WKC_F1 + 1],
  ['F3', WKC_F1 + 2],
  ['F4', WKC_F1 + 3],
  ['F5', WKC_F1 + 4],
  ['F6', WKC_F1 + 5],
  ['F7', WKC_F1 + 6],
  ['F8', WKC_F1 + 7],
  ['F9', WKC_F1 + 8],
  ['F10', WKC_F1 + 9],
  ['F11', WKC_F1 + 10],
  ['F12', WKC_F12],
  ['BACKQUOTE', WKC_BACKQUOTE],
  ['PAUSE', WKC_PAUSE],
  ['NUM_DIV', WKC_NUM_DIV],
  ['NUM_MUL', WKC_NUM_MUL],
  ['NUM_MINUS', WKC_NUM_MINUS],
  ['NUM_PLUS', WKC_NUM_PLUS],
  ['NUM_ENTER', WKC_NUM_ENTER],
  ['NUM_DOT', WKC_NUM_DECIMAL],
  ['SLASH', WKC_SLASH],
  ['SEMICOLON', WKC_SEMICOLON],
  ['EQUALS', WKC_EQUALS],
  ['L_BRACKET', WKC_L_BRACKET],
  ['BACKSLASH', WKC_BACKSLASH],
  ['R_BRACKET', WKC_R_BRACKET],
  ['SINGLEQUOTE', WKC_SINGLEQUOTE],
  ['COMMA', WKC_COMMA],
  ['PERIOD', WKC_PERIOD],
  ['MINUS', WKC_MINUS],
  // Arrow keys are not in upstream's table (they never appear in a config), but
  // ours must round-trip them: the palette and rebinding window use them.
  ['LEFT', WKC_LEFT],
  ['UP', WKC_UP],
  ['RIGHT', WKC_RIGHT],
  ['DOWN', WKC_DOWN],
  ['TAB', WKC_TAB],
];

/**
 * `ParseCode` (hotkeys.cpp:97-113): a name from the table, else a single
 * character (letters upper-cased, other ASCII verbatim).
 */
export function parseCode(part: string): number | null {
  const s = part.trim();
  if (s === '') return null;
  for (const [name, code] of KEYCODE_NAMES) {
    if (name.toLowerCase() === s.toLowerCase()) return code;
  }
  if (s.length === 1) {
    const c = s.charCodeAt(0);
    if (c >= 0x61 && c <= 0x7a) return c - 0x20; // 'a'..'z' → 'A'..'Z'
    if (c < 128) return c;
  }
  return null;
}

/**
 * `ParseKeycode` (hotkeys.cpp:119-138): split on '+', OR the parts. A part with
 * a special-keys bit contributes a modifier; anything else sets the base code,
 * and a second base code is an error.
 */
export function parseKeycode(str: string): number | null {
  if (str === '') return null;
  let keycode = 0;
  for (const part of str.split('+')) {
    const code = parseCode(part);
    if (code === null) return null;
    if (code & WKC_SPECIAL_KEYS) {
      if (code & ~WKC_SPECIAL_KEYS) return null;
      keycode |= code;
    } else {
      if (keycode & ~WKC_SPECIAL_KEYS) return null; // two base codes
      keycode |= code;
    }
  }
  return keycode;
}

/**
 * `KeycodeToString` (hotkeys.cpp:163-202): modifiers in the fixed order
 * GLOBAL, SHIFT, CTRL, ALT, META, then the base name.
 */
export function keycodeToString(keycode: number): string {
  const parts: string[] = [];
  if (keycode & WKC_GLOBAL_HOTKEY) parts.push('GLOBAL');
  if (keycode & WKC_SHIFT) parts.push('SHIFT');
  if (keycode & WKC_CTRL) parts.push('CTRL');
  if (keycode & WKC_ALT) parts.push('ALT');
  if (keycode & WKC_META) parts.push('META');
  const base = keycode & ~WKC_SPECIAL_KEYS;
  for (const [name, code] of KEYCODE_NAMES) {
    if (code === base && !(code & WKC_SPECIAL_KEYS)) {
      parts.push(name);
      return parts.join('+');
    }
  }
  parts.push(String.fromCharCode(base));
  return parts.join('+');
}

/** `SaveKeycodes` (hotkeys.cpp:205-215): comma-joined, ascending for stability. */
export function keycodesToString(keycodes: readonly number[]): string {
  return [...keycodes].sort((a, b) => a - b).map(keycodeToString).join(',');
}

/** `ParseHotkeys` (hotkeys.cpp:145-153): comma-split, invalid parts skipped. */
export function parseKeycodes(value: string): number[] {
  const out: number[] = [];
  for (const part of value.split(',')) {
    const k = parseKeycode(part.trim());
    if (k !== null && (k & ~WKC_SPECIAL_KEYS) !== WKC_NONE) out.push(k);
  }
  return out;
}

/** The structural slice of `KeyboardEvent` we read (spec 48 §1.1). */
export interface KeyEventLike {
  /** Physical key — `KeyboardEvent.code`. */
  code: string;
  /** Layout-resolved key — only a fallback here. */
  key: string;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  metaKey: boolean;
}

/** `event.code` → base keycode, for the codes that are not letters/digits/F-keys. */
const CODE_TO_BASE: Readonly<Record<string, number>> = {
  Escape: WKC_ESC,
  Backspace: WKC_BACKSPACE,
  Insert: WKC_INSERT,
  Delete: WKC_DELETE,
  PageUp: WKC_PAGEUP,
  PageDown: WKC_PAGEDOWN,
  End: WKC_END,
  Home: WKC_HOME,
  ArrowLeft: WKC_LEFT,
  ArrowUp: WKC_UP,
  ArrowRight: WKC_RIGHT,
  ArrowDown: WKC_DOWN,
  Enter: WKC_RETURN,
  Tab: WKC_TAB,
  Space: WKC_SPACE,
  Backquote: WKC_BACKQUOTE,
  Pause: WKC_PAUSE,
  NumpadDivide: WKC_NUM_DIV,
  NumpadMultiply: WKC_NUM_MUL,
  NumpadSubtract: WKC_NUM_MINUS,
  NumpadAdd: WKC_NUM_PLUS,
  NumpadEnter: WKC_NUM_ENTER,
  NumpadDecimal: WKC_NUM_DECIMAL,
  Slash: WKC_SLASH,
  Semicolon: WKC_SEMICOLON,
  Equal: WKC_EQUALS,
  BracketLeft: WKC_L_BRACKET,
  Backslash: WKC_BACKSLASH,
  BracketRight: WKC_R_BRACKET,
  Quote: WKC_SINGLEQUOTE,
  Comma: WKC_COMMA,
  Period: WKC_PERIOD,
  Minus: WKC_MINUS,
};

/** Bare modifier presses carry no base code and can never match a binding. */
const MODIFIER_CODES = new Set([
  'ShiftLeft', 'ShiftRight', 'ControlLeft', 'ControlRight',
  'AltLeft', 'AltRight', 'MetaLeft', 'MetaRight',
]);

/**
 * Browser keydown → keycode (spec 48 §1.1). The physical `code` wins because
 * every upstream binding is physical and `key` shifts under modifiers/layouts.
 */
export function keycodeFromEvent(e: KeyEventLike): number {
  let base = WKC_NONE;
  if (MODIFIER_CODES.has(e.code)) {
    base = WKC_NONE;
  } else if (/^Key[A-Z]$/.test(e.code)) {
    base = e.code.charCodeAt(3);
  } else if (/^(Digit|Numpad)[0-9]$/.test(e.code)) {
    // Numpad digits share the digit codes — upstream has no separate numbers.
    base = e.code.charCodeAt(e.code.length - 1);
  } else if (/^F([1-9]|1[0-2])$/.test(e.code)) {
    base = WKC_F1 + Number(e.code.slice(1)) - 1;
  } else if (e.code in CODE_TO_BASE) {
    base = CODE_TO_BASE[e.code]!;
  } else if (e.key.length === 1) {
    // Unknown physical code (exotic layout): fall back to the produced char.
    const c = e.key.charCodeAt(0);
    base = c >= 0x61 && c <= 0x7a ? c - 0x20 : c < 128 ? c : WKC_NONE;
  }
  if (base === WKC_NONE) return WKC_NONE;
  let mods = 0;
  if (e.shiftKey) mods |= WKC_SHIFT;
  if (e.ctrlKey) mods |= WKC_CTRL;
  if (e.altKey) mods |= WKC_ALT;
  if (e.metaKey) mods |= WKC_META;
  return base | mods;
}

/** Title-case one storage token: `NUM_PLUS` → `Num Plus`, `F1` → `F1`. */
const prettyToken = (t: string): string =>
  t.length > 1
    ? t.split('_').map((w) => w.charAt(0) + w.slice(1).toLowerCase()).join(' ')
    : t;

/** Human-readable label for a binding, e.g. `Ctrl+K` (UI only, never stored). */
export function keycodeLabel(keycode: number): string {
  return keycodeToString(keycode).split('+').map(prettyToken).join('+');
}
