/**
 * UI2 — vehicle-details pane formatting (vehicle_gui.cpp / train_gui.cpp draw
 * order). Pure string oracle, no sim runtime: age+cost, weight/power/speed,
 * profit, reliability, then the capacity header + per-cargo rows.
 */

import { describe, expect, it } from 'vitest';
import { vehicleDetailLines, type VehicleDetail } from '../../src/ui/vehicle_details';

const base: VehicleDetail = {
  ageYears: 3,
  maxAgeYears: 30,
  runningCost: 1200,
  maxSpeed: 88,
  weight: 140,
  power: 1600,
  profitThisYear: 4500,
  profitLastYear: 3800,
  reliability: 92,
  breakdownsSince: 1,
  capacities: [
    { cargo: 'coal', amount: 90 },
    { cargo: 'passengers', amount: 40 },
  ],
};

describe('UI2 vehicle details', () => {
  it('emits the rows in OTTD draw order', () => {
    const lines = vehicleDetailLines(base);
    expect(lines[0]).toBe('Age: 3 years (max 30) · Running cost: £1200/yr');
    expect(lines[1]).toBe('Weight: 140 t · Power: 1600 hp · Max speed: 88 km/h');
    expect(lines[2]).toBe('Profit this year: £4500 (last year: £3800)');
    expect(lines[3]).toBe('Reliability: 92% · Breakdowns since service: 1');
    expect(lines[4]).toBe('Total capacity:');
    expect(lines[5]).toBe('  coal: 90');
    expect(lines[6]).toBe('  passengers: 40');
  });

  it('negative profit keeps a leading minus (red money)', () => {
    const lines = vehicleDetailLines({ ...base, profitThisYear: -250, profitLastYear: -10 });
    expect(lines[2]).toBe('Profit this year: -£250 (last year: -£10)');
  });

  it('no cargo capacity → an explicit placeholder row', () => {
    const lines = vehicleDetailLines({ ...base, capacities: [] });
    expect(lines[4]).toBe('Total capacity:');
    expect(lines[5]).toBe('  (no cargo capacity)');
    expect(lines).toHaveLength(6);
  });

  it('capacity rows track the cargo list length', () => {
    const lines = vehicleDetailLines({ ...base, capacities: [{ cargo: 'oil', amount: 200 }] });
    // 4 stat rows + header + 1 cargo row.
    expect(lines).toHaveLength(6);
    expect(lines[5]).toBe('  oil: 200');
  });
});
