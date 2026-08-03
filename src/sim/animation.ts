/**
 * Per-tile NewGRF animation — Q2, spec 94. Pure, deterministic, integer-only.
 *
 * The gap N3, N4, N5, N6, N7 and spec 76 §6 all named: every ported feature's
 * variable scope answers "what is the animation frame at this tile?" by asking
 * its caller, and no caller in the tree had a value to give. This is the
 * counter that gives it — upstream's advance rules, its three-state animated
 * set, and its trigger dispatch.
 *
 * Upstream: ref/openttd @ 15.3
 *   src/newgrf_animation_base.h:52-117   (AnimateTile)
 *   src/newgrf_animation_base.h:131-149  (ChangeAnimationFrame)
 *   src/newgrf_animation_type.h:13-33    (AnimationInfo, AnimationStatus)
 *   src/tile_map.h:250-266               (Get/SetAnimationFrame — m7)
 *   src/animated_tile_map.h:19-42        (AnimatedTileState — m6 bits 0-1)
 *   src/animated_tile.cpp:20-101         (the tile set + its lazy delete)
 *   src/newgrf_house.cpp:571-622         (house triggers)
 *   src/newgrf_industrytiles.cpp:271-315 (industry-tile triggers)
 *   src/newgrf_station.cpp:895-940       (station triggers)
 *   src/industry_type.h:33-39            (IndustryAnimationTrigger)
 *   src/station_type.h:88-97             (StationAnimationTrigger)
 */

import type { GameMap } from './map';

/** `AnimationStatus` (newgrf_animation_type.h:13-17). */
export enum AnimationStatus {
  NonLooping = 0x00,
  Looping = 0x01,
  /**
   * 0xFF, not 2 — and the distance matters. The loop-back branch tests
   * `status == Looping` specifically, so a spec that never set a status falls
   * through to the *delete* branch (§3 step 3) rather than looping forever.
   */
  NoAnimation = 0xff,
}

/** `AnimationInfo` (newgrf_animation_type.h:26-33). */
export interface AnimationInfo {
  frames: number;
  status: AnimationStatus;
  /** Ticks between frames is `2 ** speed`. Upstream's default is 2, not 0. */
  speed: number;
  /** The feature's own trigger bitmask. */
  triggers: number;
}

/** A spec with no animation — upstream's field initialisers. */
export function noAnimation(): AnimationInfo {
  return { frames: 0, status: AnimationStatus.NoAnimation, speed: 2, triggers: 0 };
}

/** `AnimatedTileState` (animated_tile_map.h:19-23). */
export enum AnimatedTileState {
  None = 0,
  /** Queued for removal but still in the vector — see `AnimatedTileSet`. */
  Deleted = 1,
  Animated = 3,
}

/* ------------------------------------------------------------------ *
 * m6 bits 0-1 / m7 — the on-map storage
 * ------------------------------------------------------------------ */

/**
 * `GetAnimationFrame` / `SetAnimationFrame` (tile_map.h:250-266) — **one
 * shared `m7` byte** across houses, objects, industries and stations, not a
 * per-feature bit split. Our `GameMap` already carries `m7` and no tile type
 * of ours writes it, so the storage was there all along.
 */
export function getAnimationFrame(map: GameMap, tile: number): number {
  return map.m7[tile]!;
}

export function setAnimationFrame(map: GameMap, tile: number, frame: number): void {
  map.m7[tile] = frame & 0xff;
}

/**
 * `GetAnimatedTileState` / `SetAnimatedTileState` (animated_tile_map.h:25-42)
 * — `m6` bits 0-1.
 *
 * Our station tiles already use `m6` bits 3-6 for the station type
 * (watervehicles.ts), so upstream's layout drops in without collision.
 */
export function getAnimatedTileState(map: GameMap, tile: number): AnimatedTileState {
  return (map.m6[tile]! & 0x3) as AnimatedTileState;
}

export function setAnimatedTileState(map: GameMap, tile: number, state: AnimatedTileState): void {
  map.m6[tile] = ((map.m6[tile]! & ~0x3) | (state & 0x3)) & 0xff;
}

