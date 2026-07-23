/**
 * UI2 — order-line label formatting (order_gui.cpp). Pure text, unit-tested
 * independent of the pix window: the go-to/depot/conditional heads, the
 * load/unload suffix permutations, and the conditional comparator clause.
 */

import { describe, expect, it } from 'vitest';
import type { TrainOrder } from '../../src/sim/train';
import {
  orderLabel,
  orderCargoSuffix,
  orderCondClause,
  orderLines,
} from '../../src/ui/order_format';

const station = (tile: number, extra: Partial<TrainOrder> = {}): TrainOrder => ({
  type: 'goto_station',
  tile,
  ...extra,
});

describe('UI2 order formatting', () => {
  it('plain station order has no cargo suffix', () => {
    expect(orderLabel(station(3), 1)).toBe('1. Go to Station #3');
    expect(orderCargoSuffix(station(3))).toBe('');
  });

  it('load flags: full load / no load', () => {
    expect(orderCargoSuffix(station(3, { fullLoad: true }))).toBe(' (Full load)');
    expect(orderCargoSuffix(station(3, { noLoad: true }))).toBe(' (No load)');
  });

  it('unload flags: transfer / no unload', () => {
    expect(orderCargoSuffix(station(3, { transfer: true }))).toBe(' (Transfer)');
    expect(orderCargoSuffix(station(3, { noUnload: true }))).toBe(' (No unload)');
  });

  it('combined unload + load suffix', () => {
    expect(orderCargoSuffix(station(3, { transfer: true, fullLoad: true }))).toBe(
      ' (Transfer and full load)',
    );
    expect(orderCargoSuffix(station(3, { transfer: true, noLoad: true }))).toBe(
      ' (Transfer and no load)',
    );
  });

  it('depot order shows the service head', () => {
    expect(orderLabel({ type: 'goto_depot', tile: 42 }, 2)).toBe('2. Go to Depot #42 (Service)');
  });

  it('conditional: comparator + value clause with 1-based jump target', () => {
    const o: TrainOrder = {
      type: 'conditional',
      tile: 0,
      condVariable: 'load_percentage',
      condOp: 'ge',
      condValue: 50,
      skipTo: 0, // → line 1
    };
    expect(orderCondClause(o)).toBe('Jump to 1 when load % ≥ 50%');
    expect(orderLabel(o, 4)).toBe('4. Jump to 1 when load % ≥ 50%');
  });

  it('conditional: unconditional + boolean forms', () => {
    expect(
      orderCondClause({ type: 'conditional', tile: 0, condVariable: 'unconditionally', skipTo: 2 }),
    ).toBe('Jump to 3');
    expect(
      orderCondClause({
        type: 'conditional',
        tile: 0,
        condVariable: 'reliability',
        condOp: 'is_true',
        skipTo: 1,
      }),
    ).toBe('Jump to 2 when reliability is true');
  });

  it('orderLines: empty → placeholder, else 1-based numbered lines', () => {
    expect(orderLines([])).toEqual(['(no orders)']);
    expect(orderLines([station(1), station(2, { fullLoad: true })])).toEqual([
      '1. Go to Station #1',
      '2. Go to Station #2 (Full load)',
    ]);
  });
});
