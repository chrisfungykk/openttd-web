/**
 * The built-in tutorial (P4, spec 64) — pure.
 *
 * The first thing to use the P3 game-script host: a state machine that posts
 * goals and a story page, watches the world, and advances as the player does
 * each step. Upstream ships its own tutorial as a game script rather than as
 * engine code, precisely because the host API is enough; the same holds here,
 * and this is that script written in TypeScript.
 *
 * U7's hint ladder stays as it was for free play — it is stateless by design,
 * which is right for "you have no depots" and wrong for a tutorial that needs
 * order, memory and a record.
 */

import {
  GameScriptHost, GoalType, StoryElementType, GLOBAL_COMPANY,
} from '../gs_host';

/** What a step's predicate reads — U7's snapshot plus what later steps need. */
export interface TutorialWorld {
  railTiles: number;
  stations: number;
  depots: number;
  vehicles: number;
  vehiclesWithOrders: number;
  lastQuarterIncome: number;
}

export interface TutorialStep {
  id: string;
  /** The goal text posted for this step. */
  title: string;
  /** The story-page line recorded when it completes. */
  done: string;
  /** The command whose control the overlay highlights. */
  highlight?: string;
  /** How far along the player is, for the goal's progress line. */
  progress: (w: TutorialWorld) => { have: number; need: number };
}

/**
 * The steps (spec 64 §2). Thresholds are deliberately low: the tutorial teaches
 * the *sequence*, and a player who builds a sprawling network still finishes
 * step 1.
 */
export const TUTORIAL_STEPS: readonly TutorialStep[] = [
  {
    id: 'lay-track',
    title: 'Lay at least 8 tiles of track',
    done: 'You laid your first stretch of railway.',
    highlight: 'build.rail',
    progress: (w) => ({ have: w.railTiles, need: 8 }),
  },
  {
    id: 'two-stations',
    title: 'Build a station at each end of the line',
    done: 'Two stations — now the line has somewhere to load and unload.',
    highlight: 'build.rail',
    progress: (w) => ({ have: w.stations, need: 2 }),
  },
  {
    id: 'build-depot',
    title: 'Add a depot beside the line',
    done: 'A depot: where trains are bought and serviced.',
    highlight: 'build.rail',
    progress: (w) => ({ have: w.depots, need: 1 }),
  },
  {
    id: 'buy-train',
    title: 'Buy a train in the depot',
    done: 'Your first train is on the roster.',
    highlight: 'win.buildvehicle',
    progress: (w) => ({ have: w.vehicles, need: 1 }),
  },
  {
    id: 'give-orders',
    title: 'Order the train to visit both stations',
    done: 'The train knows its route.',
    highlight: 'win.fleet',
    progress: (w) => ({ have: w.vehiclesWithOrders, need: 1 }),
  },
  {
    id: 'earn',
    title: 'Deliver cargo and turn a profit',
    done: 'A profitable quarter — the railway pays for itself.',
    highlight: 'win.finances',
    progress: (w) => ({ have: w.lastQuarterIncome > 0 ? 1 : 0, need: 1 }),
  },
];

/** Is a step satisfied by this world? */
export function stepComplete(step: TutorialStep, w: TutorialWorld): boolean {
  const { have, need } = step.progress(w);
  return have >= need;
}

/** The progress line a step's goal shows. */
export function progressText(step: TutorialStep, w: TutorialWorld): string {
  const { have, need } = step.progress(w);
  if (need === 1) return have >= 1 ? 'done' : 'not yet';
  return `${Math.min(have, need)} / ${need}`;
}

/** What `tick` did, so the caller can react (the highlight, mostly). */
export type TutorialEvent =
  | { kind: 'idle' }
  | { kind: 'progress'; step: number }
  | { kind: 'advanced'; from: number; to: number }
  | { kind: 'finished' };

/**
 * The tutorial's own state. Kept beside the host rather than inside it: the
 * host is the *API*, and this is one script using it.
 */
