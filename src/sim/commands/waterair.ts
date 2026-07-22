/**
 * Ship + aircraft commands.
 */

import { registerCommand } from '../command';

export function registerWaterAirCommands(): void {
  registerCommand('build_dock', (state, cmd) => {
    const res = state.waterAir.buildDock(Number(cmd.payload['tile']));
    if (res.ok) state.money -= res.cost;
  });

  registerCommand('build_airport', (state, cmd) => {
    const res = state.waterAir.buildAirport(
      Number(cmd.payload['x']),
      Number(cmd.payload['y']),
      Number(cmd.payload['type'] ?? 0),
    );
    if (res.ok) state.money -= res.cost;
  });

  registerCommand('buy_ship', (state, cmd) => {
    const res = state.waterAir.buyShip(Number(cmd.payload['dock']), Number(cmd.payload['engine']));
    if (res.ok) state.money -= res.cost;
  });

  registerCommand('buy_aircraft', (state, cmd) => {
    const res = state.waterAir.buyAircraft(Number(cmd.payload['airport']), Number(cmd.payload['engine']));
    if (res.ok) state.money -= res.cost;
  });

  registerCommand('set_ship_stops', (state, cmd) => {
    const stops = String(cmd.payload['stops'] ?? '').split(';').filter(Boolean).map(Number);
    state.waterAir.setShipStops(Number(cmd.payload['ship']), stops);
  });

  registerCommand('set_aircraft_stops', (state, cmd) => {
    const stops = String(cmd.payload['stops'] ?? '').split(';').filter(Boolean).map(Number);
    state.waterAir.setAircraftStops(Number(cmd.payload['plane']), stops);
  });
}
