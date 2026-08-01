/**
 * P4 (spec 64) — the built-in tutorial: the step machine over the P3 host, its
 * latching completion, and the story page that records progress.
 */

import { describe, expect, it } from 'vitest';
import { Simulation } from '../../src/sim/simulation';
import { saveGame, loadGame } from '../../src/sim/save';
import {
  TUTORIAL_STEPS, emptyTutorial, startTutorial, tickTutorial, stopTutorial,
  stepComplete, progressText, currentHighlight,
  type TutorialWorld,
} from '../../src/sim/scripts/tutorial';
import { GameScriptHost, StoryElementType } from '../../src/sim/gs_host';

const world = (o: Partial<TutorialWorld> = {}): TutorialWorld => ({
  railTiles: 0, stations: 0, depots: 0, vehicles: 0,
  vehiclesWithOrders: 0, lastQuarterIncome: 0, ...o,
});

/** A world satisfying every step up to and including `n`. */
const worldThrough = (n: number): TutorialWorld => world({
  railTiles: n >= 0 ? 8 : 0,
  stations: n >= 1 ? 2 : 0,
  depots: n >= 2 ? 1 : 0,
  vehicles: n >= 3 ? 1 : 0,
  vehiclesWithOrders: n >= 4 ? 1 : 0,
  lastQuarterIncome: n >= 5 ? 100 : 0,
});

describe('P4 steps', () => {
  it('teaches the sequence in order', () => {
    expect(TUTORIAL_STEPS.map((s) => s.id)).toEqual([
      'lay-track', 'two-stations', 'build-depot', 'buy-train', 'give-orders', 'earn',
    ]);
  });

  it('completes each step against its own threshold', () => {
    expect(stepComplete(TUTORIAL_STEPS[0]!, world({ railTiles: 7 }))).toBe(false);
    expect(stepComplete(TUTORIAL_STEPS[0]!, world({ railTiles: 8 }))).toBe(true);
    expect(stepComplete(TUTORIAL_STEPS[1]!, world({ stations: 1 }))).toBe(false);
    expect(stepComplete(TUTORIAL_STEPS[1]!, world({ stations: 2 }))).toBe(true);
    expect(stepComplete(TUTORIAL_STEPS[5]!, world({ lastQuarterIncome: 0 }))).toBe(false);
    expect(stepComplete(TUTORIAL_STEPS[5]!, world({ lastQuarterIncome: 1 }))).toBe(true);
  });

  it('renders a counted step as a fraction and a one-shot as a state', () => {
    expect(progressText(TUTORIAL_STEPS[0]!, world({ railTiles: 3 }))).toBe('3 / 8');
    expect(progressText(TUTORIAL_STEPS[0]!, world({ railTiles: 99 }))).toBe('8 / 8');
    expect(progressText(TUTORIAL_STEPS[2]!, world())).toBe('not yet');
    expect(progressText(TUTORIAL_STEPS[2]!, world({ depots: 1 }))).toBe('done');
  });

  it('points each step at a control to highlight', () => {
    for (const s of TUTORIAL_STEPS) expect(s.highlight).toBeTruthy();
  });
});

