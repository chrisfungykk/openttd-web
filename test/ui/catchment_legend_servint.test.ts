/**
 * pU — the remaining GAP_SCREENS v2 top-tier rows:
 *   row 1 catchment overlay geometry (`WID_SV_CATCHMENT`),
 *   row 2 servicing-interval control (`WID_VD_*_SERVICING_INTERVAL`),
 *   row 5 smallmap legend toggles (`WID_SM_LEGEND` / `ENABLE_ALL` / `DISABLE_ALL`).
 * All pure presentation ⇒ no sim mutation, determinism untouched.
 */

import { describe, expect, it } from 'vitest';
import {
  catchmentRect, catchmentTiles, catchmentSummary, toggleCatchment,
  type CatchmentStation,
} from '../../src/ui/catchment';
import {
  legendFor, setAllShown, toggleLegendRow, isolateLegendRow, minimapColorFiltered,
  MinimapMode, DEFAULT_MINIMAP_OVERLAYS,
} from '../../src/ui/minimap_modes';
import {
  serviceIntervalStep, nextServiceInterval, serviceIntervalLine,
  serviceIntervalDropdownIndex, SERVICE_INTERVAL_UNITS,
} from '../../src/ui/vehicle_details';
import { serviceIntervalClamped } from '../../src/sim/vehicle_manage';
import { GameMap } from '../../src/sim/map';

/* --------------------------------------------------- row 1: catchment */

// A 64×64 map's helpers, so the geometry is exercised against real tile maths.
const MAP_W = 64, MAP_H = 64;
const tileX = (t: number): number => t % MAP_W;
const tileY = (t: number): number => Math.floor(t / MAP_W);
const tileXY = (x: number, y: number): number => y * MAP_W + x;

function station(tiles: number[], radius: number): CatchmentStation {
  return { id: 1, tiles, radius };
}

describe('pU catchment rect (Station::GetCatchmentRect, station.cpp:366)', () => {
  it('grows the station tile bbox by the radius on each side', () => {
    const st = station([tileXY(10, 10)], 4); // CA_TRAIN
    expect(catchmentRect(st, MAP_W, MAP_H, tileX, tileY))
      .toEqual({ left: 6, top: 6, right: 14, bottom: 14 });
  });

  it('uses the bounding box of every station tile, not just the first', () => {
    const st = station([tileXY(10, 10), tileXY(12, 11)], 1);
    expect(catchmentRect(st, MAP_W, MAP_H, tileX, tileY))
      .toEqual({ left: 9, top: 9, right: 13, bottom: 12 });
  });

  it('clamps to the map edges (:374-377 max/min against Map::MaxX/Y)', () => {
    const st = station([tileXY(1, 1)], 5); // CA_DOCK
    expect(catchmentRect(st, MAP_W, MAP_H, tileX, tileY))
      .toEqual({ left: 0, top: 0, right: 6, bottom: 6 });
    const far = station([tileXY(62, 62)], 5);
    expect(catchmentRect(far, MAP_W, MAP_H, tileX, tileY))
      .toEqual({ left: 57, top: 57, right: 63, bottom: 63 });
  });

  it('a station with no tiles has no rect (upstream asserts; we degrade)', () => {
    expect(catchmentRect(station([], 4), MAP_W, MAP_H, tileX, tileY)).toBeNull();
    expect(catchmentTiles(station([], 4), MAP_W, MAP_H, tileX, tileY, tileXY)).toEqual([]);
  });

  it('enumerates every tile in the rect', () => {
    const st = station([tileXY(10, 10)], 1); // 3×3
    const tiles = catchmentTiles(st, MAP_W, MAP_H, tileX, tileY, tileXY);
    expect(tiles).toHaveLength(9);
    expect(tiles).toContain(tileXY(9, 9));
    expect(tiles).toContain(tileXY(11, 11));
    expect(tiles).not.toContain(tileXY(12, 10));
  });

  it('per-type radii give the upstream areas (CA_BUS 3, CA_TRAIN 4, CA_DOCK 5)', () => {
    const area = (r: number): number =>
      catchmentTiles(station([tileXY(30, 30)], r), MAP_W, MAP_H, tileX, tileY, tileXY).length;
    expect(area(3)).toBe(7 * 7);
    expect(area(4)).toBe(9 * 9);
    expect(area(5)).toBe(11 * 11);
  });

  it('the toggle highlights one station at a time and clears on re-click', () => {
    expect(toggleCatchment(null, 5)).toBe(5); // _viewport_highlight_station = st
    expect(toggleCatchment(5, 5)).toBeNull(); // clicking the lowered button clears
    expect(toggleCatchment(5, 7)).toBe(7); // a different station takes over
  });

  it('summarises the highlighted area for the window row', () => {
    const st = station([tileXY(10, 10)], 4);
    const r = catchmentRect(st, MAP_W, MAP_H, tileX, tileY);
    expect(catchmentSummary(st, r)).toBe('Catchment: radius 4 · 9×9 tiles');
    expect(catchmentSummary(st, null)).toBe('Catchment: (no tiles)');
  });
});

