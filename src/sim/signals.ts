/**
 * Signals — encoding, build/remove, block evaluation, PBS reservations.
 *
 * Upstream: ref/openttd @ 15.3
 *   src/signal_type.h:16-33 (types)
 *   src/rail_map.h:194-232 (reservations, exact m2 Track+1 encoding),
 *   :292-400 (signal type/variant/present/states bit layout)
 *   src/table/signal_data.h (signal bit tables, verbatim)
 *   src/table/pricebase.h:14,39 (PR_BUILD_SIGNALS 65, PR_CLEAR_SIGNALS 10)
 * Spec: docs/spec/07-signals.md
 */

import { GameMap, TileType } from './map';
import { Prices } from './prices';
import {
  getRailTileType, getTrackBits, isPlainRail, RailTileType, TrackBits, tracksOverlap,
} from './rail';
import { Trackdir, TRACKDIR_TO_EXITDIR, DIAGDIR_DELTAS, EXITDIR_REACHES_TRACKDIRS, trackdirToTrack, reverseTrackdir } from './trackdir';

export enum SignalType {
  Block = 0,
  Entry = 1,
  Exit = 2,
  Combo = 3,
  Pbs = 4,
  PbsOneway = 5,
}

export enum SignalVariant {
  Electric = 0,
  Semaphore = 1,
}

export const isPbsSignal = (s: SignalType): boolean => s === SignalType.Pbs || s === SignalType.PbsOneway;

/** table/signal_data.h — verbatim. */
export const SIGNAL_ALONG_TRACKDIR: readonly number[] = [8, 8, 8, 2, 4, 1, 0, 0, 4, 4, 4, 1, 8, 2];
export const SIGNAL_AGAINST_TRACKDIR: readonly number[] = [4, 4, 4, 1, 8, 2, 0, 0, 8, 8, 8, 2, 4, 1];
export const SIGNAL_ON_TRACK: readonly number[] = [0xc, 0xc, 0xc, 0x3, 0xc, 0x3];

// --- Tile accessors (rail_map.h:292-400) ---------------------------------

const lowGroup = (track: number): boolean => track === 3 || track === 5; // LOWER/RIGHT

export function hasSignals(map: GameMap, t: number): boolean {
  return map.getTileType(t) === TileType.Railway && getRailTileType(map, t) === RailTileType.Signals;
}

export function getSignalType(map: GameMap, t: number, track: number): SignalType {
  const pos = lowGroup(track) ? 4 : 0;
  return ((map.m2[t]! >> pos) & 0x7) as SignalType;
}

export function setSignalType(map: GameMap, t: number, track: number, s: SignalType): void {
  const pos = lowGroup(track) ? 4 : 0;
  map.m2[t] = (map.m2[t]! & ~(0x7 << pos)) | (s << pos);
}

export function getSignalVariant(map: GameMap, t: number, track: number): SignalVariant {
  const pos = lowGroup(track) ? 7 : 3;
  return ((map.m2[t]! >> pos) & 1) as SignalVariant;
}

export function setSignalVariant(map: GameMap, t: number, track: number, v: SignalVariant): void {
  const pos = lowGroup(track) ? 7 : 3;
  map.m2[t] = (map.m2[t]! & ~(1 << pos)) | (v << pos);
}

export function getPresentSignals(map: GameMap, t: number): number {
  return (map.m3[t]! >> 4) & 0xf;
}

export function setPresentSignals(map: GameMap, t: number, mask: number): void {
  map.m3[t] = (map.m3[t]! & 0x0f) | (mask << 4);
}

export function getSignalStates(map: GameMap, t: number): number {
  return (map.m4[t]! >> 4) & 0xf;
}

export function setSignalStates(map: GameMap, t: number, mask: number): void {
  map.m4[t] = (map.m4[t]! & 0x0f) | (mask << 4);
}

export function hasSignalOnTrack(map: GameMap, t: number, track: number): boolean {
  return hasSignals(map, t) && (getPresentSignals(map, t) & SIGNAL_ON_TRACK[track]!) !== 0;
}

export function hasSignalOnTrackdir(map: GameMap, t: number, td: Trackdir): boolean {
  return hasSignals(map, t) && (getPresentSignals(map, t) & SIGNAL_ALONG_TRACKDIR[td]!) !== 0;
}

export function hasSignalAgainstTrackdir(map: GameMap, t: number, td: Trackdir): boolean {
  return hasSignals(map, t) && (getPresentSignals(map, t) & SIGNAL_AGAINST_TRACKDIR[td]!) !== 0;
}

/** Green (true) / red for the signal along td. */
export function getSignalStateByTrackdir(map: GameMap, t: number, td: Trackdir): boolean {
  return (getSignalStates(map, t) & SIGNAL_ALONG_TRACKDIR[td]!) !== 0;
}

