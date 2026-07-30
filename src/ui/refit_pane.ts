/**
 * Vehicle refit pane (pW) — GAP_SCREENS v2 backlog row 10 (`WID_VR_MATRIX`,
 * `WID_VR_INFO`, `WID_VR_REFIT`; `widgets/vehicle_widget.h:35-45`).
 *
 * Upstream: ref/openttd @ 15.3 (`14ec60f2`)
 *   src/vehicle_gui.cpp:1006-1013  GetCapacityString — runs the refit command
 *                                  with DoCommandFlag::QueryCost (a dry run) to
 *                                  get the capacity + cost of the highlighted
 *                                  option
 *   src/vehicle_gui.cpp:1111-1117  WID_VR_INFO draws that string
 * Spec: docs/spec/36-depot-infrastructure-refit.md §3
 *
 * Pure: the option list comes from the sim's `refitMask` and the preview uses
 * the same `refitCost` pipeline the command applies, so the preview can never
 * disagree with the result. Read-only — no command is issued until REFIT.
 */

/** One row of `WID_VR_MATRIX` — a cargo the vehicle can be refitted to. */
export interface RefitOption {
  cargo: string;
  /** Capacity after refitting (units of that cargo). */
  capacity: number;
  /** Cost of the refit; 0 when already carrying this cargo (vehicle_cmd.cpp:293). */
  cost: number;
  /** True when this is the cargo the vehicle carries right now. */
  current: boolean;
}

/**
 * Build the refit option list for a vehicle: one row per cargo in its refit
 * mask, each with the query-cost preview (`GetCapacityString`, :1006).
 *
 * `mask` is the sim's `refitMask(...)` result, `capacityOf` the capacity the
 * vehicle would have carrying that cargo, and `costOf` the refit price — both
 * supplied by the caller so this module stays sim-free.
 */
export function refitOptions(
  mask: readonly string[],
  currentCargo: string | null,
  capacityOf: (cargo: string) => number,
  costOf: (cargo: string) => number,
): RefitOption[] {
  return mask.map((cargo) => ({
    cargo,
    capacity: capacityOf(cargo),
    // :293 — refitting to the cargo already carried is free.
    cost: cargo === currentCargo ? 0 : costOf(cargo),
    current: cargo === currentCargo,
  }));
}

/** A matrix row's display text (the cargo name, marked when current). */
export function refitOptionLine(o: RefitOption): string {
  return `${o.current ? '▸ ' : '  '}${o.cargo}`;
}

/**
 * `WID_VR_INFO` (:1111-1117): capacity + cost of the highlighted option. An
 * option with no capacity draws nothing upstream (`GetCapacityString` returns
 * an empty string), which we render as an explicit note instead.
 */
export function refitInfoLine(o: RefitOption | null): string {
  if (!o) return 'Select a cargo to refit to.';
  if (o.capacity === 0) return `${o.cargo}: no capacity`;
  const cost = o.cost === 0 ? 'free' : `£${o.cost}`;
  return `Capacity: ${o.capacity} ${o.cargo} · Cost: ${cost}`;
}

/** Move the matrix selection, clamped to the option list. */
export function moveRefitSelection(
  selected: number,
  delta: number,
  count: number,
): number {
  if (count === 0) return 0;
  return Math.min(Math.max(selected + delta, 0), count - 1);
}
