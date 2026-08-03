/**
 * `Textbuf` — Q6, spec 97 §1. Pure, no DOM.
 *
 * The thing the UI has never had. K2 shipped eight `rename_*` commands with no
 * way to reach them, `src/sim/console.ts` has no window, and the settings-tree
 * search box says in its own comment that it is "driven by the *keyboard*
 * rather than a text widget the pix engine has". All three were waiting on
 * this.
 *
 * Upstream: ref/openttd @ 15.3
 *   src/textbuf_type.h:30-83     (the field set)
 *   src/textbuf.cpp:51-107       (DeleteChar)
 *   src/textbuf.cpp:128-144      (InsertChar)
 *   src/textbuf.cpp:363-395      (MovePos)
 *   src/textbuf.cpp:420-457      (Assign, UpdateSize)
 *   src/textbuf.cpp:475-514      (HandleKeyPress)
 */

/** `HandleKeyPressResult` (textbuf_type.h) — what a keystroke did. */
export enum KeyPressResult {
  /** The buffer changed. */
  Editing = 0,
  /** Only the caret moved. */
  Cursor = 1,
  /** Return: the caller should accept. */
  Confirm = 2,
  /** Escape: the caller should cancel. */
  Cancel = 3,
  /** Not ours — the caller should keep looking. */
  NotHandled = 4,
}

/**
 * `CharSetFilter` (string_type.h) — which characters a box accepts.
 *
 * We port the three that rename dialogs and the console actually use; the
 * numeric/hex filters exist upstream for settings boxes we drive differently.
 */
export enum CharSetFilter {
  /** Anything printable. */
  FilterAll = 0,
  /** Digits only. */
  FilterDigits = 1,
  /** Anything but the characters a filename cannot hold. */
  FilterFilename = 2,
}

const FILENAME_FORBIDDEN = new Set(['/', '\\', ':', '*', '?', '"', '<', '>', '|']);

/** `IsValidChar` (string_func.h) for the filters above. */
export function isValidChar(ch: string, filter: CharSetFilter): boolean {
  // Control characters are never insertable, whatever the filter.
  const code = ch.codePointAt(0) ?? 0;
  if (code < 0x20 || code === 0x7f) return false;
  switch (filter) {
    case CharSetFilter.FilterDigits: return ch >= '0' && ch <= '9';
    case CharSetFilter.FilterFilename: return !FILENAME_FORBIDDEN.has(ch);
    default: return true;
  }
}

/** UTF-8 byte length of one character — the cost `InsertChar` checks. */
export function utf8Length(ch: string): number {
  const code = ch.codePointAt(0) ?? 0;
  if (code < 0x80) return 1;
  if (code < 0x800) return 2;
  if (code < 0x10000) return 3;
  return 4;
}

/** UTF-8 byte length of a whole string. */
export function utf8ByteLength(s: string): number {
  let n = 0;
  for (const ch of s) n += utf8Length(ch);
  return n;
}

/** The characters of a string, as code points rather than UTF-16 units. */
function chars(s: string): string[] {
  return [...s];
}

/**
 * A text buffer with a caret and two independent limits.
 *
 * **Bytes and characters are counted separately and compared differently**
 * (spec 97 §1): upstream's `max_bytes` includes the terminating NUL so the
 * byte test is `<`, while `max_chars` counts the NUL too so the char test is
 * `<=`. We have no NUL, so both limits here are plain maxima and the
 * comparisons are the same — but the *two-limit* structure is upstream's and
 * matters, because a UTF-8 character costs one char and up to four bytes.
 *
 * The caret is a **character** index here, not a byte offset. Upstream tracks
 * bytes because it indexes a `std::string`; JavaScript strings are UTF-16 and
 * iterating by code point is the natural operation, so tracking characters
 * removes a whole class of mid-character bugs at the cost of computing byte
 * length on demand — which only the insert bound needs.
 */
export class Textbuf {
  private text: string;
  /** Caret position, in characters. */
  private caret: number;

  constructor(
    readonly maxChars: number,
    readonly maxBytes: number = maxChars * 4,
    readonly filter: CharSetFilter = CharSetFilter.FilterAll,
    initial = '',
  ) {
    this.text = '';
    this.caret = 0;
    this.assign(initial);
  }

  get value(): string {
    return this.text;
  }

  get caretPos(): number {
    return this.caret;
  }

  get charCount(): number {
    return chars(this.text).length;
  }

  get byteCount(): number {
    return utf8ByteLength(this.text);
  }

  get isEmpty(): boolean {
    return this.text === '';
  }

  /**
   * `Assign` (textbuf.cpp:420-437) — truncates twice, and in this order:
   * first to the byte cap, then to the character cap. Byte-truncating alone
   * can land mid-character, which is exactly what the second pass repairs.
   * The caret goes to the end, as upstream's `UpdateSize` puts it.
   */
  assign(next: string): void {
    let out = '';
    let bytes = 0;
    let n = 0;
    for (const ch of next) {
      const len = utf8Length(ch);
      if (bytes + len > this.maxBytes) break;
      if (n + 1 > this.maxChars) break;
      // A character the filter rejects is dropped rather than truncating the
      // rest — an assign is not a keystroke, and silently losing the tail
      // would be worse than losing one bad character.
      if (!isValidChar(ch, this.filter)) continue;
      out += ch;
      bytes += len;
      n++;
    }
    this.text = out;
    this.caret = chars(out).length;
  }