/* ------------------------------------------------------------------ *
 * The animated-tile set (animated_tile.cpp:20-101)
 * ------------------------------------------------------------------ */

/**
 * `_animated_tiles` and its three operations.
 *
 * The lazy delete is not an optimisation we can simplify away: a tile removed
 * *during* the animate pass must not shuffle the vector under the iterator, so
 * `remove` marks the state and the next pass sweeps it. Iteration order is the
 * vector's own and swap-removal reorders it — deterministic given the same
 * sequence of operations, which is why the set is saved and hashed rather than
 * rebuilt.
 */
export class AnimatedTileSet {
  /** `_animated_tiles` — insertion-ordered, mutated by swap-removal. */
  readonly tiles: number[] = [];

  constructor(private readonly map: GameMap) {}

  /**
   * `AddAnimatedTile` (:56-70). Pushes **only** when the previous state was
   * `None`: a tile currently marked `Deleted` is still in the vector, so
   * re-adding it must resurrect the existing entry rather than duplicate it.
   */
  add(tile: number): void {
    const state = getAnimatedTileState(this.map, tile);
    if (state === AnimatedTileState.Animated) return;
    if (state === AnimatedTileState.None) this.tiles.push(tile);
    setAnimatedTileState(this.map, tile, AnimatedTileState.Animated);
  }

  /**
   * `DeleteAnimatedTile` (:27-49). Lazy unless `immediate`, which does the
   * swap-with-back removal now.
   */
  remove(tile: number, immediate = false): void {
    if (getAnimatedTileState(this.map, tile) === AnimatedTileState.None) return;
    if (immediate) {
      const i = this.tiles.indexOf(tile);
      if (i >= 0) {
        this.tiles[i] = this.tiles[this.tiles.length - 1]!;
        this.tiles.pop();
      }
      setAnimatedTileState(this.map, tile, AnimatedTileState.None);
      return;
    }
    setAnimatedTileState(this.map, tile, AnimatedTileState.Deleted);
  }

  /** Whether a tile is currently animating (not merely present in the vector). */
  has(tile: number): boolean {
    return getAnimatedTileState(this.map, tile) === AnimatedTileState.Animated;
  }

  /**
   * `AnimateAnimatedTiles` (:75-101) — sweep dead entries as they are met,
   * animate the rest.
   *
   * `animate` may itself call `add`/`remove`, which is exactly why the sweep
   * uses an index walk with swap-removal rather than a filter: a tile deleted
   * by its own animate call is handled on the *next* pass, not mid-iteration.
   */
  animateAll(animate: (tile: number) => void): void {
    let i = 0;
    while (i < this.tiles.length) {
      const tile = this.tiles[i]!;
      if (getAnimatedTileState(this.map, tile) !== AnimatedTileState.Animated) {
        this.tiles[i] = this.tiles[this.tiles.length - 1]!;
        this.tiles.pop();
        setAnimatedTileState(this.map, tile, AnimatedTileState.None);
        continue; // do not advance: the swapped-in entry has not been visited
      }
      animate(tile);
      i++;
    }
  }

  /** Save/restore: the vector alone, since the states live on the map. */
  serialize(): number[] {
    return [...this.tiles];
  }

  restore(tiles: readonly number[]): void {
    this.tiles.length = 0;
    this.tiles.push(...tiles);
  }
}

/* ------------------------------------------------------------------ *
 * AnimateTile (newgrf_animation_base.h:52-117)
 * ------------------------------------------------------------------ */

/** What a next-frame callback returned, already decoded. */
export interface AnimationCallbackResult {
  /** The raw 16-bit callback value. `null` = CALLBACK_FAILED (no callback). */
  value: number | null;
}

/** `CALLBACK_FAILED` — no callback ran, or it declined. */
export const CALLBACK_FAILED: AnimationCallbackResult = { value: null };

