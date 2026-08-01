/**
 * P1 (spec 61 §5) — the NewGRF manager window model: the list rows, the
 * parameter pane, the button gating and the stepper.
 */

import { describe, expect, it } from 'vitest';
import {
  grfRows, paramRows, grfButtons, grfSummary, stepParam, statusText,
} from '../../src/ui/newgrf_manager';
import { GrfConfigList, GrfStatus, makeGrfConfig } from '../../src/sim/newgrf_manager';
import { tag } from '../../src/sim/newgrf_act14';

const be32 = (v: number): number[] => [(v >>> 24) & 0xff, (v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff];
const le32 = (v: number): number[] => [v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff];
const le16 = (v: number): number[] => [v & 0xff, (v >>> 8) & 0xff];
const chars = (s: string): number[] => [...s].map((c) => c.charCodeAt(0));
const branch = (id: string, ...children: number[][]): number[] =>
  [0x43, ...be32(tag(id)), ...children.flat(), 0];
const bin = (id: string, data: number[]): number[] =>
  [0x42, ...be32(tag(id)), ...le16(data.length), ...data];
const text = (id: string, s: string): number[] =>
  [0x54, ...be32(tag(id)), 0x7f, ...chars(s), 0];
const valueName = (v: number, s: string): number[] =>
  [0x54, ...be32(v), 0x7f, ...chars(s), 0];

function grf(...payloads: number[][]): Uint8Array {
  const recs = payloads.flatMap((p) => [p.length & 0xff, (p.length >> 8) & 0xff, 0xff, ...p]);
  return new Uint8Array([...recs, 0, 0]);
}
const act8 = (id: number[], name: string): number[] =>
  [0x08, 8, ...id, ...chars(name), 0, ...chars('info'), 0];

/** A GRF declaring one enum parameter (0..3, default 1, labelled) and one bool. */
function paramGrf(): Uint8Array {
  const a14 = [
    ...branch('INFO',
      text('NAME', 'Param Set'),
      bin('NPAR', [2]),
      branch('PARA',
        [0x43, ...be32(0),
          ...text('NAME', 'Mode'),
          ...text('DESC', 'Pick a mode'),
          ...bin('LIMI', [...le32(0), ...le32(3)]),
          ...bin('DFLT', le32(1)),
          ...bin('MASK', [0, 0, 4]),
          ...branch('VALU', valueName(0, 'Slow'), valueName(1, 'Normal'), valueName(2, 'Fast')),
          0],
        [0x43, ...be32(1),
          ...text('NAME', 'Extras'),
          ...bin('TYPE', [1]),
          ...bin('MASK', [0, 4, 1]),
          0]),
    ),
    0,
  ];
  return grf(act8([0x41, 0x42, 0x43, 0x44], 'Action8'), [0x14, ...a14]);
}
const plainGrf = (id: number[], name: string): Uint8Array => grf(act8(id, name));

describe('P1 status text', () => {
  it('names every status', () => {
    expect(statusText(GrfStatus.Disabled)).toBe('Disabled');
    expect(statusText(GrfStatus.Initialised)).toBe('Loaded');
    expect(statusText(GrfStatus.Activated)).toBe('Active');
    expect(statusText(GrfStatus.NotFound)).toBe('Not found');
    expect(statusText(GrfStatus.Unknown)).toBe('Unknown');
  });
});

describe('P1 list rows', () => {
  it('reports name, id, status and parameter count in load order', () => {
    const list = new GrfConfigList();
    list.add(paramGrf(), 'params.grf');
    list.add(plainGrf([1, 2, 3, 4], 'Second'), 'second.grf');
    const rows = grfRows(list);
    expect(rows.map((r) => r.name)).toEqual(['Param Set', 'Second']);
    expect(rows.map((r) => r.index)).toEqual([0, 1]);
    expect(rows[0]!.grfId).toBe('41424344');
    expect(rows[0]!.paramCount).toBe(2);
    expect(rows[1]!.paramCount).toBe(0);
    expect(rows[0]!.statusText).toBe('Loaded');
  });

  it('is empty for an empty list', () => {
    expect(grfRows(new GrfConfigList())).toEqual([]);
  });
});

describe('P1 parameter rows', () => {
  const cfg = () => makeGrfConfig(paramGrf(), 'params.grf');

  it('renders an enum parameter with its VALU label and its range', () => {
    const rows = paramRows(cfg());
    expect(rows[0]).toMatchObject({
      name: 'Mode', desc: 'Pick a mode', isBool: false,
      value: 1, valueText: 'Normal', min: 0, max: 3,
      canDecrease: true, canIncrease: true,
    });
  });

  it('renders a bool as On/Off with a 0..1 range whatever LIMI said', () => {
    const rows = paramRows(cfg());
    expect(rows[1]).toMatchObject({ name: 'Extras', isBool: true, min: 0, max: 1, valueText: 'Off' });
  });

  it('falls back to a numbered name when the GRF gave none', () => {
    const c = cfg();
    c.staticInfo.params[0]!.name = '';
    expect(paramRows(c)[0]!.name).toBe('Parameter 0');
  });

  it('marks the ends of the range', () => {
    const c = cfg();
    const p = c.staticInfo.params[0]!;
    // Push it to the maximum.
    c.params[0] = 3;
    const rows = paramRows(c);
    expect(rows[0]!.value).toBe(3);
    expect(rows[0]!.canIncrease).toBe(false);
    expect(rows[0]!.canDecrease).toBe(true);
    expect(p.maxValue).toBe(3);
  });

  it('shows the number where no label exists', () => {
    const c = cfg();
    c.params[0] = 3; // no VALU entry for 3
    expect(paramRows(c)[0]!.valueText).toBe('3');
  });
});

describe('P1 stepper', () => {
  const row = (o: Record<string, unknown>) => ({
    index: 0, name: '', desc: '', isBool: false, value: 1, valueText: '',
    min: 0, max: 3, canDecrease: true, canIncrease: true, ...o,
  } as Parameters<typeof stepParam>[0]);

  it('steps within the range and clamps at both ends', () => {
    expect(stepParam(row({ value: 1 }), +1)).toBe(2);
    expect(stepParam(row({ value: 3 }), +1)).toBe(3);
    expect(stepParam(row({ value: 0 }), -1)).toBe(0);
  });

  it('toggles a bool in either direction', () => {
    expect(stepParam(row({ isBool: true, value: 0, max: 1 }), +1)).toBe(1);
    expect(stepParam(row({ isBool: true, value: 1, max: 1 }), +1)).toBe(0);
    expect(stepParam(row({ isBool: true, value: 1, max: 1 }), -1)).toBe(0);
  });
});

describe('P1 button gating', () => {
  const twoItems = (): GrfConfigList => {
    const list = new GrfConfigList();
    list.add(paramGrf(), 'a.grf');
    list.add(plainGrf([1, 2, 3, 4], 'B'), 'b.grf');
    return list;
  };

  it('offers nothing without a selection', () => {
    expect(grfButtons(twoItems(), null)).toEqual({
      moveUp: false, moveDown: false, remove: false, hasParams: false,
    });
  });

  it('gates move-up on not being first and move-down on not being last', () => {
    const list = twoItems();
    expect(grfButtons(list, 0)).toMatchObject({ moveUp: false, moveDown: true });
    expect(grfButtons(list, 1)).toMatchObject({ moveUp: true, moveDown: false });
  });

  it('reports whether the selection has parameters to edit', () => {
    const list = twoItems();
    expect(grfButtons(list, 0).hasParams).toBe(true);
    expect(grfButtons(list, 1).hasParams).toBe(false);
  });

  it('ignores an out-of-range selection', () => {
    expect(grfButtons(twoItems(), 9).remove).toBe(false);
  });
});

describe('P1 summary', () => {
  it('says so when nothing is loaded', () => {
    expect(grfSummary(new GrfConfigList())).toBe('No NewGRFs loaded');
  });

  it('counts entries and singularises correctly', () => {
    const list = new GrfConfigList();
    list.add(plainGrf([1, 2, 3, 4], 'A'), 'a.grf');
    expect(grfSummary(list)).toContain('1 NewGRF loaded');
    list.add(plainGrf([5, 6, 7, 8], 'B'), 'b.grf');
    expect(grfSummary(list)).toContain('2 NewGRFs loaded');
  });

  it('mentions disabled entries and the ordering rule', () => {
    const list = new GrfConfigList();
    const c = list.add(plainGrf([1, 2, 3, 4], 'A'), 'a.grf');
    c.status = GrfStatus.Disabled;
    expect(grfSummary(list)).toContain('1 disabled');
    expect(grfSummary(list)).toContain('later entries override earlier ones');
  });
});
