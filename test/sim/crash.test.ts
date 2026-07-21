/**
 * Train crashes / collisions (P4d). Opt-in (enableCrashes): default off is
 * byte-identical (determinism suite). Spec docs/spec/23-crashes.md.
 */

import { beforeEach, describe, expect, it } from 'vitest';
import { Simulation } from '../../src/sim/simulation';
import { saveGame, loadGame } from '../../src/sim/save';
import { ClearGround, makeClear } from '../../src/sim/clear';
import { RailType } from '../../src/sim/rail';
import { resetTrainIds, TrainState, Train } from '../../src/sim/train';
import { resetRvIds } from '../../src/sim/road';

beforeEach(() => {
  resetTrainIds();
  resetRvIds();
});

/** A sim with a depot and two independent locomotives (ids 1, 2). */
function twoTrains(crashes = true): { sim: Simulation; t1: Train; t2: Train; tile: number } {
  resetTrainIds();
  const sim = new Simulation(0x1357, { mapSizeX: 128, mapSizeY: 128 });
  const s = sim.state;
  s.map.height.fill(2);
  for (let t = 0; t < s.map.size; t++) makeClear(s.map, t, ClearGround.Grass, 0);
  const depot = s.map.tileXY(8, 20);
  s.rail.buildDepot(depot, RailType.Rail, 2, s.nextDepotId++, true);
  if (crashes) s.trainManager.enableCrashes(s.seed);
  s.trainManager.buyVehicle(depot, 9); // train 1
  s.trainManager.buyVehicle(depot, 9); // train 2
  const t1 = s.trainManager.trains.get(1)!;
  const t2 = s.trainManager.trains.get(2)!;
  const tile = s.map.tileXY(20, 20);
  return { sim, t1, t2, tile };
}

/** Put both trains onto the same tile, moving. */
function collide(t1: Train, t2: Train, tile: number): void {
  for (const t of [t1, t2]) {
    t.path = [{ tile, td: 0 }]; // Trackdir X (axial) — value irrelevant to the tile test
    t.headPiece = 0;
    t.pieceProgress = 0;
    t.state = TrainState.Moving;
  }
}

describe('train crashes (P4d)', () => {
  it('two trains meeting on a tile both crash; cargo destroyed, crew counted', () => {
    const { sim, t1, t2, tile } = twoTrains();
    t1.cargo = [{ type: 'passengers', amount: 50, sourceStation: 0, loadTick: 0 }];
    collide(t1, t2, tile);
    sim.state.trainManager.tick();
    expect(t1.state).toBe(TrainState.Crashed);
    expect(t2.state).toBe(TrainState.Crashed);
    expect(t1.crashCtr).toBeGreaterThanOrEqual(1);
    expect(t1.cargo.length).toBe(0); // cargo destroyed
    expect(t1.victims).toBeGreaterThanOrEqual(2); // ≥ 2 crew
    expect(t1.victims).toBeLessThanOrEqual(52); // 2 crew + up to 50 pax
  });

  it('default off: overlapping trains do NOT crash', () => {
    const { sim, t1, t2, tile } = twoTrains(false);
    collide(t1, t2, tile);
    sim.state.trainManager.tick();
    expect(t1.crashCtr).toBe(0);
    expect(t2.crashCtr).toBe(0);
    expect(t1.state).not.toBe(TrainState.Crashed);
  });

  it('a crashed train is removed after the animation completes', () => {
    const { sim, t1, t2, tile } = twoTrains();
    collide(t1, t2, tile);
    sim.state.trainManager.tick(); // crash both
    expect(sim.state.trainManager.trains.has(1)).toBe(true);
    // Fast-forward the crash animation past CRASH_ANIM_MAX (4440) + wagon removal.
    t1.crashCtr = 4447; // next tick → 4448 (%32==0) → single part popped → deleted
    sim.state.trainManager.tick();
    expect(sim.state.trainManager.trains.has(1)).toBe(false);
  });

  it('victims are deterministic (dedicated RNG) across identical runs', () => {
    function run(): number {
      const { sim, t1, t2, tile } = twoTrains();
      t1.cargo = [{ type: 'passengers', amount: 200, sourceStation: 0, loadTick: 0 }];
      collide(t1, t2, tile);
      sim.state.trainManager.tick();
      return t1.victims;
    }
    expect(run()).toBe(run());
  });

  it('crash state round-trips through save + continues hash-identical', () => {
    const { sim, t1, t2, tile } = twoTrains();
    t1.cargo = [{ type: 'passengers', amount: 30, sourceStation: 0, loadTick: 0 }];
    collide(t1, t2, tile);
    sim.state.trainManager.tick();
    const loaded = loadGame(saveGame(sim));
    expect(loaded.state.trainManager.crashesEnabled).toBe(true);
    expect(loaded.state.trainManager.trains.get(1)!.crashCtr).toBe(t1.crashCtr);
    expect(loaded.state.trainManager.trains.get(1)!.victims).toBe(t1.victims);
    expect(loaded.hash()).toBe(sim.hash());
    sim.run(100);
    loaded.run(100);
    expect(loaded.hash()).toBe(sim.hash());
  });
});
