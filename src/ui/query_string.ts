/**
 * `QueryString` + `ShowQueryString` — Q6, spec 97 §2-§4. Pure model.
 *
 * The dialog K2's eight `rename_*` commands have been waiting for. This is the
 * model only: what the buttons mean, when the callback fires and with what.
 * The pix window projects it.
 *
 * Upstream: ref/openttd @ 15.3
 *   src/querystring_gui.h:20-50   (QueryString, the ACTION_* sentinels)
 *   src/textbuf_gui.h:18-25       (QueryStringFlag)
 *   src/misc_gui.cpp:902-1026     (QueryStringWindow)
 *   src/misc_gui.cpp:1064         (ShowQueryString)
 *   src/window.cpp:2564-2629      (Window::HandleEditBoxKey)
 */

import { str } from './lang/strings';
import { CharSetFilter, KeyPressResult, Textbuf } from './textbuf';

/** `QueryStringFlag` (textbuf_gui.h:18-25). */
export enum QueryStringFlag {
  /** Fire the callback even when the text is unchanged. */
  AcceptUnchanged = 1 << 0,
  /** Show the "Default" button (which clears *and confirms* — see §3). */
  EnableDefault = 1 << 1,
  /** `maxSize` counts characters, not bytes. Every rename site sets this. */
  LengthIsInChars = 1 << 2,
  /** Show the "Move sign" button (station and waypoint only). */
  EnableMove = 1 << 3,
}

/**
 * `MAX_CHAR_LENGTH` (string_type.h) — the byte cost of the longest UTF-8
 * character, used to derive a byte cap from a character cap
 * (`ShowQueryString`, misc_gui.cpp:1064).
 */
export const MAX_CHAR_LENGTH = 4;

/**
 * The button sentinels (`querystring_gui.h:20-50`). A *negative* button value
 * is an action rather than a widget id, which is what lets Escape mean
 * different things in different boxes.
 */
export enum QueryAction {
  Nothing = -1,
  /** Unfocus. The default for `cancelButton`. */
  Deselect = -2,
  /** Clear a non-empty box; unfocus an already-empty one. */
  Clear = -3,
}

/** What a finished dialog reports. `null` text is a cancel. */
export type QueryResult = string | null;

export interface QueryStringOptions {
  caption: string;
  /** Characters when `LengthIsInChars` is set (it always is here), else bytes. */
  maxSize: number;
  flags?: number;
  filter?: CharSetFilter;
  /** Fired on OK with the text, or on cancel with null. */
  onFinished: (result: QueryResult) => void;
}

/**
 * The dialog's model.
 *
 * `handled` is not bookkeeping: upstream's `Close` calls
 * `OnQueryTextFinished(std::nullopt)` **only** when the OK path did not fire
 * (misc_gui.cpp:1011-1025), so a cancel is an explicit callback with null
 * rather than the absence of one. A caller can therefore always clean up in
 * one place.
 */
export class QueryStringModel {
  readonly text: Textbuf;
  readonly caption: string;
  readonly flags: number;
  /** The text as opened, for the "did it change?" test. */
  private readonly original: string | null;
  private handled = false;
  private closed = false;

  constructor(initial: string, private readonly opts: QueryStringOptions) {
    this.caption = opts.caption;
    this.flags = opts.flags ?? (QueryStringFlag.EnableDefault | QueryStringFlag.LengthIsInChars);
    const inChars = (this.flags & QueryStringFlag.LengthIsInChars) !== 0;
    // misc_gui.cpp:1064 — a char cap becomes a byte cap by multiplying;
    // a byte cap is its own char cap ceiling, since a character is >= 1 byte.
    const maxChars = inChars ? opts.maxSize : opts.maxSize;
    const maxBytes = inChars ? opts.maxSize * MAX_CHAR_LENGTH : opts.maxSize;
    this.text = new Textbuf(maxChars, maxBytes, opts.filter ?? CharSetFilter.FilterAll, initial);
    // `AcceptUnchanged` means "do not compare", which upstream models by
    // leaving `orig` unset (misc_gui.cpp:909-931).
    this.original = (this.flags & QueryStringFlag.AcceptUnchanged) !== 0 ? null : initial;
  }

  get showDefaultButton(): boolean {
    return (this.flags & QueryStringFlag.EnableDefault) !== 0;
  }

  get showMoveButton(): boolean {
    return (this.flags & QueryStringFlag.EnableMove) !== 0;
  }

  get isClosed(): boolean {
    return this.closed;
  }

