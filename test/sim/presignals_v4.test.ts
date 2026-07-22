/**
 * V4 — pre-signals (entry / exit / combo). An entry (or combo) signal is green
 * iff at least one exit/combo signal in the block it faces is green — the
 * signal.cpp follow-set, not the entry signal's own segment occupancy.
 * Maps without entry/combo signals are byte-identical (determinism corpus).
 */

import { describe, expect, it } from 'vitest';
import { GameMap } from '../../src/sim/map';
import { Prices } from '../../src/sim/prices';
import { ClearGround, makeClear } from '../../src/sim/clear';
import { RailBuilder, RailType, Track } from '../../src/sim/rail';
import { SignalManager, SignalType, BlockSignalUpdater, getSignalStateByTrackdir } from '../../src/sim/signals';
import type { Trackdir } from '../../src/sim/trackdir';

const prices = new Prices();

function world() {
  const map = new GameMap(64, 64);
  map.height.fill(2);
  for (let t = 0; t < map.size; t++) makeClear(map, t, ClearGround.Grass, 0);
  const rb = new RailBuilder(map, prices);
  const sm = new SignalManager(map, prices);
  for (let x = 6; x <= 44; x++) rb.buildSingleRail(map.tileXY(x, 10), RailType.Rail, Track.X, true);
  return { map, rb, sm };
}

/** Read the +x-facing (td=8) state of the signal at x — the direction that has
 *  the exit signals ahead of it. */
function stateAt(map: GameMap, x: number): boolean {
  return getSignalStateByTrackdir(map, map.tileXY(x, 10), 8 as Trackdir);
}

describe('V4 pre-signals (entry follows exit)', () => {
  it('entry is green when the exit ahead is green (block free)', () => {
    const { map, sm } = world();
    sm.build(map.tileXY(12, 10), Track.X, SignalType.Entry);
    sm.build(map.tileXY(20, 10), Track.X, SignalType.Exit);
    const upd = new BlockSignalUpdater(map, () => false); // nothing occupied
    upd.updateAll();
    expect(stateAt(map, 20)).toBe(true);  // exit: segment ahead free
    expect(stateAt(map, 12)).toBe(true);  // entry follows the green exit
  });

  it('entry goes red when the exit ahead is red (train beyond it)', () => {
    const { map, sm } = world();
    sm.build(map.tileXY(12, 10), Track.X, SignalType.Entry);
    sm.build(map.tileXY(20, 10), Track.X, SignalType.Exit);
    const occupied = new Set([map.tileXY(24, 10)]); // a train past the exit signal
    const upd = new BlockSignalUpdater(map, (tile) => occupied.has(tile));
    upd.updateAll();
    expect(stateAt(map, 20)).toBe(false); // exit: its segment is occupied
    expect(stateAt(map, 12)).toBe(false); // entry follows the red exit
  });

  it('combo chains propagate (entry → combo → exit)', () => {
    const { map, sm } = world();
    sm.build(map.tileXY(12, 10), Track.X, SignalType.Entry);
    sm.build(map.tileXY(20, 10), Track.X, SignalType.Combo);
    sm.build(map.tileXY(30, 10), Track.X, SignalType.Exit);
    // Free everywhere → exit green → combo green → entry green.
    let upd = new BlockSignalUpdater(map, () => false);
    upd.updateAll();
    expect(stateAt(map, 30)).toBe(true);
    expect(stateAt(map, 20)).toBe(true);
    expect(stateAt(map, 12)).toBe(true);
    // Occupy beyond the final exit → red propagates back through the combo.
    const occupied = new Set([map.tileXY(34, 10)]);
    upd = new BlockSignalUpdater(map, (tile) => occupied.has(tile));
    upd.updateAll();
    expect(stateAt(map, 30)).toBe(false);
    expect(stateAt(map, 20)).toBe(false);
    expect(stateAt(map, 12)).toBe(false);
  });

  it('a plain block signal is unaffected (regression guard)', () => {
    const { map, sm } = world();
    sm.build(map.tileXY(20, 10), Track.X, SignalType.Block);
    const upd = new BlockSignalUpdater(map, () => false);
    upd.updateAll();
    expect(stateAt(map, 20)).toBe(true); // free segment → green, as before
  });
});