/** What one `animateTile` call decided, for the caller to act on. */
export interface AnimateResult {
  /** The frame after this tick. */
  frame: number;
  /** True when the tile should leave the animated set (`DeleteAnimatedTile`). */
  stop: boolean;
  /** The frame differed from the one on the map (upstream's redraw condition). */
  changed: boolean;
  /**
   * `GB(callback, 8, 7)` — the sound to play, or 0 for none. Decoded here and
   * played by the audio layer (spec 94 §8: Q5's work).
   */
  sound: number;
}

/** The animation inputs one tile's spec supplies. */
export interface AnimateTileSpec {
  animation: AnimationInfo;
  /**
   * Whether the next-frame callback receives a random value in param1
   * (`random_animation`, e.g. houses' `Callback1ARandomBits`).
   */
  randomAnimation?: boolean;
}

/**
 * The speed gate (newgrf_animation_base.h:70).
 *
 *     TimerGameTick::counter % (1ULL << animation_speed) != 0
 *
 * A power-of-two tick divisor. `speed` may come from a callback, clamped to
 * `[0, 16]` (:62), which is why the shift is capped rather than trusted.
 */
export function animationTickDue(tickCounter: number, speed: number): boolean {
  const s = Math.min(Math.max(speed | 0, 0), 16);
  return (tickCounter % (1 << s)) === 0;
}

/**
 * `AnimateTile` (newgrf_animation_base.h:52-117) for one tile.
 *
 * The callback is injected rather than resolved here: the per-feature callback
 * chain is Q3's work, and this way the *interpretation* of the return value —
 * which is the part with the traps — is testable now. Passing
 * `CALLBACK_FAILED` gives the pure-counter behaviour, which is what a spec
 * without an animation callback does.
 *
 * Returns `null` when the speed gate says this is not an animation tick, so a
 * caller can distinguish "nothing happened" from "frame unchanged".
 */
export function animateTile(
  spec: AnimateTileSpec,
  currentFrame: number,
  tickCounter: number,
  callback: AnimationCallbackResult = CALLBACK_FAILED,
): AnimateResult | null {
  if (!animationTickDue(tickCounter, spec.animation.speed)) return null;

  let frame = currentFrame;
  let stop = false;
  let sound = 0;
  let frameSetByCallback = false;

  if (callback.value !== null) {
    // :78-100 — three special low bytes, and 0xFE is the subtle one: it means
    // "I have nothing to say, use the counter", *not* "frame 0xFE".
    frameSetByCallback = true;
    const low = callback.value & 0xff;
    if (low === 0xff) {
      stop = true;
    } else if (low === 0xfe) {
      frameSetByCallback = false;
    } else {
      frame = low;
    }
    // :99 — bits 8-14 are a sound id.
    sound = (callback.value >> 8) & 0x7f;
  }

  if (!stop && !frameSetByCallback) {
    // :103-113. Note `frame < num_frames`, so a spec with `frames = 4` runs
    // frames 0..4 — *five* of them — before the loop-or-stop decision. A `<=`
    // here would be an off-by-one nobody would notice for years.
    if (frame < spec.animation.frames) {
      frame++;
    } else if (frame === spec.animation.frames && spec.animation.status === AnimationStatus.Looping) {
      frame = 0;
    } else {
      stop = true;
    }
  }

  return { frame: frame & 0xff, stop, changed: (frame & 0xff) !== currentFrame, sound };
}

/* ------------------------------------------------------------------ *
 * ChangeAnimationFrame (newgrf_animation_base.h:131-149)
 * ------------------------------------------------------------------ */

/** What a trigger's callback asked for. */
export enum AnimationChange {
  /** 0xFD — do nothing at all. */
  Nothing = 0,
  /** 0xFE — start animating, without changing the frame. */
  StartAnimating = 1,
  /** 0xFF — stop animating. */
  StopAnimating = 2,
  /** Anything else — set the frame to it, and start animating. */
  SetFrame = 3,
}

export interface ChangeFrameResult {
  change: AnimationChange;
  /** Meaningful only for `SetFrame`. */
  frame: number;
  sound: number;
}

/**
 * `ChangeAnimationFrame` (newgrf_animation_base.h:131-149) — the trigger-side
 * counterpart to `animateTile`, whose low byte means something *different*:
 * here 0xFE starts the animation rather than deferring to a counter, and there
 * is a fourth case (0xFD) that does nothing at all.
 */
