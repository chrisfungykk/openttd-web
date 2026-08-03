/**
 * Newspaper windows (U7, spec 53 §1) — the five `NewsStyle` layouts.
 *
 * `_news_window_layout` (news_gui.cpp:303-309) maps a style to its window
 * description. Ours renders the five as distinct pix layouts: Thin and Company
 * carry a masthead plus a body row, Small is a compact info panel, Normal is
 * text only, and Vehicle previews the engine. The *newsprint art* is a base-set
 * sprite set we do not decode into windows (spec 53 §5) — the layouts differ,
 * the paper texture does not exist.
 */

import { str } from '../lang/strings';
import { PixWindow, type PixWindowManager } from './window';
import { vbox, hbox, label, inset, textBtn, spacer } from './widget';
import { drawText, drawBevel } from './draw';
import {
  NewsStyle, styleFor, flagsFor, NF_SHADED,
  NEWS_TYPE_NAMES, type NewsType,
} from '../news_presentation';

const BODY_ID = 1300;
const CLOSE_ID = 1301;
const GOTO_ID = 1302;

const ROW_H = 14;

export interface NewspaperHooks {
  type: NewsType;
  /** Headline text. */
  headline: string;
  /** Extra body lines (the Small/Normal styles show these). */
  body?: string[];
  /** Date line, as the paper's dateline. */
  date: string;
  /** Locate the referenced object, when the item has one. */
  onGoto?: (() => void) | undefined;
}

/** Window geometry per style — the layouts `_news_window_layout` selects. */
function styleGeometry(style: NewsStyle): { w: number; rows: number; masthead: boolean } {
  switch (style) {
    case NewsStyle.Thin: return { w: 380, rows: 4, masthead: true };
    case NewsStyle.Small: return { w: 300, rows: 3, masthead: false };
    case NewsStyle.Vehicle: return { w: 340, rows: 4, masthead: false };
    case NewsStyle.Company: return { w: 400, rows: 5, masthead: true };
    case NewsStyle.Normal:
    default: return { w: 360, rows: 4, masthead: true };
  }
}

export function openNewspaper(
  mgr: PixWindowManager,
  hooks: NewspaperHooks,
): PixWindow {
  const style = styleFor(hooks.type);
  const flags = flagsFor(hooks.type);
  const geo = styleGeometry(style);

  const root = vbox(
    [
      spacer({ minWidth: geo.w, minHeight: 0 }),
      inset('', { id: BODY_ID, minWidth: geo.w, minHeight: geo.rows * ROW_H + 18 }),
      hbox(
        [
          textBtn(GOTO_ID, str('STR_LOCATE'), { minWidth: 90, minHeight: 18 }),
          textBtn(CLOSE_ID, str('STR_DISMISS'), { minWidth: 90, minHeight: 18 }),
        ],
        { space: 2 },
      ),
    ],
    { space: 2, pad: [3, 3, 3, 3] },
  );

  const win = new PixWindow(root, {
    title: NEWS_TYPE_NAMES[hooks.type] ?? 'News',
  });

  win.setTooltip(GOTO_ID, str('STR_CENTRE_THE_VIEW_ON_WHAT_THIS'));
  win.setTooltip(CLOSE_ID, str('STR_DISMISS_THIS_MESSAGE'));
  win.onClick(CLOSE_ID, () => win.close());
  win.onClick(GOTO_ID, () => {
    hooks.onGoto?.();
    win.close();
  });

  win.postDraw = (ctx, w): void => {
    const body = w.widgetRect(BODY_ID);
    if (!body) return;
    // NewsFlag::Shaded dims the paper (news_type.h:90).
    const paper = (flags & NF_SHADED) !== 0 ? '#1a222c' : '#222b36';
    drawBevel(ctx, body.x, body.y, body.w, body.h, 'inset', paper);

    let y = body.y + 2;
    if (geo.masthead) {
      // The masthead line the newspaper styles carry.
      drawText(ctx, body.x, y, body.w, ROW_H, 'THE TRANSPORT CHRONICLE', 'center', '#cfe0ee');
      y += ROW_H;
      ctx.fillStyle = '#3a4a5c';
      ctx.fillRect(body.x + 8, y - 2, body.w - 16, 1);
    }
    drawText(ctx, body.x + 6, y, body.w - 12, ROW_H + 4, hooks.headline, 'center', '#e8eef5');
    y += ROW_H + 4;
    // Small and Normal carry the detail lines; Thin/Vehicle/Company lead with
    // the headline and a placeholder for upstream's viewport / engine / face.
    if (style === NewsStyle.Small || style === NewsStyle.Normal) {
      for (const line of hooks.body ?? []) {
        drawText(ctx, body.x + 6, y, body.w - 12, ROW_H, line, 'left', '#b9c8d6');
        y += ROW_H;
      }
    } else {
      const slot = style === NewsStyle.Vehicle ? '[ engine preview ]'
        : style === NewsStyle.Company ? '[ company face ]'
        : '[ view of the location ]';
      drawText(ctx, body.x + 6, y, body.w - 12, ROW_H, slot, 'center', '#6d8096');
      y += ROW_H;
    }
    drawText(ctx, body.x + 6, body.y + body.h - ROW_H - 2, body.w - 12, ROW_H,
      hooks.date, 'right', '#8fa4ba');
  };

  /** QA probe: which layout this item drew with. */
  (win as unknown as Record<string, unknown>)['newsStyle'] = (): NewsStyle => style;

  mgr.add(win);
  return win;
}

/** Per-type news display settings window (upstream's message-options page). */
export interface NewsSettingsHooks {
  get: () => Record<number, number>;
  cycle: (type: number) => void;
}

const SETTINGS_BASE = 1310;

export function openNewsSettings(
  mgr: PixWindowManager,
  hooks: NewsSettingsHooks,
): PixWindow {
  const DISPLAY = ['Off', 'Ticker', 'Newspaper'];
  const build = () => {
    const cur = hooks.get();
    return vbox(
      [
        label(str('STR_MESSAGE_DISPLAY'), { minWidth: 320, minHeight: 16 }),
        ...NEWS_TYPE_NAMES.map((name, i) =>
          hbox(
            [
              label(name, { minWidth: 190, minHeight: 16 }),
              textBtn(SETTINGS_BASE + i, DISPLAY[cur[i] ?? 2] ?? 'Newspaper',
                { minWidth: 110, minHeight: 16 }),
            ],
            { space: 2 },
          ),
        ),
      ],
      { space: 1, pad: [3, 3, 3, 3] },
    );
  };

  const win = new PixWindow(build(), {
    title: str('STR_MESSAGE_OPTIONS'),
    persistKey: 'newssettings',
  });

  const wire = (): void => {
    NEWS_TYPE_NAMES.forEach((_, i) => {
      win.setTooltip(SETTINGS_BASE + i, str('STR_OFF_STATUSBAR_TICKER_FULL_NEWSPAPER'));
      win.onClick(SETTINGS_BASE + i, () => {
        hooks.cycle(i);
        win.applyContent(build());
        wire();
      });
    });
  };
  wire();

  mgr.add(win);
  return win;
}
