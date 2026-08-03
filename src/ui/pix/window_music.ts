/**
 * Music window (J2, Roadmap v5) — the pixel-engine port of upstream's
 * `MusicWindow` (`ref/openttd/src/music_gui.cpp:673-780`, `WID_M_*`):
 * transport buttons, the shuffle toggle, the six selectable playlists
 * (`WID_M_ALL`..`WID_M_CUSTOM2`, :641-646) and a track list. Upstream splits
 * playlist *editing* into a second window (`MusicTrackSelectionWindow`,
 * :478-622); this one folds "which track is active" browsing into the same
 * list rather than opening a second window, since nothing here needs the
 * left/right add-remove split until custom-playlist editing grows a UI.
 *
 * Playback is J2's `MusicPlayer` (`../../audio/music_player.ts`) — wired but
 * inert until a soundfont exists. `hooks.player.currentStatus` drives what
 * the track line shows, the same way upstream's track name falls back to
 * `STR_MUSIC_TITLE_NOMUSIC` when `BaseMusic::GetUsedSet()->num_available == 0`
 * (music_gui.cpp:761-762) — ours just has three fallback states instead of one.
 */

import { str } from '../lang/strings';
import { PixWindow, type PixWindowManager } from './window';
import {
  vbox, hbox, label, textBtn, imgBtn, inset, scrollbar,
} from './widget';
import { drawText, drawBevel } from './draw';
import * as S from './scroll';
import {
  MusicPlaylistModel, PlaylistId, SELECTABLE_PLAYLISTS, PLAYLIST_NAMES,
} from '../../audio/music_playlist';
import type { MusicPlayer } from '../../audio/music_player';

const PREV = 1;
const PLAY = 2;
const STOP = 3;
const NEXT = 4;
const SHUFFLE = 5;
const VOLUME = 6;
/** Base id for the six playlist buttons (`WID_M_ALL`..`WID_M_CUSTOM2`). */
const PLAYLIST_BASE = 10;
const LIST_PANEL = 20;
const SCROLL_ID = 21;

const WIDTH = 320;
const ROW_H = 14;
const LIST_ROWS = 8;
const LIST_H = LIST_ROWS * ROW_H;

/** Short button labels — upstream's are full sentences meant for a wide desktop dropdown (`STR_MUSIC_PLAYLIST_*`, lang/english.txt:713-718); ours have to fit six across a 320px window. */
const SHORT_LABEL: Record<PlaylistId, string> = {
  [PlaylistId.All]: 'All',
  [PlaylistId.OldStyle]: 'Old',
  [PlaylistId.NewStyle]: 'New',
  [PlaylistId.EzyStreet]: 'Ezy',
  [PlaylistId.Custom1]: 'Cus1',
  [PlaylistId.Custom2]: 'Cus2',
  [PlaylistId.ThemeOnly]: 'Theme',
};

export interface MusicWindowHooks {
  model: MusicPlaylistModel;
  player: MusicPlayer;
  /** Current music volume, formatted for the button (main.ts owns persistence, mirroring J1's SFX control). */
  volumeText: () => string;
  cycleVolume: () => void;
}

