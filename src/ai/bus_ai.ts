/**
 * Reference bus-route AI — P15a. Stateless, observation-driven: it inspects the
 * world each game day and issues the next command needed to stand up a profitable
 * bus route (the P7-proven geometry). Spec: docs/spec/18-ai-scripting.md.
 */

import { RoadBits } from '../sim/road';
import type { AiController } from './manager';
import type { ScriptApi } from './api';

const DAY_TICKS = 74;

// Route geometry (matches the P7 bus-profit fixture).
const ROAD_Y = 20;
const ROAD_X0 = 8;
const ROAD_X1 = 30;
const DEPOT_X = 8;
const DEPOT_Y = 19;
const STOP_A = 10;
const STOP_B = 28;

export class BusRouteAi implements AiController {
  tick(api: ScriptApi): void {
    // Act once per game day so previous commands have executed before observing.
    if (api.tick % DAY_TICKS !== 0) return;

    const stops = api.stationIds();
    if (stops.length === 0) {
      for (let x = ROAD_X0; x <= ROAD_X1; x++) {
        api.doCommand('build_road', { tile: api.tileXY(x, ROAD_Y), bits: RoadBits.X });
      }
      api.doCommand('build_road_depot', { tile: api.tileXY(DEPOT_X, DEPOT_Y), dir: 1 });
      api.doCommand('build_road', { tile: api.tileXY(DEPOT_X, ROAD_Y), bits: RoadBits.NW });
      api.doCommand('build_bay_stop', { tile: api.tileXY(STOP_A, ROAD_Y), truck: 0, dir: 0 });
      api.doCommand('build_bay_stop', { tile: api.tileXY(STOP_B, ROAD_Y), truck: 0, dir: 0 });
      return;
    }

    const rvs = api.roadVehicleIds();
    if (rvs.length === 0) {
      if (stops.length >= 2) api.doCommand('buy_rv', { depot: api.tileXY(DEPOT_X, DEPOT_Y), engine: 0 });
      return;
    }

    for (const rv of rvs) {
      if (!api.roadVehicleHasStops(rv)) {
        api.doCommand('set_rv_stops', { rv, stops: `${stops[0]};${stops[1]}` });
      }
    }
  }
}
