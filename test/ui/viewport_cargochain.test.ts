/**
 * U6 oracles — the extra-viewport state and the industry cargo-chain layout
 * (spec 52). Ports of viewport_gui.cpp:61,79-95 (`WID_EV_*` behaviour) and
 * industry_gui.cpp:2790-2860 / :2864-2930 (`ComputeIndustryDisplay` /
 * `ComputeCargoDisplay`).
 */
import { describe, it, expect } from 'vitest';
import {
  defaultViewport, zoomStep, zoomDisabled, scrollTo, viewRect, tileAt,
  viewportTitle, MIN_ZOOM_TILES,
} from '../../src/ui/extra_viewport';
import {
  industryChainLayout, cargoChainLayout, chainLines, fieldText,
  hasCommonCargo, spreadRow, chainRowCount, centralRowOf,
  FieldType, NUM_COLUMNS, HOUSES_ID, type ChainIndustry,
} from '../../src/ui/cargo_chain';

// ---- extra viewport (spec 52 §1) ----------------------------------------

describe('extra viewport state (viewport_gui.cpp:61,79-95)', () => {
  const MAP = 256;

  it('starts centred on the map at full zoom', () => {
    expect(defaultViewport(MAP)).toEqual({ cx: 128, cy: 128, zoom: 256 });
  });

  it('zoom steps by a factor of two in each direction', () => {
    const v = defaultViewport(MAP);
    expect(zoomStep(v, -1, MAP).zoom).toBe(128);
    expect(zoomStep(zoomStep(v, -1, MAP), -1, MAP).zoom).toBe(64);
    expect(zoomStep({ ...v, zoom: 64 }, 1, MAP).zoom).toBe(128);
  });

  it('zoom clamps to [8 tiles, the whole map]', () => {
    expect(zoomStep({ cx: 0, cy: 0, zoom: MIN_ZOOM_TILES }, -1, MAP).zoom).toBe(MIN_ZOOM_TILES);
    expect(zoomStep({ cx: 0, cy: 0, zoom: MAP }, 1, MAP).zoom).toBe(MAP);
  });

  it('the buttons disable at each end (viewport_gui.cpp:61)', () => {
    expect(zoomDisabled({ cx: 0, cy: 0, zoom: MIN_ZOOM_TILES }, MAP))
      .toEqual({ in: true, out: false });
    expect(zoomDisabled({ cx: 0, cy: 0, zoom: MAP }, MAP))
      .toEqual({ in: false, out: true });
    expect(zoomDisabled({ cx: 0, cy: 0, zoom: 64 }, MAP))
      .toEqual({ in: false, out: false });
  });

  it('scrolling clamps to the map', () => {
    const v = defaultViewport(MAP);
    expect(scrollTo(v, -50, 999, MAP)).toMatchObject({ cx: 0, cy: MAP - 1 });
    expect(scrollTo(v, 40, 60, MAP)).toMatchObject({ cx: 40, cy: 60 });
  });

  it('the view rect is the zoom window around the centre, clamped', () => {
    expect(viewRect({ cx: 128, cy: 128, zoom: 64 }, MAP))
      .toEqual({ left: 96, top: 96, right: 160, bottom: 160 });
    // At a corner the rect clamps rather than going negative.
    expect(viewRect({ cx: 0, cy: 0, zoom: 64 }, MAP))
      .toEqual({ left: 0, top: 0, right: 32, bottom: 32 });
  });

  it('a click maps back to the tile under it (inverse of the blit)', () => {
    const v = { cx: 128, cy: 128, zoom: 64 };
    // Centre of a 200×200 body → the centre tile.
    expect(tileAt(v, 100, 100, 200, 200, MAP)).toEqual({ x: 128, y: 128 });
    // Top-left corner → the rect's own top-left.
    expect(tileAt(v, 0, 0, 200, 200, MAP)).toEqual({ x: 96, y: 96 });
  });

  it('click → scroll → click round-trips to the same tile', () => {
    let v = defaultViewport(MAP);
    const t = tileAt(v, 50, 150, 200, 200, MAP);
    v = scrollTo(v, t.x, t.y, MAP);
    expect(v.cx).toBe(t.x);
    expect(v.cy).toBe(t.y);
  });

  it('the caption is 1-based (viewport_gui.cpp:69)', () => {
    expect(viewportTitle(0)).toBe('Viewport 1');
    expect(viewportTitle(2)).toBe('Viewport 3');
  });
});