describe('P4 the tutorial script', () => {
  const start = () => {
    const host = new GameScriptHost();
    const st = startTutorial(host, world());
    return { host, st };
  };

  it('posts a story page and step 1’s goal on start', () => {
    const { host, st } = start();
    expect(host.pagesFor(0)).toHaveLength(1);
    expect(host.allGoals()).toHaveLength(1);
    expect(host.goals.get(st.goalId)!.text).toBe(TUTORIAL_STEPS[0]!.title);
  });

  it('tracks the active goal with a live goal element (spec 63 §3)', () => {
    const { host, st } = start();
    const elements = host.elementsOf(st.pageId);
    const goalEl = elements.find((e) => e.type === StoryElementType.Goal)!;
    expect(goalEl.reference).toBe(st.goalId);
  });

  it('keeps the goal’s progress line current while a step is unfinished', () => {
    const { host, st } = start();
    expect(tickTutorial(host, st, world({ railTiles: 3 })))
      .toEqual({ kind: 'progress', step: 0 });
    expect(host.goals.get(st.goalId)!.progress).toBe('3 / 8');
    expect(host.goals.get(st.goalId)!.completed).toBe(false);
  });

  it('advances when a step is met, completing the old goal and posting the next', () => {
    const { host, st } = start();
    const first = st.goalId;
    expect(tickTutorial(host, st, worldThrough(0)))
      .toEqual({ kind: 'advanced', from: 0, to: 1 });
    expect(host.goals.get(first)!.completed).toBe(true);
    expect(st.goalId).not.toBe(first);
    expect(host.goals.get(st.goalId)!.text).toBe(TUTORIAL_STEPS[1]!.title);
  });

  it('records each completed step on the story page', () => {
    const { host, st } = start();
    tickTutorial(host, st, worldThrough(0));
    const texts = host.elementsOf(st.pageId)
      .filter((e) => e.type === StoryElementType.Text)
      .map((e) => e.text);
    expect(texts).toContain(TUTORIAL_STEPS[0]!.done);
  });

  it('latches: undoing a completed step does not go back', () => {
    const { host, st } = start();
    tickTutorial(host, st, worldThrough(0));
    expect(st.step).toBe(1);
    // The player demolishes all the track again.
    tickTutorial(host, st, world({ railTiles: 0 }));
    expect(st.step).toBe(1); // still on step 2 — the goal carries the state
    expect(host.goals.get(1)!.completed).toBe(true);
  });

  it('walks the whole tutorial to the end', () => {
    const { host, st } = start();
    const events: string[] = [];
    for (let i = 0; i < TUTORIAL_STEPS.length; i++) {
      events.push(tickTutorial(host, st, worldThrough(i)).kind);
    }
    expect(events).toEqual(['advanced', 'advanced', 'advanced', 'advanced', 'advanced', 'finished']);
    expect(st.step).toBe(TUTORIAL_STEPS.length);
    // Every step's goal is completed, and the page tells the story.
    expect(host.allGoals().every((g) => g.completed)).toBe(true);
    expect(host.elementsOf(st.pageId).filter((e) => e.type === StoryElementType.Text).length)
      .toBe(TUTORIAL_STEPS.length + 2); // intro + one per step + the closing line
  });

  it('stays finished once done', () => {
    const { host, st } = start();
    for (let i = 0; i < TUTORIAL_STEPS.length; i++) tickTutorial(host, st, worldThrough(i));
    expect(tickTutorial(host, st, worldThrough(5))).toEqual({ kind: 'finished' });
  });

  it('removes the live goal element when it finishes', () => {
    const { host, st } = start();
    for (let i = 0; i < TUTORIAL_STEPS.length; i++) tickTutorial(host, st, worldThrough(i));
    expect(host.elementsOf(st.pageId).some((e) => e.type === StoryElementType.Goal)).toBe(false);
  });

  it('reports the control to highlight, and nothing once finished', () => {
    const { host, st } = start();
    expect(currentHighlight(st)).toBe(TUTORIAL_STEPS[0]!.highlight);
    for (let i = 0; i < TUTORIAL_STEPS.length; i++) tickTutorial(host, st, worldThrough(i));
    expect(currentHighlight(st)).toBeNull();
  });

  it('leaves no residue when stopped', () => {
    const { host, st } = start();
    tickTutorial(host, st, worldThrough(0));
    stopTutorial(host, st);
    expect(host.pages.size).toBe(0);
    expect(host.elements.size).toBe(0); // the page took its elements with it
    expect(st).toEqual(emptyTutorial());
  });
});

describe('P4 integration', () => {
  const push = (sim: Simulation, type: string, payload: Record<string, number>): void => {
    sim.commands.submit({ tick: sim.state.tick, type, payload });
  };

  it('is off by default, and the host stays empty', () => {
    const sim = new Simulation(1, { mapSizeX: 64, mapSizeY: 64 });
    sim.run(10);
    expect(sim.state.tutorialEnabled).toBe(false);
    expect(sim.state.gs.isEmpty).toBe(true);
  });

  it('the command starts it, posting a goal and a page', () => {
    const sim = new Simulation(1, { mapSizeX: 64, mapSizeY: 64 });
    push(sim, 'tutorial', { on: 1 });
    sim.tick();
    expect(sim.state.tutorialEnabled).toBe(true);
    expect(sim.state.gs.allGoals()).toHaveLength(1);
    expect(sim.state.gs.pagesFor(0)).toHaveLength(1);
  });

  it('the command stops it, removing what it posted', () => {
    const sim = new Simulation(1, { mapSizeX: 64, mapSizeY: 64 });
    push(sim, 'tutorial', { on: 1 });
    sim.tick();
    push(sim, 'tutorial', { on: 0 });
    sim.tick();
    expect(sim.state.tutorialEnabled).toBe(false);
    expect(sim.state.gs.pages.size).toBe(0);
  });

  it('starting twice is a no-op rather than a second page', () => {
    const sim = new Simulation(1, { mapSizeX: 64, mapSizeY: 64 });
    push(sim, 'tutorial', { on: 1 });
    push(sim, 'tutorial', { on: 1 });
    sim.tick();
    expect(sim.state.gs.pagesFor(0)).toHaveLength(1);
  });

  it('replays identically with the tutorial running', () => {
    const run = (): string => {
      const sim = new Simulation(41, { mapSizeX: 64, mapSizeY: 64 });
      sim.commands.submit({ tick: 0, type: 'tutorial', payload: { on: 1 } });
      sim.run(200);
      return sim.hash();
    };
    expect(run()).toBe(run());
  });

  it('round-trips the tutorial cursor through save/load', () => {
    const sim = new Simulation(9, { mapSizeX: 64, mapSizeY: 64 });
    push(sim, 'tutorial', { on: 1 });
    sim.tick();
    const before = { ...sim.state.tutorial };

    const loaded = loadGame(saveGame(sim));
    expect(loaded.state.tutorialEnabled).toBe(true);
    expect(loaded.state.tutorial).toEqual(before);
    expect(loaded.state.gs.allGoals()).toHaveLength(1);
    expect(loaded.hash()).toBe(sim.hash());
  });
});
