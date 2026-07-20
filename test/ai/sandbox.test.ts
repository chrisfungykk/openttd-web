/**
 * quickjs AI script sandbox (P15b). A JS AI script, run inside an isolated
 * QuickJS context, drives the sim through the host ScriptApi — building a route
 * and earning a profit exactly like the native controller.
 */

import { beforeEach, describe, expect, it } from 'vitest';
import { Simulation } from '../../src/sim/simulation';
import { ClearGround, makeClear } from '../../src/sim/clear';
import { resetRvIds } from '../../src/sim/road';
import { resetTrainIds } from '../../src/sim/train';
import { AiManager } from '../../src/ai/manager';
import { ScriptSandbox } from '../../src/ai/sandbox';

beforeEach(() => {
  resetTrainIds();
  resetRvIds();
});

function flatSim(): Simulation {
  const sim = new Simulation(0x7777, { mapSizeX: 128, mapSizeY: 128 });
  const s = sim.state;
  s.map.height.fill(2);
  for (let t = 0; t < s.map.size; t++) makeClear(s.map, t, ClearGround.Grass, 0);
  return sim;
}

// RoadBits.X = 10, RoadBits.NW = 1.
const BUS_SCRIPT = `
function tick() {
  if (api.tick % 74 !== 0) return;
  var stops = api.stationIds();
  if (stops.length === 0) {
    for (var x = 8; x <= 30; x++) api.doCommand('build_road', { tile: api.tileXY(x, 20), bits: 10 });
    api.doCommand('build_road_depot', { tile: api.tileXY(8, 19), dir: 1 });
    api.doCommand('build_road', { tile: api.tileXY(8, 20), bits: 1 });
    api.doCommand('build_bay_stop', { tile: api.tileXY(10, 20), truck: 0, dir: 0 });
    api.doCommand('build_bay_stop', { tile: api.tileXY(28, 20), truck: 0, dir: 0 });
    return;
  }
  var rvs = api.roadVehicleIds();
  if (rvs.length === 0) {
    if (stops.length >= 2) api.doCommand('buy_rv', { depot: api.tileXY(8, 19), engine: 0 });
    return;
  }
  for (var i = 0; i < rvs.length; i++) {
    if (!api.roadVehicleHasStops(rvs[i])) {
      api.doCommand('set_rv_stops', { rv: rvs[i], stops: stops[0] + ';' + stops[1] });
    }
  }
}
`;

describe('quickjs script sandbox', () => {
  it('rejects a script without a tick() function', async () => {
    await expect(ScriptSandbox.create('var x = 1;')).rejects.toThrow(/tick/);
  });

  it('a script can read state and issue a command', async () => {
    const sandbox = await ScriptSandbox.create(`function tick() { if (api.tick === 74) api.doCommand('increase_loan', {}); }`);
    const sim = new Simulation(0x1);
    const before = sim.state.money;
    const mgr = new AiManager();
    mgr.add(0, { tick: (api) => sandbox.runTick(api) });
    sim.ai = mgr;
    sim.run(80);
    expect(sim.state.money).toBe(before + 10000);
    sandbox.dispose();
  });

  it('a JS bus-route AI builds a route and earns a profit', async () => {
    const sandbox = await ScriptSandbox.create(BUS_SCRIPT);
    const sim = flatSim();
    const mgr = new AiManager();
    mgr.add(0, { tick: (api) => sandbox.runTick(api) });
    sim.ai = mgr;

    sim.run(200);
    expect([...sim.state.stationManager.stations.keys()]).toHaveLength(2);
    sim.state.cargoGenerators.push({ stationId: 1, cargo: 'passengers', amountPerDay: 80 });
    sim.run(400);
    const afterCosts = sim.state.money;
    sim.run(15000);
    expect(sim.state.money).toBeGreaterThan(afterCosts);
    sandbox.dispose();
  }, 30000);
});
