/**
 * Rail-station picker window (U3, spec 49 §1) — `WID_BRAS_*`.
 *
 * Platform direction, 1..7 platforms, 1..7 tiles of length, drag-n-drop sizing
 * and the coverage-highlight toggle (rail_gui.cpp:196-230, :355-395). The state
 * lives in `src/ui/pickers/station_picker.ts` (pure); this file is layout +
 * click routing, and hands the resulting tool opts back to the app.
 */

import { str } from '../lang/strings';
import { PixWindow, type PixWindowManager } from './window';
import { vbox, hbox, label, textBtn } from './widget';
import {
  defaultStationPicker, setPlatforms, setLength, stationToolOpts, stationSummary,
  MAX_PLATFORMS, MAX_LENGTH, type StationPickerState,
} from '../pickers/station_picker';

const DIR_X = 1;
const DIR_Y = 2;
const NUM_BASE = 10; // 10..16 → 1..7 platforms
const LEN_BASE = 20; // 20..26 → 1..7 tiles
const DRAGDROP = 30;
const COVERAGE_OFF = 31;
const COVERAGE_ON = 32;
const SUMMARY = 40;

export interface StationPickerHooks {
  /** Apply the current selection to the build tool. */
  setTool: (kind: string, opts?: Record<string, number>) => void;
  /** Coverage preview toggled — the app drives the overlay. */
  onCoverage?: (on: boolean) => void;
  /** Report the state so the app can honour drag-sizing at commit time. */
  onChange?: (s: StationPickerState) => void;
}

export function openStationPicker(
  mgr: PixWindowManager,
  hooks: StationPickerHooks,
): PixWindow {
  let state = defaultStationPicker();

  const btn = (id: number, text: string, w = 24) =>
    textBtn(id, text, { minWidth: w, minHeight: 16 });

  const build = () => {
    const nums = Array.from({ length: MAX_PLATFORMS }, (_, i) =>
      btn(NUM_BASE + i, String(i + 1)));
    const lens = Array.from({ length: MAX_LENGTH }, (_, i) =>
      btn(LEN_BASE + i, String(i + 1)));
    return vbox(
      [
        label(str('STR_DIRECTION'), { minWidth: 200, minHeight: 14 }),
        hbox([
          btn(DIR_X, state.axis === 0 ? '▶ X' : 'X', 96),
          btn(DIR_Y, state.axis === 1 ? '▶ Y' : 'Y', 96),
        ], { space: 2 }),
        label(str('STR_NUMBER_OF_PLATFORMS'), { minHeight: 14 }),
        hbox(nums, { space: 1 }),
        label(str('STR_PLATFORM_LENGTH'), { minHeight: 14 }),
        hbox(lens, { space: 1 }),
        hbox([btn(DRAGDROP, state.dragdrop ? '▣ Drag to size' : 'Drag to size', 194)], { space: 2 }),
        label(str('STR_COVERAGE_AREA_HIGHLIGHT'), { minHeight: 14 }),
        hbox([
          btn(COVERAGE_OFF, state.coverage ? 'Off' : '▣ Off', 96),
          btn(COVERAGE_ON, state.coverage ? '▣ On' : 'On', 96),
        ], { space: 2 }),
        label(stationSummary(state), { minHeight: 14, id: SUMMARY }),
      ],
      { space: 2, pad: [3, 3, 3, 3] },
    );
  };

  const win = new PixWindow(build(), {
    title: str('STR_RAIL_STATION_SELECTION'),
    persistKey: 'stationpicker',
  });

  const apply = (): void => {
    win.applyContent(build());
    wire();
    hooks.onChange?.(state);
    // Re-arm the tool so the FSM picks up the new size immediately. Drag-drop
    // mode swaps to the rect tool that derives the size from the drag itself
    // (rail_gui.cpp:365-375).
    hooks.setTool(
      state.dragdrop ? 'station_drag' : 'station',
      state.dragdrop ? { axis: state.axis } : stationToolOpts(state),
    );
  };

  function wire(): void {
    win.setTooltip(DIR_X, str('STR_PLATFORMS_RUN_ALONG_THE_X_AXIS'));
    win.setTooltip(DIR_Y, str('STR_PLATFORMS_RUN_ALONG_THE_Y_AXIS'));
    win.setTooltip(DRAGDROP, str('STR_SIZE_THE_STATION_BY_DRAGGING_INSTEAD'));
    win.setTooltip(COVERAGE_ON, str('STR_SHOW_THE_CATCHMENT_AREA_THE_STATION'));
    win.onClick(DIR_X, () => { state = { ...state, axis: 0 }; apply(); });
    win.onClick(DIR_Y, () => { state = { ...state, axis: 1 }; apply(); });
    for (let i = 0; i < MAX_PLATFORMS; i++) {
      win.setTooltip(NUM_BASE + i, `${i + 1} platform${i === 0 ? '' : 's'}`);
      win.onClick(NUM_BASE + i, () => { state = setPlatforms(state, i + 1); apply(); });
    }
    for (let i = 0; i < MAX_LENGTH; i++) {
      win.setTooltip(LEN_BASE + i, `${i + 1} tile${i === 0 ? '' : 's'} long`);
      win.onClick(LEN_BASE + i, () => { state = setLength(state, i + 1); apply(); });
    }
    win.onClick(DRAGDROP, () => { state = { ...state, dragdrop: !state.dragdrop }; apply(); });
    win.onClick(COVERAGE_OFF, () => {
      state = { ...state, coverage: false };
      hooks.onCoverage?.(false);
      apply();
    });
    win.onClick(COVERAGE_ON, () => {
      state = { ...state, coverage: true };
      hooks.onCoverage?.(true);
      apply();
    });
  }
  wire();

  // Opening the picker arms the station tool with the current selection.
  hooks.setTool('station', stationToolOpts(state));
  hooks.onChange?.(state);

  mgr.add(win);
  return win;
}
