/**
 * Disasters K6: the eight disaster-vehicle state machines + coal-mine
 * subsidence, wired through `DisasterHooks`. Spec: docs/spec/84-disasters.md.
 *
 * Unit-level (mirrors test/sim/industry_open_v.test.ts's opt-in-subsystem
 * shape): a bare GameMap (disasters.ts never reads tile type, only hooks) and
 * a hand-built DisasterHooks test double. `(m as any).spawn(...)` bypasses TS
 * privacy to spawn a specific kind directly — keeps each FSM's test isolated
 * from the scheduler's own RNG-driven type pick (already covered by
 * disasters.test.ts). Forcing `v.age`/`v.tile` on the public `vehicles` Map is
 * likewise used to jump straight to a transition instead of ticking hundreds
 * of times to get there "naturally".
 */

import { describe, expect, it } from 'vitest';
import { GameMap } from '../../src/sim/map';
import { Randomizer } from '../../src/sim/random';
import {
  DisasterManager,
  DisasterVehicleKind,
  type AttackBehaviour,
  type DisasterHooks,
} from '../../src/sim/disasters';

function rng(seed: number): Randomizer {
  const r = new Randomizer();
  r.setSeed(seed);
  return r;
}

function mkMap(): GameMap {
  return new GameMap(64, 64);
}

interface MockIndustry {
  id: number;
  tile: number;
  behaviour?: AttackBehaviour;
  subsidence?: boolean;
  townId?: number;
}

/** Hand-built DisasterHooks test double — records every call so tests can
 *  assert on destruction effects (clearing, crashes, news) directly. */
class MockHooks implements DisasterHooks {
  airportTile: number | undefined = undefined;
  water = new Set<number>();
  clearish = new Set<number>();
  cleared: number[] = [];
  rvs = new Map<number, number>(); // id -> tile
  crashedRvs = new Set<number>();
  crashCalls: Array<{ id: number; randomDraw: number }> = [];
  breakdownCalls: Array<{ tile: number; radius: number }> = [];
  industries: MockIndustry[] = [];
  bigUfoTargets: number[] = [];
  news: Array<{ ref: number | undefined; text: string }> = [];

  findAirportTile = (): number | undefined => this.airportTile;
  isWaterTile = (tile: number): boolean => this.water.has(tile);
  isClearOrTreesTile = (tile: number): boolean => this.clearish.has(tile);
  clearTile = (tile: number): void => {
    this.clearish.delete(tile);
    this.cleared.push(tile);
  };
  listRoadVehicles = (): Array<{ id: number; tile: number }> =>
    [...this.rvs.entries()].filter(([id]) => !this.crashedRvs.has(id)).map(([id, tile]) => ({ id, tile }));
  roadVehicleTile = (id: number): number | undefined => (this.crashedRvs.has(id) ? undefined : this.rvs.get(id));
  crashRoadVehicle = (id: number, randomDraw: number): { tile: number; victims: number } | undefined => {
    this.crashCalls.push({ id, randomDraw });
    if (this.crashedRvs.has(id) || !this.rvs.has(id)) return undefined;
    this.crashedRvs.add(id);
    return { tile: this.rvs.get(id)!, victims: (randomDraw % 5) + 1 };
  };
  breakdownRoadVehiclesNear = (tile: number, radiusTiles: number): void => {
    this.breakdownCalls.push({ tile, radius: radiusTiles });
  };
  pickBehaviourIndustry = (
    behaviour: AttackBehaviour,
    chanceHalf: () => boolean,
  ): { id: number; tile: number } | undefined => {
    let found: { id: number; tile: number } | undefined;
    for (const ind of this.industries) {
      if (ind.behaviour !== behaviour) continue;
      if (found === undefined || chanceHalf()) found = { id: ind.id, tile: ind.tile };
    }
    return found;
  };
  industryAtTile = (tile: number, behaviour: AttackBehaviour): number | undefined =>
    this.industries.find((i) => i.tile === tile && i.behaviour === behaviour)?.id;
  industryTownId = (industryId: number): number | undefined =>
    this.industries.find((i) => i.id === industryId)?.townId;
  listBigUfoTargets = (): number[] => this.bigUfoTargets;
  closestTownId = (): number | undefined => 1;
  listSubsidenceCandidates = (): Array<{ industryId: number; tile: number }> =>
    this.industries.filter((i) => i.subsidence).map((i) => ({ industryId: i.id, tile: i.tile }));
  raiseNews = (ref: number | undefined, text: string): void => {
    this.news.push({ ref, text });
  };
}

