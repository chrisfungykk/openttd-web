/**
 * Goals window + question modal (P3, spec 63 §1-§2) — `goal_gui.cpp`.
 *
 * The goals list shows this company's goals and every global one, with the
 * progress line the script maintains; clicking a linked goal scrolls to its
 * destination. A pending question opens as a modal whose buttons are exactly
 * the ones the script's mask offered.
 */

import { str } from '../lang/strings';
import { PixWindow, type PixWindowManager } from './window';
import { vbox, hbox, label, textBtn } from './widget';
import type { GoalRow, QuestionView } from '../gs_windows';

const ROW_BASE = 100;
const BUTTON_BASE = 200;

const TEXT_W = 300;
const PROGRESS_W = 110;

export interface GoalsHooks {
  rows: () => GoalRow[];
  summary: () => string;
  /** Scroll the viewport to a goal's destination. */
  goTo: (type: number, id: number) => void;
  /** The oldest open question, if any. */
  question: () => QuestionView | null;
  /** Answer it. */
  answer: (uniqueId: number, button: number) => void;
}

export function openGoals(mgr: PixWindowManager, hooks: GoalsHooks): PixWindow {
  const build = () => {
    const rows = hooks.rows();
    const listed = rows.map((r, i) => hbox([
      textBtn(ROW_BASE + i, `${r.mark} ${r.text}${r.isPrivate ? '' : ' (all companies)'}`,
        { minWidth: TEXT_W, minHeight: 16 }),
      label(r.progress, { minWidth: PROGRESS_W, minHeight: 16 }),
    ], { space: 2 }));

    const root = vbox([
      hbox([
        label(str('STR_GOAL'), { minWidth: TEXT_W, minHeight: 14 }),
        label(str('STR_PROGRESS'), { minWidth: PROGRESS_W, minHeight: 14 }),
      ], { space: 2 }),
      ...(listed.length > 0 ? listed : [label(str('STR_NO_GOALS'), { minWidth: TEXT_W, minHeight: 16 })]),
      label(hooks.summary(), { minWidth: TEXT_W + PROGRESS_W, minHeight: 14 }),
    ], { space: 2, pad: [3, 3, 3, 3] });

    return { root, rows };
  };

  let current = build();
  const win = new PixWindow(current.root, { title: str('STR_GOALS'), persistKey: 'goals' });

  const apply = (): void => {
    current = build();
    win.applyContent(current.root);
    wire();
    // A question posted since the last refresh opens on top of the list.
    maybeAsk();
  };
  win.refresh = apply;

  let questionWin: PixWindow | null = null;
  function maybeAsk(): void {
    if (questionWin && !questionWin.closed) return;
    const q = hooks.question();
    if (!q) return;
    questionWin = openGoalQuestion(mgr, q, (button) => {
      hooks.answer(q.uniqueId, button);
      apply();
    });
  }

  function wire(): void {
    current.rows.forEach((r: GoalRow, i: number) => {
      win.setTooltip(ROW_BASE + i, r.destination ? 'Show this goal’s destination' : r.text);
      win.onClick(ROW_BASE + i, () => {
        if (r.destination) hooks.goTo(r.destination.type, r.destination.id);
      });
    });
  }
  wire();
  maybeAsk();

  mgr.add(win);
  return win;
}

/** The question modal: one button per bit the script's mask set. */
export function openGoalQuestion(
  mgr: PixWindowManager, q: QuestionView, onAnswer: (button: number) => void,
): PixWindow {
  /** Wrap to `cols` characters so a long question does not run off the window. */
  const wrap = (text: string, cols: number): string[] => {
    const out: string[] = [];
    let line = '';
    for (const word of text.split(' ')) {
      if (line === '') { line = word; continue; }
      if (line.length + 1 + word.length > cols) { out.push(line); line = word; }
      else line += ` ${word}`;
    }
    if (line !== '') out.push(line);
    return out;
  };

  const root = vbox([
    label(q.kindText, { minWidth: 260, minHeight: 16 }),
    ...wrap(q.text, 40).map((l) => label(l, { minWidth: 260, minHeight: 14 })),
    hbox(q.buttons.map((b, i) =>
      textBtn(BUTTON_BASE + i, q.labels[i] ?? `Option ${b + 1}`, { minWidth: 76, minHeight: 20 })),
    { space: 4 }),
  ], { space: 3, pad: [4, 4, 4, 4] });

  const win = new PixWindow(root, { title: q.kindText, x: 260, y: 140 });
  q.buttons.forEach((b, i) => {
    win.onClick(BUTTON_BASE + i, () => { onAnswer(b); win.close(); });
  });
  mgr.add(win);
  return win;
}
