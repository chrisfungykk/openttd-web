/**
 * The console window (`WC_CONSOLE`) — Q6, spec 97 §5.
 *
 * `src/sim/console.ts` shipped in P17b with a command registry, an executor
 * and no way to reach either: the whole subsystem was test-only. This is the
 * window, over `ConsoleModel`.
 *
 * Upstream: `IConsoleWindow` (console_gui.cpp:147-379) is one custom-painted
 * panel drawing the backlog bottom-up plus a `] ` prompt line. Ours is a
 * label stack, because the pix engine composes leaves rather than exposing a
 * paint surface — same information, same order.
 */

import { str } from '../lang/strings';
import { PixWindow, type PixWindowManager } from './window';
import { vbox, label, inset } from './widget';
import type { TextFocus } from './text_focus';
import { ConsoleModel } from '../console_model';

/** Backlog rows shown at once — upstream sizes this from the window height. */
export const CONSOLE_VISIBLE_LINES = 16;

export interface ConsoleWindowHooks {
  /** Execute a line, returning its output. `Console.exec` bound to a context. */
  exec: (line: string) => string[];
  /** Command names, for tab completion. */
  commandNames: () => string[];
}

/**
 * Open the console. Returns the window and its model, so a caller (or a QA
 * driver) can print into it without going through the keyboard.
 */
export function openConsole(
  mgr: PixWindowManager, focus: TextFocus, hooks: ConsoleWindowHooks,
): { win: PixWindow; model: ConsoleModel } {
  const model = new ConsoleModel(hooks.exec, hooks.commandNames);
  model.print('OpenTTD console. Type `help` for commands.');

  const build = () => {
    const rows = model.visible(CONSOLE_VISIBLE_LINES);
    // Pad to a fixed height so the window does not resize as output arrives —
    // a console that jumps around while you type is unusable.
    const padded = [
      ...Array.from({ length: Math.max(0, CONSOLE_VISIBLE_LINES - rows.length) }, () => ''),
      ...rows.map((r) => r.text),
    ];
    return vbox(
      [
        ...padded.map((text) => label(text === '' ? ' ' : text, { minWidth: 460, minHeight: 13 })),
        inset(`] ${model.input.value}|`, { minWidth: 460, minHeight: 16 }),
      ],
      { space: 1, pad: [4, 4, 4, 4] },
    );
  };

  const win = new PixWindow(build(), { title: str('STR_CONSOLE'), x: 60, y: 60 });

  /**
   * Rebuild this window's content.
   *
   * Deliberately **not** wired to `win.refresh`, and deliberately not calling
   * `mgr.refresh()`: the manager's refresh invokes every open window's
   * `refresh` provider, so a provider that called it back recursed until the
   * stack blew — which is exactly what the Q6 QA driver caught on its first
   * run. `applyContent` relayouts and repaints this window on its own, which
   * is all a keystroke needs.
   */
  const redraw = (): void => {
    win.applyContent(build());
  };

  const target = {
    handleKey: (key: string, mods: { ctrl?: boolean; shift?: boolean }): boolean => {
      const consumed = model.handleKey(key, mods, CONSOLE_VISIBLE_LINES);
      if (consumed) redraw();
      return consumed;
    },
    isClosed: () => win.closed,
  };

  // The console keeps focus for its whole life — unlike a query dialog it has
  // no OK button, so the only way out is closing the window. `PixWindow` has
  // no close hook, which is why `TextFocus` drops a target whose `isClosed`
  // reports true: the focus cleans itself up rather than relying on a callback
  // that does not exist.
  focus.claim(target);
  mgr.add(win);
  return { win, model };
}