/** Reach the private spawn dispatcher directly (see file header). */
function spawn(m: DisasterManager, name: string, map: GameMap, hooks: DisasterHooks): void {
  (m as unknown as { spawn: (n: string, mp: GameMap, h: DisasterHooks) => void }).spawn(name, map, hooks);
}

function only(m: DisasterManager) {
  const v = [...m.vehicles.values()];
  expect(v.length).toBe(1);
  return v[0]!;
}

// --- Spawn schedule + year gating (advanceDay) ------------------------------

describe('advanceDay: schedule + year gating', () => {
  it('spawns a year-appropriate disaster once the delay expires', () => {
    const map = mkMap();
    const hooks = new MockHooks();
    const m = new DisasterManager(rng(1));
    m.enabled = true;
    m.delay = 1;
    m.advanceDay(1935, map, hooks); // only zeppeliner available at 1935
    expect(only(m).kind).toBe(DisasterVehicleKind.Zeppeliner);
  });

  it('does nothing before the delay expires', () => {
    const map = mkMap();
    const hooks = new MockHooks();
    const m = new DisasterManager(rng(1));
    m.enabled = true;
    m.delay = 5;
    m.advanceDay(1935, map, hooks);
    expect(m.delay).toBe(4);
    expect(m.vehicles.size).toBe(0);
  });

  it('does nothing when disabled, even past delay expiry', () => {
    const map = mkMap();
    const hooks = new MockHooks();
    const m = new DisasterManager(rng(1));
    m.enabled = false;
    m.delay = 1;
    m.advanceDay(1935, map, hooks);
    expect(m.vehicles.size).toBe(0);
  });

  it('applies coal-mine subsidence synchronously (no vehicle spawned)', () => {
    const map = mkMap();
    const hooks = new MockHooks();
    hooks.industries.push({ id: 42, tile: map.tileXY(10, 10), subsidence: true, townId: 3 });
    for (let t = 0; t < map.size; t++) hooks.clearish.add(t); // whole map clearable
    const m = new DisasterManager(rng(1));
    spawn(m, 'coalMine', map, hooks);
    expect(m.vehicles.size).toBe(0);
    expect(hooks.news).toEqual([{ ref: 3, text: 'A subsidence at a coal mine has been reported' }]);
    expect(hooks.cleared.length).toBeGreaterThan(0);
  });
});

// --- Guard: opt-in, off by default, deterministic replay --------------------

describe('opt-in guard', () => {
  it('advanceTick is a no-op (no RNG draw, no vehicle movement) when disabled', () => {
    const map = mkMap();
    const hooks = new MockHooks();
    const r = rng(1);
    const m = new DisasterManager(r);
    m.enabled = false;
    m.vehicles.set(1, {
      id: 1,
      kind: DisasterVehicleKind.Zeppeliner,
      tile: map.tileXY(5, 0),
      dir: 1,
      state: 0,
      age: 0,
      destTile: map.tileXY(5, 63),
    });
    const before = [...r.state] as [number, number];
    m.advanceTick(map, hooks);
    expect(r.state).toEqual(before);
    expect(m.vehicles.get(1)!.tile).toBe(map.tileXY(5, 0)); // untouched
  });

  it('produces zero vehicles across many days when disabled (default off)', () => {
    const map = mkMap();
    const hooks = new MockHooks();
    const m = new DisasterManager(rng(2));
    m.enabled = false;
    for (let day = 0; day < 3000; day++) m.advanceDay(1980, map, hooks);
    expect(m.vehicles.size).toBe(0);
  });

  it('is deterministic for a given seed across an enabled multi-day, multi-tick replay', () => {
    const run = (): unknown => {
      const map = mkMap();
      const hooks = new MockHooks();
      for (let i = 0; i < map.sizeX; i++) hooks.water.add(map.tileXY(i, 0));
      hooks.airportTile = map.tileXY(30, 20);
      hooks.industries.push({ id: 1, tile: map.tileXY(40, 5), behaviour: 'airplane', townId: 9 });
      const m = new DisasterManager(rng(0x77));
      m.enabled = true;
      for (let day = 0; day < 200; day++) {
        m.advanceDay(1980, map, hooks);
        for (let t = 0; t < 5; t++) m.advanceTick(map, hooks);
      }
      return m.serialize();
    };
    expect(run()).toEqual(run());
  });
});

