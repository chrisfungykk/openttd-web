/**
 * Smallmap window on the pixel engine (U1) — the last HTML-only window, ported
 * off `src/ui/windows.ts` so a single window stack remains (spec 47 §6).
 *
 * Upstream `smallmap_gui.cpp` (`WC_SMALLMAP`): a map body, a mode selector, the
 * `WID_SM_LEGEND` rows with their `show_on_map` flags, the enable/disable-all
 * buttons and the `TOGGLETOWNNAME` / `SHOW_HEIGHT` overlays. The per-tile colour
 * mapping and legend tables already live in `src/ui/minimap_modes.ts`; this file
 * is the window around them.
 *
 * The map itself is an offscreen canvas blitted in the window's `postDraw`
 * pass, repainted only when the mode/legend/overlay state changes — the same
 * approach the chart windows use.
 */

import { PixWindow, type PixWindowManager } from './window';
import { vbox, hbox, label, textBtn, panel } from './widget';
import type { NWidgetPart } from './types';
import { drawText } from './draw';
// S2 (spec 56): the link-graph flow overlay.
import {
  linkOverlayLines, linkOverlayDots, linkOffset,
  type OverlayLink, type OverlayStation,
} from '../linkgraph_overlay';
import { DOS_PALETTE } from '../../render/palette';
import type { GameMap } from '../../sim';
import {
  MinimapMode, MINIMAP_MODE_NAMES, minimapColorFiltered, minimapClickToTile,
  minimapViewRect, legendFor, setAllShown, toggleLegendRow, isolateLegendRow,
  DEFAULT_MINIMAP_OVERLAYS, type LegendEntry, type MinimapOverlays,
} from '../minimap_modes';

const WID_MODE = 1;
const WID_MAP = 2;
const WID_SHOW_ALL = 3;
const WID_HIDE_ALL = 4;
const WID_TOWN_NAMES = 5;
const WID_HEIGHTS = 6;
const WID_LEGEND = 20; // + row index

const MAP_PX = 224;
const LEGEND_ROW_H = 13;

export interface SmallmapHooks {
  /** Centre the main viewport on a tile (click-to-scroll). */
  onScrollTo: (tileX: number, tileY: number) => void;
  /** The camera footprint, for the live view box. */
  getViewBox: () => { cx: number; cz: number; spanX: number; spanZ: number };
  /** Town name/position source for the overlay labels. */
  towns: () => Array<{ name: string; x: number; y: number }>;
  seed: () => number;
  /** S2 (spec 56): recorded links + station supplies, for the LinkStats overlay. */
  links?: () => { links: OverlayLink[]; stations: OverlayStation[] };
}

/** DOS palette index → a CSS colour (the overlay's link colours). */
function paletteCss(index: number): string {
  const i = index * 4;
  const r = DOS_PALETTE[i] ?? 255;
  const g = DOS_PALETTE[i + 1] ?? 255;
  const b = DOS_PALETTE[i + 2] ?? 255;
  return `rgb(${r},${g},${b})`;
}

