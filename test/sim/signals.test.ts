/**
 * Signal encoding, block logic, PBS reservations, junction scenarios.
 */

import { beforeEach, describe, expect, it } from 'vitest';
import { GameMap, TileType } from '../../src/sim/map';
import { Prices } from '../../src/sim/prices';
import { ClearGround, makeClear } from '../../src/sim/clear';
import { RailBuilder, RailType, Track, TrackBits } from '../../src/sim/rail';
import {
  SignalManager, SignalType, getPresentSignals, getReservedTrackBits,
  getSignalStateByTrackdir, getSignalType, hasSignalOnTrack, setReservedTrackBits,
  tryReserveTrack, hasSignals,
} from '../../src/sim/signals';
import { TrainManager, TrainState, resetTrainIds } from '../../src/sim/train';

const prices = new Prices();

function railWorld(): { map: GameMap; rb: RailBuilder; sm: SignalManager } {
  const map = new GameMap(64, 64);
  map.height.fill(2);
  for (let t = 0; t < map.size; t++) makeClear(map, t, ClearGround.Grass, 0);
  return { map, rb: new RailBuilder(map, prices), sm: new SignalManager(map, prices) };
}

beforeEach(() => resetTrainIds());

describe('signal encoding (rail_map.h fixtures)', () => {
  it('build stores type + present bits; remove reverts tile', () => {
    const { map, rb, sm } = railWorld();
    const t = map.tileXY(10, 10);
    rb.buildSingleRail(t, RailType.Rail, Track.X, true);
    const res = sm.build(t, Track.X, SignalType.Block);
    expect(res.ok).toBe(true);
    expect(res.cost).toBe(prices.computeBase(65));
    expect(hasSignals(map, t)).toBe(true);
    expect(hasSignalOnTrack(map, t, Track.X)).toBe(true);
    expect(getSignalType(map, t, Track.X)).toBe(SignalType.Block);
    expect(getPresentSignals(map, t)).toBe(0xc); // both dirs on X

    const rem = sm.remove(t, Track.X);
    expect(rem.ok).toBe(true);
    expect(hasSignals(map, t)).toBe(false);
    expect(map.getTileType(t)).toBe(TileType.Railway);
  });

  it('rejects signals on overlapping tracks', () => {
    const { map, rb, sm } = railWorld();
    const t = map.tileXY(10, 10);
    rb.buildSingleRail(t, RailType.Rail, Track.X, true);
    rb.buildSingleRail(t, RailType.Rail, Track.Y, true);
    expect(sm.build(t, Track.X, SignalType.Block).ok).toBe(false);
  });
});

describe('reservations (rail_map.h:194-232 exact encoding)', () => {
  it('round-trips single track and parallel pair', () => {
    const { map, rb } = railWorld();
    const t = map.tileXY(10, 10);
    rb.buildSingleRail(t, RailType.Rail, Track.Upper, true);
    rb.buildSingleRail(t, RailType.Rail, Track.Lower, true);

    setReservedTrackBits(map, t, TrackBits.Upper);
    expect(getReservedTrackBits(map, t)).toBe(TrackBits.Upper);
    setReservedTrackBits(map, t, TrackBits.Horz);
    expect(getReservedTrackBits(map, t)).toBe(TrackBits.Horz);
    setReservedTrackBits(map, t, TrackBits.None);
    expect(getReservedTrackBits(map, t)).toBe(TrackBits.None);
  });

  it('tryReserveTrack refuses crossing reservations', () => {
    const { map, rb } = railWorld();
    const t = map.tileXY(10, 10);
    rb.buildSingleRail(t, RailType.Rail, Track.X, true);
    rb.buildSingleRail(t, RailType.Rail, Track.Y, true);
    expect(tryReserveTrack(map, t, Track.X)).toBe(true);
    expect(tryReserveTrack(map, t, Track.Y)).toBe(false); // crossing
    expect(tryReserveTrack(map, t, Track.X)).toBe(false); // already
  });
});

