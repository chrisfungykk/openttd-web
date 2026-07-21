/**
 * Save/load: round-trip hash-identical (P13 gate).
 */

import { beforeEach, describe, expect, it } from 'vitest';
import { deflateSync, strToU8 } from 'fflate';
import { Simulation } from '../../src/sim/simulation';
import { ClearGround, makeClear } from '../../src/sim/clear';
import { saveGame, loadGame } from '../../src/sim/save';
import { RailType, Track } from '../../src/sim/rail';
import { resetTrainIds } from '../../src/sim/train';
import { resetRvIds } from '../../src/sim/road';
import { resetWaterAirIds } from '../../src/sim/watervehicles';
import { ClearGround as CG, makeClear as mc } from '../../src/sim/clear';
import { applyGrfToState } from '../../src/sim/newgrf_apply';

// Minimal Action-0 GRF builder (same shape as newgrf_apply.test.ts).
const gw = (v: number): number[] => [v & 0xff, (v >> 8) & 0xff];
const gact0 = (feature: number, numInfo: number, firstId: number, props: number[][]): number[] => [
  0x00, feature, props.length, numInfo, firstId & 0xff, ...props.flat(),
];
function gGrf(...payloads: number[][]): Uint8Array {
  const recs = payloads.flatMap((p) => [p.length & 0xff, (p.length >> 8) & 0xff, 0xff, ...p]);
  return new Uint8Array([...recs, 0, 0]);
}
// GRF that overrides rail engine 0's max speed to 222.
const speedGrf = () => gGrf(gact0(0x00, 1, 0, [[0x09, ...gw(222)]]));

beforeEach(() => {
  resetTrainIds();
  resetRvIds();
  resetWaterAirIds();
});

function buildScenario(): Simulation {
  const sim = new Simulation(0x1357, { mapSizeX: 128, mapSizeY: 128 });
  const s = sim.state;
  s.map.height.fill(2);
  for (let t = 0; t < s.map.size; t++) makeClear(s.map, t, ClearGround.Grass, 0);
  const m = s.map;
  const depot = m.tileXY(8, 20);
  s.rail.buildDepot(depot, RailType.Rail, 2, s.nextDepotId++, true);
  const stA = s.stationManager.build(10, 20, 0, 1, 3, RailType.Rail, true);
  const stB = s.stationManager.build(40, 20, 0, 1, 3, RailType.Rail, true);
  s.rail.buildSingleRail(m.tileXY(9, 20), RailType.Rail, Track.X, true);
  for (let x = 13; x <= 39; x++) s.rail.buildSingleRail(m.tileXY(x, 20), RailType.Rail, Track.X, true);
  s.cargoGenerators.push({ stationId: stA.stationId!, cargo: 'coal', amountPerDay: 100 });
  s.townManager.foundTown(m.tileXY(80, 80));
  s.industryManager.build('coal_mine', 60, 60);
  sim.commands.submit({ tick: 0, type: 'buy_vehicle', payload: { depot, engine: 9 } });
  sim.commands.submit({ tick: 1, type: 'buy_vehicle', payload: { depot, engine: 29, train: 1 } });
  sim.commands.submit({ tick: 200, type: 'set_orders', payload: { train: 1, orders: `s:${stA.stationId};s:${stB.stationId}` } });
  sim.run(5000);
  return sim;
}

describe('save/load', () => {
  it('round-trip is hash-identical (gate)', () => {
    const sim = buildScenario();
    const hashBefore = sim.hash();

    const bytes = saveGame(sim);
    expect(bytes.length).toBeGreaterThan(100);

    resetTrainIds(); // loader restores explicit ids; allocator reset irrelevant
    const loaded = loadGame(bytes);
    expect(loaded.hash()).toBe(hashBefore);
  });

  it('loaded game continues deterministically like the original', () => {
    const sim = buildScenario();
    const bytes = saveGame(sim);

    resetTrainIds();
    const loaded = loadGame(bytes);

    sim.run(3000);
    loaded.run(3000);
    expect(loaded.hash()).toBe(sim.hash());
  });

  it('rejects wrong version', () => {
    const bad = deflateSync(strToU8(JSON.stringify({ version: 999 })));
    expect(() => loadGame(bad)).toThrow(/unsupported save version/);
  });

  it('save is compressed (smaller than raw map)', () => {
    const sim = buildScenario();
    const bytes = saveGame(sim);
    // Raw map alone = 128×128×12 bytes ≈ 196k; flat world compresses hard
    expect(bytes.length).toBeLessThan(60000);
  });

  it('preserves loaded-NewGRF roster overrides across save/load', () => {
    const sim = new Simulation(0x246, { mapSizeX: 64, mapSizeY: 64 });
    const s = sim.state;
    s.map.height.fill(2);
    for (let t = 0; t < s.map.size; t++) mc(s.map, t, CG.Grass, 0);
    const depot = s.map.tileXY(10, 10);
    sim.commands.submit({ tick: 0, type: 'build_rail_depot', payload: { tile: depot, railtype: 0, dir: 0 } });
    sim.run(1);
    applyGrfToState(s, speedGrf());
    sim.commands.submit({ tick: 1, type: 'buy_vehicle', payload: { depot, engine: 0 } });
    sim.run(2);
    expect(s.trainManager.roster[0]!.maxSpeed).toBe(222);
    const hashBefore = sim.hash();

    const bytes = saveGame(sim);
    resetTrainIds();
    const loaded = loadGame(bytes);

    // GRF list restored; roster + restored consist use the overridden spec.
    expect(loaded.state.loadedGrfs.length).toBe(1);
    expect(loaded.state.trainManager.roster[0]!.maxSpeed).toBe(222);
    const train = [...loaded.state.trainManager.trains.values()][0];
    expect(train!.parts[0]!.spec.maxSpeed).toBe(222);
    // Round-trip stays hash-identical.
    expect(loaded.hash()).toBe(hashBefore);
  });
});
