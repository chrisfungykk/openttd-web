/**
 * UI-I5 — vehicle actions + settings-as-commands. Start/stop halts a moving
 * train; send-to-depot injects a goto_depot order; clone copies the consist +
 * order list; the settings toggles route through a `set_setting` command
 * (command-stream, replay-deterministic) instead of mutating state directly.
 * All command-created ⇒ the determinism corpus is byte-identical.
 */

import { describe, expect, it, beforeEach } from 'vitest';
import { Simulation } from '../../src/sim/simulation';
import { Train, TrainState, resetTrainIds } from '../../src/sim/train';
import { RAIL_ENGINES, RailVehType } from '../../src/sim/data/rail_engines';
import { makeRailDepot } from '../../src/sim/rail';

beforeEach(() => resetTrainIds());

const LOCO = RAIL_ENGINES.find((e) => e.vehType !== RailVehType.Wagon)!;
const WAGON = RAIL_ENGINES.find((e) => e.vehType === RailVehType.Wagon)!;

describe('UI-I5 start/stop', () => {
  it('halts a moving train and resumes a stopped one', () => {
    const sim = new Simulation(1);
    const t = new Train(0);
    t.addPart(LOCO);
    t.state = TrainState.Moving;
    t.speed.curSpeed = 60;
    sim.state.trainManager.trains.set(t.id, t);

    expect(sim.state.trainManager.startStop(t.id)).toBe(true);
    expect(t.state).toBe(TrainState.Stopped);
    expect(t.speed.curSpeed).toBe(0); // movement halted

    expect(sim.state.trainManager.startStop(t.id)).toBe(true);
    expect(t.state).toBe(TrainState.Moving);
  });

  it('a stopped train is skipped by the tick loop (no movement)', () => {
    const sim = new Simulation(1);
    const t = new Train(0);
    t.addPart(LOCO);
    t.state = TrainState.Stopped;
    t.path = [{ tile: 10, td: 0 }];
    t.headPiece = 0;
    t.pieceProgress = 0;
    sim.state.trainManager.trains.set(t.id, t);
    sim.state.trainManager.tick();
    expect(t.pieceProgress).toBe(0); // never advanced
    expect(t.state).toBe(TrainState.Stopped);
  });
});

describe('UI-I5 send-to-depot', () => {
  it('injects a goto_depot order for the home depot as the current order', () => {
    const t = new Train(7); // home depot tile 7
    t.addPart(LOCO);
    t.orders = [{ type: 'goto_station', tile: 3 }];
    t.currentOrder = 0;
    const sim = new Simulation(1);
    sim.state.trainManager.trains.set(t.id, t);

    expect(sim.state.trainManager.sendToDepot(t.id)).toBe(true);
    expect(t.orders[0]).toEqual({ type: 'goto_depot', tile: 7 });
    expect(t.currentOrder).toBe(0);
    expect(t.orders[1]).toEqual({ type: 'goto_station', tile: 3 }); // original shifted
  });
});

describe('UI-I5 clone', () => {
  it('copies the consist and the order list into a new depot train', () => {
    const sim = new Simulation(1);
    const depot = sim.state.map.tileXY(4, 4);
    makeRailDepot(sim.state.map, depot, 1, 0, 0);
    const tm = sim.state.trainManager;

    const b1 = tm.buyVehicle(depot, LOCO.id);
    expect(b1.ok).toBe(true);
    tm.buyVehicle(depot, WAGON.id, b1.trainId);
    const src = tm.trains.get(b1.trainId!)!;
    src.orders = [{ type: 'goto_station', tile: 2 }, { type: 'goto_depot', tile: depot }];

    const res = tm.cloneTrain(src.id);
    expect(res.ok).toBe(true);
    expect(res.cost).toBeGreaterThan(0);
    const clone = tm.trains.get(res.trainId!)!;
    expect(clone.id).not.toBe(src.id);
    expect(clone.parts.map((p) => p.spec.id)).toEqual(src.parts.map((p) => p.spec.id));
    expect(clone.orders).toEqual(src.orders);
    expect(clone.orders).not.toBe(src.orders); // deep copy
  });
});

describe('UI-I5 settings-as-commands', () => {
  it('set_setting toggles the opt-in flags through the command stream, deterministically', () => {
    const run = (): [boolean, boolean, boolean] => {
      const sim = new Simulation(42);
      sim.commands.submit({ tick: 0, type: 'set_setting', payload: { key: 'breakdowns', value: 1 } });
      sim.commands.submit({ tick: 0, type: 'set_setting', payload: { key: 'townBuilds', value: 1 } });
      sim.commands.submit({ tick: 0, type: 'set_setting', payload: { key: 'airportFsm', value: 1 } });
      sim.commands.runTick(sim.state, 0);
      return [
        sim.state.trainManager.breakdownsEnabled,
        sim.state.townManager.townBuildsEnabled,
        sim.state.waterAir.airportFsmDepthEnabled,
      ];
    };
    expect(run()).toEqual([true, true, true]);
    expect(run()).toEqual([true, true, true]); // replay-deterministic
  });
});