export interface TutorialState {
  /** Index of the active step, or `TUTORIAL_STEPS.length` when finished. */
  step: number;
  /** Goal id of the active step, or 0 when none is posted. */
  goalId: number;
  /** The story page this tutorial writes to. */
  pageId: number;
  /** The `SPET_GOAL` element tracking the active goal. */
  goalElementId: number;
}

export function emptyTutorial(): TutorialState {
  return { step: 0, goalId: 0, pageId: 0, goalElementId: 0 };
}

/**
 * Start the tutorial: create the story page and post step 1's goal.
 *
 * The page also carries a `SPET_GOAL` element, which renders the goal's *live*
 * text (spec 63 §3) — so the page tracks the active step's progress without the
 * tutorial touching it again.
 */
export function startTutorial(host: GameScriptHost, w: TutorialWorld): TutorialState {
  const st = emptyTutorial();
  const page = host.createPage(GLOBAL_COMPANY, 0, 'Getting Started');
  st.pageId = page.id;
  host.addElement(page.id, StoryElementType.Text, 0,
    'Follow these steps to build your first working railway.');
  postStep(host, st, 0, w);
  return st;
}

/** Post a step's goal and point the page's goal element at it. */
function postStep(
  host: GameScriptHost, st: TutorialState, index: number, w: TutorialWorld,
): void {
  const step = TUTORIAL_STEPS[index];
  if (!step) return;
  const goal = host.createGoal(GLOBAL_COMPANY, GoalType.None, 0, step.title);
  if (!goal) return;
  st.goalId = goal.id;
  st.step = index;
  host.setGoalProgress(goal.id, progressText(step, w));
  if (st.goalElementId !== 0) host.removeElement(st.goalElementId);
  const el = host.addElement(st.pageId, StoryElementType.Goal, goal.id, '');
  st.goalElementId = el ? el.id : 0;
}

/**
 * One tick of the tutorial (spec 64 §3).
 *
 * A step is **latching**: completing it marks its goal completed and moves on,
 * and the goal — not the predicate — carries that state. Demolishing the track
 * after step 1 is therefore harmless, which is the whole reason this is a
 * script rather than another stateless hint rule.
 */
export function tickTutorial(
  host: GameScriptHost, st: TutorialState, w: TutorialWorld,
): TutorialEvent {
  if (st.step >= TUTORIAL_STEPS.length) return { kind: 'finished' };
  const step = TUTORIAL_STEPS[st.step]!;

  if (!stepComplete(step, w)) {
    host.setGoalProgress(st.goalId, progressText(step, w));
    return { kind: 'progress', step: st.step };
  }

  host.setGoalCompleted(st.goalId, true);
  host.setGoalProgress(st.goalId, 'done');
  host.addElement(st.pageId, StoryElementType.Text, 0, step.done);

  const from = st.step;
  const next = st.step + 1;
  if (next >= TUTORIAL_STEPS.length) {
    st.step = next;
    st.goalId = 0;
    if (st.goalElementId !== 0) {
      host.removeElement(st.goalElementId);
      st.goalElementId = 0;
    }
    host.addElement(st.pageId, StoryElementType.Text, 0,
      'That is the whole loop: build, connect, run, earn. The rest is scale.');
    return { kind: 'finished' };
  }
  postStep(host, st, next, w);
  return { kind: 'advanced', from, to: next };
}

/** Stop the tutorial, leaving no residue (spec 64 §6). */
export function stopTutorial(host: GameScriptHost, st: TutorialState): void {
  if (st.goalId !== 0) host.removeGoal(st.goalId);
  if (st.pageId !== 0) host.removePage(st.pageId);
  st.step = 0;
  st.goalId = 0;
  st.pageId = 0;
  st.goalElementId = 0;
}

/** The command whose control should be highlighted, or null when finished. */
export function currentHighlight(st: TutorialState): string | null {
  return TUTORIAL_STEPS[st.step]?.highlight ?? null;
}
