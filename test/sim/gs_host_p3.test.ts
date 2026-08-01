/**
 * P3 (spec 63) — the game-script host: goals, questions, story pages and
 * league tables, plus the commands that drive them.
 */

import { describe, expect, it } from 'vitest';
import { Simulation } from '../../src/sim/simulation';
import { saveGame, loadGame } from '../../src/sim/save';
import {
  GameScriptHost, GoalType, GoalQuestionKind, StoryElementType,
  GLOBAL_COMPANY, GOAL_QUESTION_BUTTON_COUNT, GQT_END, SPET_END,
  isValidGoalDestination, questionButtons,
} from '../../src/sim/gs_host';

const host = (): GameScriptHost => new GameScriptHost();

describe('P3 goal destinations (goal.cpp:40-58)', () => {
  it('accepts an unlinked goal outright', () => {
    expect(isValidGoalDestination(GoalType.None, 999, {})).toBe(true);
  });

  it('refuses a destination that does not resolve', () => {
    const check = { industryExists: (id: number) => id === 1 };
    expect(isValidGoalDestination(GoalType.Industry, 1, check)).toBe(true);
    expect(isValidGoalDestination(GoalType.Industry, 2, check)).toBe(false);
  });

  it('checks each type against its own pool', () => {
    const check = {
      tileExists: () => false, townExists: () => true,
      companyExists: () => false, storyPageExists: () => true,
    };
    expect(isValidGoalDestination(GoalType.Tile, 0, check)).toBe(false);
    expect(isValidGoalDestination(GoalType.Town, 0, check)).toBe(true);
    expect(isValidGoalDestination(GoalType.Company, 0, check)).toBe(false);
    expect(isValidGoalDestination(GoalType.StoryPage, 0, check)).toBe(true);
  });
});

describe('P3 goals (goal.cpp:60-241)', () => {
  it('creates a goal with its text and empty progress', () => {
    const h = host();
    const g = h.createGoal(GLOBAL_COMPANY, GoalType.None, 0, 'Connect two towns')!;
    expect(g).toMatchObject({ id: 1, text: 'Connect two towns', progress: '', completed: false });
  });

  it('refuses an empty goal text', () => {
    expect(host().createGoal(GLOBAL_COMPANY, GoalType.None, 0, '')).toBeNull();
  });

  it('refuses a goal pointing at nothing', () => {
    const h = host();
    expect(h.createGoal(0, GoalType.Town, 7, 'Serve the town', { townExists: () => false }))
      .toBeNull();
  });

  it('revalidates the destination when it is changed', () => {
    const h = host();
    const g = h.createGoal(0, GoalType.None, 0, 'A goal')!;
    expect(h.setGoalDestination(g.id, GoalType.Town, 3, { townExists: () => false })).toBe(false);
    expect(g.type).toBe(GoalType.None); // unchanged
    expect(h.setGoalDestination(g.id, GoalType.Town, 3, { townExists: () => true })).toBe(true);
    expect(g).toMatchObject({ type: GoalType.Town, dst: 3 });
  });

  it('updates text, progress and completion separately', () => {
    const h = host();
    const g = h.createGoal(0, GoalType.None, 0, 'Original')!;
    expect(h.setGoalText(g.id, 'Revised')).toBe(true);
    expect(h.setGoalProgress(g.id, '3 / 10')).toBe(true);
    expect(h.setGoalCompleted(g.id, true)).toBe(true);
    expect(g).toMatchObject({ text: 'Revised', progress: '3 / 10', completed: true });
  });

  it('refuses to blank a goal’s text but allows clearing its progress', () => {
    const h = host();
    const g = h.createGoal(0, GoalType.None, 0, 'Text')!;
    expect(h.setGoalText(g.id, '')).toBe(false);
    expect(h.setGoalProgress(g.id, '')).toBe(true);
  });

  it('reports failure for an unknown goal', () => {
    const h = host();
    expect(h.setGoalText(99, 'x')).toBe(false);
    expect(h.removeGoal(99)).toBe(false);
  });

  it('shows a company its own goals plus every global one', () => {
    const h = host();
    h.createGoal(GLOBAL_COMPANY, GoalType.None, 0, 'Everyone');
    h.createGoal(0, GoalType.None, 0, 'Company 0');
    h.createGoal(1, GoalType.None, 0, 'Company 1');
    expect(h.goalsFor(0).map((g) => g.text)).toEqual(['Everyone', 'Company 0']);
    expect(h.goalsFor(1).map((g) => g.text)).toEqual(['Everyone', 'Company 1']);
  });

  it('lists in ascending id, whatever order things were removed in', () => {
    const h = host();
    h.createGoal(0, GoalType.None, 0, 'A');
    const b = h.createGoal(0, GoalType.None, 0, 'B')!;
    h.createGoal(0, GoalType.None, 0, 'C');
    h.removeGoal(b.id);
    expect(h.allGoals().map((g) => g.text)).toEqual(['A', 'C']);
  });
});