  /**
   * `InsertChar` (textbuf.cpp:128-144) — both limits, then insert at the
   * caret. Returns false when either ceiling is hit, which is how upstream
   * makes a full box silently ignore typing rather than beep.
   */
  insertChar(ch: string): boolean {
    if (!isValidChar(ch, this.filter)) return false;
    const len = utf8Length(ch);
    if (this.byteCount + len > this.maxBytes) return false;
    if (this.charCount + 1 > this.maxChars) return false;
    const cs = chars(this.text);
    cs.splice(this.caret, 0, ch);
    this.text = cs.join('');
    this.caret++;
    return true;
  }

  /** Insert a whole string, one character at a time — stops at the first
   *  rejection, so a paste that overflows fills to the limit. */
  insertString(s: string): boolean {
    let any = false;
    for (const ch of s) {
      if (!this.insertChar(ch)) break;
      any = true;
    }
    return any;
  }

  /**
   * `DeleteChar` (textbuf.cpp:51-107). `backspace` deletes before the caret,
   * otherwise after it; `word` widens to a whole word (upstream's Ctrl
   * modifier, `ITER_WORD`).
   */
  deleteChar(backspace: boolean, word = false): boolean {
    const cs = chars(this.text);
    if (backspace ? this.caret === 0 : this.caret >= cs.length) return false;

    if (word) {
      const start = backspace ? this.prevWord() : this.caret;
      const end = backspace ? this.caret : this.nextWord();
      if (start === end) return false;
      cs.splice(start, end - start);
      this.text = cs.join('');
      this.caret = start;
      return true;
    }

    const at = backspace ? this.caret - 1 : this.caret;
    cs.splice(at, 1);
    this.text = cs.join('');
    if (backspace) this.caret--;
    return true;
  }

  /** `DeleteAll` — Ctrl+U, and the Default button's first action. */
  deleteAll(): void {
    this.text = '';
    this.caret = 0;
  }

  /**
   * `MovePos` (textbuf.cpp:363-395). Home/End are absolute; arrows step one
   * character, or one word with `word`.
   */
  moveCaret(to: 'left' | 'right' | 'home' | 'end', word = false): boolean {
    const before = this.caret;
    const n = this.charCount;
    switch (to) {
      case 'home': this.caret = 0; break;
      case 'end': this.caret = n; break;
      case 'left': this.caret = word ? this.prevWord() : Math.max(0, this.caret - 1); break;
      case 'right': this.caret = word ? this.nextWord() : Math.min(n, this.caret + 1); break;
    }
    return this.caret !== before;
  }

  /** The start of the word at or before the caret. */
  private prevWord(): number {
    const cs = chars(this.text);
    let i = this.caret;
    while (i > 0 && cs[i - 1] === ' ') i--;
    while (i > 0 && cs[i - 1] !== ' ') i--;
    return i;
  }

  /** The start of the word after the caret. */
  private nextWord(): number {
    const cs = chars(this.text);
    let i = this.caret;
    while (i < cs.length && cs[i] !== ' ') i++;
    while (i < cs.length && cs[i] === ' ') i++;
    return i;
  }

  /**
   * `HandleKeyPress` (textbuf.cpp:475-514) — the whole keyboard contract in
   * one place, so the query dialog and the console share it (spec 97 §5).
   *
   * `key` is the character to insert (a `KeyboardEvent.key` of length 1, or a
   * code point); anything longer is a named key and is matched below.
   */
  handleKeyPress(key: string, mods: { ctrl?: boolean; shift?: boolean } = {}): KeyPressResult {
    const ctrl = mods.ctrl ?? false;

    switch (key) {
      case 'Escape': return KeyPressResult.Cancel;
      case 'Enter': return KeyPressResult.Confirm;
      case 'Backspace':
        return this.deleteChar(true, ctrl) ? KeyPressResult.Editing : KeyPressResult.NotHandled;
      case 'Delete':
        return this.deleteChar(false, ctrl) ? KeyPressResult.Editing : KeyPressResult.NotHandled;
      case 'ArrowLeft':
        return this.moveCaret('left', ctrl) ? KeyPressResult.Cursor : KeyPressResult.NotHandled;
      case 'ArrowRight':
        return this.moveCaret('right', ctrl) ? KeyPressResult.Cursor : KeyPressResult.NotHandled;
      case 'Home':
        return this.moveCaret('home') ? KeyPressResult.Cursor : KeyPressResult.NotHandled;
      case 'End':
        return this.moveCaret('end') ? KeyPressResult.Cursor : KeyPressResult.NotHandled;
      default:
        break;
    }

    // Ctrl+U clears (textbuf.cpp:490). Ctrl+V is the browser's own paste
    // event, which arrives as text rather than a keystroke — `insertString`
    // is its entry point.
    if (ctrl && (key === 'u' || key === 'U')) {
      this.deleteAll();
      return KeyPressResult.Editing;
    }
    // Any other modified key belongs to whoever else is listening.
    if (ctrl) return KeyPressResult.NotHandled;

    // A single character (by code point — an emoji is one key, two UTF-16
    // units) is text; a longer name is a key we do not handle.
    if (chars(key).length !== 1) return KeyPressResult.NotHandled;
    return this.insertChar(key) ? KeyPressResult.Editing : KeyPressResult.NotHandled;
  }
}
