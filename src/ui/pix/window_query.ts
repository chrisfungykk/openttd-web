/**
 * The rename / query-string dialog window — Q6, spec 97 §3-§4.
 *
 * `QueryStringWindow` (misc_gui.cpp:902-1046): a caption, an edit box, and up
 * to four buttons. K2's eight `rename_*` commands have had no way to reach
 * them since they shipped; this is it.
 */

import { str } from '../lang/strings';
import { PixWindow, type PixWindowManager } from './window';
import { vbox, hbox, label, textBtn, inset } from './widget';
import type { TextFocus } from './text_focus';
import {
  QueryStringModel, RENAME_TARGETS, type QueryResult, type QueryStringOptions,
} from '../query_string';

const WID_DEFAULT = 2;
const WID_CANCEL = 3;
const WID_OK = 4;
const WID_MOVE = 5;

/**
 * The edit box's rendered text: the value with a caret marker at the caret.
 *
 * The pix engine draws labels, not editable fields, so the caret is a
 * character in the string rather than a drawn bar. That is a real limitation
 * (a proportional caret would need glyph metrics the label widget does not
 * expose) and it is visible rather than hidden — the alternative was a text
 * box with no caret at all, which is worse to type into.
 */
export function renderEditText(value: string, caret: number, focused: boolean): string {
  if (!focused) return value === '' ? ' ' : value;
  const cs = [...value];
  const before = cs.slice(0, caret).join('');
  const after = cs.slice(caret).join('');
  return `${before}|${after}`;
}

export interface QueryWindowOptions extends QueryStringOptions {
  /** Shown in the box when it opens. */
  initial: string;
  /** The "move sign" button's action (station and waypoint only). */
  onMove?: () => void;
}

/**
 * Open a query dialog. Returns the window so a caller can close it, though the
 * dialog closes itself on OK, Default and Cancel.
 */
export function openQueryString(
  mgr: PixWindowManager, focus: TextFocus, opts: QueryWindowOptions,
): PixWindow {
  const model = new QueryStringModel(opts.initial, opts);

  // Rebuilt on every keystroke through `applyContent`, which is how every
  // other live pix window updates — the engine has no per-widget text setter.
  const build = () => vbox(
    [
      inset(renderEditText(model.text.value, model.text.caretPos, true), {
        minWidth: 260, minHeight: 18,
      }),
      label(`${model.text.charCount}/${model.text.maxChars}`, { minWidth: 260, minHeight: 12 }),
      hbox([
        ...(model.showDefaultButton ? [textBtn(WID_DEFAULT, str('STR_BUTTON_DEFAULT'), { minWidth: 70, minHeight: 16 })] : []),
        ...(model.showMoveButton ? [textBtn(WID_MOVE, str('STR_MOVE_SIGN'), { minWidth: 80, minHeight: 16 })] : []),
        textBtn(WID_CANCEL, str('STR_BUTTON_CANCEL'), { minWidth: 70, minHeight: 16 }),
        textBtn(WID_OK, str('STR_BUTTON_OK'), { minWidth: 70, minHeight: 16 }),
      ], { space: 4 }),
    ],
    { space: 4, pad: [4, 4, 4, 4] },
  );

  const win = new PixWindow(build(), { title: opts.caption, x: 180, y: 140 });

  const finish = (): void => {
    focus.release(target);
    win.close();
    mgr.refresh();
  };

  const wire = (): void => {
    win.onClick(WID_OK, () => { model.ok(); finish(); });
    win.onClick(WID_CANCEL, () => { model.cancel(); finish(); });
    win.onClick(WID_DEFAULT, () => { model.useDefault(); finish(); });
    win.onClick(WID_MOVE, () => { opts.onMove?.(); model.cancel(); finish(); });
  };

  const target = {
    handleKey: (key: string, mods: { ctrl?: boolean; shift?: boolean }): boolean => {
      const consumed = model.handleKey(key, mods);
      if (model.isClosed) finish();
      else if (consumed) {
        //  relayouts and repaints this window. Calling
        // `mgr.refresh()` here would invoke every window's refresh provider,
        // which is how the console recursed on its first QA run.
        win.applyContent(build());
        wire();
      }
      return consumed;
    },
    isClosed: () => model.isClosed,
  };

  wire();
  focus.claim(target);
  mgr.add(win);
  return win;
}

/**
 * Open the rename dialog for one of the nine targets in `RENAME_TARGETS`,
 * submitting its command on OK.
 *
 * `payload` carries whatever identifies the thing being renamed — a station
 * id, a town id, an engine id — and the name is added under `name`, matching
 * every `rename_*` command's existing payload shape.
 */
export function openRenameDialog(
  mgr: PixWindowManager,
  focus: TextFocus,
  kind: keyof typeof RENAME_TARGETS,
  currentName: string,
  payload: Record<string, number | string>,
  submit: (type: string, payload: Record<string, number | string>) => void,
  onMove?: () => void,
): PixWindow | null {
  const target = RENAME_TARGETS[kind];
  if (!target) return null;
  return openQueryString(mgr, focus, {
    caption: target.caption,
    maxSize: target.maxSize,
    initial: currentName,
    ...(target.canMove && onMove ? { onMove } : {}),
    onFinished: (result: QueryResult) => {
      // Null is the cancel path (misc_gui.cpp:1011-1025) — no command.
      if (result === null) return;
      submit(target.command, { ...payload, name: result });
    },
  });
}
