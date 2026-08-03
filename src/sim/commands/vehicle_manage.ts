/**
 * Vehicle-management commands (pV) — the GAP_CODE v2 backlog row 2 cluster.
 *
 * Upstream: src/vehicle_cmd.cpp (CmdRenameVehicle / CmdChangeServiceInt /
 * CmdMassStartStopVehicle / CmdDepotSellAllVehicles / CmdRefitVehicle),
 * src/train_cmd.cpp:2076 (CmdReverseTrainDirection), src/roadveh_cmd.cpp:362
 * (CmdTurnRoadVeh). Spec: docs/spec/35-vehicle-management.md §8.
 *
 * Every command here is command-created, so nothing in the pinned determinism
 * corpus issues one and the replay hashes stay byte-identical.
 */

import { registerCommand } from '../command';

/** `MAX_LENGTH_VEHICLE_NAME_CHARS` (vehicle_type.h) — characters, not bytes. */
const MAX_LENGTH_VEHICLE_NAME_CHARS = 32;

/** Payload `kind`, defaulting to train for symmetry with the UI-I5 commands. */
function kindOf(cmd: { payload: Record<string, number | string> }): string {
  return String(cmd.payload['kind'] ?? 'train');
}

export function registerVehicleManageCommands(): void {
  // CmdRenameVehicle (vehicle_cmd.cpp:1078) — spec §1.
  registerCommand('vehicle_rename', (state, cmd) => {
    const id = Number(cmd.payload['id']);
    const name = String(cmd.payload['name'] ?? '');
    switch (kindOf(cmd)) {
      case 'road': state.roadVehicles.renameRv(id, name); break;
      case 'ship': state.waterAir.renameShip(id, name); break;
      case 'air': state.waterAir.renameAircraft(id, name); break;
      default: state.trainManager.renameTrain(id, name);
    }
  });

  // CmdRenameDepot (depot_cmd.cpp) — K2. Shared depot-id space across
  // rail/road/water, so no `kind` payload is needed.
  registerCommand('rename_depot', (state, cmd) => {
    state.renameDepot(Number(cmd.payload['id']), String(cmd.payload['name'] ?? ''));
  });

  // CmdRenameEngine (engine.cpp:1180-1225) — K2.
  registerCommand('rename_engine', (state, cmd) => {
    state.renameEngine(kindOf(cmd), Number(cmd.payload['id']), String(cmd.payload['name'] ?? ''));
  });

  /**
   * `CmdRenameVehicle` (vehicle_cmd.cpp) — Q10.
   *
   * Q6 wired a Rename button on the depot window to this command and the
   * command **did not exist**: the click submitted a type nothing handled, and
   * a submitted-but-unhandled command is silently dropped rather than raising.
   * Found by the Q10 gap-doc re-audit, which greps for every command name the
   * docs claim rather than trusting the claim — this is the row that audit
   * exists for.
   *
   * An empty name clears the custom one, as every other rename here does.
   */
  registerCommand('rename_vehicle', (state, cmd) => {
    const kind = kindOf(cmd);
    const id = Number(cmd.payload['id']);
    const name = String(cmd.payload['name'] ?? '');
    const v = kind === 'road' ? state.roadVehicles.vehicles.get(id)
      : kind === 'ship' ? state.waterAir.ships.get(id)
      : kind === 'air' ? state.waterAir.aircraft.get(id)
      : state.trainManager.trains.get(id);
    if (!v) return;
    if (name === '') { v.name = ''; return; }
    if ([...name].length >= MAX_LENGTH_VEHICLE_NAME_CHARS) return;
    v.name = name;
  });

  // CmdChangeServiceInt (vehicle_cmd.cpp:1116) — spec §2.
  registerCommand('vehicle_service_int', (state, cmd) => {
    const id = Number(cmd.payload['id']);
    const interval = Number(cmd.payload['interval'] ?? 0);
    const custom = Number(cmd.payload['custom'] ?? 1) !== 0;
    const percent = Number(cmd.payload['percent'] ?? 0) !== 0;
    switch (kindOf(cmd)) {
      case 'road': state.roadVehicles.setServiceInterval(id, interval, custom, percent); break;
      case 'ship': state.waterAir.setShipServiceInterval(id, interval, custom, percent); break;
      case 'air': state.waterAir.setAircraftServiceInterval(id, interval, custom, percent); break;
      default: state.trainManager.setServiceInterval(id, interval, custom, percent);
    }
  });

  // CmdMassStartStopVehicle (vehicle_cmd.cpp:666) — spec §3. `tile` present ⇒
  // depot mode; absent ⇒ list-window mode (every vehicle of that kind).
  registerCommand('vehicle_mass_start_stop', (state, cmd) => {
    const start = Number(cmd.payload['start'] ?? 1) !== 0;
    const tile = cmd.payload['tile'] !== undefined ? Number(cmd.payload['tile']) : undefined;
    switch (kindOf(cmd)) {
      case 'road': state.roadVehicles.massStartStop(start, tile); break;
      case 'ship': state.waterAir.massStartStopShips(start); break;
      case 'air': state.waterAir.massStartStopAircraft(start); break;
      default: state.trainManager.massStartStop(start, tile);
    }
  });

  // CmdDepotSellAllVehicles (vehicle_cmd.cpp:700) — spec §4. Rail + road depots.
  registerCommand('depot_sell_all', (state, cmd) => {
    const tile = Number(cmd.payload['tile']);
    const res = kindOf(cmd) === 'road'
      ? state.roadVehicles.depotSellAll(tile)
      : state.trainManager.depotSellAll(tile);
    if (res.sold > 0) state.money += res.refund;
  });

  // CmdReverseTrainDirection (train_cmd.cpp:2076) — spec §5.
  registerCommand('train_reverse', (state, cmd) => {
    state.trainManager.reverseTrain(Number(cmd.payload['id']));
  });

  // CmdTurnRoadVeh (roadveh_cmd.cpp:362) — spec §6.
  registerCommand('rv_turn', (state, cmd) => {
    state.roadVehicles.turnRv(Number(cmd.payload['id']));
  });

  // CmdRefitVehicle (vehicle_cmd.cpp:493) — spec §7. Aircraft carry fixed
  // pax+mail capacity in our model (no cargo slot to refit) — documented gap.
  registerCommand('vehicle_refit', (state, cmd) => {
    const id = Number(cmd.payload['id']);
    const cargo = String(cmd.payload['cargo'] ?? '');
    const res = kindOf(cmd) === 'road'
      ? state.roadVehicles.refitRv(id, cargo)
      : kindOf(cmd) === 'ship'
        ? state.waterAir.refitShip(id, cargo)
        : state.trainManager.refitTrain(id, cargo);
    if (res.ok) state.spend(res.cost);
  });
}