export function openSmallmap(
  mgr: PixWindowManager,
  map: GameMap,
  hooks: SmallmapHooks,
): PixWindow {
  let mode: MinimapMode = MinimapMode.Contour;
  let legend: LegendEntry[] = legendFor(mode);
  const overlays: MinimapOverlays = { ...DEFAULT_MINIMAP_OVERLAYS };

  // Offscreen map image, repainted only when the inputs change.
  const scale = Math.max(1, Math.floor(MAP_PX / map.sizeX));
  const off = document.createElement('canvas');
  off.width = map.sizeX * scale;
  off.height = map.sizeY * scale;
  const offCtx = off.getContext('2d')!;
  let dirty = true;

  const repaint = (): void => {
    const img = offCtx.createImageData(off.width, off.height);
    for (let y = 0; y < map.sizeY; y++) {
      for (let x = 0; x < map.sizeX; x++) {
        const t = map.tileXY(x, y);
        const [r, g, b] = minimapColorFiltered(map, t, mode, legend);
        for (let sy = 0; sy < scale; sy++) {
          for (let sx = 0; sx < scale; sx++) {
            const idx = ((y * scale + sy) * off.width + x * scale + sx) * 4;
            img.data[idx] = r;
            img.data[idx + 1] = g;
            img.data[idx + 2] = b;
            img.data[idx + 3] = 255;
          }
        }
      }
    }
    offCtx.putImageData(img, 0, 0);
    // Town-name overlay is painted onto the map image (WID_SM_TOGGLETOWNNAME).
    if (overlays.townNames) {
      offCtx.font = `${Math.max(8, 7 * scale)}px 'IBM Plex Mono', ui-monospace, monospace`;
      offCtx.fillStyle = '#ffffff';
      offCtx.strokeStyle = 'rgba(0,0,0,0.8)';
      offCtx.lineWidth = 2;
      offCtx.textAlign = 'center';
      for (const t of hooks.towns()) {
        offCtx.strokeText(t.name, t.x * scale, t.y * scale);
        offCtx.fillText(t.name, t.x * scale, t.y * scale);
      }
    }
    dirty = false;
  };

  const build = (): NWidgetPart => {
    const rows: NWidgetPart[] = [
      hbox([textBtn(WID_MODE, `Mode: ${MINIMAP_MODE_NAMES[mode]}`, { minWidth: off.width, minHeight: 16 })]),
      panel({ id: WID_MAP, minWidth: off.width, minHeight: off.height }),
      panel({ id: WID_LEGEND, minWidth: off.width, minHeight: legend.length * LEGEND_ROW_H }),
      hbox(
        [
          textBtn(WID_SHOW_ALL, 'Show all', { minWidth: 62, minHeight: 16 }),
          textBtn(WID_HIDE_ALL, 'Hide all', { minWidth: 62, minHeight: 16 }),
          textBtn(WID_TOWN_NAMES, `Towns ${overlays.townNames ? '●' : '○'}`, { minWidth: 64, minHeight: 16 }),
          textBtn(WID_HEIGHTS, `Height ${overlays.heights ? '●' : '○'}`, { minWidth: 64, minHeight: 16 }),
        ],
        { space: 2 },
      ),
    ];
    return vbox(
      [
        ...rows,
        label(`${map.sizeX}×${map.sizeY} · seed ${hooks.seed().toString(16)}`, {
          minWidth: off.width, minHeight: 13,
        }),
      ],
      { space: 2, pad: [3, 3, 3, 3] },
    );
  };

  const win = new PixWindow(build(), { title: 'Map', persistKey: 'smallmap' });

  const rebuild = (): void => {
    dirty = true;
    win.applyContent(build(), win.postDraw);
    wire();
  };

  function wire(): void {
    // Mode selector is a dropdown (spec 47 §4) rather than a cycling button.
    win.onDropdown(WID_MODE, () => ({
      items: MINIMAP_MODE_NAMES.map((n, i) => ({ label: n, value: i })),
      selected: mode,
      onSelect: (v) => {
        mode = Number(v) as MinimapMode;
        legend = legendFor(mode); // the legend follows the mode
        rebuild();
      },
    }));
    win.setTooltip(WID_MODE, 'Select the smallmap view mode');
    win.setTooltip(WID_MAP, 'Click or drag to centre the main view');
    win.setTooltip(WID_LEGEND, 'Click a row to hide it · ctrl-click to isolate it');
    win.onClick(WID_SHOW_ALL, () => { legend = setAllShown(legend, true); rebuild(); });
    win.onClick(WID_HIDE_ALL, () => { legend = setAllShown(legend, false); rebuild(); });
    win.onClick(WID_TOWN_NAMES, () => { overlays.townNames = !overlays.townNames; rebuild(); });
    win.onClick(WID_HEIGHTS, () => { overlays.heights = !overlays.heights; rebuild(); });
    win.onClickMod(WID_LEGEND, ({ ctrl, localY }) => {
      const i = Math.floor(localY / LEGEND_ROW_H);
      if (i < 0 || i >= legend.length) return;
      legend = ctrl ? isolateLegendRow(legend, i) : toggleLegendRow(legend, i);
      rebuild();
    });
    // Click-and-drag anywhere on the map body scrolls the main viewport. The
    // drag handler fires on the initial press too, so it covers the click case.
    win.onDrag(WID_MAP, (ly, lx) => {
      const body = win.widgetRect(WID_MAP);
      const { tileX, tileY } = minimapClickToTile(
        lx, ly, body?.w ?? off.width, body?.h ?? off.height, map.sizeX, map.sizeY,
      );
      hooks.onScrollTo(tileX, tileY);
    });
  }
  wire();

  win.postDraw = (ctx, w): void => {
    if (dirty) repaint();
    const body = w.widgetRect(WID_MAP);
    if (body) {
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(off, body.x, body.y, body.w, body.h);
      // Live camera footprint (WID_SM_VIEWPORT box).
      const vb = hooks.getViewBox();
      const r = minimapViewRect(
        vb.cx, vb.cz, vb.spanX, vb.spanZ, map.sizeX, map.sizeY, body.w, body.h,
      );
      if (r.w > 0 && r.h > 0) {
        ctx.save();
        ctx.strokeStyle = 'rgba(255,255,255,0.9)';
        ctx.lineWidth = 1;
        ctx.strokeRect(
          body.x + r.x + 0.5, body.y + r.y + 0.5,
          Math.max(1, r.w - 1), Math.max(1, r.h - 1),
        );
        ctx.restore();
      }
      // S2 (spec 56): the link-graph overlay, LinkStats mode only. Drawn over
      // the tile image, which is upstream's own layering.
      if (mode === MinimapMode.LinkStats && hooks.links) {
        const sx = body.w / map.sizeX;
        const sy = body.h / map.sizeY;
        const width = Math.max(1, Math.round(Math.min(sx, sy)));
        const data = hooks.links();
        ctx.save();
        for (const line of linkOverlayLines(data.links)) {
          const ax = body.x + line.ax * sx;
          const ay = body.y + line.ay * sy;
          const bx = body.x + line.bx * sx;
          const by = body.y + line.by * sy;
          // The grey base line, then the coloured one offset 90° so the two
          // directions of a link cannot hide each other (linkgraph_gui.cpp:305).
          ctx.lineWidth = width;
          ctx.setLineDash([]);
          ctx.strokeStyle = 'rgba(60,64,70,0.9)';
          ctx.beginPath();
          ctx.moveTo(ax, ay);
          ctx.lineTo(bx, by);
          ctx.stroke();
          const off2 = linkOffset(ax, ay, bx, by, width);
          ctx.strokeStyle = paletteCss(line.colour);
          ctx.setLineDash(line.dashed ? [width * 4, width * 4] : []);
          ctx.beginPath();
          ctx.moveTo(ax + off2.dx, ay + off2.dy);
          ctx.lineTo(bx + off2.dx, by + off2.dy);
          ctx.stroke();
        }
        ctx.setLineDash([]);
        for (const dot of linkOverlayDots(data.stations, width)) {
          ctx.fillStyle = '#e8eef5';
          ctx.strokeStyle = 'rgba(30,34,40,0.95)';
          ctx.lineWidth = 1;
          const x = body.x + dot.x * sx;
          const y = body.y + dot.y * sy;
          ctx.beginPath();
          ctx.rect(x - dot.r / 2, y - dot.r / 2, dot.r, dot.r);
          ctx.fill();
          ctx.stroke();
        }
        ctx.restore();
      }
      if (overlays.heights) {
        let maxH = 0;
        for (const h of map.height) maxH = Math.max(maxH, h);
        drawText(ctx, body.x, body.y, body.w, 12, `max height ${maxH}`, 'right', '#ffe9a8');
      }
    }
    const leg = w.widgetRect(WID_LEGEND);
    if (leg) {
      legend.forEach((row, i) => {
        const ry = leg.y + i * LEGEND_ROW_H;
        ctx.save();
        ctx.globalAlpha = row.shown ? 1 : 0.4;
        ctx.fillStyle = `rgb(${row.colour.join(',')})`;
        ctx.fillRect(leg.x + 3, ry + 3, 8, 8);
        drawText(ctx, leg.x + 15, ry, leg.w - 18, LEGEND_ROW_H, row.label, 'left');
        ctx.restore();
      });
    }
  };

  mgr.add(win);
  return win;
}
