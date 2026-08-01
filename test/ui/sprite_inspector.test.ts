/**
 * P2 (spec 62 §6) — the sprite inspector model: block rows, the resolve probe
 * and the summary.
 */

import { describe, expect, it } from 'vitest';
import {
  scanAll, blockRows, resolveSprite, inspectorSummary,
} from '../../src/ui/sprite_inspector';
import { scanSpriteBlocks, mergeOverrides, type ScanRecord } from '../../src/sim/newgrf_act5';

const real = (): ScanRecord => ({ data: new Uint8Array([0]), isRealSprite: true });
const act5 = (type: number, num: number, offset?: number): ScanRecord => ({
  data: new Uint8Array(offset === undefined
    ? [0x05, type, num]
    : [0x05, type | 0x80, num, offset]),
  isRealSprite: false,
});
const act1 = (feature: number, sets: number, ents: number): ScanRecord =>
  ({ data: new Uint8Array([0x01, feature, sets, ents]), isRealSprite: false });

describe('P2 block rows', () => {
  it('renders a replacement block as an id range', () => {
    const scans = scanAll([{ name: 'Signals', records: [act5(0x04, 3), real(), real(), real()] }]);
    const rows = blockRows(scans);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      grf: 0, grfName: 'Signals', kind: 'action5',
      name: 'Signal graphics', range: '5088–5090', count: 3, skipped: 0,
    });
  });

  it('renders a single-sprite block as one id, not a range', () => {
    const scans = scanAll([{ name: 'One', records: [act5(0x04, 1), real()] }]);
    expect(blockRows(scans)[0]!.range).toBe('5088');
  });

  it('renders an Action 1 set with no range, since it replaces nothing', () => {
    const scans = scanAll([{ name: 'Vehicles', records: [act1(0x00, 2, 4), ...Array.from({ length: 8 }, real)] }]);
    const row = blockRows(scans)[0]!;
    expect(row.kind).toBe('action1');
    expect(row.range).toBe('—');
    expect(row.count).toBe(8);
  });

  it('reports a truncated block’s skipped tail', () => {
    // Road stops hold 8; claiming 12 loads 8 and skips 4.
    const scans = scanAll([{ name: 'Stops', records: [act5(0x11, 12), ...Array.from({ length: 12 }, real)] }]);
    expect(blockRows(scans)[0]).toMatchObject({ count: 8, skipped: 4 });
  });

  it('tags each row with the GRF it came from, in list order', () => {
    const scans = scanAll([
      { name: 'First', records: [act5(0x04, 1), real()] },
      { name: 'Second', records: [act5(0x08, 1), real()] },
    ]);
    expect(blockRows(scans).map((r) => [r.grf, r.grfName]))
      .toEqual([[0, 'First'], [1, 'Second']]);
  });

  it('is empty with no GRFs', () => {
    expect(blockRows(scanAll([]))).toEqual([]);
  });
});

describe('P2 resolve probe', () => {
  const overrides = mergeOverrides([
    { grf: 0, scan: scanSpriteBlocks([act5(0x04, 2), real(), real()]) },
  ]);

  it('names the GRF and block serving an overridden id', () => {
    const r = resolveSprite(5088, overrides, ['Signals'], true);
    expect(r.from).toBe('grf');
    expect(r.grfName).toBe('Signals');
    expect(r.block).toBe('Signal graphics');
    expect(r.text).toContain('Signals');
    expect(r.text).toContain('sprite #0');
  });

  it('reports the base set for an id no GRF claimed', () => {
    expect(resolveSprite(4000, overrides, ['Signals'], true))
      .toMatchObject({ from: 'base', text: '4000: base set' });
  });

  it('reports nothing where neither has it', () => {
    expect(resolveSprite(99999, overrides, ['Signals'], false))
      .toMatchObject({ from: 'none' });
  });

  it('falls back to a numbered name when the GRF list is short', () => {
    expect(resolveSprite(5088, overrides, [], true).grfName).toBe('GRF 0');
  });

  it('says an override wins even where the base set also has the id', () => {
    // The inspector reports what will be *drawn*, not what ought to be.
    expect(resolveSprite(5089, overrides, ['Signals'], true).from).toBe('grf');
  });
});

describe('P2 summary', () => {
  it('says so with nothing loaded', () => {
    expect(inspectorSummary([], 0)).toBe('No NewGRFs loaded');
  });

  it('counts blocks and overridden sprites', () => {
    const scans = scanAll([{ name: 'A', records: [act5(0x04, 2), real(), real()] }]);
    expect(inspectorSummary(scans, 2)).toBe('1 block, 2 sprites overridden');
  });

  it('singularises', () => {
    const scans = scanAll([{ name: 'A', records: [act5(0x04, 1), real()] }]);
    expect(inspectorSummary(scans, 1)).toBe('1 block, 1 sprite overridden');
  });

  it('mentions skipped sprites when a block was truncated', () => {
    const scans = scanAll([{ name: 'A', records: [act5(0x11, 12), ...Array.from({ length: 12 }, real)] }]);
    expect(inspectorSummary(scans, 8)).toContain('4 sprites skipped');
  });
});
