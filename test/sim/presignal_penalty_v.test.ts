/**
 * Pre-signal pathfinder penalty (V4 follow-on). A red entry/combo signal on a
 * trackdir adds a path cost so the pathfinder routes around it; block/exit/green
 * signals and plain rail add nothing — so a map with no pre-signals (the whole
 * determinism corpus) is byte-identical.
 */

import { describe, expect, it } from 'vitest';
import { GameMap } from '../../src/sim/map';
import { Prices } from '../../src/sim/prices';
import { ClearGround, makeClear } from '../../src/sim/clear';
import { RailBuilder, RailType, Track } from '../../src/sim/rail';
import {
  SignalManager,
  SignalType,
  setSignalStateByTrackdir,
  presignalPathPenalty,
  PRESIGNAL_PATH_PENALTY,
} from '../../src/sim/signals';
import type { Trackdir } from '../../src/sim/trackdir';

const prices = new Prices();
const TD = 8 as Trackdir; // +x-facing

function world() {
  const map = new GameMap(64, 64);
  map.height.fill(2);
  for (let t = 0; t < map.size; t++) makeClear(map, t, ClearGround.Grass, 0);
  const rb = new RailBuilder(map, prices);
  const sm = new SignalManager(map, prices);
  for (let x = 6; x <= 44; x++) rb.buildSingleRail(map.tileXY(x, 10), RailType.Rail, Track.X, true);
  return { map, sm };
}

describe('pre-signal path penalty', () => {
  it('a red entry signal costs, green does not', () => {
    const { map, sm } = world();
    const tile = map.tileXY(12, 10);
    sm.build(tile, Track.X, SignalType.Entry);
    setSignalStateByTrackdir(map, tile, TD, false); // red
    expect(presignalPathPenalty(map, tile, TD)).toBe(PRESIGNAL_PATH_PENALTY);
    setSignalStateByTrackdir(map, tile, TD, true); // green
    expect(presignalPathPenalty(map, tile, TD)).toBe(0);
  });

  it('a red combo signal costs', () => {
    const { map, sm } = world();
    const tile = map.tileXY(14, 10);
    sm.build(tile, Track.X, SignalType.Combo);
    setSignalStateByTrackdir(map, tile, TD, false);
    expect(presignalPathPenalty(map, tile, TD)).toBe(PRESIGNAL_PATH_PENALTY);
  });

  it('block / exit signals and plain rail add nothing', () => {
    const { map, sm } = world();
    const block = map.tileXY(16, 10);
    sm.build(block, Track.X, SignalType.Block);
    setSignalStateByTrackdir(map, block, TD, false);
    expect(presignalPathPenalty(map, block, TD)).toBe(0); // block signal: no penalty

    const exit = map.tileXY(18, 10);
    sm.build(exit, Track.X, SignalType.Exit);
    setSignalStateByTrackdir(map, exit, TD, false);
    expect(presignalPathPenalty(map, exit, TD)).toBe(0);

    expect(presignalPathPenalty(map, map.tileXY(30, 10), TD)).toBe(0); // plain rail
  });
});