/**
 * YAPF-style pre-signal path penalty (pathfinder cost). A **red entry/combo**
 * signal on this trackdir adds a large cost so the pathfinder prefers a route
 * that isn't held at a pre-signal (YAPF n_SignalCost). Returns 0 for block/exit/
 * PBS signals and greens — so a map with no pre-signals is byte-identical.
 */
export const PRESIGNAL_PATH_PENALTY = 500;
export function presignalPathPenalty(map: GameMap, tile: number, td: Trackdir): number {
  if (!hasSignalOnTrackdir(map, tile, td)) return 0;
  const type = getSignalType(map, tile, trackdirToTrack(td));
  if (type !== SignalType.Entry && type !== SignalType.Combo) return 0;
  return getSignalStateByTrackdir(map, tile, td) ? 0 : PRESIGNAL_PATH_PENALTY;
}

export function setSignalStateByTrackdir(map: GameMap, t: number, td: Trackdir, green: boolean): void {
  const bit = SIGNAL_ALONG_TRACKDIR[td]!;
  const cur = getSignalStates(map, t);
  setSignalStates(map, t, green ? cur | bit : cur & ~bit);
}

// --- Reservations (rail_map.h:194-232, exact encoding) -------------------

const oppositeTrack = (track: number): number => track ^ 1;

export function getReservedTrackBits(map: GameMap, t: number): TrackBits {
  const trackB = (map.m2[t]! >> 8) & 0x7;
  if (trackB === 0) return TrackBits.None;
  const track = trackB - 1;
  let bits = 1 << track;
  if (map.m2[t]! & (1 << 11)) bits |= 1 << oppositeTrack(track);
  return bits as TrackBits;
}

export function setReservedTrackBits(map: GameMap, t: number, bits: TrackBits): void {
  let m2 = map.m2[t]! & ~(0xf << 8);
  if (bits !== TrackBits.None) {
    const track = 31 - Math.clz32(bits & -bits); // lowest set bit index
    m2 |= (track + 1) << 8;
    if (bits & (1 << oppositeTrack(track)) && (bits & (bits - 1)) !== 0) m2 |= 1 << 11;
  }
  map.m2[t] = m2;
}

/** TryReserveTrack (rail_map.h:227-233 semantics). */
export function tryReserveTrack(map: GameMap, t: number, track: number): boolean {
  const bits = (1 << track) as TrackBits;
  const res = getReservedTrackBits(map, t);
  if (res & bits) return false;
  const merged = (res | bits) as TrackBits;
  if (tracksOverlap(merged)) return false;
  setReservedTrackBits(map, t, merged);
  return true;
}

export function unreserveTrack(map: GameMap, t: number, track: number): void {
  const res = getReservedTrackBits(map, t);
  setReservedTrackBits(map, t, (res & ~(1 << track)) as TrackBits);
}

// --- Build / remove -------------------------------------------------------

export interface SignalResult {
  ok: boolean;
  cost: number;
  error?: string | undefined;
}

export class SignalManager {
  constructor(
    private map: GameMap,
    private prices: Prices,
  ) {}

  /**
   * CmdBuildSingleSignal (P5 subset): place both-direction signals of the
   * given type on `track` of a plain-rail tile. PBS_ONEWAY/oneway handling:
   * `oneWay` keeps only the along-td signal.
   */
  /**
   * Build (or, with `convertOnly`, convert) a signal.
   *
   * Q6 (spec 97 §6): the signal picker has had a "Convert" toggle since U3
   * whose tooltip read "not yet implemented" — it set a flag nothing consumed.
   * Writing the type over an existing signal is what this method already did;
   * `convertOnly` is the missing half, refusing tiles that have no signal so
   * that a convert drag modifies the line it is dragged along instead of
   * building a new signal every N tiles.
   */
  build(
    t: number, track: number, type: SignalType, oneWay = false, execute = true,
    convertOnly = false,
  ): SignalResult {
    const map = this.map;
    if (map.getTileType(t) !== TileType.Railway || !isPlainRail(map, t)) {
      return { ok: false, cost: 0, error: 'no track' };
    }
    const bits = getTrackBits(map, t);
    if (!(bits & (1 << track))) return { ok: false, cost: 0, error: 'no track piece' };
    if (tracksOverlap(bits)) return { ok: false, cost: 0, error: 'tracks overlap' };
    // Convert mode never *creates*: a tile with no signal on this track is a
    // no-op, not an error, so dragging across a mixed line converts what is
    // there and leaves the gaps alone.
    if (convertOnly && !hasSignalOnTrack(map, t, track)) {
      return { ok: false, cost: 0, error: 'no signal to convert' };
    }

    const cost = this.prices.computeBase(65); // PR_BUILD_SIGNALS

    if (execute) {
      // Convert tile to signals type
      map.m5[t] = (RailTileType.Signals << 6) | bits;
      const onTrack = SIGNAL_ON_TRACK[track]!;
      let present = getPresentSignals(map, t) | onTrack;
      if (oneWay) {
        // keep only "along" bit for the lower trackdir of this track
        const alongBit = SIGNAL_ALONG_TRACKDIR[track]!;
        present = (present & ~onTrack) | alongBit;
      }
      setPresentSignals(map, t, present);
      setSignalType(map, t, track, type);
      // New signals start red (state 0) except block signals start green
      const states = getSignalStates(map, t);
      if (type === SignalType.Block) {
        setSignalStates(map, t, states | onTrack);
      } else {
        setSignalStates(map, t, states & ~onTrack);
      }
    }
    return { ok: true, cost };
  }