export function openMusicWindow(mgr: PixWindowManager, hooks: MusicWindowHooks): PixWindow {
  let pos = 0;

  const capacity = (): number => {
    const panel = win.widgetRect(LIST_PANEL);
    return panel ? Math.max(1, Math.floor(panel.h / ROW_H)) : LIST_ROWS;
  };

  const build = () => {
    const m = hooks.model;
    const cur = m.current();
    const trackNrText = cur ? String(cur.trackNr).padStart(2, '0') : '--';
    const trackNameText = m.active.length === 0 ? hooks.player.statusText
      : (cur ? cur.name : 'No track selected');

    const playlistRow = hbox(
      SELECTABLE_PLAYLISTS.map((pl, i) => textBtn(
        PLAYLIST_BASE + i,
        (m.selected === pl ? '▣ ' : '') + SHORT_LABEL[pl],
        { minWidth: 50, minHeight: 16 },
      )),
      { space: 1 },
    );

    const transportRow = hbox(
      [
        imgBtn(PREV, '⏮', { minWidth: 28, minHeight: 22 }),
        imgBtn(PLAY, '▶', { minWidth: 28, minHeight: 22 }),
        imgBtn(STOP, '⏹', { minWidth: 28, minHeight: 22 }),
        imgBtn(NEXT, '⏭', { minWidth: 28, minHeight: 22 }),
        textBtn(SHUFFLE, (m.shuffleOn ? '▣ ' : '') + 'Shuffle', { minWidth: 78, minHeight: 22 }),
        textBtn(VOLUME, hooks.volumeText(), { minWidth: 88, minHeight: 22 }),
      ],
      { space: 2 },
    );

    return vbox(
      [
        playlistRow,
        label(`${trackNrText}  ${trackNameText}`, { minWidth: WIDTH, minHeight: 16 }),
        transportRow,
        hbox(
          [
            inset('', { id: LIST_PANEL, minWidth: WIDTH - 14, minHeight: LIST_H, fill: { x: 1, y: 1 } }),
            scrollbar(SCROLL_ID, { minHeight: LIST_H, fill: { x: 0, y: 1 } }),
          ],
          { space: 2, fill: { x: 1, y: 1 } },
        ),
      ],
      { space: 3, pad: [3, 3, 3, 3] },
    );
  };

  const win = new PixWindow(build(), {
    title: str('STR_MUSIC_PLAYER'),
    persistKey: 'music',
    resizable: true,
  });

  /** Restart the current track only if one was already playing — `Next`/`Prev` do the same (music_gui.cpp:270, :279). */
  const restartIfPlaying = (): void => {
    if (hooks.player.currentStatus === 'playing') hooks.player.play(hooks.model.current());
  };

  const refresh = (): void => {
    win.applyContent(build(), win.postDraw);
    wire();
    pos = S.clampScroll(pos, hooks.model.active.length, capacity());
  };
  win.refresh = refresh;
  win.onResize = (): void => {
    pos = S.clampScroll(pos, hooks.model.active.length, capacity());
  };

  function wire(): void {
    win.setTooltip(PREV, str('STR_PREVIOUS_TRACK'));
    win.setTooltip(PLAY, str('STR_PLAY'));
    win.setTooltip(STOP, str('STR_STOP'));
    win.setTooltip(NEXT, str('STR_NEXT_TRACK'));
    win.setTooltip(SHUFFLE, str('STR_SHUFFLE_THE_CURRENT_PLAYLIST'));
    win.setTooltip(VOLUME, str('STR_MUSIC_VOLUME'));

    win.onClick(PREV, () => { hooks.model.prev(); restartIfPlaying(); refresh(); });
    win.onClick(NEXT, () => { hooks.model.next(); restartIfPlaying(); refresh(); });
    win.onClick(PLAY, () => { hooks.player.play(hooks.model.current()); refresh(); });
    win.onClick(STOP, () => { hooks.player.stop(); refresh(); });
    win.onClick(SHUFFLE, () => { hooks.model.setShuffle(!hooks.model.shuffleOn); refresh(); });
    win.onClick(VOLUME, () => { hooks.cycleVolume(); refresh(); });

    SELECTABLE_PLAYLISTS.forEach((pl, i) => {
      const id = PLAYLIST_BASE + i;
      win.setTooltip(id, PLAYLIST_NAMES[pl]);
      win.onClick(id, () => { hooks.model.changePlaylist(pl); restartIfPlaying(); refresh(); });
    });

    // Click a row to jump playback position to it, without forcing playback to
    // start — mirrors clicking a track only selecting it, the play button (or
    // an already-playing session) is what makes it audible.
    win.onClickAt(LIST_PANEL, (_lx, ly): void => {
      const item = S.rowFromY(ly, 0, ROW_H, pos, hooks.model.active.length);
      if (item !== null) { hooks.model.seekToPosition(item); restartIfPlaying(); refresh(); }
    });

    win.onDrag(SCROLL_ID, (localY): void => {
      const track = win.widgetRect(SCROLL_ID)?.h ?? LIST_H;
      pos = S.posFromThumbY(localY, hooks.model.active.length, capacity(), track);
    });
  }
  wire();

  win.onWheel = (dy): void => {
    pos = S.scrollByRows(pos, S.wheelDeltaToRows(dy), hooks.model.active.length, capacity());
  };

  win.postDraw = (ctx, w): void => {
    const panel = w.widgetRect(LIST_PANEL);
    if (panel) {
      const rows = hooks.model.active;
      if (rows.length === 0) {
        drawText(ctx, panel.x, panel.y, panel.w, ROW_H, '(no tracks)', 'left', '#8fa4ba');
      } else {
        const cap = capacity();
        const [start, end] = S.visibleRange(pos, cap, rows.length);
        ctx.save();
        ctx.beginPath();
        ctx.rect(panel.x, panel.y, panel.w, panel.h);
        ctx.clip();
        for (let i = start; i < end; i++) {
          const t = rows[i]!;
          const ry = panel.y + (i - start) * ROW_H;
          const marker = i === hooks.model.currentPosition() ? '> ' : '  ';
          drawText(ctx, panel.x, ry, panel.w, ROW_H, `${marker}${String(t.trackNr).padStart(2, '0')}  ${t.name}`, 'left');
        }
        ctx.restore();
      }
    }
    const sb = w.widgetRect(SCROLL_ID);
    if (sb) {
      const t = S.thumbMetrics(hooks.model.active.length, capacity(), pos, sb.h);
      drawBevel(ctx, sb.x, sb.y + t.y, sb.w, t.h, 'raised', '#3a4a5c');
    }
  };

  mgr.add(win);
  return win;
}