describe('P3 goal questions (goal.cpp:243-320)', () => {
  it('stores a question with its button mask', () => {
    const h = host();
    const q = h.askQuestion(42, 0, GoalQuestionKind.Question, 0b11, 'Continue?')!;
    expect(q).toMatchObject({ uniqueId: 42, buttonMask: 0b11 });
    expect(questionButtons(q.buttonMask)).toEqual([0, 1]);
  });

  it('refuses a question with no buttons — it could never be dismissed', () => {
    expect(host().askQuestion(1, 0, GoalQuestionKind.Question, 0, 'Stuck?')).toBeNull();
  });

  it('refuses empty text and an out-of-range kind', () => {
    const h = host();
    expect(h.askQuestion(1, 0, GoalQuestionKind.Question, 1, '')).toBeNull();
    expect(h.askQuestion(1, 0, GQT_END as GoalQuestionKind, 1, 'Text')).toBeNull();
  });

  it('masks off bits past the button count', () => {
    const q = host().askQuestion(1, 0, GoalQuestionKind.Warning, 0xffffffff, 'Careful')!;
    expect(questionButtons(q.buttonMask)).toHaveLength(GOAL_QUESTION_BUTTON_COUNT);
  });

  it('accepts only a button the mask actually offered', () => {
    const h = host();
    h.askQuestion(7, 0, GoalQuestionKind.Question, 0b101, 'Pick');
    expect(h.answerQuestion(7, 1)).toBe(false); // bit 1 was never offered
    expect(h.answerQuestion(7, 2)).toBe(true);
    expect(h.questions.has(7)).toBe(false); // answering closes it
  });

  it('reports failure for an unknown question', () => {
    expect(host().answerQuestion(99, 0)).toBe(false);
  });
});

