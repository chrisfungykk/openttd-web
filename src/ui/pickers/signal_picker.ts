/**
 * Signal picker model (U3, spec 49 §2) — pure.
 *
 * Upstream's `BuildSignalWindow` (rail_gui.cpp:1490-1660) is a 6×2 grid of
 * signal type × variant buttons, a convert toggle, and the drag-signal density
 * stepper. Selection lives in `_cur_signal_type` / `_cur_signal_variant` and the
 * density in `_settings_client.gui.drag_signals_density`.
 *
 * No sim import (the pix boundary) — the type/variant numbering is duplicated
 * here from `signal_type.h:22-33`, which `src/sim/signals.ts` also mirrors.
 */

import { str } from '../lang/strings';

/** `SignalType` (signal_type.h:24-29). */
export const SIGNAL_TYPES = [
  { type: 0, label: 'Block', tooltip: str('STR_BLOCK_SIGNAL') },
  { type: 1, label: 'Entry', tooltip: str('STR_PRESIGNAL_BLOCK_ENTRY') },
  { type: 2, label: 'Exit', tooltip: str('STR_PRESIGNAL_BLOCK_EXIT') },
  { type: 3, label: 'Combo', tooltip: str('STR_PRESIGNAL_INTERBLOCK') },
  { type: 4, label: 'Path', tooltip: str('STR_PATH_SIGNAL') },
  { type: 5, label: '1-way', tooltip: str('STR_ONEWAY_PATH_SIGNAL') },
] as const;

/** `SIGTYPE_END` — the number of signal types (signal_type.h:31). */
export const SIGTYPE_END = SIGNAL_TYPES.length;

/** `SignalVariant` (signal_type.h). Electric 0, semaphore 1. */
export const SIG_ELECTRIC = 0;
export const SIG_SEMAPHORE = 1;

/** Drag-signal density bounds (rail_gui.cpp:1596-1605). */
export const MIN_DENSITY = 1;
export const MAX_DENSITY = 20;

export interface SignalPickerState {
  /** `_cur_signal_type` ∈ [0,5]. */
  type: number;
  /** `_cur_signal_variant` — SIG_ELECTRIC / SIG_SEMAPHORE. */
  variant: number;
  /** `drag_signals_density` ∈ [1,20]. */
  density: number;
  /** `_convert_signal_button` — inert until a convert command exists (§8). */
  convert: boolean;
}

export function defaultSignalPicker(): SignalPickerState {
  // Upstream's defaults: default_signal_type = SIGTYPE_BLOCK, electric,
  // drag_signals_density = 4 (table/settings/gui_settings.ini).
  return { type: 0, variant: SIG_ELECTRIC, density: 4, convert: false };
}

/**
 * Widget index → {type, variant}, ported from the click handler
 * (rail_gui.cpp:1575-1576). The grid is laid out semaphore row first, and the
 * variant order is reversed relative to the widget order — upstream says so at
 * `:1552`.
 */
export function buttonToSignal(index: number): { type: number; variant: number } {
  return {
    type: index % SIGTYPE_END,
    variant: index >= SIGTYPE_END ? SIG_ELECTRIC : SIG_SEMAPHORE,
  };
}

/** The inverse: the grid button index for a selection. */
export function signalToButton(type: number, variant: number): number {
  return (variant === SIG_ELECTRIC ? SIGTYPE_END : 0) + type;
}

/** Step the drag density by ±1, clamped (rail_gui.cpp:1595-1607). */
export function stepDensity(s: SignalPickerState, delta: number): SignalPickerState {
  return { ...s, density: Math.min(Math.max(s.density + delta, MIN_DENSITY), MAX_DENSITY) };
}

/** Whether the −/+ buttons are disabled at the current density (:1627-1628). */
export function densityDisabled(s: SignalPickerState): { dec: boolean; inc: boolean } {
  return { dec: s.density === MIN_DENSITY, inc: s.density === MAX_DENSITY };
}

/**
 * The opts our existing `signal` tool consumes. `spacing` is the drag density —
 * `build_signal_line` already takes it (commands/drag.ts:151).
 */
export function signalToolOpts(
  s: SignalPickerState,
  track = 0,
): Record<string, number> {
  return {
    sigtype: s.type,
    variant: s.variant,
    // PBS_ONEWAY is upstream's "no entry" signal — it is the one-way *type*,
    // not the one-way flag our command carries for block signals.
    oneway: 0,
    spacing: s.density,
    track,
    // Q6 (spec 97 §6): the convert toggle now reaches the command. Before
    // this it set a flag nothing read, and the tooltip said so.
    convert: s.convert ? 1 : 0,
  };
}

/** Label for the picker's summary row. */
export function signalSummary(s: SignalPickerState): string {
  const name = SIGNAL_TYPES[s.type]?.label ?? '?';
  const variant = s.variant === SIG_ELECTRIC ? 'electric' : 'semaphore';
  return `${name} (${variant}), every ${s.density}`;
}
