/**
 * Signal picker window (U3, spec 49 §2) — `WID_BS_*`.
 *
 * The 6×2 type × variant grid, the convert toggle and the drag-density stepper
 * (rail_gui.cpp:1490-1660). State lives in `src/ui/pickers/signal_picker.ts`.
 */

import { str } from '../lang/strings';
import { PixWindow, type PixWindowManager } from './window';
import { vbox, hbox, label, textBtn } from './widget';
import {
  defaultSignalPicker, buttonToSignal, signalToButton, stepDensity, densityDisabled,
  signalToolOpts, signalSummary, SIGNAL_TYPES, SIGTYPE_END, SIG_ELECTRIC,
  type SignalPickerState,
} from '../pickers/signal_picker';

/** Grid buttons: 0..5 semaphore row, 6..11 electric row (upstream's order). */
const GRID_BASE = 10;
const DENSITY_DEC = 30;
const DENSITY_INC = 31;
const CONVERT = 32;

export interface SignalPickerHooks {
  setTool: (kind: string, opts?: Record<string, number>) => void;
  onChange?: (s: SignalPickerState) => void;
}

export function openSignalPicker(
  mgr: PixWindowManager,
  hooks: SignalPickerHooks,
): PixWindow {
  let state = defaultSignalPicker();

  const btn = (id: number, text: string, w = 54) =>
    textBtn(id, text, { minWidth: w, minHeight: 18 });

  const row = (variant: number) => {
    const sel = signalToButton(state.type, state.variant);
    return hbox(
      SIGNAL_TYPES.map((t) => {
        const idx = signalToButton(t.type, variant);
        return btn(GRID_BASE + idx, `${idx === sel ? '▣ ' : ''}${t.label}`);
      }),
      { space: 1 },
    );
  };

  const build = () => {
    const dis = densityDisabled(state);
    return vbox(
      [
        label(str('STR_SEMAPHORE_SIGNALS'), { minWidth: 340, minHeight: 14 }),
        row(1 /* SIG_SEMAPHORE */),
        label(str('STR_ELECTRIC_SIGNALS'), { minHeight: 14 }),
        row(SIG_ELECTRIC),
        label(str('STR_DRAGSIGNAL_SPACING'), { minHeight: 14 }),
        hbox([
          btn(DENSITY_DEC, dis.dec ? '–' : '−', 30),
          label(String(state.density), { minWidth: 40, minHeight: 18 }),
          btn(DENSITY_INC, dis.inc ? '+' : '+', 30),
          btn(CONVERT, state.convert ? '▣ Convert' : 'Convert', 90),
        ], { space: 2 }),
        label(signalSummary(state), { minHeight: 14 }),
      ],
      { space: 2, pad: [3, 3, 3, 3] },
    );
  };

  const win = new PixWindow(build(), {
    title: str('STR_SIGNAL_SELECTION'),
    persistKey: 'signalpicker',
  });

  const apply = (): void => {
    win.applyContent(build());
    wire();
    hooks.onChange?.(state);
    hooks.setTool('signal', signalToolOpts(state));
  };

  function wire(): void {
    for (let i = 0; i < SIGTYPE_END * 2; i++) {
      const sig = buttonToSignal(i);
      win.setTooltip(GRID_BASE + i, SIGNAL_TYPES[sig.type]?.tooltip ?? '');
      win.onClick(GRID_BASE + i, () => {
        state = { ...state, type: sig.type, variant: sig.variant };
        apply();
      });
    }
    win.setTooltip(DENSITY_DEC, str('STR_PLACE_DRAGBUILT_SIGNALS_CLOSER_TOGETHER'));
    win.setTooltip(DENSITY_INC, str('STR_PLACE_DRAGBUILT_SIGNALS_FURTHER_APART'));
    win.setTooltip(CONVERT, str('STR_MODIFY_EXISTING_SIGNALS_TO_THE_SELECTED'));
    win.onClick(DENSITY_DEC, () => { state = stepDensity(state, -1); apply(); });
    win.onClick(DENSITY_INC, () => { state = stepDensity(state, +1); apply(); });
    win.onClick(CONVERT, () => { state = { ...state, convert: !state.convert }; apply(); });
  }
  wire();

  hooks.setTool('signal', signalToolOpts(state));
  hooks.onChange?.(state);

  mgr.add(win);
  return win;
}