// --- Per-FSM state progression ----------------------------------------------

describe('zeppeliner FSM', () => {
  it('flies to the far edge and despawns silently when no airport exists', () => {
    const map = mkMap();
    const hooks = new MockHooks();
    hooks.airportTile = undefined;
    const m = new DisasterManager(rng(1));
    m.enabled = true;
    spawn(m, 'zeppeliner', map, hooks);
    const v = only(m);
    expect(v.dir).toBe(1); // South
    for (let i = 0; i < map.sizeY + 2 && m.vehicles.size > 0; i++) m.advanceTick(map, hooks);
    expect(m.vehicles.size).toBe(0);
    expect(hooks.news.length).toBe(0);
  });

  it('crashes on arrival at the airport, then despawns after the aftermath hold', () => {
    const map = mkMap();
    const hooks = new MockHooks();
    hooks.airportTile = map.tileXY(5, 10);
    const m = new DisasterManager(rng(1));
    m.enabled = true;
    spawn(m, 'zeppeliner', map, hooks);
    const id = only(m).id;
    for (let i = 0; i < 10; i++) m.advanceTick(map, hooks); // walk south to the airport
    const v = m.vehicles.get(id)!;
    expect(v.tile).toBe(hooks.airportTile);
    expect(v.state).toBe(1); // ZEP_CRASHED
    expect(hooks.news).toEqual([{ ref: undefined, text: 'A zeppelin has crashed on our airport' }]);
    for (let i = 0; i < 10 && m.vehicles.size > 0; i++) m.advanceTick(map, hooks);
    expect(m.vehicles.size).toBe(0);
  });
});

describe('small UFO FSM', () => {
  it('wanders, rerolls up to the limit, locks a road-vehicle target, chases, crashes it, then despawns', () => {
    const map = mkMap();
    const hooks = new MockHooks();
    // Small-UFO spawns wander toward the map centre (32,32); keep the target
    // well inside the 50-tick homing budget (:337: `if (++v.age > 50) ...`)
    // so the chase actually lands instead of timing out mid-flight.
    const rvTile = map.tileXY(30, 30);
    hooks.rvs.set(9, rvTile);
    const m = new DisasterManager(rng(3));
    m.enabled = true;
    spawn(m, 'smallUfo', map, hooks);
    const id = only(m).id;
    const v = m.vehicles.get(id)!;
    // Force straight to "reroll limit reached, arrived at destTile" so the
    // next tick draws a target instead of wandering further.
    v.age = 6;
    v.tile = v.destTile;
    m.advanceTick(map, hooks);
    expect(v.state).toBe(1); // UFO_HOMING
    expect(v.targetId).toBe(9);
    expect(v.destTile).toBe(rvTile);
    // Walk it to the target.
    for (let i = 0; i < 200 && v.state === 1 && m.vehicles.has(id); i++) m.advanceTick(map, hooks);
    expect(hooks.crashCalls.length).toBe(1);
    expect(hooks.crashCalls[0]!.id).toBe(9);
    expect(hooks.news).toEqual([{ ref: rvTile, text: 'A road vehicle has been destroyed by a UFO' }]);
    // Aftermath countdown to despawn.
    for (let i = 0; i < 10 && m.vehicles.size > 0; i++) m.advanceTick(map, hooks);
    expect(m.vehicles.size).toBe(0);
  });

  it('despawns instead of locking on when no road vehicles exist', () => {
    const map = mkMap();
    const hooks = new MockHooks(); // no rvs
    const m = new DisasterManager(rng(3));
    m.enabled = true;
    spawn(m, 'smallUfo', map, hooks);
    const v = only(m);
    v.age = 6;
    v.tile = v.destTile;
    m.advanceTick(map, hooks);
    expect(m.vehicles.size).toBe(0);
  });
});