  /**
   * `OnOk` (misc_gui.cpp:940-948) — fire only when the text actually changed,
   * unless `AcceptUnchanged` said not to compare.
   */
  ok(): void {
    if (this.closed) return;
    if (this.original === null || this.text.value !== this.original) {
      this.handled = true;
      this.opts.onFinished(this.text.value);
    }
    this.close();
  }

  /**
   * `WID_QS_DEFAULT` (misc_gui.cpp:950-979). The C++ falls through from
   * DEFAULT into OK into CANCEL, so "Default" means **clear and confirm** —
   * not "restore the original", which is what the label suggests and what a
   * reimplementation gets wrong.
   */
  useDefault(): void {
    if (this.closed) return;
    this.text.deleteAll();
    this.ok();
  }

  cancel(): void {
    this.close();
  }

  /**
   * `Close` (misc_gui.cpp:1011-1025) — an unhandled close reports the cancel
   * explicitly.
   */
  private close(): void {
    if (this.closed) return;
    this.closed = true;
    if (!this.handled) this.opts.onFinished(null);
  }

  /**
   * `Window::HandleEditBoxKey` (window.cpp:2564-2629): a `Textbuf` result
   * becomes dialog behaviour. Returns whether the key was consumed.
   */
  handleKey(key: string, mods: { ctrl?: boolean; shift?: boolean } = {}): boolean {
    if (this.closed) return false;
    switch (this.text.handleKeyPress(key, mods)) {
      case KeyPressResult.Confirm:
        this.ok();
        return true;
      case KeyPressResult.Cancel:
        this.cancel();
        return true;
      case KeyPressResult.Editing:
      case KeyPressResult.Cursor:
        return true;
      case KeyPressResult.NotHandled:
        return false;
    }
  }
}

/**
 * `MAX_LENGTH_*_CHARS` — the per-target caps every rename site passes
 * (spec 97 §4). Character counts, not bytes, because every site sets
 * `LengthIsInChars`.
 */
export const MAX_LENGTH = {
  STATION_NAME: 32,
  TOWN_NAME: 32,
  DEPOT_NAME: 32,
  ENGINE_NAME: 32,
  VEHICLE_NAME: 32,
  COMPANY_NAME: 32,
  PRESIDENT_NAME: 32,
  GROUP_NAME: 32,
  SIGN_NAME: 32,
} as const;

/** One rename target: what to call the dialog, and what command it issues. */
export interface RenameTarget {
  caption: string;
  maxSize: number;
  /** The sim command this dialog's OK submits. */
  command: string;
  /** Station and waypoint also offer "move sign". */
  canMove?: boolean;
}

/**
 * The rename table, from the `ShowQueryString` call-site grep (spec 97 §4).
 *
 * **Signs are deliberately absent.** `signs_gui.cpp:384-389` runs its own
 * window whose empty-text case *deletes the sign* rather than clearing its
 * name — folding it in here would either turn "clear the name" into "delete"
 * for all nine other targets, or silently lose sign deletion.
 */
export const RENAME_TARGETS: Readonly<Record<string, RenameTarget>> = {
  station: { caption: str('STR_RENAME_STATION'), maxSize: MAX_LENGTH.STATION_NAME, command: 'rename_station', canMove: true },
  waypoint: { caption: str('STR_RENAME_WAYPOINT'), maxSize: MAX_LENGTH.STATION_NAME, command: 'rename_waypoint', canMove: true },
  town: { caption: str('STR_RENAME_TOWN'), maxSize: MAX_LENGTH.TOWN_NAME, command: 'rename_town' },
  depot: { caption: str('STR_RENAME_DEPOT'), maxSize: MAX_LENGTH.DEPOT_NAME, command: 'rename_depot' },
  engine: { caption: str('STR_RENAME_ENGINE_TYPE'), maxSize: MAX_LENGTH.ENGINE_NAME, command: 'rename_engine' },
  vehicle: { caption: str('STR_RENAME_VEHICLE'), maxSize: MAX_LENGTH.VEHICLE_NAME, command: 'rename_vehicle' },
  company: { caption: str('STR_COMPANY_NAME'), maxSize: MAX_LENGTH.COMPANY_NAME, command: 'rename_company' },
  president: { caption: str('STR_PRESIDENT_NAME'), maxSize: MAX_LENGTH.PRESIDENT_NAME, command: 'rename_president' },
  group: { caption: str('STR_RENAME_GROUP'), maxSize: MAX_LENGTH.GROUP_NAME, command: 'rename_group' },
};