describe('P3 story book (story.cpp:200-460)', () => {
  it('orders pages by creation, not by id', () => {
    const h = host();
    const a = h.createPage(GLOBAL_COMPANY, 1950, 'First');
    h.createPage(GLOBAL_COMPANY, 1950, 'Second');
    h.removePage(a.id);
    const c = h.createPage(GLOBAL_COMPANY, 1950, 'Third');
    // `Third` takes a fresh sortValue, so it lands after `Second` even though
    // its id may be lower than one already used.
    expect(h.pagesFor(0).map((p) => p.title)).toEqual(['Second', 'Third']);
    expect(c.sortValue).toBeGreaterThan(1);
  });

  it('shows a company its own pages plus the global ones', () => {
    const h = host();
    h.createPage(GLOBAL_COMPANY, 0, 'Everyone');
    h.createPage(1, 0, 'Company 1');
    expect(h.pagesFor(0).map((p) => p.title)).toEqual(['Everyone']);
    expect(h.pagesFor(1).map((p) => p.title)).toEqual(['Everyone', 'Company 1']);
  });

  it('adds elements to a page, in id order', () => {
    const h = host();
    const p = h.createPage(GLOBAL_COMPANY, 0, 'Page');
    h.addElement(p.id, StoryElementType.Text, 0, 'Some prose');
    h.addElement(p.id, StoryElementType.Location, 500, 'Go here');
    expect(h.elementsOf(p.id).map((e) => e.type))
      .toEqual([StoryElementType.Text, StoryElementType.Location]);
  });

  it('refuses an element on a page that does not exist', () => {
    expect(host().addElement(9, StoryElementType.Text, 0, 'x')).toBeNull();
  });

  it('refuses an out-of-range element type', () => {
    const h = host();
    const p = h.createPage(GLOBAL_COMPANY, 0, 'Page');
    expect(h.addElement(p.id, SPET_END as StoryElementType, 0, 'x')).toBeNull();
  });

  it('refuses a text element with no text', () => {
    const h = host();
    const p = h.createPage(GLOBAL_COMPANY, 0, 'Page');
    expect(h.addElement(p.id, StoryElementType.Text, 0, '')).toBeNull();
    // A location element carries a tile, so its text may be empty.
    expect(h.addElement(p.id, StoryElementType.Location, 5, '')).not.toBeNull();
  });

  it('refuses a goal element pointing at no goal, and on update too', () => {
    const h = host();
    const p = h.createPage(GLOBAL_COMPANY, 0, 'Page');
    expect(h.addElement(p.id, StoryElementType.Goal, 1, '')).toBeNull();
    const g = h.createGoal(0, GoalType.None, 0, 'A goal')!;
    const el = h.addElement(p.id, StoryElementType.Goal, g.id, '')!;
    expect(h.updateElement(el.id, 99, '')).toBe(false);
    expect(h.updateElement(el.id, g.id, 'now with text')).toBe(true);
  });

  it('removes a page’s elements with it — element ids are pool-wide', () => {
    const h = host();
    const p = h.createPage(GLOBAL_COMPANY, 0, 'Page');
    const other = h.createPage(GLOBAL_COMPANY, 0, 'Other');
    h.addElement(p.id, StoryElementType.Text, 0, 'gone');
    h.addElement(other.id, StoryElementType.Text, 0, 'kept');
    h.removePage(p.id);
    expect(h.elements.size).toBe(1);
    expect(h.elementsOf(other.id)).toHaveLength(1);
  });

  it('updates a page’s title and date', () => {
    const h = host();
    const p = h.createPage(GLOBAL_COMPANY, 1950, 'Old');
    expect(h.setPageTitle(p.id, 'New')).toBe(true);
    expect(h.setPageDate(p.id, 1960)).toBe(true);
    expect(p).toMatchObject({ title: 'New', date: 1960 });
    expect(h.setPageTitle(99, 'x')).toBe(false);
  });
});

describe('P3 league tables (league_cmd.cpp:40-170)', () => {
  const table = () => {
    const h = host();
    const t = h.createTable('Best hauliers', 'Top of the table', 'Updated monthly')!;
    return { h, t };
  };

  it('refuses a table with no title', () => {
    expect(host().createTable('', '', '')).toBeNull();
  });

  it('sorts rows by rating, highest first', () => {
    const { h, t } = table();
    h.addLeagueElement(t.id, 100, 0, 'Third', '100');
    h.addLeagueElement(t.id, 900, 1, 'First', '900');
    h.addLeagueElement(t.id, 500, 2, 'Second', '500');
    expect(h.leagueRows(t.id).map((e) => e.text)).toEqual(['First', 'Second', 'Third']);
  });

  it('breaks a rating tie on id, so the order is deterministic', () => {
    const { h, t } = table();
    h.addLeagueElement(t.id, 100, 0, 'A', '');
    h.addLeagueElement(t.id, 100, 1, 'B', '');
    expect(h.leagueRows(t.id).map((e) => e.text)).toEqual(['A', 'B']);
  });

  it('keeps the score string separate from the rating it sorts on', () => {
    const { h, t } = table();
    const e = h.addLeagueElement(t.id, 1_200_000, 0, 'Acme', '£1.2M')!;
    expect(e.rating).toBe(1_200_000);
    expect(e.score).toBe('£1.2M');
  });

  it('updates data and score through separate commands', () => {
    const { h, t } = table();
    const e = h.addLeagueElement(t.id, 10, 0, 'Acme', '10')!;
    expect(h.updateLeagueElementScore(e.id, 99, '99')).toBe(true);
    expect(e).toMatchObject({ rating: 99, score: '99', text: 'Acme' });
    expect(h.updateLeagueElementData(e.id, 1, 'Acme Ltd', { type: GoalType.Town, target: 4 })).toBe(true);
    expect(e).toMatchObject({ text: 'Acme Ltd', company: 1, rating: 99 });
    expect(e.link).toEqual({ type: GoalType.Town, target: 4 });
  });

  it('refuses an element on a table that does not exist, or with no text', () => {
    const { h, t } = table();
    expect(h.addLeagueElement(99, 1, 0, 'x', '')).toBeNull();
    expect(h.addLeagueElement(t.id, 1, 0, '', '')).toBeNull();
  });

  it('removes a table’s elements with it', () => {
    const { h, t } = table();
    h.addLeagueElement(t.id, 1, 0, 'Row', '');
    expect(h.removeTable(t.id)).toBe(true);
    expect(h.leagueElements.size).toBe(0);
    expect(h.removeTable(t.id)).toBe(false);
  });
});

