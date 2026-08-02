/**
 * H1 (Roadmap v5): the sim-event fan-out bus.
 *
 * The presentation layer needs to react to things the sim *did* — a train
 * crashed, a station was built, an industry opened. Today `main.ts` finds them
 * by polling: it diffs the news log on the day boundary, and watches
 * `townManager.buildVersion` for a change. That works, but each consumer has to
 * invent its own diff, and a second consumer (J1's sound bus, which needs the
 * event *and* the tile it happened at) would have to invent another.
 *
 * This is the one place that diff happens. `SimEventBus.poll(state)` compares
 * the sim against what it saw last time and emits one event per change;
 * subscribers receive them in order. It is deliberately outside `src/sim` —
 * the sim stays headless, and this reads it rather than being called by it, so
 * no subscriber can perturb the tick.
 *
 * Upstream analogue: the `SndPlayTileFx` / `AddNewsItem` call sites scattered
 * through the command handlers (src/sound.cpp, src/news_func.h). We cannot put
 * calls there without letting presentation into the deterministic core, so we
 * derive the same set from observable state instead.
 */

import { NewsType } from '../sim/news';

/** What happened. One per observable change the presentation layer cares about. */
export type SimEventKind =
  | 'news'
  | 'town-built'
  | 'vehicle-crashed'
  | 'industry-opened'
  | 'industry-closed'
  | 'station-built'
  | 'station-removed';

export interface SimEvent {
  kind: SimEventKind;
  /** The tile it happened at, where the source knows one. */
  tile?: number;
  /** The entity id (station/industry/vehicle/news index), where there is one. */
  id?: number;
  /** For `news`, the news type that was raised. */
  newsType?: NewsType;
  /** Sim tick the bus observed the change on. */
  tick: number;
}

export type SimEventListener = (e: SimEvent) => void;

/** The slice of sim state the bus reads. Structural, so tests can fake it. */
export interface ObservableState {
  tick: number;
  news: { items: { type: NewsType; tick: number; ref?: number }[] };
  townManager: { buildVersion: number };
  stationManager: { stations: Map<number, { signTile: number }> };
  industryManager: { industries: Map<number, { tile: number }> };
}

/**
 * Polls a `Simulation`'s state and fans out one event per observed change.
 *
 * `poll` is idempotent between changes: calling it twice with no sim activity
 * emits nothing the second time, because every comparison is against the
 * snapshot the previous call left behind.
 */
export class SimEventBus {
  private listeners: SimEventListener[] = [];
  private seenNews = 0;
  private seenBuildVersion = -1;
  private seenStations = new Set<number>();
  private seenIndustries = new Set<number>();
  private primed = false;

  /** Subscribe; returns an unsubscribe function. */
  on(fn: SimEventListener): () => void {
    this.listeners.push(fn);
    return () => {
      const i = this.listeners.indexOf(fn);
      if (i >= 0) this.listeners.splice(i, 1);
    };
  }

  /**
   * Record the current state as the baseline without emitting anything.
   * Called once at startup so a loaded game does not fire an event per
   * pre-existing station.
   */
  prime(state: ObservableState): void {
    this.seenNews = state.news.items.length;
    this.seenBuildVersion = state.townManager.buildVersion;
    this.seenStations = new Set(state.stationManager.stations.keys());
    this.seenIndustries = new Set(state.industryManager.industries.keys());
    this.primed = true;
  }

  /** Compare against the last snapshot and emit one event per change. */
  poll(state: ObservableState): void {
    if (!this.primed) {
      this.prime(state);
      return;
    }
    const tick = state.tick;

    // News. The log is bounded and shifts when full, so a shorter list means it
    // wrapped — restart from zero rather than reading past the end.
    const items = state.news.items;
    if (items.length < this.seenNews) this.seenNews = 0;
    for (let i = this.seenNews; i < items.length; i++) {
      const it = items[i]!;
      const e: SimEvent = { kind: 'news', tick, newsType: it.type, id: i };
      if (it.ref !== undefined) e.tile = it.ref;
      this.emit(e);
      // Accidents are the one news type with a presentation consequence beyond
      // the ticker (J1 plays a crash sound at the tile), so they are also
      // raised as their own kind rather than making every consumer re-test the
      // news type.
      if (it.type === NewsType.Accident || it.type === NewsType.AccidentOther) {
        const c: SimEvent = { kind: 'vehicle-crashed', tick };
        if (it.ref !== undefined) c.tile = it.ref;
        this.emit(c);
      }
    }
    this.seenNews = items.length;

    // Town construction. `buildVersion` counts builds, not which — the renderer
    // rebuild it drives is whole-layer anyway, so the event carries no tile.
    const bv = state.townManager.buildVersion;
    if (bv !== this.seenBuildVersion) {
      this.seenBuildVersion = bv;
      this.emit({ kind: 'town-built', tick });
    }

    this.diffKeyed(
      state.stationManager.stations, this.seenStations,
      'station-built', 'station-removed', tick, (s) => s.signTile,
    );
    this.diffKeyed(
      state.industryManager.industries, this.seenIndustries,
      'industry-opened', 'industry-closed', tick, (i) => i.tile,
    );
  }

  private diffKeyed<T>(
    live: Map<number, T>,
    seen: Set<number>,
    added: SimEventKind,
    removed: SimEventKind,
    tick: number,
    tileOf: (v: T) => number,
  ): void {
    for (const [id, v] of live) {
      if (!seen.has(id)) {
        seen.add(id);
        this.emit({ kind: added, tick, id, tile: tileOf(v) });
      }
    }
    for (const id of [...seen]) {
      if (!live.has(id)) {
        seen.delete(id);
        this.emit({ kind: removed, tick, id });
      }
    }
  }

  private emit(e: SimEvent): void {
    // A throwing subscriber must not stop the others or the frame.
    for (const fn of this.listeners) {
      try {
        fn(e);
      } catch (err) {
        console.warn('sim-event listener failed', err);
      }
    }
  }
}