describe('block signals + trains', () => {
  function line(mapWorld: ReturnType<typeof railWorld>, y: number, x0: number, x1: number): void {
    for (let x = x0; x <= x1; x++) {
      mapWorld.rb.buildSingleRail(mapWorld.map.tileXY(x, y), RailType.Rail, Track.X, true);
    }
  }

  it('two trains on one line: follower waits at red block signal', () => {
    const w = railWorld();
    const { map, rb, sm } = w;
    const d1 = map.tileXY(5, 10);
    const d2 = map.tileXY(40, 10);
    rb.buildDepot(d1, RailType.Rail, 2, 1, true);
    rb.buildDepot(d2, RailType.Rail, 0, 2, true);
    line(w, 10, 6, 39);
    // Block signals every 8 tiles
    for (const x of [12, 20, 28, 36]) {
      expect(sm.build(map.tileXY(x, 10), Track.X, SignalType.Block).ok).toBe(true);
    }

    const tm = new TrainManager(map, prices);
    const b1 = tm.buyVehicle(d1, 9);
    const b2 = tm.buyVehicle(d1, 9, undefined);
    expect(tm.startTrain(b1.trainId!, d2)).toBe(true);
    // Let first train get ahead
    for (let i = 0; i < 200; i++) tm.tick();
    expect(tm.startTrain(b2.trainId!, d2)).toBe(true);

    const t1 = tm.trains.get(b1.trainId!)!;
    const t2 = tm.trains.get(b2.trainId!)!;

    let sawFollowerHeld = false;
    for (let i = 0; i < 6000; i++) {
      tm.tick();
      if (t2.state === TrainState.Moving && t2.speed.curSpeed === 0 && t1.state === TrainState.Moving) {
        sawFollowerHeld = true;
      }
      if (t1.state === TrainState.InDepot && t2.state === TrainState.InDepot) break;
    }
    expect(t1.state).toBe(TrainState.InDepot);
    expect(t2.state).toBe(TrainState.InDepot);
    expect(sawFollowerHeld).toBe(true); // signal actually held the follower
  });

  it('PBS signals: reservation grants exactly one train passage', () => {
    const w = railWorld();
    const { map, rb, sm } = w;
    const d1 = map.tileXY(5, 10);
    const d2 = map.tileXY(40, 10);
    rb.buildDepot(d1, RailType.Rail, 2, 1, true);
    rb.buildDepot(d2, RailType.Rail, 0, 2, true);
    line(w, 10, 6, 39);
    for (const x of [12, 26]) {
      expect(sm.build(map.tileXY(x, 10), Track.X, SignalType.Pbs).ok).toBe(true);
    }

    const tm = new TrainManager(map, prices);
    const b1 = tm.buyVehicle(d1, 9);
    tm.startTrain(b1.trainId!, d2);
    const t1 = tm.trains.get(b1.trainId!)!;

    let reservedSeen = false;
    for (let i = 0; i < 6000 && t1.state === TrainState.Moving; i++) {
      tm.tick();
      // check some middle tile got reserved while train approaches
      if (getReservedTrackBits(map, map.tileXY(15, 10)) !== TrackBits.None) reservedSeen = true;
    }
    expect(t1.state).toBe(TrainState.InDepot);
    expect(reservedSeen).toBe(true);
    // All reservations released after arrival
    for (let x = 6; x <= 39; x++) {
      expect(getReservedTrackBits(map, map.tileXY(x, 10))).toBe(TrackBits.None);
    }
  });

  it('block signal state flips red when segment occupied, green after', () => {
    const w = railWorld();
    const { map, rb, sm } = w;
    const d1 = map.tileXY(5, 10);
    const d2 = map.tileXY(30, 10);
    rb.buildDepot(d1, RailType.Rail, 2, 1, true);
    rb.buildDepot(d2, RailType.Rail, 0, 2, true);
    line(w, 10, 6, 29);
    const sigTile = map.tileXY(10, 10);
    sm.build(sigTile, Track.X, SignalType.Block);

    const tm = new TrainManager(map, prices);
    const b = tm.buyVehicle(d1, 9);
    tm.startTrain(b.trainId!, d2);
    const train = tm.trains.get(b.trainId!)!;

    // Initially (before train passes the signal): segment beyond has the...
    // train hasn't passed yet; tick until train is beyond signal
    let sawRed = false;
    for (let i = 0; i < 6000 && train.state === TrainState.Moving; i++) {
      tm.tick();
      // Signal along X_SW (td 8) guards the segment toward d2
      if (!getSignalStateByTrackdir(map, sigTile, 8)) sawRed = true;
    }
    expect(sawRed).toBe(true);
    // After arrival: segment free → green again
    tm.signalsDirty = true;
    tm.tick();
    expect(getSignalStateByTrackdir(map, sigTile, 8)).toBe(true);
  });
});
