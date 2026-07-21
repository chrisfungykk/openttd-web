/**
 * NewGRF → live game wiring (P14h): a loaded GRF's Action 0 train overrides change
 * the roster the sim buys engines from, end-to-end.
 */

import { beforeEach, describe, expect, it } from 'vitest';
import { Simulation } from '../../src/sim/simulation';
import { ClearGround, makeClear } from '../../src/sim/clear';
import { resetTrainIds } from '../../src/sim/train';
import { applyGrfToState } from '../../src/sim/newgrf_apply';

beforeEach(() => resetTrainIds());

const w = (v: number): number[] => [v & 0xff, (v >> 8) & 0xff];
const act0 = (feature: number, numInfo: number, firstId: number, props: number[][]): number[] => [
  0x00,
  feature,
  props.length,
  numInfo,
  firstId & 0xff,
  ...props.flat(),
];
function grf(...payloads: number[][]): Uint8Array {
  const recs = payloads.flatMap((p) => [p.length & 0xff, (p.length >> 8) & 0xff, 0xff, ...p]);
  return new Uint8Array([...recs, 0, 0]);
}

function flatSim(): Simulation {
  const sim = new Simulation(0x99, { mapSizeX: 64, mapSizeY: 64 });
  const s = sim.state;
  s.map.height.fill(2);
  for (let t = 0; t < s.map.size; t++) makeClear(s.map, t, ClearGround.Grass, 0);
  return sim;
}

describe('NewGRF live wiring', () => {
  it('overrides the roster the sim buys from', () => {
    const sim = flatSim();
    const info = applyGrfToState(sim.state, grf(act0(0x00, 1, 0, [[0x09, ...w(222)]])));
    expect(info.disabled).toBe(false);
    expect(sim.state.trainManager.roster[0]!.maxSpeed).toBe(222);
  });

  it('buying an engine uses the overridden spec end-to-end', () => {
    const sim = flatSim();
    const t = sim.state.map.tileXY(10, 10);
    sim.commands.submit({ tick: 0, type: 'build_rail_depot', payload: { tile: t, railtype: 0, dir: 0 } });
    sim.run(1);
    applyGrfToState(sim.state, grf(act0(0x00, 1, 0, [[0x09, ...w(222)]])));
    sim.commands.submit({ tick: 1, type: 'buy_vehicle', payload: { depot: t, engine: 0 } });
    sim.run(2);
    const train = [...sim.state.trainManager.trains.values()][0];
    expect(train).toBeDefined();
    expect(train!.parts[0]!.spec.maxSpeed).toBe(222);
  });

  it('leaves the roster unchanged when the GRF disables itself', () => {
    const sim = flatSim();
    const base = sim.state.trainManager.roster;
    const info = applyGrfToState(sim.state, grf(act0(0x00, 1, 0, [[0x99, 0x00]]))); // unknown prop
    expect(info.disabled).toBe(true);
    expect(sim.state.trainManager.roster).toBe(base);
  });

  it('applies boot-selected GRFs from the Simulation constructor', () => {
    const sim = new Simulation(0x99, {
      mapSizeX: 64,
      mapSizeY: 64,
      grfs: [grf(act0(0x00, 1, 0, [[0x09, ...w(222)]]))],
    });
    expect(sim.state.trainManager.roster[0]!.maxSpeed).toBe(222);
    expect(sim.state.loadedGrfs.length).toBe(1);
  });
});
