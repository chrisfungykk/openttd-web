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

  registerCommand('sell_train', (state, cmd) => {
    const res = state.trainManager.sellTrain(Number(cmd.payload['train']));
    if (res.ok) state.money += res.refund;
  });

  registerCommand('start_train', (state, cmd) => {
    state.trainManager.startTrain(Number(cmd.payload['train']), Number(cmd.payload['dest']));
  });

  // UI-I5 vehicle actions (vehicle_cmd.cpp). Command-created ⇒ opt-in by use.
  registerCommand('vehicle_start_stop', (state, cmd) => {
    state.trainManager.startStop(Number(cmd.payload['train']));
  });

  registerCommand('vehicle_send_to_depot', (state, cmd) => {
    state.trainManager.sendToDepot(Number(cmd.payload['train']));
  });

  registerCommand('vehicle_clone', (state, cmd) => {
    const res = state.trainManager.cloneTrain(Number(cmd.payload['train']));
    if (res.ok) state.spend(res.cost);
  });
}
