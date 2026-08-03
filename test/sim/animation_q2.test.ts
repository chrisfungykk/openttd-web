/**
 * Q2 (spec 94) — the per-tile animation counter, its three-state tile set, and
 * trigger dispatch.
 *
 * Expected values are `newgrf_animation_base.h:52-149`,
 * `newgrf_animation_type.h:13-33`, `animated_tile.cpp:20-101`,
 * `animated_tile_map.h:19-42`, `tile_map.h:250-266`,
 * `newgrf_industrytiles.cpp:279-286` and `newgrf_station.cpp:903-940`.
 */

import { describe, expect, it } from 'vitest';
import { GameMap } from '../../src/sim/map';
import {
  AnimatedTileSet, AnimatedTileState, AnimationChange, AnimationStatus,
  CALLBACK_FAILED, IndustryAnimationTrigger, STATION_TRIGGER_AREA,
  StationAnimationTrigger, StationTriggerArea, TileAnimationManager,
  animateTile, animationTickDue, applyAnimationChange, changeAnimationFrame,
  getAnimatedTileState, getAnimationFrame, industryTriggerApplies, noAnimation,
  setAnimationFrame, stationTriggerApplies, stationTriggerArea,
  type AnimateTileSpec,
} from '../../src/sim/animation';
import { Simulation } from '../../src/sim';
import { saveGame, loadGame } from '../../src/sim/save';
import { inflateSync, strFromU8 } from 'fflate';

const map = (): GameMap => new GameMap(64, 64);

const spec = (over: Partial<AnimateTileSpec['animation']> = {}, randomAnimation = false): AnimateTileSpec => ({
  animation: { ...noAnimation(), speed: 0, ...over },
  randomAnimation,
});

describe('§2 AnimationInfo defaults (newgrf_animation_type.h:26-33)', () => {
  it('a spec with no animation is NoAnimation = 0xFF at speed 2', () => {
    const a = noAnimation();
    expect(a.status).toBe(AnimationStatus.NoAnimation);
    expect(a.status).toBe(0xff); // not 2 — see the loop-back branch below
    expect(a.speed).toBe(2); // one frame every 4 ticks, not every tick
    expect(a.frames).toBe(0);
  });
});

describe('§1 on-map storage', () => {
  it('the frame is m7, shared across every animated feature (tile_map.h:250)', () => {
    const m = map();
    setAnimationFrame(m, 10, 42);
    expect(m.m7[10]).toBe(42);
    expect(getAnimationFrame(m, 10)).toBe(42);
  });

  it('the frame is a byte', () => {
    const m = map();
    setAnimationFrame(m, 10, 0x1ff);
    expect(getAnimationFrame(m, 10)).toBe(0xff);
  });

  it('the animated state is m6 bits 0-1 and leaves the station type alone', () => {
    const m = map();
    m.m6[10] = 1 << 3; // STATION_TYPE_AIRPORT, as makeAirportTile writes it
    const set = new AnimatedTileSet(m);
    set.add(10);
    expect(getAnimatedTileState(m, 10)).toBe(AnimatedTileState.Animated);
    expect(m.m6[10]! >> 3).toBe(1); // untouched
  });
});

describe('§3 the speed gate (newgrf_animation_base.h:70)', () => {
  it('is a power-of-two tick divisor', () => {
    expect(animationTickDue(0, 0)).toBe(true);
    expect(animationTickDue(1, 0)).toBe(true); // speed 0 = every tick
    expect(animationTickDue(3, 2)).toBe(false);
    expect(animationTickDue(4, 2)).toBe(true); // 2^2 = every 4th tick
  });

  it('clamps the shift to [0, 16] as the callback path does (:62)', () => {
    expect(animationTickDue(0, 99)).toBe(true);
    expect(animationTickDue(1, 99)).toBe(false); // still a 1<<16 divisor, not a wrap
    expect(animationTickDue(0, -5)).toBe(true);
  });

  it('animateTile returns null off-tick, so "nothing happened" is distinguishable', () => {
    expect(animateTile(spec({ speed: 2 }), 0, 3)).toBeNull();
    expect(animateTile(spec({ speed: 2 }), 0, 4)).not.toBeNull();
  });
});

