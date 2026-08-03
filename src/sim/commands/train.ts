/**
 * Train commands: buy/sell vehicles, start train with depot orders.
 * Mirrors upstream CMD_BUILD_VEHICLE / CMD_SELL_VEHICLE / CMD_START_STOP_VEHICLE.
 */

import { registerCommand } from '../command';

export function registerTrainCommands(): void {
  registerCommand('buy_vehicle', (state, cmd) => {
    const res = state.trainManager.buyVehicle(
      Number(cmd.payload['depot']),
      Number(cmd.payload['engine']),
      cmd.payload['train'] !== undefined ? Number(cmd.payload['train']) : undefined,
    );
    if (res.ok) state.spend(res.cost);
  });

  // K3: `backup` (default 0) opts into order_backup.cpp's stash-on-sell.
  registerCommand('sell_train', (state, cmd) => {
    const backup = Number(cmd.payload['backup'] ?? 0) !== 0;
    const res = state.trainManager.sellTrain(Number(cmd.payload['train']), backup);
    if (res.ok) state.money += res.refund;
  });

  registerCommand('start_train', (state, cmd) => {
    state.trainManager.startTrain(Number(cmd.payload['train']), Number(cmd.payload['dest']));
  });

  // UI-I5 vehicle actions (vehicle_cmd.cpp). Command-created ⇒ opt-in by use.
  // `kind` routes across managers (train/road/ship/air); default train for
  // back-compat with the original {train} payload.
  const idOf = (cmd: { payload: Record<string, number | string> }): number =>
    Number(cmd.payload['id'] ?? cmd.payload['train']);

  registerCommand('vehicle_start_stop', (state, cmd) => {
    const id = idOf(cmd);
    switch (String(cmd.payload['kind'] ?? 'train')) {
      case 'road': state.roadVehicles.startStop(id); break;
      case 'ship': state.waterAir.startStopShip(id); break;
      case 'air': state.waterAir.startStopAircraft(id); break;
      default: state.trainManager.startStop(id);
    }
  });

  registerCommand('vehicle_send_to_depot', (state, cmd) => {
    // Train-only in this subset (RV/ship/air use stop lists, not depot orders).
    // R7 (spec 106 §8): `service` distinguishes the vehicle list's "send for
    // servicing" from "send to depot" (DepotCommandFlag::Service,
    // vehicle_cmd.cpp:1032). Absent ⇒ 0 ⇒ the halting order this always sent.
    state.trainManager.sendToDepot(idOf(cmd), Number(cmd.payload['service'] ?? 0) !== 0);
  });

  registerCommand('vehicle_clone', (state, cmd) => {
    const id = idOf(cmd);
    const res = String(cmd.payload['kind'] ?? 'train') === 'road'
      ? state.roadVehicles.cloneRv(id)
      : state.trainManager.cloneTrain(id);
    if (res.ok) state.spend(res.cost);
  });

  // CmdForceTrainProceed (train_cmd.cpp:2168-2185) — K2.
  registerCommand('force_train_proceed', (state, cmd) => {
    state.trainManager.forceProceed(idOf(cmd));
  });

  // R7 (spec 106 §4): sell one part of a consist, or it and everything behind
  // (`WID_D_SELL` / `WID_D_SELL_CHAIN`, depot_gui.cpp:1109). Separate from
  // `sell_train` above, which sells the whole consist.
  registerCommand('sell_rail_vehicle', (state, cmd) => {
    const res = state.trainManager.sellRailVehicle(
      Number(cmd.payload['train']),
      Number(cmd.payload['index']),
      Number(cmd.payload['chain'] ?? 0) !== 0,
    );
    if (res.ok) state.money += res.refund;
  });

  // CmdMoveRailVehicle (train_cmd.cpp:1211-1405) — K2.
  registerCommand('move_rail_vehicle', (state, cmd) => {
    state.trainManager.moveRailVehicle(
      Number(cmd.payload['srcTrain']),
      Number(cmd.payload['srcIndex']),
      Number(cmd.payload['dstTrain'] ?? -1),
      Number(cmd.payload['dstIndex'] ?? -1),
      Number(cmd.payload['moveChain'] ?? 0) !== 0,
    );
  });
}
