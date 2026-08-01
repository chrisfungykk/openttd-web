/**
 * Game-script window models (P3, spec 63 §5) — pure.
 *
 * `goal_gui.cpp` (the goals list and the question modal), `story_gui.cpp` (the
 * story book) and `league_gui.cpp` (the league table). Text and structure only;
 * the pix windows render what these return.
 */

import {
  GoalType, GoalQuestionKind, StoryElementType, GLOBAL_COMPANY,
  questionButtons,
  type GameScriptHost, type Goal, type StoryPage, type LeagueElement,
} from '../sim/gs_host';

/* -------------------------------------------------------------- goals */

export interface GoalRow {
  id: number;
  /** "✓" for a completed goal, "·" otherwise. */
  mark: string;
  text: string;
  /** The progress line, or '' when the script has not set one. */
  progress: string;
  /** True when this goal is only for the viewing company. */
  isPrivate: boolean;
  /** Where clicking scrolls to, or null when the goal is unlinked. */
  destination: { type: GoalType; id: number } | null;
}

export function goalRows(host: GameScriptHost, company: number): GoalRow[] {
  return host.goalsFor(company).map((g: Goal) => ({
    id: g.id,
    mark: g.completed ? '✓' : '·',
    text: g.text,
    progress: g.progress,
    isPrivate: g.company !== GLOBAL_COMPANY,
    destination: g.type === GoalType.None ? null : { type: g.type, id: g.dst },
  }));
}

export function goalsSummary(host: GameScriptHost, company: number): string {
  const rows = host.goalsFor(company);
  if (rows.length === 0) return 'No goals';
  const done = rows.filter((g) => g.completed).length;
  return `${done} of ${rows.length} goal${rows.length === 1 ? '' : 's'} complete`;
}

/* ---------------------------------------------------------- questions */

export interface QuestionView {
  uniqueId: number;
  /** "Question" / "Information" / "Warning" / "Error" — the modal's heading. */
  kindText: string;
  text: string;
  /** Button indices the mask offered, low bit first. */
  buttons: number[];
  /** A label per offered button. */
  labels: string[];
}

/**
 * Upstream's button strings are chosen by the script from a fixed list; ours
 * names the first few conventionally and numbers the rest, so a script that
 * asks for buttons 0 and 1 gets a recognisable Yes/No.
 */
const BUTTON_LABELS: readonly string[] = [
  'Yes', 'No', 'OK', 'Cancel', 'Continue', 'Stop', 'Retry', 'Ignore', 'Close',
];

export function questionView(host: GameScriptHost, uniqueId: number): QuestionView | null {
  const q = host.questions.get(uniqueId);
  if (!q) return null;
  const buttons = questionButtons(q.buttonMask);
  return {
    uniqueId,
    kindText: kindText(q.kind),
    text: q.text,
    buttons,
    labels: buttons.map((b) => BUTTON_LABELS[b] ?? `Option ${b + 1}`),
  };
}

export function kindText(kind: GoalQuestionKind): string {
  switch (kind) {
    case GoalQuestionKind.Information: return 'Information';
    case GoalQuestionKind.Warning: return 'Warning';
    case GoalQuestionKind.Error: return 'Error';
    default: return 'Question';
  }
}

/** The oldest open question for a company, or null — the modal shows one. */
export function pendingQuestion(host: GameScriptHost, company: number): QuestionView | null {
  const ids = [...host.questions.values()]
    .filter((q) => q.company === GLOBAL_COMPANY || q.company === company)
    .sort((a, b) => a.uniqueId - b.uniqueId);
  const first = ids[0];
  return first ? questionView(host, first.uniqueId) : null;
}

/* -------------------------------------------------------- story book */

export interface StoryPageRow {
  id: number;
  title: string;
  date: number;
}

export interface StoryElementRow {
  id: number;
  type: StoryElementType;
  text: string;
  /** True when clicking does something — a location or a button. */
  clickable: boolean;
  reference: number;
}

export function storyPages(host: GameScriptHost, company: number): StoryPageRow[] {
  return host.pagesFor(company).map((p: StoryPage) => ({
    id: p.id, title: p.title, date: p.date,
  }));
}

/**
 * A page's elements as rendered. A `Goal` element shows the goal's *current*
 * text, so a story page stays in step with a goal it points at — that
 * indirection is the element type's whole purpose.
 */
export function storyElements(host: GameScriptHost, page: number): StoryElementRow[] {
  return host.elementsOf(page).map((e) => {
    let text = e.text;
    if (e.type === StoryElementType.Goal) {
      text = host.goals.get(e.reference)?.text ?? '(missing goal)';
    }
    return {
      id: e.id,
      type: e.type,
      text,
      clickable: e.type !== StoryElementType.Text,
      reference: e.reference,
    };
  });
}

/** A short label for an element's kind, for the row prefix. */
export function elementPrefix(type: StoryElementType): string {
  switch (type) {
    case StoryElementType.Location: return '⌖ ';
    case StoryElementType.Goal: return '◆ ';
    case StoryElementType.ButtonPush:
    case StoryElementType.ButtonTile:
    case StoryElementType.ButtonVehicle: return '▸ ';
    default: return '';
  }
}

/* ------------------------------------------------------ league table */

export interface LeagueRow {
  rank: number;
  text: string;
  score: string;
  company: number;
  /** Whether clicking the row goes somewhere. */
  clickable: boolean;
}

export function leagueRows(host: GameScriptHost, table: number): LeagueRow[] {
  return host.leagueRows(table).map((e: LeagueElement, i: number) => ({
    rank: i + 1,
    text: e.text,
    score: e.score !== '' ? e.score : String(e.rating),
    company: e.company,
    clickable: e.link !== null,
  }));
}

export function leagueTitles(host: GameScriptHost): { id: number; title: string }[] {
  return host.allTables().map((t) => ({ id: t.id, title: t.title }));
}

export { GoalType, GoalQuestionKind, StoryElementType, GLOBAL_COMPANY };
export type { GameScriptHost };
