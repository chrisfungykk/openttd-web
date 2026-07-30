/**
 * Depot window model (pW) — GAP_SCREENS v2 backlog row 6 (`WID_D_*`,
 * `widgets/depot_widget.h:14-33`).
 *
 * Upstream: ref/openttd @ 15.3 (`14ec60f2`)
 *   src/widgets/depot_widget.h:14-33  the widget list (= the feature list)
 *   src/vehicle_cmd.cpp:666-690       CmdMassStartStopVehicle (depot mode:
 *                                     only vehicles whose chain is in this depot)
 *   src/vehicle_cmd.cpp:700-730       CmdDepotSellAllVehicles
 * Spec: docs/spec/36-depot-infrastructure-refit.md §1
 *
 * Pure presentation over a vehicle snapshot: which vehicles a depot holds and
 * which buttons are live. Every action routes through an existing command
 * (pV `depot_sell_all` / `vehicle_mass_start_stop` / `vehicle_rename`, UI-I5
 * `vehicle_clone`), so nothing here can affect determinism.
 */

/** A vehicle as the depot window sees it. */
export interface DepotVehicle {
  id: number;
  /** Display text for the matrix row. */
  text: string;
  /** True when this vehicle's whole chain sits in the depot (IsChainInDepot). */
  inDepot: boolean;
  /** VS_STOPPED. */
  stopped: boolean;
}

/** Which of the depot buttons are enabled for the current contents. */
export interface DepotButtons {
  /** `WID_D_SELL` — a vehicle is selected and it is in the depot. */
  sell: boolean;
  /** `WID_D_SELL_ALL` — the depot holds at least one vehicle. */
  sellAll: boolean;
  /** `WID_D_START_ALL` — at least one held vehicle is stopped. */
  startAll: boolean;
  /** `WID_D_STOP_ALL` — at least one held vehicle is running. */
  stopAll: boolean;
  /** `WID_D_CLONE` / `WID_D_RENAME` — need a selection. */
  clone: boolean;
  rename: boolean;
}

/** Vehicles the depot actually holds (BuildDepotVehicleList, :679). */
export function depotContents(vehicles: readonly DepotVehicle[]): DepotVehicle[] {
  return vehicles.filter((v) => v.inDepot);
}

/**
 * Button enable states. `selected` is the matrix selection index into the
 * *held* list, or null when nothing is selected.
 */
export function depotButtons(
  vehicles: readonly DepotVehicle[],
  selected: number | null,
): DepotButtons {
  const held = depotContents(vehicles);
  const hasSelection = selected !== null && selected >= 0 && selected < held.length;
  return {
    sell: hasSelection,
    sellAll: held.length > 0,
    // :681 — mass start only acts on stopped vehicles, mass stop on running ones.
    startAll: held.some((v) => v.stopped),
    stopAll: held.some((v) => !v.stopped),
    clone: hasSelection,
    rename: hasSelection,
  };
}

/** Matrix rows (`WID_D_MATRIX` / `WID_D_VEHICLE_LIST`), marking the stopped ones. */
export function depotRows(vehicles: readonly DepotVehicle[]): string[] {
  const held = depotContents(vehicles);
  if (held.length === 0) return ['(depot empty)'];
  return held.map((v) => `${v.stopped ? '⏸ ' : '▶ '}${v.text}`);
}

/** Resolve a matrix row click to the vehicle it names (null when out of range). */
export function depotVehicleAt(
  vehicles: readonly DepotVehicle[],
  row: number,
): DepotVehicle | null {
  const held = depotContents(vehicles);
  return held[row] ?? null;
}
