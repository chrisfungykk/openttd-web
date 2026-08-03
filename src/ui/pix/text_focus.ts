/**
 * Keyboard focus for text-editing pix windows — Q6, spec 97 §2.
 *
 * Before this, every text consumer bolted its own special case onto the single
 * `keydown` listener in `main.ts`: the command palette had one, the settings
 * tree's search box had another (with a comment saying it exists because
 * "the settings tree's search box has no text widget"), and hotkey capture had
 * a third. Adding rename dialogs and a console the same way would have made it
 * five.
 *
 * So there is one owner instead. A window with an editable field claims focus;
 * while a claim is live the keyboard belongs to it and the hotkey registry
 * never sees the event. Releasing is explicit *and* automatic on close, since
 * a dialog that closes without releasing would silently eat every keystroke.
 */

/** What a focused text field must answer. */
export interface TextFocusTarget {
  /** Consume a keystroke; return false to let it fall through to hotkeys. */
  handleKey: (key: string, mods: { ctrl?: boolean; shift?: boolean }) => boolean;
  /** True once the owning window has closed — the focus is then dropped. */
  isClosed?: () => boolean;
}

/**
 * The single focus owner. One instance lives in `main.ts` and every editable
 * window registers through it.
 */
export class TextFocus {
  private target: TextFocusTarget | null = null;

  /** Claim the keyboard. A second claim replaces the first, as a modal should. */
  claim(target: TextFocusTarget): void {
    this.target = target;
  }

  /** Release, but only if `target` is still the holder — a stale release from
   *  a window that was already superseded must not steal focus from the new
   *  one. */
  release(target: TextFocusTarget): void {
    if (this.target === target) this.target = null;
  }

  releaseAll(): void {
    this.target = null;
  }

  get hasFocus(): boolean {
    return this.active !== null;
  }

  /**
   * The live target, dropping one whose window has closed.
   *
   * The self-cleaning matters: a dialog closed by its own OK button has no
   * further opportunity to call `release`, and a stale holder would swallow
   * every subsequent keystroke — the failure mode being "the keyboard stops
   * working", with no error to point at.
   */
  private get active(): TextFocusTarget | null {
    if (this.target?.isClosed?.() === true) this.target = null;
    return this.target;
  }

  /**
   * Route a keystroke. Returns true when it was consumed, which is the
   * caller's signal to `preventDefault` and skip the hotkey registry.
   */
  handleKey(key: string, mods: { ctrl?: boolean; shift?: boolean } = {}): boolean {
    return this.active?.handleKey(key, mods) ?? false;
  }
}
