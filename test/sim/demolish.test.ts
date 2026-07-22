/**
 * Generic demolish oracles (B2). Per-tile-type dispatch: clear/trees, own rail/
 * road (refund), house (local-authority permission + rating penalty), industries
 * protected. Spec docs/spec/31-build-tools.md §8.
 */
import { describe, it, expect } from 'vitest';
import { Simulation } from '../../src/sim';
import { ClearGround, makeClear } from '../../src/sim/clear';
import { makeHouseTile } from '../../src/sim/town';
import { TileType } from '../../src/sim/map';

function flatSim(): Simulation {
  const sim = new Simulation(1);
  const m = sim.state.map;
  m.height.fill(2);
  for (let t = 0; t < m.size; t++) makeClear(m, t, ClearGround.Grass, 0);
  sim.state.money = 5_000_000;
  return sim;
}

function run(sim: Simulation, type: string, payload: Record<string, number>): void {
  sim.commands.submit({ tick: sim.state.tick, type, payload });
  sim.commands.runTick(sim.state, sim.state.tick);
}

describe('demolish', () => {
  it('clears a rail line back to non-railway', () => {
    const sim = flatSim();
    const m = sim.state.map;
    run(sim, 'build_rail_line', { start: m.tileXY(5, 5), end: m.tileXY(8, 5), track: 0 });
    for (let x = 5; x <= 8; x++) run(sim, 'demolish', { tile: m.tileXY(x, 5) });
    for (let x = 5; x <= 8; x++) {
      expect(m.getTileType(m.tileXY(x, 5))).not.toBe(TileType.Railway);
    }
  });

  it('clears a road line', () => {
    const sim = flatSim();
    const m = sim.state.map;
    run(sim, 'build_long_road', { start: m.tileXY(5, 10), end: m.tileXY(9, 10) });
    for (let x = 5; x <= 9; x++) run(sim, 'demolish', { tile: m.tileXY(x, 10) });
    for (let x = 5; x <= 9; x++) {
      expect(m.getTileType(m.tileXY(x, 10))).not.toBe(TileType.Road);
    }
  });

  it('clears a grass tile (grass clear is free, never a gain)', () => {
    const sim = flatSim();
    const m = sim.state.map;
    const before = sim.state.money;
    run(sim, 'demolish', { tile: m.tileXY(30, 30) });
    expect(m.getTileType(m.tileXY(30, 30))).toBe(TileType.Clear);
    expect(sim.state.money).toBeLessThanOrEqual(before);
  });

  it('demolishes a house only when the local authority permits it', () => {
    const sim = flatSim();
    const m = sim.state.map;
    const town = sim.state.townManager.foundTown(m.tileXY(20, 20));
    expect(town).toBeTruthy();
    const ht = m.tileXY(20, 22);
    makeHouseTile(m, ht, town!.id, 0);
    expect(m.getTileType(ht)).toBe(TileType.House);

    // Rating below the removal penalty → the authority refuses; house stays.
    town!.ratings.set(1, 10);
    run(sim, 'demolish', { tile: ht });
    expect(m.getTileType(ht)).toBe(TileType.House);

    // Good rating → demolition allowed.
    town!.ratings.set(1, 800);
    run(sim, 'demolish', { tile: ht });
    expect(m.getTileType(ht)).not.toBe(TileType.House);
    // …and the rating dropped by the removal penalty.
    expect(sim.state.townManager.getRating(town!, 1)).toBeLessThan(800);
  });
});