export function changeAnimationFrame(callback: AnimationCallbackResult): ChangeFrameResult | null {
  if (callback.value === null) return null;
  const low = callback.value & 0xff;
  const sound = (callback.value >> 8) & 0x7f;
  switch (low) {
    case 0xfd: return { change: AnimationChange.Nothing, frame: 0, sound };
    case 0xfe: return { change: AnimationChange.StartAnimating, frame: 0, sound };
    case 0xff: return { change: AnimationChange.StopAnimating, frame: 0, sound };
    default: return { change: AnimationChange.SetFrame, frame: low, sound };
  }
}

/* ------------------------------------------------------------------ *
 * Triggers (§5)
 * ------------------------------------------------------------------ */

/** `IndustryAnimationTrigger` (industry_type.h:33-39) as a bitmask. */
export enum IndustryAnimationTrigger {
  ConstructionStageChanged = 1 << 0,
  TileLoop = 1 << 1,
  IndustryTick = 1 << 2,
  CargoReceived = 1 << 3,
  CargoDistributed = 1 << 4,
}

/** `StationAnimationTrigger` (station_type.h:88-97) as a bitmask. */
export enum StationAnimationTrigger {
  Built = 1 << 0,
  NewCargo = 1 << 1,
  CargoTaken = 1 << 2,
  VehicleArrives = 1 << 3,
  VehicleDeparts = 1 << 4,
  VehicleLoads = 1 << 5,
  AcceptanceTick = 1 << 6,
  TileLoop = 1 << 7,
  PathReservation = 1 << 8,
}

/**
 * How far a station trigger reaches (`tas[]`, newgrf_station.cpp:905-921).
 * A trigger hits the one tile that raised it, every tile of the station, or
 * every tile of that platform.
 */
export enum StationTriggerArea {
  Tile = 0,
  Whole = 1,
  Platform = 2,
}

/**
 * The `tas[]` coverage table, indexed by `StationAnimationTrigger`'s *bit
 * index* (not its mask), newgrf_station.cpp:905-921.
 */
export const STATION_TRIGGER_AREA: readonly StationTriggerArea[] = [
  StationTriggerArea.Whole, // Built
  StationTriggerArea.Whole, // NewCargo
  StationTriggerArea.Whole, // CargoTaken
  StationTriggerArea.Tile, // VehicleArrives
  StationTriggerArea.Tile, // VehicleDeparts
  StationTriggerArea.Tile, // VehicleLoads
  StationTriggerArea.Whole, // AcceptanceTick
  StationTriggerArea.Tile, // TileLoop
  StationTriggerArea.Platform, // PathReservation
];

/**
 * `TriggerIndustryTileAnimation`'s gate (newgrf_industrytiles.cpp:279-286):
 *
 *     if (!itspec->animation.triggers.Test(iat)) return false;
 *
 * One bit test, then the callback. Returning false means the trigger did not
 * apply — not that it failed.
 */
export function industryTriggerApplies(animation: AnimationInfo, trigger: IndustryAnimationTrigger): boolean {
  return (animation.triggers & trigger) !== 0;
}

/**
 * `TriggerStationAnimation`'s two gates (newgrf_station.cpp:923, :931).
 *
 * The station-level mask is *cached* upstream so a station with no animated
 * spec costs a single bit test, and only then is each tile's own spec checked.
 * Both are modelled because skipping the first would make an unanimated
 * station walk all its tiles every trigger.
 */
export function stationTriggerApplies(
  cachedStationTriggers: number, tileAnimation: AnimationInfo, trigger: StationAnimationTrigger,
): boolean {
  if ((cachedStationTriggers & trigger) === 0) return false;
  return (tileAnimation.triggers & trigger) !== 0;
}

/** The coverage for a trigger — `STATION_TRIGGER_AREA` by bit index. */
export function stationTriggerArea(trigger: StationAnimationTrigger): StationTriggerArea {
  const bit = 31 - Math.clz32(trigger);
  return STATION_TRIGGER_AREA[bit] ?? StationTriggerArea.Tile;
}