describe('§3 the counter fallback (newgrf_animation_base.h:103-113)', () => {
  it('advances while frame < frames', () => {
    const s = spec({ frames: 3, status: AnimationStatus.NonLooping });
    expect(animateTile(s, 0, 0)!.frame).toBe(1);
    expect(animateTile(s, 2, 0)!.frame).toBe(3);
  });

  it('runs frames+1 frames before deciding — `frame < num_frames`, not `<=`', () => {
    // frames = 3 means frames 0,1,2,3 exist: FOUR. A `<=` here would be an
    // off-by-one nobody would notice for years.
    const s = spec({ frames: 3, status: AnimationStatus.Looping });
    expect(animateTile(s, 2, 0)!.frame).toBe(3); // still advancing
    expect(animateTile(s, 3, 0)!.frame).toBe(0); // now it loops
  });

  it('loops back to 0 only when status is Looping', () => {
    const looping = spec({ frames: 2, status: AnimationStatus.Looping });
    expect(animateTile(looping, 2, 0)).toMatchObject({ frame: 0, stop: false });
  });

  it('a NonLooping spec stops at the end instead of looping', () => {
    const s = spec({ frames: 2, status: AnimationStatus.NonLooping });
    expect(animateTile(s, 2, 0)!.stop).toBe(true);
  });

  it('a NoAnimation spec stops — 0xFF is not Looping, which is the point', () => {
    const s = spec({ frames: 2, status: AnimationStatus.NoAnimation });
    expect(animateTile(s, 2, 0)!.stop).toBe(true);
  });

  it('a frame past the end stops rather than running away', () => {
    const s = spec({ frames: 2, status: AnimationStatus.Looping });
    expect(animateTile(s, 9, 0)!.stop).toBe(true);
  });

  it('reports whether the frame changed (upstream redraws only then)', () => {
    const s = spec({ frames: 4, status: AnimationStatus.Looping });
    expect(animateTile(s, 0, 0)!.changed).toBe(true);
    // A callback that returns the current frame changes nothing.
    expect(animateTile(s, 2, 0, { value: 2 })!.changed).toBe(false);
  });
});

describe('§3 the next-frame callback (newgrf_animation_base.h:78-100)', () => {
  const s = spec({ frames: 4, status: AnimationStatus.Looping });

  it('a plain value jumps to that frame', () => {
    expect(animateTile(s, 0, 0, { value: 3 })).toMatchObject({ frame: 3, stop: false });
  });

  it('0xFF stops the animation', () => {
    expect(animateTile(s, 0, 0, { value: 0xff })!.stop).toBe(true);
  });

  it('0xFE means "use the counter", NOT "frame 0xFE"', () => {
    // The subtle one. A naive `frame = callback & 0xFF` would set 254 here.
    expect(animateTile(s, 1, 0, { value: 0xfe })).toMatchObject({ frame: 2, stop: false });
  });

  it('bits 8-14 are a sound id', () => {
    expect(animateTile(s, 0, 0, { value: (5 << 8) | 2 })!.sound).toBe(5);
    // 7 bits, so bit 15 is not part of it.
    expect(animateTile(s, 0, 0, { value: (0xff << 8) | 2 })!.sound).toBe(0x7f);
  });

  it('CALLBACK_FAILED is the pure-counter path', () => {
    expect(animateTile(s, 1, 0, CALLBACK_FAILED)).toMatchObject({ frame: 2 });
  });
});

describe('§3 ChangeAnimationFrame (newgrf_animation_base.h:131-149)', () => {
  it('reads 0xFE as "start animating", unlike AnimateTile', () => {
    // The same byte means different things in the two functions — the reason
    // they are separate ports rather than one shared decoder.
    expect(changeAnimationFrame({ value: 0xfe })!.change).toBe(AnimationChange.StartAnimating);
    expect(animateTile(spec({ frames: 4 }), 1, 0, { value: 0xfe })!.frame).toBe(2);
  });

  it('has a fourth case AnimateTile does not: 0xFD does nothing', () => {
    expect(changeAnimationFrame({ value: 0xfd })!.change).toBe(AnimationChange.Nothing);
  });

  it('0xFF stops; anything else sets the frame', () => {
    expect(changeAnimationFrame({ value: 0xff })!.change).toBe(AnimationChange.StopAnimating);
    expect(changeAnimationFrame({ value: 7 })).toMatchObject({
      change: AnimationChange.SetFrame, frame: 7,
    });
  });

  it('no callback means no change at all', () => {
    expect(changeAnimationFrame(CALLBACK_FAILED)).toBeNull();
  });

  it('applyAnimationChange routes each case to the map and the set', () => {
    const m = map();
    const set = new AnimatedTileSet(m);
    applyAnimationChange(m, set, 5, changeAnimationFrame({ value: 7 }));
    expect(getAnimationFrame(m, 5)).toBe(7);
    expect(set.has(5)).toBe(true);

    applyAnimationChange(m, set, 5, changeAnimationFrame({ value: 0xff }));
    expect(set.has(5)).toBe(false);

    applyAnimationChange(m, set, 6, changeAnimationFrame({ value: 0xfd }));
    expect(set.has(6)).toBe(false); // Nothing really means nothing
  });
});

