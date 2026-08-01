/**
 * U7 oracles — news presentation + onboarding (spec 53).
 * Ports of news_type.h:77-103 (`NewsStyle` / `NewsDisplay`), news_func.h:18-53
 * (the helper→style mapping), news_gui.cpp:322-342 (`_news_type_data` ages) and
 * :768-780 (the display dispatch). §4's hint rules have no upstream source.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import {
  styleFor, flagsFor, isExpired, newsAction, defaultNewsDisplay, cycleDisplay,
  loadNewsDisplay, saveNewsDisplay, tickerProgress, tickerVisible,
  NewsType, NewsStyle, NewsDisplay, NEWS_MAX_AGE, NEWS_TYPE_NAMES,
  NEWS_STYLE_NAMES, NF_NO_TRANSPARENCY, NF_SHADED, NF_IN_COLOUR,
  TICKER_IN, TICKER_OUT,
} from '../../src/ui/news_presentation';
import {
  nextHint, applicableHints, dismiss, loadDismissed, saveDismissed,
  HINT_RULES, type OnboardingSnapshot,
} from '../../src/ui/onboarding';

// ---- news styles (spec 53 §1) -------------------------------------------

describe('NewsStyle mapping (news_func.h:18-53)', () => {
  it('has the five upstream layouts', () => {
    expect(NEWS_STYLE_NAMES).toEqual(['Thin', 'Small', 'Normal', 'Vehicle', 'Company']);
  });

  it('tile / industry / vehicle events are Thin (news_func.h:32,47,52)', () => {
    for (const t of [
      NewsType.ArrivalCompany, NewsType.ArrivalOther, NewsType.Accident,
      NewsType.AccidentOther, NewsType.IndustryOpen, NewsType.IndustryClose,
      NewsType.IndustryCompany, NewsType.IndustryOther, NewsType.IndustryNobody,
    ]) {
      expect(styleFor(t)).toBe(NewsStyle.Thin);
    }
  });

  it('advice is Small (news_func.h:42)', () => {
    expect(styleFor(NewsType.Advice)).toBe(NewsStyle.Small);
  });

  it('company news is Company (news_func.h:22)', () => {
    expect(styleFor(NewsType.CompanyInfo)).toBe(NewsStyle.Company);
  });

  it('a new engine is Vehicle (engine.cpp:1126)', () => {
    expect(styleFor(NewsType.NewVehicles)).toBe(NewsStyle.Vehicle);
  });

  it('economy / subsidies / general are Normal (bare AddNewsItem)', () => {
    for (const t of [NewsType.Economy, NewsType.Subsidies, NewsType.General]) {
      expect(styleFor(t)).toBe(NewsStyle.Normal);
    }
  });

  it('every type maps to exactly one style, and all five are reachable', () => {
    const used = new Set<number>();
    for (let t = 0; t < NEWS_TYPE_NAMES.length; t++) used.add(styleFor(t));
    expect(used.size).toBe(5);
  });
});

describe('NewsFlag (news_type.h:87-93)', () => {
  it('the Thin helpers set NoTransparency + Shaded', () => {
    const f = flagsFor(NewsType.Accident);
    expect(f & NF_NO_TRANSPARENCY).toBeTruthy();
    expect(f & NF_SHADED).toBeTruthy();
  });

  it('advice is InColour', () => {
    expect(flagsFor(NewsType.Advice) & NF_IN_COLOUR).toBeTruthy();
  });

  it('a Normal item carries no flags', () => {
    expect(flagsFor(NewsType.Economy)).toBe(0);
  });
});

// ---- per-type age (spec 53 §2) ------------------------------------------

describe('_news_type_data ages (news_gui.cpp:324-339)', () => {
  it('ports the age table verbatim', () => {
    expect(NEWS_MAX_AGE).toEqual([60, 60, 90, 90, 60, 90, 90, 30, 30, 30, 30, 150, 30, 90, 180, 60]);
    expect(NEWS_MAX_AGE).toHaveLength(NEWS_TYPE_NAMES.length);
  });

  it('expiry is per type — advice outlives economy by five times', () => {
    expect(isExpired(NewsType.Economy, 31)).toBe(true);
    expect(isExpired(NewsType.Economy, 30)).toBe(false);
    expect(isExpired(NewsType.Advice, 31)).toBe(false);
    expect(isExpired(NewsType.Advice, 151)).toBe(true);
    // Subsidies live longest (180 days).
    expect(isExpired(NewsType.Subsidies, 180)).toBe(false);
  });
});

// ---- display dispatch (spec 53 §2) --------------------------------------

describe('NewsDisplay dispatch (news_gui.cpp:768-780)', () => {
  it('defaults every type to the full newspaper', () => {
    const d = defaultNewsDisplay();
    for (let t = 0; t < NEWS_TYPE_NAMES.length; t++) expect(d[t]).toBe(NewsDisplay.Full);
    expect(newsAction(NewsType.Accident, d)).toBe('newspaper');
  });

  it('Off shows only the status-bar reminder, Summary the ticker', () => {
    const d = defaultNewsDisplay();
    d[NewsType.Accident] = NewsDisplay.Off;
    d[NewsType.Economy] = NewsDisplay.Summary;
    expect(newsAction(NewsType.Accident, d)).toBe('reminder');
    expect(newsAction(NewsType.Economy, d)).toBe('ticker');
  });

  it('an unset type still resolves (defaults to the newspaper)', () => {
    expect(newsAction(NewsType.General, {})).toBe('newspaper');
  });

  it('cycling steps Off → Ticker → Newspaper → Off without mutating', () => {
    const a = defaultNewsDisplay();
    const b = cycleDisplay(a, NewsType.Accident);
    expect(b[NewsType.Accident]).toBe(NewsDisplay.Off); // Full(2) + 1 wraps to 0
    expect(a[NewsType.Accident]).toBe(NewsDisplay.Full);
    expect(cycleDisplay(b, NewsType.Accident)[NewsType.Accident]).toBe(NewsDisplay.Summary);
  });
});

describe('news display persistence', () => {
  beforeEach(() => {
    const data = new Map<string, string>();
    (globalThis as unknown as { localStorage: Storage }).localStorage = {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => void data.set(k, v),
      removeItem: (k: string) => void data.delete(k),
      clear: () => data.clear(),
      key: () => null,
      length: 0,
    } as unknown as Storage;
  });

  it('round-trips through storage', () => {
    const d = defaultNewsDisplay();
    d[NewsType.Accident] = NewsDisplay.Off;
    saveNewsDisplay(d);
    expect(loadNewsDisplay()[NewsType.Accident]).toBe(NewsDisplay.Off);
  });

  it('a corrupt store falls back to the defaults', () => {
    localStorage.setItem('ottd.newsDisplay', '{not json');
    expect(loadNewsDisplay()[NewsType.Accident]).toBe(NewsDisplay.Full);
  });

  it('out-of-range values are ignored rather than trusted', () => {
    localStorage.setItem('ottd.newsDisplay', JSON.stringify({ 0: 99, 1: -1, 2: 1 }));
    const d = loadNewsDisplay();
    expect(d[0]).toBe(NewsDisplay.Full);
    expect(d[1]).toBe(NewsDisplay.Full);
    expect(d[2]).toBe(NewsDisplay.Summary);
  });
});

// ---- ticker (spec 53 §3) ------------------------------------------------

describe('ticker timeline', () => {
  it('scrolls in, holds, then scrolls out', () => {
    expect(tickerProgress(0)).toBe(1);          // fully right
    expect(tickerProgress(TICKER_IN)).toBe(0);  // arrived
    expect(tickerProgress(0.5)).toBe(0);        // holding
    expect(tickerProgress(TICKER_OUT)).toBe(0); // about to leave
    expect(tickerProgress(1)).toBe(-1);         // fully left
  });

  it('is monotonic across the whole run', () => {
    let prev = 2;
    for (let t = 0; t <= 1.0001; t += 0.05) {
      const x = tickerProgress(t);
      expect(x).toBeLessThanOrEqual(prev + 1e-9);
      prev = x;
    }
  });

  it('reports visibility over [0,1)', () => {
    expect(tickerVisible(0)).toBe(true);
    expect(tickerVisible(0.99)).toBe(true);
    expect(tickerVisible(1)).toBe(false);
    expect(tickerVisible(-0.1)).toBe(false);
  });
});

// ---- onboarding (spec 53 §4) --------------------------------------------

const snap = (over: Partial<OnboardingSnapshot> = {}): OnboardingSnapshot => ({
  railTiles: 10,
  stations: 2,
  depots: 1,
  vehicles: 1,
  vehiclesWithOrders: 1,
  lastQuarterIncome: 100,
  ...over,
});

describe('onboarding hints', () => {
  it('a fresh game asks for track first', () => {
    expect(nextHint(snap({ railTiles: 0, stations: 0, depots: 0, vehicles: 0, vehiclesWithOrders: 0, lastQuarterIncome: 0 }), new Set())?.id)
      .toBe('build-track');
  });

  it('priority order holds: track but no station shows the station hint', () => {
    // Both rules "apply" in the sense that progress is missing; the earlier one
    // must not win once its own condition is satisfied.
    const s = snap({ railTiles: 10, stations: 0, depots: 0, vehicles: 0, vehiclesWithOrders: 0, lastQuarterIncome: 0 });
    expect(applicableHints(s).map((h) => h.id)).not.toContain('build-track');
    expect(nextHint(s, new Set())?.id).toBe('build-station');
  });

  it('walks the whole ladder in order', () => {
    const steps: Array<[Partial<OnboardingSnapshot>, string]> = [
      [{ railTiles: 0 }, 'build-track'],
      [{ stations: 0 }, 'build-station'],
      [{ depots: 0 }, 'build-depot'],
      [{ vehicles: 0 }, 'buy-vehicle'],
      [{ vehiclesWithOrders: 0 }, 'give-orders'],
      [{ lastQuarterIncome: 0 }, 'check-finances'],
    ];
    for (const [over, id] of steps) {
      expect(nextHint(snap(over), new Set())?.id).toBe(id);
    }
  });

  it('a fully-established player sees nothing', () => {
    expect(nextHint(snap(), new Set())).toBeNull();
  });

  it('a dismissed hint is skipped and the next applicable one shows', () => {
    const s = snap({ railTiles: 0, stations: 0 });
    expect(nextHint(s, new Set(['build-track']))?.id).toBe('build-station');
    expect(nextHint(s, new Set(['build-track', 'build-station']))).toBeNull();
  });

  it('every hint has a body and a unique id', () => {
    const ids = HINT_RULES.map((r) => r.hint.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const r of HINT_RULES) {
      expect(r.hint.title.length).toBeGreaterThan(0);
      expect(r.hint.body.length).toBeGreaterThan(0);
    }
  });

  it('every hint action is a real command id', () => {
    // The ids must match the U2 command table, or the button does nothing.
    const known = new Set([
      'build.rail', 'win.buildvehicle', 'win.fleet', 'win.finances',
    ]);
    for (const r of HINT_RULES) {
      if (r.hint.action) expect(known.has(r.hint.action)).toBe(true);
    }
  });

  it('dismiss does not mutate the input set', () => {
    const a = new Set(['x']);
    const b = dismiss(a, 'y');
    expect([...b].sort()).toEqual(['x', 'y']);
    expect([...a]).toEqual(['x']);
  });

  it('dismissals round-trip through storage, and a corrupt store is empty', () => {
    const data = new Map<string, string>();
    (globalThis as unknown as { localStorage: Storage }).localStorage = {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => void data.set(k, v),
      removeItem: (k: string) => void data.delete(k),
      clear: () => data.clear(),
      key: () => null,
      length: 0,
    } as unknown as Storage;
    saveDismissed(new Set(['build-track']));
    expect([...loadDismissed()]).toEqual(['build-track']);
    localStorage.setItem('ottd.onboarding', '{not json');
    expect(loadDismissed().size).toBe(0);
  });
});