describe('P3 host lifecycle', () => {
  it('is empty until something is posted', () => {
    const h = host();
    expect(h.isEmpty).toBe(true);
    h.createGoal(0, GoalType.None, 0, 'A goal');
    expect(h.isEmpty).toBe(false);
  });

  it('round-trips through serialize/restore, allocators included', () => {
    const h = host();
    const g = h.createGoal(GLOBAL_COMPANY, GoalType.None, 0, 'Goal')!;
    const p = h.createPage(GLOBAL_COMPANY, 1950, 'Page');
    h.addElement(p.id, StoryElementType.Goal, g.id, '');
    const t = h.createTable('Table', '', '')!;
    h.addLeagueElement(t.id, 5, 0, 'Row', '5');
    h.askQuestion(9, 0, GoalQuestionKind.Information, 1, 'Note');

    const copy = host();
    copy.restore(h.serialize());
    expect(copy.allGoals()).toEqual(h.allGoals());
    expect(copy.elementsOf(p.id)).toEqual(h.elementsOf(p.id));
    expect(copy.leagueRows(t.id)).toEqual(h.leagueRows(t.id));
    expect(copy.questions.get(9)).toEqual(h.questions.get(9));
    // The next created goal must not reuse an id.
    expect(copy.createGoal(0, GoalType.None, 0, 'Next')!.id).toBe(g.id + 1);
  });
});

