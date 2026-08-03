/**
 * Hotkey rebinding window (U2, spec 48 §8).
 *
 * Upstream has no rebinding GUI at all — hotkeys are edited by hand in
 * `hotkeys.cfg` (hotkeys.cpp:317-341 only reads/writes the file). This window is
 * the UI over the same model: one row per command, click to arm capture, the
 * next keypress becomes the binding.
 *
 * Presentation-only: the app supplies the rows and receives the capture result,
 * so `src/ui/pix` keeps its no-sim-internals boundary.
 */

import { str } from '../lang/strings';
import { PixWindow, type PixWindowManager } from './window';
import { vbox, hbox, inset, scrollbar, textBtn, spacer } from './widget';
import { drawText, drawBevel } from './draw';
import * as S from './scroll';

const PANEL_ID = 900;
const SCROLL_ID = 901;
const RESET_ID = 902;
const CLEAR_ID = 903;

export interface HotkeyRow {
  id: string;
  category: string;
  title: string;
  /** Rendered binding(s), e.g. 'Ctrl+K' or '(unbound)'. */
  binding: string;
  /** True when an earlier command already claims this binding (spec 48 §8). */
  shadowed: boolean;
}

export interface HotkeyWindowHooks {
  rows: () => HotkeyRow[];
  /** Arm capture for a command id; the app installs the one-shot key listener. */
  capture: (id: string) => void;
  /** Unbind the selected command. */
  clear: (id: string) => void;
  /** Restore every default. */
  reset: () => void;
  /** The command currently capturing, or null. */
  capturing: () => string | null;
}

const ROW_H = 14;
const WIDTH = 380;
const VISIBLE = 14;

export function openHotkeyWindow(
  mgr: PixWindowManager,
  hooks: HotkeyWindowHooks,
): PixWindow {
  let rows = hooks.rows();
  let pos = 0;
  let selected = 0;

  const panelH = VISIBLE * ROW_H;
  const capacity = (): number => {
    const p = win.widgetRect(PANEL_ID);
    return p ? Math.max(1, Math.floor(p.h / ROW_H)) : VISIBLE;
  };

  const root = vbox(
    [
      spacer({ minWidth: WIDTH, minHeight: 0 }),
      hbox(
        [
          inset('', { id: PANEL_ID, minWidth: WIDTH, minHeight: panelH, fill: { x: 1, y: 1 } }),
          scrollbar(SCROLL_ID, { minHeight: panelH, fill: { x: 0, y: 1 } }),
        ],
        { space: 2, fill: { x: 1, y: 1 } },
      ),
      hbox(
        [
          textBtn(CLEAR_ID, str('STR_UNBIND'), { minWidth: 90, minHeight: 16 }),
          textBtn(RESET_ID, str('STR_RESET_ALL_DEFAULTS'), { minWidth: 160, minHeight: 16 }),
        ],
        { space: 2 },
      ),
    ],
    { space: 2, pad: [3, 3, 3, 3] },
  );

  const win = new PixWindow(root, {
    title: str('STR_HOTKEYS'),
    persistKey: 'hotkeys',
    resizable: true,
  });

  win.setTooltip(PANEL_ID, str('STR_HOTKEY_BIND_HINT'));
  win.setTooltip(CLEAR_ID, str('STR_REMOVE_THE_SELECTED_COMMANDS_BINDING'));
  win.setTooltip(RESET_ID, str('STR_RESTORE_EVERY_HOTKEY_TO_ITS_DEFAULT'));

  win.refresh = (): void => {
    rows = hooks.rows();
    pos = S.clampScroll(pos, rows.length, capacity());
    if (selected >= rows.length) selected = Math.max(0, rows.length - 1);
  };
  win.onResize = (): void => {
    pos = S.clampScroll(pos, rows.length, capacity());
  };
  win.onWheel = (dy): void => {
    pos = S.scrollByRows(pos, S.wheelDeltaToRows(dy), rows.length, capacity());
  };
  win.onDrag(SCROLL_ID, (localY): void => {
    const track = win.widgetRect(SCROLL_ID)?.h ?? panelH;
    pos = S.posFromThumbY(localY, rows.length, capacity(), track);
  });
  win.onClickAt(PANEL_ID, (_lx, ly): void => {
    const item = S.rowFromY(ly, 0, ROW_H, pos, rows.length);
    if (item === null) return;
    selected = item;
    hooks.capture(rows[item]!.id);
  });
  win.onClick(CLEAR_ID, () => {
    const r = rows[selected];
    if (r) hooks.clear(r.id);
    win.refresh?.();
  });
  win.onClick(RESET_ID, () => {
    hooks.reset();
    win.refresh?.();
  });

  win.postDraw = (ctx, w): void => {
    const panel = w.widgetRect(PANEL_ID);
    if (panel) {
      const cap = capacity();
      const [start, end] = S.visibleRange(pos, cap, rows.length);
      const capturing = hooks.capturing();
      ctx.save();
      ctx.beginPath();
      ctx.rect(panel.x, panel.y, panel.w, panel.h);
      ctx.clip();
      // Binding column is right-aligned in a fixed gutter; the label takes the rest.
      const kbW = 108;
      for (let i = start; i < end; i++) {
        const r = rows[i]!;
        const ry = panel.y + (i - start) * ROW_H;
        if (i === selected) drawBevel(ctx, panel.x, ry, panel.w, ROW_H, 'lowered', '#243040');
        drawText(
          ctx, panel.x + 2, ry, panel.w - kbW - 4, ROW_H,
          `${r.category} · ${r.title}`, 'left', i === selected ? '#e8eef5' : '#cfe0ee',
        );
        const isCapturing = capturing === r.id;
        const text = isCapturing ? 'press a key…' : r.binding;
        const colour = isCapturing ? '#f2b134' : r.shadowed ? '#ff5c5c' : '#8fa4ba';
        drawText(ctx, panel.x + panel.w - kbW - 2, ry, kbW, ROW_H, text, 'right', colour);
      }
      ctx.restore();
      if (rows.length === 0) {
        drawText(ctx, panel.x, panel.y, panel.w, ROW_H, '(no commands)', 'left', '#8fa4ba');
      }
    }
    const sb = w.widgetRect(SCROLL_ID);
    if (sb) {
      const t = S.thumbMetrics(rows.length, capacity(), pos, sb.h);
      drawBevel(ctx, sb.x, sb.y + t.y, sb.w, t.h, 'raised', '#3a4a5c');
    }
  };

  mgr.add(win);
  return win;
}