/* ------------------------------------------- row 2: servicing interval */

describe('pU servicing-interval control (vehicle_gui.cpp:2711-2733)', () => {
  it('steps by 10, or 5 with ctrl (:2718)', () => {
    expect(serviceIntervalStep(false)).toBe(10);
    expect(serviceIntervalStep(true)).toBe(5);
  });

  it('increments and decrements, clamped to the day range', () => {
    expect(nextServiceInterval(150, true, false, false, serviceIntervalClamped)).toBe(160);
    expect(nextServiceInterval(150, false, false, false, serviceIntervalClamped)).toBe(140);
    expect(nextServiceInterval(150, true, false, true, serviceIntervalClamped)).toBe(155);
  });

  it('returns null when the clamp leaves the value unchanged (:2723 early out)', () => {
    expect(nextServiceInterval(800, true, false, false, serviceIntervalClamped)).toBeNull();
    expect(nextServiceInterval(30, false, false, false, serviceIntervalClamped)).toBeNull();
    expect(nextServiceInterval(90, true, true, false, serviceIntervalClamped)).toBeNull();
  });

  it('clamps rather than overshooting near a bound', () => {
    expect(nextServiceInterval(795, true, false, false, serviceIntervalClamped)).toBe(800);
    expect(nextServiceInterval(35, false, false, false, serviceIntervalClamped)).toBe(30);
    expect(nextServiceInterval(88, true, true, false, serviceIntervalClamped)).toBe(90);
  });

  it('renders the readout, flagging an inherited company default (:2519)', () => {
    expect(serviceIntervalLine(150, true, false)).toBe('Servicing interval: 150 days');
    expect(serviceIntervalLine(50, true, true)).toBe('Servicing interval: 50%');
    expect(serviceIntervalLine(150, false, false))
      .toBe('Servicing interval: 150 days (company default)');
  });

  it('maps the units dropdown selection (:2733)', () => {
    expect(SERVICE_INTERVAL_UNITS).toEqual(['Company default', 'Days', 'Percent']);
    expect(serviceIntervalDropdownIndex(false, false)).toBe(0);
    expect(serviceIntervalDropdownIndex(true, false)).toBe(1);
    expect(serviceIntervalDropdownIndex(true, true)).toBe(2);
  });
});

/* ------------------------------------------------ row 5: smallmap legend */

describe('pU smallmap legend (smallmap_gui.cpp:84-157)', () => {
  it('every mode has a legend, all rows shown by default', () => {
    for (const mode of [
      MinimapMode.Contour, MinimapMode.Vehicles, MinimapMode.Industry,
      MinimapMode.Routes, MinimapMode.Vegetation, MinimapMode.Owner,
    ]) {
      const rows = legendFor(mode);
      expect(rows.length).toBeGreaterThan(0);
      expect(rows.every((r) => r.shown)).toBe(true);
    }
  });

  it('enable-all / disable-all set every row (WID_SM_ENABLE_ALL/DISABLE_ALL)', () => {
    const rows = legendFor(MinimapMode.Contour);
    expect(setAllShown(rows, false).every((r) => !r.shown)).toBe(true);
    expect(setAllShown(setAllShown(rows, false), true).every((r) => r.shown)).toBe(true);
  });

  it('a row click toggles just that row', () => {
    const rows = legendFor(MinimapMode.Contour);
    const after = toggleLegendRow(rows, 1);
    expect(after[1]!.shown).toBe(false);
    expect(after[0]!.shown).toBe(true);
    expect(rows[1]!.shown).toBe(true); // input untouched
    expect(toggleLegendRow(after, 1)[1]!.shown).toBe(true);
  });

  it('ctrl-click isolates a row, and isolating it again restores all', () => {
    const rows = legendFor(MinimapMode.Contour);
    const only = isolateLegendRow(rows, 2);
    expect(only.map((r) => r.shown)).toEqual(rows.map((_, i) => i === 2));
    expect(isolateLegendRow(only, 2).every((r) => r.shown)).toBe(true);
  });

  it('a hidden legend row dims its tiles on the canvas (show_on_map)', () => {
    const map = new GameMap(64, 64);
    const t = map.tileXY(5, 5); // default Clear ground
    const shown = legendFor(MinimapMode.Vegetation);
    const before = minimapColorFiltered(map, t, MinimapMode.Vegetation, shown);
    const hidden = setAllShown(shown, false);
    const after = minimapColorFiltered(map, t, MinimapMode.Vegetation, hidden);
    expect(after).not.toEqual(before);
    expect(after).toEqual([55, 60, 55]); // the dim "not shown" colour
  });

  it('overlay label toggles default off (WID_SM_TOGGLETOWNNAME / SHOW_HEIGHT)', () => {
    expect(DEFAULT_MINIMAP_OVERLAYS)
      .toEqual({ townNames: false, heights: false, industryNames: false });
  });
});
