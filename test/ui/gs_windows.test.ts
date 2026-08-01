/**
 * P3 (spec 63 §5) — the game-script window models: goal rows, the question
 * modal, the story book's element rendering, and the league table.
 */

import { describe, expect, it } from 'vitest';
import {
  goalRows, goalsSummary, questionView, pendingQuestion, kindText,
  storyPages, storyElements, elementPrefix, leagueRows, leagueTitles,
} from '../../src/ui/gs_windows';
import {
  GameScriptHost, GoalType, GoalQuestionKind, StoryElementType, GLOBAL_COMPANY,
} from '../../src/sim/gs_host';

const host = (): GameScriptHost => new GameScriptHost();

describe('P3 goal rows', () => {
  it('marks completed goals and carries the progress line', () => {
    const h = host();
    const a = h.createGoal(GLOBAL_COMPANY, GoalType.None, 0, 'Open goal')!;
    const b = h.createGoal(GLOBAL_COMPANY, GoalType.None, 0, 'Done goal')!;
    h.setGoalProgress(a.id, '2 / 5');
    h.setGoalCompleted(b.id, true);
    const rows = goalRows(h, 0);
    expect(rows[0]).toMatchObject({ mark: '·', text: 'Open goal', progress: '2 / 5' });
    expect(rows[1]).toMatchObject({ mark: '✓', text: 'Done goal' });
  });

  it('distinguishes a private goal from a global one', () => {
    const h = host();
    h.createGoal(GLOBAL_COMPANY, GoalType.None, 0, 'Everyone');
    h.createGoal(0, GoalType.None, 0, 'Just me');
    expect(goalRows(h, 0).map((r) => r.isPrivate)).toEqual([false, true]);
  });

  it('exposes a destination only for a linked goal', () => {
    const h = host();
    h.createGoal(0, GoalType.None, 0, 'Unlinked');
    h.createGoal(0, GoalType.Town, 3, 'Linked');
    const rows = goalRows(h, 0);
    expect(rows[0]!.destination).toBeNull();
    expect(rows[1]!.destination).toEqual({ type: GoalType.Town, id: 3 });
  });

  it('summarises how many are complete', () => {
    const h = host();
    expect(goalsSummary(h, 0)).toBe('No goals');
    const g = h.createGoal(0, GoalType.None, 0, 'One')!;
    expect(goalsSummary(h, 0)).toBe('0 of 1 goal complete');
    h.setGoalCompleted(g.id, true);
    h.createGoal(0, GoalType.None, 0, 'Two');
    expect(goalsSummary(h, 0)).toBe('1 of 2 goals complete');
  });
});

describe('P3 question modal', () => {
  it('names each question kind', () => {
    expect(kindText(GoalQuestionKind.Question)).toBe('Question');
    expect(kindText(GoalQuestionKind.Information)).toBe('Information');
    expect(kindText(GoalQuestionKind.Warning)).toBe('Warning');
    expect(kindText(GoalQuestionKind.Error)).toBe('Error');
  });

  it('offers exactly the buttons the mask set, with labels', () => {
    const h = host();
    h.askQuestion(1, 0, GoalQuestionKind.Question, 0b11, 'Proceed?');
    const v = questionView(h, 1)!;
    expect(v.buttons).toEqual([0, 1]);
    expect(v.labels).toEqual(['Yes', 'No']);
  });

  it('numbers a button past the named ones', () => {
    const h = host();
    h.askQuestion(1, 0, GoalQuestionKind.Question, 1 << 15, 'Odd');
    expect(questionView(h, 1)!.labels).toEqual(['Option 16']);
  });

  it('returns null for a question that is not open', () => {
    expect(questionView(host(), 9)).toBeNull();
  });

  it('shows the oldest question addressed to this company', () => {
    const h = host();
    h.askQuestion(5, 1, GoalQuestionKind.Question, 1, 'For company 1');
    h.askQuestion(9, GLOBAL_COMPANY, GoalQuestionKind.Information, 1, 'For everyone');
    expect(pendingQuestion(h, 0)!.uniqueId).toBe(9);
    expect(pendingQuestion(h, 1)!.uniqueId).toBe(5);
  });

  it('has nothing pending when no question is open', () => {
    expect(pendingQuestion(host(), 0)).toBeNull();
  });
});

