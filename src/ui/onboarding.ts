/**
 * Onboarding hints / empty states (U7, spec 53 §4) — pure.
 *
 * No upstream equivalent: OpenTTD ships a tutorial *scenario*, not an in-game
 * hint layer. This is the empty-state layer the Roadmap v4 U7 card calls for —
 * a hint per "you have nothing of this kind yet" state, shown at most once, in
 * a fixed priority order.
 *
 * The scripted tutorial is Roadmap P4, over the P3 GS host.
 */

import { str } from './lang/strings';

/** The slice of game state the hints test. */
export interface OnboardingSnapshot {
  railTiles: number;
  stations: number;
  depots: number;
  vehicles: number;
  /** Vehicles that have at least one order. */
  vehiclesWithOrders: number;
  /** Income over the last completed quarter. */
  lastQuarterIncome: number;
}

export interface OnboardingHint {
  id: string;
  title: string;
  body: string;
  /** Command palette id the hint's action button runs, when it has one. */
  action?: string;
  actionLabel?: string;
  /**
   * P4 (spec 64 §5): the command whose *control* the overlay outlines, so
   * "open the rail toolbar" points at the button rather than describing it.
   * Presentation-only — a missing target degrades to the hint text alone.
   */
  highlight?: string;
}

/**
 * The rules, in priority order (spec 53 §4). The first whose predicate holds is
 * the hint shown — a player with track but no station sees "add a station", not
 * "build a track", even though both describe a lack of progress.
 */
export const HINT_RULES: ReadonlyArray<{
  hint: OnboardingHint;
  when: (s: OnboardingSnapshot) => boolean;
}> = [
  {
    hint: {
      id: 'build-track',
      title: str('STR_LAY_SOME_TRACK'),
      body: 'Open the rail toolbar and drag a line between two industries.',
      action: 'build.rail',
      actionLabel: 'Rail toolbar',
    },
    when: (s) => s.railTiles === 0,
  },
  {
    hint: {
      id: 'build-station',
      title: str('STR_ADD_A_STATION_AT_EACH_END'),
      body: 'A train only earns when it loads at one station and unloads at another.',
      action: 'build.rail',
      actionLabel: 'Rail toolbar',
    },
    when: (s) => s.stations === 0,
  },
  {
    hint: {
      id: 'build-depot',
      title: str('STR_BUILD_A_DEPOT'),
      body: 'Vehicles are bought in a depot. Put one on a siding off your line.',
      action: 'build.rail',
      actionLabel: 'Rail toolbar',
    },
    when: (s) => s.depots === 0,
  },
  {
    hint: {
      id: 'buy-vehicle',
      title: str('STR_BUY_A_TRAIN'),
      body: 'Pick an engine from the purchase list, then a wagon for your cargo.',
      action: 'win.buildvehicle',
      actionLabel: 'New vehicles',
    },
    when: (s) => s.vehicles === 0,
  },
  {
    hint: {
      id: 'give-orders',
      title: str('STR_GIVE_IT_ORDERS'),
      body: 'Tell the train where to load and where to unload, then start it.',
      action: 'win.fleet',
      actionLabel: 'Vehicle list',
    },
    when: (s) => s.vehiclesWithOrders === 0,
  },
  {
    hint: {
      id: 'check-finances',
      title: str('STR_WATCH_THE_MONEY'),
      body: 'Nothing came in last quarter. The graphs show which routes pay.',
      action: 'win.finances',
      actionLabel: 'Finances',
    },
    when: (s) => s.lastQuarterIncome <= 0,
  },
];

/**
 * The hint to show, or null when the player is past all of them (or has
 * dismissed the one that applies).
 */
export function nextHint(
  s: OnboardingSnapshot, dismissed: ReadonlySet<string>,
): OnboardingHint | null {
  for (const rule of HINT_RULES) {
    if (!rule.when(s)) continue;
    if (dismissed.has(rule.hint.id)) continue;
    return rule.hint;
  }
  return null;
}

/** Every hint whose state currently applies, ignoring dismissal (for tests). */
export function applicableHints(s: OnboardingSnapshot): OnboardingHint[] {
  return HINT_RULES.filter((r) => r.when(s)).map((r) => r.hint);
}

const STORAGE_KEY = 'ottd.onboarding';

export function loadDismissed(): Set<string> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return new Set();
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((x): x is string => typeof x === 'string'));
  } catch {
    return new Set();
  }
}

export function saveDismissed(ids: ReadonlySet<string>): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify([...ids]));
  } catch {
    /* storage disabled — hints reappear next session, which is harmless */
  }
}

export function dismiss(ids: ReadonlySet<string>, id: string): Set<string> {
  const next = new Set(ids);
  next.add(id);
  return next;
}