// ---- cargo chain (spec 52 §2) -------------------------------------------

const IND: ChainIndustry[] = [
  { id: 'coal_mine', name: 'Coal Mine', accepts: [], produces: ['coal'] },
  { id: 'power_station', name: 'Power Station', accepts: ['coal'], produces: [] },
  { id: 'forest', name: 'Forest', accepts: [], produces: ['wood'] },
  { id: 'sawmill', name: 'Sawmill', accepts: ['wood'], produces: ['goods'] },
  { id: 'factory', name: 'Factory', accepts: ['grain', 'steel'], produces: ['goods'] },
  { id: 'farm', name: 'Farm', accepts: [], produces: ['grain'] },
];
const HOUSES = { produces: ['passengers', 'mail'], accepts: ['passengers', 'mail', 'goods'] };
const nameOf = (id: string): string => IND.find((i) => i.id === id)?.name ?? id;

describe('chain helpers (industry_gui.cpp:2810-2842)', () => {
  it('hasCommonValidCargo detects a shared cargo', () => {
    expect(hasCommonCargo(['coal'], ['coal', 'wood'])).toBe(true);
    expect(hasCommonCargo(['coal'], ['wood'])).toBe(false);
    expect(hasCommonCargo([], ['wood'])).toBe(false);
  });

  it('num_indrows floors at 3 — the centre plus two label rows (:2810)', () => {
    expect(chainRowCount(0, 0)).toBe(3);
    expect(chainRowCount(1, 2)).toBe(3);
    expect(chainRowCount(5, 2)).toBe(5);
    expect(chainRowCount(2, 7)).toBe(7);
  });

  it('central_row is 1 + num_indrows/2, integer division (:2820)', () => {
    expect(centralRowOf(3)).toBe(2);
    expect(centralRowOf(4)).toBe(3);
    expect(centralRowOf(5)).toBe(3);
  });

  it('spreadRow distributes entries evenly, biased to the top (:2837)', () => {
    // 2 entries over 4 rows → rows 1 and 3.
    expect([0, 1].map((i) => spreadRow(i, 2, 4))).toEqual([1, 3]);
    // 3 over 3 → consecutive.
    expect([0, 1, 2].map((i) => spreadRow(i, 3, 3))).toEqual([1, 2, 3]);
    // A single entry lands at the top of the column.
    expect(spreadRow(0, 1, 5)).toBe(1);
  });

  it('spreadRow never divides by zero', () => {
    expect(spreadRow(0, 0, 5)).toBe(1);
  });
});

describe('ComputeIndustryDisplay (industry_gui.cpp:2790-2860)', () => {
  it('builds a five-column grid with a header row', () => {
    const l = industryChainLayout(IND[1]!, IND, HOUSES); // power station
    expect(l.rows[0]).toHaveLength(NUM_COLUMNS);
    expect(l.rows[0]![0]!.type).toBe(FieldType.Header);
    expect(l.rows[0]![4]!.type).toBe(FieldType.Header);
    expect(l.rows).toHaveLength(1 + l.indRows);
  });

  it('places the centre industry in column 2 at central_row', () => {
    const l = industryChainLayout(IND[1]!, IND, HOUSES);
    const centre = l.rows[l.centralRow]![2]!;
    expect(centre.type).toBe(FieldType.Industry);
    expect(centre.industry).toBe('power_station');
  });

  it('puts the accepts labels above the centre and produces below (:2826-2827)', () => {
    const l = industryChainLayout(IND[3]!, IND, HOUSES); // sawmill: wood → goods
    expect(l.rows[l.centralRow - 1]![2]).toMatchObject({
      type: FieldType.CargoLabel, cargoes: ['wood'],
    });
    expect(l.rows[l.centralRow + 1]![2]).toMatchObject({
      type: FieldType.CargoLabel, cargoes: ['goods'],
    });
  });

  it('lists suppliers in column 0 and customers in column 4', () => {
    // Sawmill: supplied by the forest, its goods bought by houses.
    const l = industryChainLayout(IND[3]!, IND, HOUSES);
    const col = (c: number): string[] => l.rows
      .map((r) => r[c]!)
      .filter((f) => f.type === FieldType.Industry)
      .map((f) => f.industry!);
    expect(col(0)).toContain('forest');
    expect(col(4)).toContain(HOUSES_ID);
  });

  it('houses are a supplier of anything they produce (:2805)', () => {
    // An industry accepting passengers would be supplied by houses; use a
    // synthetic one so the assertion is about the rule, not our roster.
    const centre: ChainIndustry = { id: 'x', name: 'X', accepts: ['passengers'], produces: [] };
    const l = industryChainLayout(centre, IND, HOUSES);
    const suppliers = l.rows.map((r) => r[0]!).filter((f) => f.type === FieldType.Industry);
    expect(suppliers.map((f) => f.industry)).toContain(HOUSES_ID);
  });

  it('an industry with no partners still renders the 3-row minimum', () => {
    const lone: ChainIndustry = { id: 'lone', name: 'Lone', accepts: [], produces: [] };
    const l = industryChainLayout(lone, [lone], HOUSES);
    expect(l.indRows).toBe(3);
    expect(l.rows[l.centralRow]![2]!.industry).toBe('lone');
  });

  it('the centre is never listed as its own supplier or customer', () => {
    // Factory produces goods and accepts grain+steel; it must not self-link.
    const l = industryChainLayout(IND[4]!, IND, HOUSES);
    const others = l.rows
      .flatMap((r) => [r[0]!, r[4]!])
      .filter((f) => f.type === FieldType.Industry)
      .map((f) => f.industry);
    expect(others).not.toContain('factory');
  });

  it('reports every displayed industry (`_displayed_industries`)', () => {
    const l = industryChainLayout(IND[1]!, IND, HOUSES);
    expect(l.displayed).toContain('power_station');
    expect(l.displayed).toContain('coal_mine');
  });

  it('every row has exactly five columns', () => {
    const l = industryChainLayout(IND[4]!, IND, HOUSES);
    for (const r of l.rows) expect(r).toHaveLength(NUM_COLUMNS);
  });
});