describe('aircraft FSM (airplane + helicopter share stepAircraft)', () => {
  it('airplane flies east, locks onto an oil refinery, holds, explodes, then flies off the far edge', () => {
    const map = mkMap();
    const hooks = new MockHooks();
    const y = 7;
    hooks.industries.push({ id: 5, tile: map.tileXY(3, y), behaviour: 'airplane', townId: 11 });
    const m = new DisasterManager(rng(4));
    m.enabled = true;
    spawn(m, 'airplane', map, hooks);
    const id = only(m).id;
    let v = m.vehicles.get(id)!;
    expect(map.tileX(v.tile)).toBe(0);
    for (let i = 0; i < 5; i++) m.advanceTick(map, hooks); // step to x=1..5, passes x=3
    v = m.vehicles.get(id)!;
    expect(v.state).toBe(1); // AC_ATTACKING
    expect(v.targetIndustryId).toBe(5);
    for (let i = 0; i < 6 && v.state === 1; i++) m.advanceTick(map, hooks);
    expect(hooks.news).toEqual([{ ref: 11, text: 'An oil refinery has exploded' }]);
    for (let i = 0; i < map.sizeX + 2 && m.vehicles.size > 0; i++) m.advanceTick(map, hooks);
    expect(m.vehicles.size).toBe(0);
  });

  it('helicopter flies west and raises the factory-destroyed text', () => {
    const map = mkMap();
    const hooks = new MockHooks();
    const y = 20;
    hooks.industries.push({ id: 6, tile: map.tileXY(map.sizeX - 4, y), behaviour: 'chopper', townId: 12 });
    const m = new DisasterManager(rng(4));
    m.enabled = true;
    spawn(m, 'helicopter', map, hooks);
    const id = only(m).id;
    expect(map.tileX(m.vehicles.get(id)!.tile)).toBe(map.sizeX - 1);
    for (let i = 0; i < 6; i++) m.advanceTick(map, hooks);
    for (let i = 0; i < 6 && m.vehicles.get(id)!.state === 1; i++) m.advanceTick(map, hooks);
    expect(hooks.news).toEqual([{ ref: 12, text: 'A factory has been destroyed in an explosion' }]);
  });

  it('releases (aftermath, no news) when the target industry vanishes mid-approach', () => {
    const map = mkMap();
    const hooks = new MockHooks();
    hooks.industries.push({ id: 7, tile: map.tileXY(3, 9), behaviour: 'airplane', townId: 1 });
    const m = new DisasterManager(rng(4));
    m.enabled = true;
    spawn(m, 'airplane', map, hooks);
    const id = only(m).id;
    for (let i = 0; i < 5; i++) m.advanceTick(map, hooks);
    expect(m.vehicles.get(id)!.state).toBe(1);
    hooks.industries.length = 0; // industry gone (industryTownId now undefined)
    m.advanceTick(map, hooks);
    expect(m.vehicles.get(id)!.state).toBe(2); // AC_AFTERMATH
    expect(hooks.news.length).toBe(0);
  });

  it('does not spawn when no matching industry exists', () => {
    const map = mkMap();
    const hooks = new MockHooks();
    const m = new DisasterManager(rng(4));
    spawn(m, 'airplane', map, hooks);
    expect(m.vehicles.size).toBe(0);
  });
});

