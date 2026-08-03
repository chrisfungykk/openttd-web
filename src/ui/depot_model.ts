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
  /**
   * R7: `WID_D_SELL_CHAIN` (depot_gui.cpp:72,783) — sell the selection and
   * everything behind it. Guarded on `VEH_TRAIN` upstream (:1109): only a train
   * has a chain, so the button is dead for every other vehicle type rather than
   * doing the same thing as plain sell.
   */
  sellChain: boolean;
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
  /** R7: the depot's vehicle type — only `VEH_TRAIN` has a chain to sell. */
  isTrainDepot = true,
): DepotButtons {
  const held = depotContents(vehicles);
  const hasSelection = selected !== null && selected >= 0 && selected < held.length;
  return {
    sell: hasSelection,
    sellChain: hasSelection && isTrainDepot,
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

/**
 * R7 (spec 106 §4): one **part** of one consist — a row of upstream's depot
 * matrix.
 *
 * The consist-level rows above (`depotRows`) list trains; upstream's matrix
 * lists the *vehicles inside* them, which is what makes its sell / sell-chain /
 * drag-reorder gestures mean different things. At consist granularity "sell"
 * and "sell chain" are the same button and a drag can only join whole trains,
 * so the part level is not a refinement here — it is what these three features
 * are about.
 */
export interface DepotPart {
  trainId: number;
  /** Index within `Train.parts`. */
  index: number;
  text: string;
  /** True for the first part of a consist — the row that names the train. */
  isHead: boolean;
}

/** A consist as the part-level matrix sees it. */
export interface DepotConsist {
  id: number;
  label: string;
  inDepot: boolean;
  parts: readonly { name: string }[];
}

/**
 * Flatten the depot's consists into matrix rows, one per part.
 *
 * Only consists actually *in* the depot contribute, matching
 * `BuildDepotVehicleList` (:679) — a train merely homed here but out on the
 * network is not in the depot and cannot have wagons taken off it.
 */
export function depotPartRows(consists: readonly DepotConsist[]): DepotPart[] {
  const out: DepotPart[] = [];
  for (const c of consists) {
    if (!c.inDepot) continue;
    c.parts.forEach((p, i) => {
      out.push({
        trainId: c.id,
        index: i,
        text: i === 0 ? `${c.label} · ${p.name}` : `    ${p.name}`,
        isHead: i === 0,
      });
    });
  }
  return out;
}

/** Row text for the part-level matrix. */
export function depotPartLines(rows: readonly DepotPart[]): string[] {
  return rows.length === 0 ? ['(depot empty)'] : rows.map((r) => r.text);
}

/**
 * R7 (spec 106 §4): the `move_rail_vehicle` payload a matrix drag-and-drop
 * means — `OnDragDrop` on `WID_D_MATRIX` (depot_gui.cpp:1070) reordering via
 * `TrainDepotMoveVehicle`.
 *
 * Returns `null` for a drag that means nothing: off the end of the list, or a
 * row dropped on itself. Rejecting here keeps a no-op command out of the
 * stream entirely — and in a lockstep game every command submitted is a
 * command every peer must execute, so "harmless no-op" is not free.
 *
 * Upstream drags whole *vehicles* within one depot's consist. `dstIndex` is a
 * put-*after* position, matching `moveRailVehicle`'s contract; dropping on the
 * row above a vehicle therefore means "put it there", and dropping on row 0
 * from below is expressed as the only insert-at-front this model allows: it
 * targets index 0 and the sim's put-after lands it second. A true front insert
 * needs upstream's `dest_veh == INVALID` new-train path, which is a different
 * gesture (drag to empty space), not this one.
 */
export function depotDragMove(
  rows: readonly DepotPart[],
  fromRow: number,
  toRow: number,
): { srcTrain: number; srcIndex: number; dstTrain: number; dstIndex: number } | null {
  const from = rows[fromRow];
  const to = rows[toRow];
  if (!from || !to) return null;
  if (fromRow === toRow) return null;
  return {
    srcTrain: from.trainId,
    srcIndex: from.index,
    dstTrain: to.trainId,
    dstIndex: to.index,
  };
}