describe('ComputeCargoDisplay (industry_gui.cpp:2864-2930)', () => {
  it('lists producers left and consumers in the middle column', () => {
    const l = cargoChainLayout('coal', IND, HOUSES);
    const col = (c: number): string[] => l.rows
      .map((r) => r[c]!)
      .filter((f) => f.type === FieldType.Industry)
      .map((f) => f.industry!);
    expect(col(0)).toContain('coal_mine');
    expect(col(2)).toContain('power_station');
  });

  it('puts the cargo label at the centre row', () => {
    const l = cargoChainLayout('coal', IND, HOUSES);
    expect(l.rows[l.centralRow]![2]).toMatchObject({
      type: FieldType.CargoLabel, cargoes: ['coal'],
    });
  });

  it('a cargo nobody handles still renders the minimum grid', () => {
    const l = cargoChainLayout('nope', IND, HOUSES);
    expect(l.indRows).toBe(3);
    expect(l.displayed).toEqual([]);
  });

  it('houses appear for a cargo they produce or accept', () => {
    const l = cargoChainLayout('passengers', IND, HOUSES);
    const all = l.rows.flatMap((r) => r).filter((f) => f.type === FieldType.Industry);
    expect(all.map((f) => f.industry)).toContain(HOUSES_ID);
  });
});

describe('text rendering', () => {
  it('renders industries in brackets and houses specially', () => {
    expect(fieldText({ type: FieldType.Industry, industry: 'coal_mine' }, nameOf))
      .toBe('[Coal Mine]');
    expect(fieldText({ type: FieldType.Industry, industry: HOUSES_ID }, nameOf))
      .toBe('[Houses]');
  });

  it('renders cargo labels and connector lines', () => {
    expect(fieldText({ type: FieldType.CargoLabel, cargoes: ['coal', 'wood'] }, nameOf))
      .toBe('coal, wood');
    expect(fieldText({ type: FieldType.CargoLabel, cargoes: [] }, nameOf)).toBe('—');
    expect(fieldText({ type: FieldType.Cargo, cargoes: ['coal'] }, nameOf)).toBe('───');
    expect(fieldText({ type: FieldType.Cargo, cargoes: [] }, nameOf)).toBe('');
    expect(fieldText({ type: FieldType.Empty }, nameOf)).toBe('');
  });

  it('produces one line per row, with the header first', () => {
    const l = industryChainLayout(IND[1]!, IND, HOUSES);
    const lines = chainLines(l, nameOf);
    expect(lines).toHaveLength(l.rows.length);
    expect(lines[0]).toContain('Producers');
    expect(lines[0]).toContain('Customers');
    expect(lines.some((x) => x.includes('[Power Station]'))).toBe(true);
    expect(lines.some((x) => x.includes('[Coal Mine]'))).toBe(true);
  });
});
