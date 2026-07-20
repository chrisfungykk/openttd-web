/**
 * AI framework + reference bus AI (P15a). The AI drives the sim purely via
 * commands; it builds a route, earns a profit, and stays replay-deterministic.
 */

import { beforeEach, describe, expect, it } from 'vitest';
import { Simulation } from '../../src/sim/simulation';
import { ClearGround, makeClear } from '../../src/sim/clear';
import { resetRvIds } from '../../src/sim/road';
import { resetTrainIds } from '../../src/sim/train';
import { AiManager, type AiController } from '../../src/ai/manager';
import { BusRouteAi } from '../../src/ai/bus_ai';

beforeEach(() => {
  resetTrainIds();
  resetRvIds();
});

function flatAiSim(controller: AiController): Simulation {
  const sim = new Simulation(0x7777, { mapSizeX: 128, mapSizeY: 128 });
  const s = sim.state;
  s.map.height.fill(2);
  for (let t = 0; t < s.map.size; t++) makeClear(s.map, t, ClearGround.Grass, 0);
  const mgr = new AiManager();
  mgr.add(0, controller);
  sim.ai = mgr;
  return sim;
}

describe('AI framework', () => {
  it('a controller issues commands that reach the queue and execute', () => {
    const sim = new Simulation(0x1);
    const before = sim.state.money;
    sim.ai = new AiManager();
    (sim.ai as AiManager).add(0, {
      tick: (api) => {
        if (api.tick === 74) api.doCommand('increase_loan', {});
      },
    });
    sim.run(80);
    expect(sim.state.money).toBe(before + 10000); // one loan step
  });
});

describe('reference bus AI', () => {
  it('builds a two-stop route with one routed vehicle', () => {
    const sim = flatAiSim(new BusRouteAi());
    sim.run(300); // days 0-2: build, buy, route
    const s = sim.state;
    expect([...s.stationManager.stations.keys()]).toHaveLength(2);
    expect([...s.roadVehicles.vehicles.keys()]).toHaveLength(1);
    const rv = s.roadVehicles.vehicles.get(1)!;
    expect(rv.stops.length).toBeGreaterThan(0);
  });

  it('earns a profit once passengers are available', () => {
    const sim = flatAiSim(new BusRouteAi());
    sim.run(200); // route stood up; station 1 exists
    sim.state.cargoGenerators.push({ stationId: 1, cargo: 'passengers', amountPerDay: 80 });
    sim.run(400);
    const afterCosts = sim.state.money;
    sim.run(15000);
    expect(sim.state.money).toBeGreaterThan(afterCosts);
  });

  it('is replay-deterministic (AI-driven)', () => {
    const run = (): string => {
      resetRvIds();
      resetTrainIds();
      const sim = flatAiSim(new BusRouteAi());
      sim.run(200);
      sim.state.cargoGenerators.push({ stationId: 1, cargo: 'passengers', amountPerDay: 80 });
      sim.run(6000);
      return sim.hash();
    };
    expect(run()).toBe(run());
  });
});