/**
 * Apply a `ChangeAnimationFrame` result to the map and the animated set —
 * the shared tail of every trigger (newgrf_animation_base.h:139-148).
 */
export function applyAnimationChange(
  map: GameMap, set: AnimatedTileSet, tile: number, result: ChangeFrameResult | null,
): void {
  if (!result) return;
  switch (result.change) {
    case AnimationChange.Nothing:
      return;
    case AnimationChange.StartAnimating:
      set.add(tile);
      return;
    case AnimationChange.StopAnimating:
      set.remove(tile);
      return;
    case AnimationChange.SetFrame:
      setAnimationFrame(map, tile, result.frame);
      set.add(tile);
      return;
  }
}

/* ------------------------------------------------------------------ *
 * The per-tick driver
 * ------------------------------------------------------------------ */

/** What the driver needs to know about one animated tile. */
export interface AnimatedTileSpecLookup {
  /**
   * The spec for a tile, or null if it has none (a tile whose feature was
   * removed under it). A null spec stops the animation rather than throwing —
   * upstream's `AnimateNewHouseTile` returns early on a null `HouseSpec`
   * (newgrf_house.cpp:573-574).
   */
  (tile: number): AnimateTileSpec | null;
}

/**
 * `AnimateAnimatedTiles` bound to the per-feature `AnimateTile` dispatch
 * (animated_tile.cpp:75-101 + newgrf_house.cpp:571, newgrf_industrytiles.cpp:271,
 * newgrf_station.cpp:895 — all three are the same call with a different spec
 * lookup, which is why one driver takes the lookup as an argument).
 *
 * `callbackFor` is injected for the reason spec 94 §8 gives: the per-feature
 * callback chain is Q3's, and the interpretation of its result is what Q2 is
 * pinning. Omitting it gives the pure-counter path, which is what a spec
 * without an animation callback does.
 */
export class TileAnimationManager {
  readonly set: AnimatedTileSet;

  /**
   * Opt-in, like every other tick-cadence subsystem here (spec 94 §7). Off, the
   * tick pass does nothing and neither `m6` nor `m7` is ever written — which is
   * what keeps the determinism corpus byte-identical, since both arrays are
   * already hashed.
   */
  enabled = false;

  constructor(private readonly map: GameMap) {
    this.set = new AnimatedTileSet(map);
  }

  enable(): void {
    this.enabled = true;
  }

  /** Start animating a tile at frame 0 — the `Built`-style trigger tail. */
  start(tile: number, frame = 0): void {
    if (!this.enabled) return;
    setAnimationFrame(this.map, tile, frame);
    this.set.add(tile);
  }

  stop(tile: number): void {
    if (!this.enabled) return;
    this.set.remove(tile);
  }

  frame(tile: number): number {
    return getAnimationFrame(this.map, tile);
  }

  /**
   * One `AnimateAnimatedTiles()` pass. `tickCounter` is upstream's
   * `TimerGameTick::counter`, which the speed gate divides.
   */
  tick(
    tickCounter: number,
    specFor: AnimatedTileSpecLookup,
    callbackFor?: (tile: number, spec: AnimateTileSpec) => AnimationCallbackResult,
    onSound?: (tile: number, sound: number) => void,
  ): void {
    if (!this.enabled) return;
    this.set.animateAll((tile) => {
      const spec = specFor(tile);
      if (!spec) {
        // No spec: the feature under this tile is gone. Upstream returns early
        // and leaves the tile in the set; we remove it, because a tile with no
        // spec can never animate again and would otherwise be visited forever.
        this.set.remove(tile);
        return;
      }
      const result = animateTile(
        spec, getAnimationFrame(this.map, tile), tickCounter,
        callbackFor?.(tile, spec) ?? CALLBACK_FAILED,
      );
      if (!result) return; // not an animation tick for this speed
      if (result.sound !== 0) onSound?.(tile, result.sound);
      if (result.stop) {
        this.set.remove(tile);
        return;
      }
      if (result.changed) setAnimationFrame(this.map, tile, result.frame);
    });
  }
}