  remove(t: number, track: number, execute = true): SignalResult {
    const map = this.map;
    if (!hasSignalOnTrack(map, t, track)) return { ok: false, cost: 0, error: 'no signals' };
    const cost = this.prices.computeBase(10); // PR_CLEAR_SIGNALS

    if (execute) {
      const present = getPresentSignals(map, t) & ~SIGNAL_ON_TRACK[track]!;
      setPresentSignals(map, t, present);
      if (present === 0) {
        // Revert to normal rail tile
        const bits = getTrackBits(map, t);
        map.m5[t] = (RailTileType.Normal << 6) | bits;
        map.m2[t] = map.m2[t]! & 0xf00; // keep reservation bits only
        map.m4[t] = 0;
      }
    }
    return { ok: true, cost };
  }
}

// --- Block signal evaluation ----------------------------------------------

/**
 * Signal segment walker: flood-fill plain rail from a signal's far side,
 * stopping at signals (their near side), depots, and track ends. Determines
 * occupancy (any train tile in segment) and collects entry signals.
 *
 * Simplified but semantics-preserving version of upstream UpdateSignalsInBuffer.
 */
export class BlockSignalUpdater {
  constructor(
    private map: GameMap,
    /** Returns true if a train occupies (tile, track). */
    private isOccupied: (tile: number, track: number) => boolean,
  ) {}

  /**
   * Re-evaluate all block-type signals on the map (P5: global sweep per
   * change; incremental buffer optimization can come later — behavior equal).
   */
  updateAll(): void {
    const map = this.map;
    // Pass 1: block + exit signals — green iff the segment beyond is free. Entry
    // and combo (pre-signals, V4) are skipped here and resolved in pass 2; PBS
    // states come from reservations. Pre-signals collected for the second pass.
    const presig: Array<{ t: number; td: Trackdir; track: number }> = [];
    for (let t = 0; t < map.size; t++) {
      if (!hasSignals(map, t)) continue;
      const bits = getTrackBits(map, t);
      for (let track = 0; track < 6; track++) {
        if (!(bits & (1 << track))) continue;
        if (!hasSignalOnTrack(map, t, track)) continue;
        const type = getSignalType(map, t, track);
        if (isPbsSignal(type)) continue;

        for (const td of [track, track + 8] as Trackdir[]) {
          if (!(getPresentSignals(map, t) & SIGNAL_ALONG_TRACKDIR[td]!)) continue;
          if (type === SignalType.Entry || type === SignalType.Combo) {
            presig.push({ t, td, track }); // V4: pass 2
            continue;
          }
          const free = this.segmentFree(t, td);
          setSignalStateByTrackdir(map, t, td, free);
        }
      }
    }

    // Pass 2 (V4 pre-signals, signal.cpp follow-sets): an entry/combo signal is
    // green iff at least one exit/combo signal in the block it faces is green.
    // Iterate to a fixpoint so combo chains propagate. No-op (byte-identical)
    // when the map has no entry/combo signals.
    for (let iter = 0; iter <= presig.length; iter++) {
      let changed = false;
      for (const { t, td } of presig) {
        const green = this.exitGreenAhead(t, td);
        if (getSignalStateByTrackdir(map, t, td) !== green) {
          setSignalStateByTrackdir(map, t, td, green);
          changed = true;
        }
      }
      if (!changed) break;
    }
  }