describe('big UFO + destroyer FSM', () => {
  it('wanders, locks a train target, lands (news + breakdown + spawns destroyer), destroyer chases and craters', () => {
    const map = mkMap();
    const hooks = new MockHooks();
    const targetTile = map.tileXY(40, 30);
    hooks.bigUfoTargets = [targetTile];
    for (let t = 0; t < map.size; t++) hooks.clearish.add(t); // crater is clearable
    const m = new DisasterManager(rng(5));
    m.enabled = true;
    spawn(m, 'bigUfo', map, hooks);
    const ufoId = only(m).id;
    const ufo = m.vehicles.get(ufoId)!;
    ufo.age = 6;
    ufo.tile = ufo.destTile;
    m.advanceTick(map, hooks); // draws the (only) target
    expect(ufo.state).toBe(1); // UFO_HOMING
    expect(ufo.destTile).toBe(targetTile);
    for (let i = 0; i < 200 && ufo.state === 1; i++) m.advanceTick(map, hooks);
    expect(ufo.state).toBe(3); // BIG_UFO_LANDED
    expect(hooks.news).toEqual([{ ref: 1, text: 'A giant UFO has landed' }]);
    expect(hooks.breakdownCalls).toEqual([{ tile: targetTile, radius: 12 }]);
    expect(m.vehicles.size).toBe(2); // landed UFO + destroyer
    const destroyer = [...m.vehicles.values()].find((v) => v.kind === DisasterVehicleKind.BigUfoDestroyer)!;
    expect(destroyer.targetId).toBe(ufoId);
    expect(map.tileX(destroyer.tile)).toBe(0);
    for (let i = 0; i < map.sizeX + 2 && m.vehicles.size > 0; i++) m.advanceTick(map, hooks);
    expect(m.vehicles.size).toBe(0); // impact removed both
    expect(hooks.cleared.length).toBeGreaterThan(0); // crater cleared
  });

  it('despawns instead of landing when no train targets exist', () => {
    const map = mkMap();
    const hooks = new MockHooks(); // no bigUfoTargets
    const m = new DisasterManager(rng(5));
    m.enabled = true;
    spawn(m, 'bigUfo', map, hooks);
    const v = only(m);
    v.age = 6;
    v.tile = v.destTile;
    m.advanceTick(map, hooks);
    expect(m.vehicles.size).toBe(0);
  });
});

describe('submarine FSM', () => {
  it('does not spawn on a non-water edge tile', () => {
    const map = mkMap();
    const hooks = new MockHooks(); // no water tiles at all
    const m = new DisasterManager(rng(6));
    spawn(m, 'smallSubmarine', map, hooks);
    expect(m.vehicles.size).toBe(0);
  });

  it('despawns after its lifetime, whether or not it ever moves', () => {
    const map = mkMap();
    const hooks = new MockHooks();
    // All tiles water: it will always be able to move forward (subject to the
    // rare 1/90 chance16I turn), so this exercises both the move and the
    // lifetime cap regardless of which branch fires each tick.
    for (let t = 0; t < map.size; t++) hooks.water.add(t);
    const m = new DisasterManager(rng(6));
    m.enabled = true;
    spawn(m, 'bigSubmarine', map, hooks);
    const id = only(m).id;
    for (let i = 0; i < 201; i++) m.advanceTick(map, hooks);
    expect(m.vehicles.has(id)).toBe(false);
  });

  it('turns direction when the tile ahead is not water', () => {
    const map = mkMap();
    const hooks = new MockHooks();
    // Only the two edge rows are water (spawn always lands on one of them);
    // the interior is dry, so the first step inward always fails and forces
    // a turn regardless of which edge/x the RNG happened to spawn on.
    for (let x = 0; x < map.sizeX; x++) {
      hooks.water.add(map.tileXY(x, 0));
      hooks.water.add(map.tileXY(x, map.sizeY - 1));
    }
    const m = new DisasterManager(rng(6));
    m.enabled = true;
    spawn(m, 'smallSubmarine', map, hooks);
    const v = only(m);
    const startDir = v.dir;
    const startTile = v.tile;
    m.advanceTick(map, hooks);
    expect(v.tile).toBe(startTile); // never moved, no water ahead
    expect(v.dir).not.toBe(startDir); // forced to turn every tick
  });
});

// --- Save/load round-trip ----------------------------------------------------

describe('save/load', () => {
  it('round-trips live vehicles and rng state through serialize/restore', () => {
    const map = mkMap();
    const hooks = new MockHooks();
    hooks.airportTile = map.tileXY(5, 10);
    const m = new DisasterManager(rng(8));
    m.enabled = true;
    spawn(m, 'zeppeliner', map, hooks);
    m.advanceTick(map, hooks);
    const saved = m.serialize()!;
    expect(saved.vehicles.length).toBe(1);

    const m2 = new DisasterManager(rng(999)); // different seed on purpose
    m2.restore(saved);
    expect(m2.serialize()).toEqual(saved);
  });

  it('serializes to undefined when disabled and dormant (old-save compatible)', () => {
    const m = new DisasterManager(rng(1));
    expect(m.serialize()).toBeUndefined();
  });
});
