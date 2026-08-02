/**
 * H1 (Roadmap v5): the sim-event fan-out bus.
 *
 * The bus derives events by diffing observable sim state, so the tests here are
 * about the diff: that priming is silent, that each change raises exactly one
 * event, that polling twice with no activity is silent, and that the bounded
 * news log wrapping does not read past the end.
 */

import { describe, it, expect, vi } from 'vitest';
import { SimEventBus, type SimEvent, type ObservableState } from '../../src/app/events';
import { NewsType } from '../../src/sim/news';

function makeState(over: Partial<ObservableState> = {}): ObservableState {
  return {
    tick: 0,
    news: { items: [] },
    townManager: { buildVersion: 0 },
    stationManager: { stations: new Map() },
    industryManager: { industries: new Map() },
    ...over,
  };
}

function collect(): { bus: SimEventBus; seen: SimEvent[] } {
  const bus = new SimEventBus();
  const seen: SimEvent[] = [];
  bus.on((e) => seen.push(e));
  return { bus, seen };
}

describe('SimEventBus', () => {
  it('is silent on the first poll — that poll is the baseline', () => {
    const { bus, seen } = collect();
    const s = makeState({ stationManager: { stations: new Map([[1, { signTile: 42 }]]) } });
    bus.poll(s);
    expect(seen).toEqual([]);
  });

  it('priming a loaded world raises nothing for what is already there', () => {
    const { bus, seen } = collect();
    const s = makeState({
      stationManager: { stations: new Map([[1, { signTile: 42 }], [2, { signTile: 99 }]]) },
      industryManager: { industries: new Map([[7, { tile: 5 }]]) },
    });
    bus.prime(s);
    bus.poll(s);
    expect(seen).toEqual([]);
  });

  it('raises station-built with the station id and its sign tile', () => {
    const { bus, seen } = collect();
    const s = makeState();
    bus.prime(s);
    s.stationManager.stations.set(3, { signTile: 512 });
    s.tick = 40;
    bus.poll(s);
    expect(seen).toEqual([{ kind: 'station-built', tick: 40, id: 3, tile: 512 }]);
  });

  it('raises station-removed when a station disappears', () => {
    const { bus, seen } = collect();
    const s = makeState({ stationManager: { stations: new Map([[3, { signTile: 512 }]]) } });
    bus.prime(s);
    s.stationManager.stations.delete(3);
    bus.poll(s);
    expect(seen).toEqual([{ kind: 'station-removed', tick: 0, id: 3 }]);
  });

  it('raises industry open/close from the same diff', () => {
    const { bus, seen } = collect();
    const s = makeState();
    bus.prime(s);
    s.industryManager.industries.set(9, { tile: 77 });
    bus.poll(s);
    s.industryManager.industries.delete(9);
    bus.poll(s);
    expect(seen.map((e) => e.kind)).toEqual(['industry-opened', 'industry-closed']);
    expect(seen[0]!.tile).toBe(77);
  });

  it('raises town-built once per buildVersion change, not per poll', () => {
    const { bus, seen } = collect();
    const s = makeState();
    bus.prime(s);
    s.townManager.buildVersion = 1;
    bus.poll(s);
    bus.poll(s);
    bus.poll(s);
    expect(seen.filter((e) => e.kind === 'town-built')).toHaveLength(1);
  });

  it('raises one news event per newly-added item, in order', () => {
    const { bus, seen } = collect();
    const s = makeState();
    bus.prime(s);
    s.news.items.push({ type: NewsType.IndustryOpen, tick: 1 });
    s.news.items.push({ type: NewsType.Subsidies, tick: 2 });
    bus.poll(s);
    const news = seen.filter((e) => e.kind === 'news');
    expect(news).toHaveLength(2);
    expect(news[0]!.newsType).toBe(NewsType.IndustryOpen);
    expect(news[1]!.newsType).toBe(NewsType.Subsidies);
  });

  it('also raises vehicle-crashed for an accident, carrying the news ref as a tile', () => {
    const { bus, seen } = collect();
    const s = makeState();
    bus.prime(s);
    s.news.items.push({ type: NewsType.Accident, tick: 1, ref: 4096 });
    bus.poll(s);
    expect(seen.map((e) => e.kind)).toEqual(['news', 'vehicle-crashed']);
    expect(seen[1]!.tile).toBe(4096);
  });

  it('restarts from zero when the bounded news log wraps', () => {
    const { bus, seen } = collect();
    const s = makeState();
    s.news.items.push({ type: NewsType.General, tick: 1 });
    s.news.items.push({ type: NewsType.General, tick: 2 });
    bus.prime(s);
    // MAX_NEWS_ITEMS shift: the list got shorter, so what remains is unseen.
    s.news.items = [{ type: NewsType.Economy, tick: 3 }];
    bus.poll(s);
    expect(seen.filter((e) => e.kind === 'news')).toHaveLength(1);
    expect(seen[0]!.newsType).toBe(NewsType.Economy);
  });

  it('keeps delivering after a listener throws', () => {
    const bus = new SimEventBus();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const seen: SimEvent[] = [];
    bus.on(() => { throw new Error('bad subscriber'); });
    bus.on((e) => seen.push(e));
    const s = makeState();
    bus.prime(s);
    s.townManager.buildVersion = 1;
    bus.poll(s);
    expect(seen).toHaveLength(1);
    warn.mockRestore();
  });

  it('stops delivering to an unsubscribed listener', () => {
    const bus = new SimEventBus();
    const seen: SimEvent[] = [];
    const off = bus.on((e) => seen.push(e));
    const s = makeState();
    bus.prime(s);
    s.townManager.buildVersion = 1;
    bus.poll(s);
    off();
    s.townManager.buildVersion = 2;
    bus.poll(s);
    expect(seen).toHaveLength(1);
  });
});
