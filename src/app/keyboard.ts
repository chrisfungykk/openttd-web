/**
 * The keyboard router, extracted from `main.ts` (Q6).
 *
 * Every text consumer used to bolt its own case onto one inline `keydown`
 * listener — the command palette, the settings-tree search box, hotkey
 * capture — and each new one made the next harder to reason about. Q6's
 * `TextFocus` collapses the *editable window* cases into one claim; this file
 * gives the remaining special cases a name and an order.
 *
 * The order is the whole content of this module, so it is stated once here and
 * enforced below:
 *
 *   1. the command palette, while open, owns everything except its own hotkey
 *   2. the settings search box, while focused
 *   3. hotkey capture, while arming a binding
 *   4. any editable pix window that has claimed `TextFocus`
 *   5. a focused DOM input (the landing screen's fields)
 *   6. the hotkey registry
 *
 * Each earlier entry is a *modal* claim over the ones after it, which is why
 * they are tested in sequence rather than merged.
 */

import { WKC_DELETE, WKC_ESC, WKC_NONE, keycodeFromEvent } from './keycode';
import type { HotkeyRegistry } from './hotkeys';
import type { TextFocus } from '../ui/pix/text_focus';

/** The settings window's duck-typed search hooks (U5, spec 51 §3). */
interface SearchableWindow {
  closed?: boolean;
  searchFocused?: () => boolean;
  typeKey?: (k: string) => void;
}

export interface KeyboardDeps {
  hotkeys: HotkeyRegistry;
  textFocus: TextFocus;
  palette: { isOpen: boolean; close: () => void };
  /** The settings window, if open — read fresh, since it comes and goes. */
  getSettingsWindow: () => unknown;
  /** The hotkey id currently being re-bound, or null. */
  getCapturingId: () => string | null;
  setCapturingId: (id: string | null) => void;
}

/**
 * Install the single `keydown` listener. Returns the handler so a test can
 * drive it without a DOM event loop.
 */
export function installKeyboard(deps: KeyboardDeps): (e: KeyboardEvent) => void {
  const handler = (e: KeyboardEvent): void => {
    // 1. The palette owns the keyboard while open; only its own hotkey passes,
    //    so that pressing it again dismisses it.
    if (deps.palette.isOpen) {
      const kc = keycodeFromEvent(e);
      if (kc !== WKC_NONE && deps.hotkeys.match(kc)?.id === 'ui.palette') {
        e.preventDefault();
        deps.palette.close();
      }
      return;
    }

    // 2. U5 (spec 51 §3): the settings tree's search box predates any text
    //    widget and is still keyboard-routed. Q6 gave the engine a real one
    //    (`ui/textbuf.ts`), so this case is now a *migration candidate* rather
    //    than a necessity — left alone here because moving it is a settings
    //    change, not a keyboard change.
    const sw = deps.getSettingsWindow() as SearchableWindow | null;
    if (sw && sw.closed === false && sw.searchFocused?.() === true) {
      e.preventDefault();
      sw.typeKey?.(e.key);
      return;
    }

    // 3. Arming a hotkey binding swallows the next real keystroke.
    const capturingId = deps.getCapturingId();
    if (capturingId !== null) {
      const kc = keycodeFromEvent(e);
      if (kc === WKC_NONE) return; // a bare modifier — wait for the real key
      e.preventDefault();
      deps.setCapturingId(null);
      if (kc === WKC_ESC) return; // cancel
      if (kc === WKC_DELETE) deps.hotkeys.setKeycodes(capturingId, []);
      else deps.hotkeys.setKeycodes(capturingId, [kc]);
      return;
    }

    // 4. Q6 (spec 97 §2): an editable pix window that holds the focus claim.
    if (deps.textFocus.handleKey(e.key, { ctrl: e.ctrlKey, shift: e.shiftKey })) {
      e.preventDefault();
      return;
    }

    // 5. A real DOM input (the landing screen) keeps its own keystrokes.
    const el = document.activeElement;
    if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) return;

    // 6. Everything else is a hotkey.
    const kc = keycodeFromEvent(e);
    if (kc === WKC_NONE) return;
    if (deps.hotkeys.dispatch(kc)) e.preventDefault();
  };

  window.addEventListener('keydown', handler);
  return handler;
}