describe('P3 story book', () => {
  it('lists pages in creation order', () => {
    const h = host();
    h.createPage(GLOBAL_COMPANY, 1950, 'One');
    h.createPage(GLOBAL_COMPANY, 1951, 'Two');
    expect(storyPages(h, 0).map((p) => p.title)).toEqual(['One', 'Two']);
  });

  it('renders a goal element with the goal’s *current* text', () => {
    const h = host();
    const g = h.createGoal(0, GoalType.None, 0, 'Original text')!;
    const p = h.createPage(GLOBAL_COMPANY, 0, 'Page');
    h.addElement(p.id, StoryElementType.Goal, g.id, 'ignored');
    expect(storyElements(h, p.id)[0]!.text).toBe('Original text');
    // The whole point of the indirection: the page follows the goal.
    h.setGoalText(g.id, 'Revised text');
    expect(storyElements(h, p.id)[0]!.text).toBe('Revised text');
  });

  it('says so when a goal element points at a removed goal', () => {
    const h = host();
    const g = h.createGoal(0, GoalType.None, 0, 'Doomed')!;
    const p = h.createPage(GLOBAL_COMPANY, 0, 'Page');
    h.addElement(p.id, StoryElementType.Goal, g.id, '');
    h.removeGoal(g.id);
    expect(storyElements(h, p.id)[0]!.text).toBe('(missing goal)');
  });

  it('marks every element but plain text as clickable', () => {
    const h = host();
    const p = h.createPage(GLOBAL_COMPANY, 0, 'Page');
    h.addElement(p.id, StoryElementType.Text, 0, 'Prose');
    h.addElement(p.id, StoryElementType.Location, 42, 'Go here');
    h.addElement(p.id, StoryElementType.ButtonPush, 0, 'Press me');
    expect(storyElements(h, p.id).map((e) => e.clickable)).toEqual([false, true, true]);
  });

  it('prefixes each element kind distinctly', () => {
    expect(elementPrefix(StoryElementType.Text)).toBe('');
    expect(elementPrefix(StoryElementType.Location)).not.toBe('');
    expect(elementPrefix(StoryElementType.Goal)).not.toBe(elementPrefix(StoryElementType.Location));
    expect(elementPrefix(StoryElementType.ButtonPush))
      .toBe(elementPrefix(StoryElementType.ButtonTile));
  });
});

describe('P3 league table', () => {
  const filled = () => {
    const h = host();
    const t = h.createTable('Hauliers', 'Top', 'Bottom')!;
    h.addLeagueElement(t.id, 10, 0, 'Third', '10');
    h.addLeagueElement(t.id, 90, 1, 'First', '£90k');
    h.addLeagueElement(t.id, 50, GLOBAL_COMPANY, 'Second', '', { type: GoalType.Town, target: 2 });
    return { h, t };
  };

  it('ranks rows highest first', () => {
    const { h, t } = filled();
    expect(leagueRows(h, t.id).map((r) => [r.rank, r.text]))
      .toEqual([[1, 'First'], [2, 'Second'], [3, 'Third']]);
  });

  it('shows the script’s score string, falling back to the rating', () => {
    const { h, t } = filled();
    const rows = leagueRows(h, t.id);
    expect(rows[0]!.score).toBe('£90k');
    expect(rows[1]!.score).toBe('50'); // no score string given
  });

  it('marks only linked rows clickable', () => {
    const { h, t } = filled();
    expect(leagueRows(h, t.id).map((r) => r.clickable)).toEqual([false, true, false]);
  });

  it('lists the tables a script created', () => {
    const { h, t } = filled();
    expect(leagueTitles(h)).toEqual([{ id: t.id, title: 'Hauliers' }]);
    expect(leagueTitles(host())).toEqual([]);
  });
});