describe('§4 the animated-tile set (animated_tile.cpp:20-101)', () => {
  it('adds once — a second add is not a second vector entry', () => {
    const m = map();
    const set = new AnimatedTileSet(m);
    set.add(5);
    set.add(5);
    expect(set.tiles).toEqual([5]);
  });

  it('delete is lazy: the entry stays until the next pass sweeps it', () => {
    const m = map();
    const set = new AnimatedTileSet(m);
    set.add(5);
    set.remove(5);
    expect(set.tiles).toEqual([5]); // still there
    expect(getAnimatedTileState(m, 5)).toBe(AnimatedTileState.Deleted);
    expect(set.has(5)).toBe(false); // but not animating

    set.animateAll(() => {});
    expect(set.tiles).toEqual([]); // swept
    expect(getAnimatedTileState(m, 5)).toBe(AnimatedTileState.None);
  });

  it('re-adding a Deleted tile resurrects its entry rather than duplicating it', () => {
    // This is why `add` pushes only when the prior state was None.
    const m = map();
    const set = new AnimatedTileSet(m);
    set.add(5);
    set.remove(5);
    set.add(5);
    expect(set.tiles).toEqual([5]);
    expect(set.has(5)).toBe(true);
  });

  it('immediate delete removes now, by swap-with-back', () => {
    const m = map();
    const set = new AnimatedTileSet(m);
    set.add(1); set.add(2); set.add(3);
    set.remove(1, true);
    expect(set.tiles).toEqual([3, 2]); // 3 swapped into 1's slot
    expect(getAnimatedTileState(m, 1)).toBe(AnimatedTileState.None);
  });

  it('a tile deleted by its own animate call is handled next pass, not mid-iteration', () => {
    // The reason the sweep is an index walk rather than a filter.
    const m = map();
    const set = new AnimatedTileSet(m);
    set.add(1); set.add(2); set.add(3);
    const visited: number[] = [];
    set.animateAll((t) => { visited.push(t); set.remove(t); });
    expect(visited).toEqual([1, 2, 3]); // every tile got its turn
    // Still present: the iterator had already passed each entry when its
    // animate call marked it Deleted. That is exactly the laziness — the
    // vector is never mutated behind the cursor.
    expect(set.tiles).toEqual([1, 2, 3]);
    for (const t of [1, 2, 3]) expect(set.has(t)).toBe(false);
    // The next pass sweeps all three, including the ones swapped into slot 0.
    set.animateAll(() => {});
    expect(set.tiles).toEqual([]);
  });

  it('the swept-in entry is visited, not skipped', () => {
    const m = map();
    const set = new AnimatedTileSet(m);
    set.add(1); set.add(2); set.add(3);
    set.remove(1); // 3 will be swapped into slot 0
    const visited: number[] = [];
    set.animateAll((t) => visited.push(t));
    expect(visited.sort((a, b) => a - b)).toEqual([2, 3]);
  });

  it('round-trips through serialize/restore', () => {
    const m = map();
    const set = new AnimatedTileSet(m);
    set.add(7); set.add(9);
    const saved = set.serialize();
    const set2 = new AnimatedTileSet(m); // same map: states persist there
    set2.restore(saved);
    expect(set2.tiles).toEqual([7, 9]);
    expect(set2.has(7)).toBe(true);
  });
});

describe('§5 triggers', () => {
  it('an industry-tile trigger is one bit test', () => {
    const a = { ...noAnimation(), triggers: IndustryAnimationTrigger.TileLoop };
    expect(industryTriggerApplies(a, IndustryAnimationTrigger.TileLoop)).toBe(true);
    expect(industryTriggerApplies(a, IndustryAnimationTrigger.CargoReceived)).toBe(false);
  });

  it('a station trigger needs BOTH the cached station mask and the tile spec', () => {
    // Two gates (newgrf_station.cpp:923 then :931) — the cached one exists so
    // an unanimated station costs a single bit test instead of a tile walk.
    const tile = { ...noAnimation(), triggers: StationAnimationTrigger.VehicleArrives };
    expect(stationTriggerApplies(
      StationAnimationTrigger.VehicleArrives, tile, StationAnimationTrigger.VehicleArrives,
    )).toBe(true);
    // Station says no:
    expect(stationTriggerApplies(0, tile, StationAnimationTrigger.VehicleArrives)).toBe(false);
    // Tile says no:
    expect(stationTriggerApplies(
      StationAnimationTrigger.Built, { ...noAnimation(), triggers: 0 }, StationAnimationTrigger.Built,
    )).toBe(false);
  });

  it('the coverage table says how far each trigger reaches', () => {
    expect(STATION_TRIGGER_AREA).toHaveLength(9);
    expect(stationTriggerArea(StationAnimationTrigger.Built)).toBe(StationTriggerArea.Whole);
    expect(stationTriggerArea(StationAnimationTrigger.VehicleArrives)).toBe(StationTriggerArea.Tile);
    expect(stationTriggerArea(StationAnimationTrigger.PathReservation)).toBe(StationTriggerArea.Platform);
  });
});

