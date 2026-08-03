/**
 * Console and rename-dialog wiring, extracted from `main.ts` (Q6).
 *
 * Same reason as `audio_boot.ts`: the structure cap exists to force extraction
 * rather than to be raised.
 *
 * Two orphans close here. `src/sim/console.ts` (P17b) had a command registry
 * and an executor, and **nothing in the tree ever constructed a `Console`** —
 * `new Console()` appeared in no file outside its own module and its tests, so
 * the whole subsystem, cheats included, was unreachable from a running game.
 * And K2's eight `rename_*` commands had no dialog to reach them.
 */

import { Console, registerBuiltinConsole } from '../sim/console';
import { Cheats } from '../sim/cheats';
import type { GameState } from '../sim/state';
import type { PixWindowManager } from '../ui/pix/window';
import type { TextFocus } from '../ui/pix/text_focus';
import { openConsole } from '../ui/pix/window_console';
import { openRenameDialog } from '../ui/pix/window_query';
import type { RENAME_TARGETS } from '../ui/query_string';

export interface TextWindowDeps {
  mgr: PixWindowManager;
  focus: TextFocus;
  getState: () => GameState;
  submit: (type: string, payload: Record<string, number | string>) => void;
}

export interface TextWindows {
  openConsole: () => void;
  /** Open the rename dialog for one of the nine `RENAME_TARGETS`. */
  rename: (
    kind: keyof typeof RENAME_TARGETS,
    currentName: string,
    payload: Record<string, number | string>,
  ) => void;
  /** Exposed so a QA driver can execute a line without the keyboard. */
  console: Console;
  cheats: Cheats;
}

export function createTextWindows(deps: TextWindowDeps): TextWindows {
  const gameConsole = new Console();
  const cheats = new Cheats();
  registerBuiltinConsole(gameConsole);

  return {
    console: gameConsole,
    cheats,
    openConsole: () => {
      openConsole(deps.mgr, deps.focus, {
        exec: (line) => gameConsole.exec(line, { state: deps.getState(), cheats }),
        commandNames: () => gameConsole.commandNames(),
      });
    },
    rename: (kind, currentName, payload) => {
      openRenameDialog(deps.mgr, deps.focus, kind, currentName, payload, deps.submit);
    },
  };
}
