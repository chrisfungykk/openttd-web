/**
 * S4 (spec 58) — the company-window models: livery tabs/rows, the colour
 * dropdown options, the buy-company view text, and the face editor's control
 * list (which must follow the *active* variables, not all of them).
 */

import { describe, expect, it } from 'vitest';
import {
  LIVERY_GROUPS, LIVERY_SCHEME_NAMES, COLOUR_NAMES, COLOUR_PALETTE_INDEX,
  liveryRows, colourOptions, buyCompanyView, companyDisplayName, formatMoney,
  faceControls, faceStyleNames, faceVarsFor, activeFaceVars,
  LiveryScheme, LS_END,
} from '../../src/ui/company_windows';
import { Company, COLOUR_END, setCompanyColour, Colours } from '../../src/sim/companies';
import { COLOUR_GRADIENT, DOS_PALETTE } from '../../src/render/palette';

describe('S4 livery window model', () => {
  it('covers every scheme exactly once across the tabs', () => {
    const seen = LIVERY_GROUPS.flatMap((g) => g.schemes);
    expect(new Set(seen).size).toBe(seen.length);
    expect(seen.length).toBe(LS_END);
  });

  it('names every scheme and colour', () => {
    expect(LIVERY_SCHEME_NAMES).toHaveLength(LS_END);
    expect(COLOUR_NAMES).toHaveLength(COLOUR_END);
    expect(COLOUR_PALETTE_INDEX).toHaveLength(COLOUR_END);
  });

  it('draws each swatch from the ported 2CC gradient, not a restated table', () => {
    // Shade 5 of each Colours gradient (palette.cpp:388-391).
    expect(COLOUR_PALETTE_INDEX).toEqual(COLOUR_GRADIENT.map((g) => g[5]));
    // And the swatches are actually distinguishable: dark blue is a blue, red a red.
    const rgb = (i: number) => [DOS_PALETTE[i * 4], DOS_PALETTE[i * 4 + 1], DOS_PALETTE[i * 4 + 2]];
    const [, , blueB] = rgb(COLOUR_PALETTE_INDEX[Colours.DarkBlue]!);
    const [redR] = rgb(COLOUR_PALETTE_INDEX[Colours.Red]!);
    expect(blueB!).toBeGreaterThan(100);
    expect(redR!).toBeGreaterThan(100);
  });

  it('rows report whether a scheme sets its own colour or inherits', () => {
    const c = new Company(0);
    setCompanyColour(c, LiveryScheme.Default, true, Colours.Red);
    setCompanyColour(c, LiveryScheme.Bus, true, Colours.Yellow);
    const road = LIVERY_GROUPS.findIndex((g) => g.name === 'Road Vehicles');
    const rows = liveryRows(c, road);
    const bus = rows.find((r) => r.scheme === LiveryScheme.Bus)!;
    const truck = rows.find((r) => r.scheme === LiveryScheme.Truck)!;
    expect(bus).toMatchObject({ colour1: Colours.Yellow, primaryInUse: true });
    expect(truck).toMatchObject({ colour1: Colours.Red, primaryInUse: false });
  });

  it('offers "Default" only for non-default schemes', () => {
    expect(colourOptions(true)[0]).toEqual({ value: 0xff, label: 'Default' });
    expect(colourOptions(true)).toHaveLength(COLOUR_END + 1);
    expect(colourOptions(false)).toHaveLength(COLOUR_END);
    expect(colourOptions(false)[0]).toEqual({ value: 0, label: 'Dark Blue' });
  });

  it('falls back to the first tab for an out-of-range group', () => {
    expect(liveryRows(new Company(0), 99).map((r) => r.scheme))
      .toEqual([LiveryScheme.Default]);
  });
});

describe('S4 buy-company view', () => {
  it('uses the player name when set and a generated one otherwise', () => {
    const c = new Company(2);
    expect(companyDisplayName(c)).toBe('Company 3'); // 1-based, like upstream
    c.name = 'Trans-Alpine';
    expect(companyDisplayName(c)).toBe('Trans-Alpine');
  });

  it('words a bankruptcy offer and a hostile bid differently', () => {
    const c = new Company(1);
    c.name = 'Doomed Freight';
    const bankrupt = buyCompanyView(c, 12345, false);
    const hostile = buyCompanyView(c, 999999, true);
    expect(bankrupt.hostile).toBe(false);
    expect(bankrupt.question).toContain('financial trouble');
    expect(bankrupt.question).toContain('£12,345');
    expect(hostile.hostile).toBe(true);
    expect(hostile.question).toContain('buy out');
    expect(hostile.price).toBe(999999);
  });

  it('formats money with thousands separators and a sign', () => {
    expect(formatMoney(0)).toBe('£0');
    expect(formatMoney(1234567)).toBe('£1,234,567');
    expect(formatMoney(-500)).toBe('-£500');
  });
});

describe('S4 face editor model', () => {
  it('lists all four styles', () => {
    expect(faceStyleNames()).toHaveLength(4);
  });

  it('skips the fixed base layers, which have no editable bits', () => {
    const vars = faceVarsFor(0);
    const controls = faceControls(0, 0, activeFaceVars(0, vars));
    const zeroLength = vars.filter((v) => v.length === 0).length;
    expect(zeroLength).toBeGreaterThan(0);
    expect(controls.every((c) => c.validValues > 1)).toBe(true);
  });

  it('is sorted by UI slot', () => {
    const controls = faceControls(0, 0, activeFaceVars(0, faceVarsFor(0)));
    const positions = controls.map((c) => c.position);
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
  });

  it('drops the controls a hidden feature would edit', () => {
    const vars = faceVarsFor(0);
    // Style 1's moustache toggle is at bit 3.
    const off = faceControls(0, 0, activeFaceVars(0, vars));
    const on = faceControls(0, 1 << 3, activeFaceVars(1 << 3, vars));
    expect(on.length).not.toBe(off.length);
    // Whichever way it goes, both lists are strict subsets of the table.
    expect(off.length).toBeLessThan(vars.length);
    expect(on.length).toBeLessThan(vars.length);
  });

  it('labels each control from its own row, not from the UI slot', () => {
    // Slot 9 is Collar on style 1 and Earring on style 2 — reading the label off
    // the position would mislabel one of them.
    const at = (style: number, position: number) =>
      faceControls(style, 0, activeFaceVars(0, faceVarsFor(style)))
        .find((c) => c.position === position)?.label;
    expect(at(0, 9)).toBe('Collar');
    expect(at(1, 9)).toBe('Earring');
    // And every control is labelled.
    for (let s = 0; s < 4; s++) {
      const controls = faceControls(s, 0, activeFaceVars(0, faceVarsFor(s)));
      expect(controls.every((c) => c.label !== '')).toBe(true);
    }
  });

  it('reports each control’s current value and range', () => {
    const vars = faceVarsFor(0);
    const eyebrows = vars.findIndex((v) => v.offset === 9 && v.length === 4);
    const bits = 5 << 9;
    const controls = faceControls(0, bits, activeFaceVars(bits, vars));
    const c = controls.find((x) => x.index === eyebrows)!;
    expect(c.value).toBe(5);
    expect(c.validValues).toBe(12);
  });
});