describe('the tick driver', () => {
  it('does nothing at all until enabled', () => {
    const m = map();
    const mgr = new TileAnimationManager(m);
    mgr.start(5);
    expect(mgr.set.tiles).toEqual([]);
    mgr.tick(0, () => spec({ frames: 4, status: AnimationStatus.Looping }));
    expect(m.m7[5]).toBe(0);
    expect(m.m6[5]).toBe(0);
  });

  it('advances every registered tile once enabled', () => {
    const m = map();
    const mgr = new TileAnimationManager(m);
    mgr.enable();
    mgr.start(5);
    mgr.tick(0, () => spec({ frames: 4, status: AnimationStatus.Looping }));
    expect(mgr.frame(5)).toBe(1);
    mgr.tick(0, () => spec({ frames: 4, status: AnimationStatus.Looping }));
    expect(mgr.frame(5)).toBe(2);
  });

  it('respects the per-spec speed gate', () => {
    const m = map();
    const mgr = new TileAnimationManager(m);
    mgr.enable();
    mgr.start(5);
    const slow = () => spec({ frames: 8, status: AnimationStatus.Looping, speed: 2 });
    mgr.tick(1, slow); // not a multiple of 4
    expect(mgr.frame(5)).toBe(0);
    mgr.tick(4, slow);
    expect(mgr.frame(5)).toBe(1);
  });

  it('drops a tile whose feature is gone, instead of visiting it forever', () => {
    const m = map();
    const mgr = new TileAnimationManager(m);
    mgr.enable();
    mgr.start(5);
    mgr.tick(0, () => null);
    mgr.tick(0, () => null); // the sweep pass
    expect(mgr.set.tiles).toEqual([]);
  });

  it('removes a tile whose animation ended', () => {
    const m = map();
    const mgr = new TileAnimationManager(m);
    mgr.enable();
    mgr.start(5, 2);
    mgr.tick(0, () => spec({ frames: 2, status: AnimationStatus.NonLooping }));
    expect(mgr.set.has(5)).toBe(false);
  });

  it('surfaces the callback sound id without playing it', () => {
    const m = map();
    const mgr = new TileAnimationManager(m);
    mgr.enable();
    mgr.start(5);
    const sounds: number[] = [];
    mgr.tick(
      0,
      () => spec({ frames: 4, status: AnimationStatus.Looping }),
      () => ({ value: (9 << 8) | 1 }),
      (_tile, sound) => sounds.push(sound),
    );
    expect(sounds).toEqual([9]);
  });
});

describe('§7 determinism and save (spec 94 §7)', () => {
  it('an unflagged sim writes neither m6 nor m7, so replays are unmoved', () => {
    // m6 and m7 are *already* in the determinism hash (simulation.ts hashes
    // every map array), so there is no separate guard to forget: the pass
    // simply never writes.
    const sim = new Simulation(1);
    for (let i = 0; i < 50; i++) sim.tick();
    expect([...sim.state.map.m7].every((v) => v === 0)).toBe(true);
    expect([...sim.state.map.m6].every((v) => (v & 0x3) === 0)).toBe(true);
  });

  it('a default save carries no animatedTiles field at all', () => {
    const sim = new Simulation(1);
    const data = JSON.parse(strFromU8(inflateSync(saveGame(sim)))) as Record<string, unknown>;
    expect('animatedTiles' in data).toBe(false);
  });

  it('round-trips the set, and loading turns the feature back on', () => {
    const sim = new Simulation(1);
    sim.state.enableTileAnimation();
    sim.state.tileAnimation.start(11, 3);
    sim.state.tileAnimation.start(22, 4);

    const sim2 = loadGame(saveGame(sim));
    expect(sim2.state.tileAnimation.enabled).toBe(true);
    expect(sim2.state.tileAnimation.set.tiles).toEqual([11, 22]);
    // The frames rode the map arrays, not the field.
    expect(sim2.state.tileAnimation.frame(11)).toBe(3);
    expect(sim2.state.tileAnimation.frame(22)).toBe(4);
  });

  it('the tick pass runs through the sim once a provider is registered', () => {
    const sim = new Simulation(1);
    sim.state.enableTileAnimation();
    sim.state.animatedTileSpecProviders.push((tile) => (tile === 11
      ? { animation: { frames: 8, status: AnimationStatus.Looping, speed: 0, triggers: 0 } }
      : null));
    sim.state.tileAnimation.start(11);
    sim.tick();
    expect(sim.state.tileAnimation.frame(11)).toBe(1);
  });
});
