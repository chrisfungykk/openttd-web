import { describe, it, expect } from 'vitest';
import { simpleVehicleDetailLines } from '../../src/ui/vehicle_details';

describe('simpleVehicleDetailLines (pD2)', () => {
  it('road vehicle: type/state/speed/capacity/loaded/stops rows in order', () => {
    const lines = simpleVehicleDetailLines({
      kind: 'Road', name: 'MPS Regal Bus', state: 2, maxSpeed: 96, speedUnit: 'km/h (½-units)',
      loaded: 12, stops: 2, crashed: false,
      capacities: [{ cargo: 'passengers', amount: 31 }],
    });
    expect(lines[0]).toBe('Road: MPS Regal Bus');
    expect(lines[1]).toBe('State: 2');
    expect(lines[2]).toBe('Max speed: 96 km/h (½-units)');
    expect(lines[3]).toBe('Capacity: passengers 31');
    expect(lines[4]).toBe('Loaded: 12');
    expect(lines[5]).toBe('Route stops: 2');
  });

  it('crashed flag shown in the header', () => {
    const lines = simpleVehicleDetailLines({
      kind: 'Road', name: 'X', state: 0, maxSpeed: 0, speedUnit: 'km/h',
      loaded: 0, stops: 0, crashed: true, capacities: [],
    });
    expect(lines[0]).toBe('Road: X · CRASHED');
    expect(lines[3]).toBe('Capacity: (none)');
  });

  it('aircraft: two capacities (passengers + mail) joined', () => {
    const lines = simpleVehicleDetailLines({
      kind: 'Aircraft', name: 'FFP Dart', state: 5, maxSpeed: 74, speedUnit: 'units',
      loaded: 90, stops: 2,
      capacities: [{ cargo: 'passengers', amount: 90 }, { cargo: 'mail', amount: 10 }],
    });
    expect(lines[0]).toBe('Aircraft: FFP Dart');
    expect(lines[3]).toBe('Capacity: passengers 90, mail 10');
  });
});