  /**
   * V4: true iff any exit- or combo-type signal at the far boundary of the block
   * ahead (along `td`) is green — the pre-signal follow-set (signal.cpp).
   */
  private exitGreenAhead(signalTile: number, td: Trackdir): boolean {
    const map = this.map;
    const visited = new Set<number>();
    const stack: Array<{ tile: number; td: Trackdir }> = [{ tile: signalTile, td }];
    let anyGreen = false;
    let guard = 0;
    while (stack.length > 0 && guard++ < 4000) {
      const { tile, td: cur } = stack.pop()!;
      const exitDir = TRACKDIR_TO_EXITDIR[cur]!;
      const [dx, dy] = DIAGDIR_DELTAS[exitDir]!;
      const nx = map.tileX(tile) + dx;
      const ny = map.tileY(tile) + dy;
      if (!map.isValidXY(nx, ny)) continue;
      const nt = map.tileXY(nx, ny);
      if (map.getTileType(nt) !== TileType.Railway) continue;
      if (getRailTileType(map, nt) === RailTileType.Depot) continue;
      const bits = getTrackBits(map, nt);
      for (const ntd of EXITDIR_REACHES_TRACKDIRS[exitDir]!) {
        const track = trackdirToTrack(ntd);
        if (!(bits & (1 << track))) continue;
        const key = (nt << 4) | ntd;
        if (visited.has(key)) continue;
        visited.add(key);
        // A signal facing along ntd is an exit-side boundary of the block.
        if (hasSignals(map, nt) && (getPresentSignals(map, nt) & SIGNAL_ALONG_TRACKDIR[ntd]!)) {
          const type = getSignalType(map, nt, track);
          if ((type === SignalType.Exit || type === SignalType.Combo) &&
              getSignalStateByTrackdir(map, nt, ntd)) {
            anyGreen = true;
          }
          continue; // boundary — do not flood past it
        }
        // A signal facing against us is also a block boundary.
        if (hasSignals(map, nt) && (getPresentSignals(map, nt) & SIGNAL_ON_TRACK[track]!)) continue;
        stack.push({ tile: nt, td: ntd });
      }
    }
    return anyGreen;
  }

  /** Walk the segment entered when passing the signal along td; true if no train. */
  private segmentFree(signalTile: number, td: Trackdir): boolean {
    const map = this.map;
    const visited = new Set<number>();
    const stack: Array<{ tile: number; td: Trackdir }> = [{ tile: signalTile, td }];
    let guard = 0;

    while (stack.length > 0 && guard++ < 4000) {
      const { tile, td: cur } = stack.pop()!;
      const exitDir = TRACKDIR_TO_EXITDIR[cur]!;
      const [dx, dy] = DIAGDIR_DELTAS[exitDir]!;
      const nx = map.tileX(tile) + dx;
      const ny = map.tileY(tile) + dy;
      if (!map.isValidXY(nx, ny)) continue;
      const nt = map.tileXY(nx, ny);

      if (map.getTileType(nt) !== TileType.Railway) continue;
      if (getRailTileType(map, nt) === RailTileType.Depot) continue;

      const bits = getTrackBits(map, nt);
      for (const ntd of EXITDIR_REACHES_TRACKDIRS[exitDir]!) {
        const track = trackdirToTrack(ntd);
        if (!(bits & (1 << track))) continue;
        if (this.isOccupied(nt, track)) return false;

        const key = (nt << 4) | ntd;
        if (visited.has(key)) continue;
        visited.add(key);

        // Stop at signals facing us or along us (segment boundary)
        if (hasSignals(map, nt) && (getPresentSignals(map, nt) & SIGNAL_ON_TRACK[track]!)) {
          continue;
        }
        stack.push({ tile: nt, td: ntd });
      }
    }
    return true;
  }
}

/**
 * PBS reservation: reserve a path (list of tile+trackdir) atomically.
 * Fails without side effects if any piece can't be reserved.
 */
export function reservePath(
  map: GameMap,
  path: ReadonlyArray<{ tile: number; td: Trackdir }>,
): boolean {
  const done: Array<{ tile: number; track: number }> = [];
  for (const p of path) {
    if (map.getTileType(p.tile) !== TileType.Railway) continue;
    if (getRailTileType(map, p.tile) === RailTileType.Depot) continue;
    const track = trackdirToTrack(p.td);
    if (!tryReserveTrack(map, p.tile, track)) {
      for (const d of done) unreserveTrack(map, d.tile, d.track);
      return false;
    }
    done.push({ tile: p.tile, track });
  }
  return true;
}

export function unreservePath(
  map: GameMap,
  path: ReadonlyArray<{ tile: number; td: Trackdir }>,
): void {
  for (const p of path) {
    if (map.getTileType(p.tile) !== TileType.Railway) continue;
    if (getRailTileType(map, p.tile) === RailTileType.Depot) continue;
    unreserveTrack(map, p.tile, trackdirToTrack(p.td));
  }
}

export { reverseTrackdir };
