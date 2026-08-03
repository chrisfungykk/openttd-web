/**
 * Story book (P3, spec 63 §3) — `story_gui.cpp`.
 *
 * Pages in creation order with a selector, and the selected page's elements.
 * A goal element renders the goal's *current* text, so the page stays in step
 * with a goal it points at.
 */

import { str } from '../lang/strings';
import { PixWindow, type PixWindowManager } from './window';
import { vbox, hbox, label, textBtn } from './widget';
import { elementPrefix, StoryElementType, type StoryPageRow, type StoryElementRow } from '../gs_windows';

const PREV = 1;
const NEXT = 2;
const ELEMENT_BASE = 100;

const BODY_W = 340;

export interface StoryBookHooks {
  pages: () => StoryPageRow[];
  elements: (page: number) => StoryElementRow[];
  /** Scroll to a location element's tile. */
  goToTile: (tile: number) => void;
  /** A story button was pressed. */
  press: (elementId: number, type: StoryElementType, reference: number) => void;
}

export function openStoryBook(mgr: PixWindowManager, hooks: StoryBookHooks): PixWindow {
  let index = 0;

  const build = () => {
    const pages = hooks.pages();
    if (index >= pages.length) index = Math.max(0, pages.length - 1);
    const page = pages[index];
    const elements = page ? hooks.elements(page.id) : [];

    const elementRows = elements.map((e, i) =>
      e.clickable
        ? textBtn(ELEMENT_BASE + i, `${elementPrefix(e.type)}${e.text}`,
          { minWidth: BODY_W, minHeight: 16 })
        : label(e.text, { minWidth: BODY_W, minHeight: 16 }));

    const root = vbox([
      hbox([
        textBtn(PREV, index > 0 ? '‹' : '·', { minWidth: 22, minHeight: 18 }),
        label(page ? page.title : 'No story pages', { minWidth: BODY_W - 100, minHeight: 18 }),
        textBtn(NEXT, index < pages.length - 1 ? '›' : '·', { minWidth: 22, minHeight: 18 }),
        label(page ? `${index + 1}/${pages.length}` : '', { minWidth: 46, minHeight: 18 }),
      ], { space: 2 }),
      ...(elementRows.length > 0
        ? elementRows
        : [label(page ? '(this page is empty)' : '', { minWidth: BODY_W, minHeight: 16 })]),
    ], { space: 2, pad: [3, 3, 3, 3] });

    return { root, pages, elements };
  };

  let current = build();
  const win = new PixWindow(current.root, { title: str('STR_STORY_BOOK'), persistKey: 'storybook' });

  const apply = (): void => {
    current = build();
    win.applyContent(current.root);
    wire();
  };
  win.refresh = apply;

  function wire(): void {
    win.setTooltip(PREV, str('STR_PREVIOUS_PAGE'));
    win.setTooltip(NEXT, str('STR_NEXT_PAGE'));
    win.onClick(PREV, () => { if (index > 0) { index--; apply(); } });
    win.onClick(NEXT, () => { if (index < current.pages.length - 1) { index++; apply(); } });
    current.elements.forEach((e: StoryElementRow, i: number) => {
      if (!e.clickable) return;
      win.onClick(ELEMENT_BASE + i, () => {
        if (e.type === StoryElementType.Location) hooks.goToTile(e.reference);
        else hooks.press(e.id, e.type, e.reference);
      });
    });
  }
  wire();

  mgr.add(win);
  return win;
}