describe('P3 commands', () => {
  const push = (sim: Simulation, type: string, payload: Record<string, number | string>): void => {
    sim.commands.submit({ tick: sim.state.tick, type, payload });
  };

  it('posts a goal through the command stream', () => {
    const sim = new Simulation(1, { mapSizeX: 64, mapSizeY: 64 });
    push(sim, 'gs_create_goal', { company: -1, type: GoalType.None, dst: 0, text: 'Build a railway' });
    sim.tick();
    expect(sim.state.gs.allGoals().map((g) => g.text)).toEqual(['Build a railway']);
  });

  it('validates a destination against the live world', () => {
    const sim = new Simulation(1, { mapSizeX: 64, mapSizeY: 64 });
    push(sim, 'gs_create_goal', { company: -1, type: GoalType.Town, dst: 99, text: 'Serve town 99' });
    sim.tick();
    expect(sim.state.gs.allGoals()).toHaveLength(0); // no such town
  });

  it('updates progress and completion', () => {
    const sim = new Simulation(1, { mapSizeX: 64, mapSizeY: 64 });
    push(sim, 'gs_create_goal', { company: -1, type: GoalType.None, dst: 0, text: 'Goal' });
    sim.tick();
    const id = sim.state.gs.allGoals()[0]!.id;
    push(sim, 'gs_set_goal_progress', { goal: id, text: '1 / 2' });
    push(sim, 'gs_set_goal_completed', { goal: id, completed: 1 });
    sim.tick();
    expect(sim.state.gs.goals.get(id)).toMatchObject({ progress: '1 / 2', completed: true });
  });

  it('posts a story page with an element', () => {
    const sim = new Simulation(1, { mapSizeX: 64, mapSizeY: 64 });
    push(sim, 'gs_create_page', { company: -1, title: 'Chapter One' });
    sim.tick();
    const page = sim.state.gs.pagesFor(0)[0]!;
    push(sim, 'gs_add_element', { page: page.id, type: StoryElementType.Text, reference: 0, text: 'Once upon a time' });
    sim.tick();
    expect(sim.state.gs.elementsOf(page.id)[0]!.text).toBe('Once upon a time');
  });

  it('posts a league table and orders its rows', () => {
    const sim = new Simulation(1, { mapSizeX: 64, mapSizeY: 64 });
    push(sim, 'gs_create_table', { title: 'Scores', header: '', footer: '' });
    sim.tick();
    const t = sim.state.gs.allTables()[0]!;
    push(sim, 'gs_add_league_element', { table: t.id, rating: 10, company: -1, text: 'Low', score: '10' });
    push(sim, 'gs_add_league_element', { table: t.id, rating: 90, company: -1, text: 'High', score: '90' });
    sim.tick();
    expect(sim.state.gs.leagueRows(t.id).map((e) => e.text)).toEqual(['High', 'Low']);
  });

  it('answers a question only with an offered button', () => {
    const sim = new Simulation(1, { mapSizeX: 64, mapSizeY: 64 });
    push(sim, 'gs_goal_question', { id: 5, company: -1, kind: GoalQuestionKind.Question, buttons: 0b101, text: 'Pick' });
    sim.tick();
    push(sim, 'gs_goal_answer', { id: 5, button: 1 });
    sim.tick();
    expect(sim.state.gs.questions.has(5)).toBe(true); // refused
    push(sim, 'gs_goal_answer', { id: 5, button: 0 });
    sim.tick();
    expect(sim.state.gs.questions.has(5)).toBe(false);
  });
});

describe('P3 determinism + save', () => {
  it('a scriptless game keeps the host empty', () => {
    const sim = new Simulation(2, { mapSizeX: 64, mapSizeY: 64 });
    sim.run(20);
    expect(sim.state.gs.isEmpty).toBe(true);
  });

  it('replays identically with script state posted', () => {
    const run = (): string => {
      const sim = new Simulation(31, { mapSizeX: 64, mapSizeY: 64 });
      sim.commands.submit({ tick: 0, type: 'gs_create_goal',
        payload: { company: -1, type: GoalType.None, dst: 0, text: 'Goal' } });
      sim.commands.submit({ tick: 1, type: 'gs_create_table',
        payload: { title: 'Scores', header: '', footer: '' } });
      sim.run(30);
      return sim.hash();
    };
    expect(run()).toBe(run());
  });

  it('round-trips the host through save/load', () => {
    const sim = new Simulation(8, { mapSizeX: 64, mapSizeY: 64 });
    const g = sim.state.gs.createGoal(GLOBAL_COMPANY, GoalType.None, 0, 'Saved goal')!;
    sim.state.gs.setGoalProgress(g.id, 'halfway');
    const p = sim.state.gs.createPage(GLOBAL_COMPANY, 1950, 'Saved page');
    sim.state.gs.addElement(p.id, StoryElementType.Text, 0, 'Prose');
    const t = sim.state.gs.createTable('Saved table', '', '')!;
    sim.state.gs.addLeagueElement(t.id, 7, 0, 'Row', '7');

    const loaded = loadGame(saveGame(sim));
    expect(loaded.state.gs.allGoals()[0]).toMatchObject({ text: 'Saved goal', progress: 'halfway' });
    expect(loaded.state.gs.elementsOf(p.id)[0]!.text).toBe('Prose');
    expect(loaded.state.gs.leagueRows(t.id)[0]!.score).toBe('7');
    expect(loaded.hash()).toBe(sim.hash());
  });
});
