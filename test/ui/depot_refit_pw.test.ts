/**
 * pW — depot window model (GAP_SCREENS row 6) + vehicle refit pane (row 10).
 * Spec docs/spec/36-depot-infrastructure-refit.md §1, §3. Pure presentation ⇒
 * every action routes through an existing command; no determinism impact.
 */

import { describe, expect, it } from 'vitest';
import {
  depotButtons, depotContents, depotRows, depotVehicleAt, type DepotVehicle,
} from '../../src/ui/depot_model';
import {
  refitOptions, refitOptionLine, refitInfoLine, moveRefitSelection,
} from '../../src/ui/refit_pane';

function veh(over: Partial<DepotVehicle> & { id: number }): DepotVehicle {
  return { text: `Train #${over.id}`, inDepot: true, stopped: true, ...over };
}

/* ---------------------------------------------------------- depot window */

describe('pW depot contents (BuildDepotVehicleList, vehicle_cmd.cpp:679)', () => {
  it('keeps only the vehicles whose chain is in the depot', () => {
    const list = [veh({ id: 1 }), veh({ id: 2, inDepot: false }), veh({ id: 3 })];
    expect(depotContents(list).map((v) => v.id)).toEqual([1, 3]);
  });

  it('renders a run/stop marker per row and a placeholder when empty', () => {
    expect(depotRows([veh({ id: 1 }), veh({ id: 2, stopped: false })]))
      .toEqual(['⏸ Train #1', '▶ Train #2']);
    expect(depotRows([])).toEqual(['(depot empty)']);
    expect(depotRows([veh({ id: 9, inDepot: false })])).toEqual(['(depot empty)']);
  });

  it('resolves a row click to the held vehicle, ignoring out-of-range rows', () => {
    const list = [veh({ id: 1 }), veh({ id: 2, inDepot: false }), veh({ id: 3 })];
    expect(depotVehicleAt(list, 0)!.id).toBe(1);
    expect(depotVehicleAt(list, 1)!.id).toBe(3); // the away vehicle is not a row
    expect(depotVehicleAt(list, 2)).toBeNull();
  });
});

describe('pW depot buttons (WID_D_*, depot_widget.h:14-33)', () => {
  it('an empty depot enables nothing', () => {
    const b = depotButtons([], null);
    expect(b).toEqual({
      // R7 (spec 106 §4) added `sellChain` — `WID_D_SELL_CHAIN`, which the
      // widget list this test is named for has always had.
      sell: false, sellChain: false, sellAll: false, startAll: false, stopAll: false,
      clone: false, rename: false,
    });
  });

  it('sell-all needs contents; sell/clone/rename need a selection', () => {
    const list = [veh({ id: 1 })];
    expect(depotButtons(list, null).sellAll).toBe(true);
    expect(depotButtons(list, null).sell).toBe(false);
    expect(depotButtons(list, 0).sell).toBe(true);
    expect(depotButtons(list, 0).clone).toBe(true);
    expect(depotButtons(list, 0).rename).toBe(true);
    expect(depotButtons(list, 5).sell).toBe(false); // stale selection
  });

  it('start-all/stop-all follow the held vehicles states (:681)', () => {
    const stopped = [veh({ id: 1, stopped: true })];
    expect(depotButtons(stopped, null).startAll).toBe(true);
    expect(depotButtons(stopped, null).stopAll).toBe(false);

    const running = [veh({ id: 1, stopped: false })];
    expect(depotButtons(running, null).startAll).toBe(false);
    expect(depotButtons(running, null).stopAll).toBe(true);

    const mixed = [veh({ id: 1, stopped: true }), veh({ id: 2, stopped: false })];
    expect(depotButtons(mixed, null).startAll).toBe(true);
    expect(depotButtons(mixed, null).stopAll).toBe(true);
  });

  it('a vehicle away from the depot does not enable the bulk buttons', () => {
    const away = [veh({ id: 1, inDepot: false, stopped: false })];
    const b = depotButtons(away, null);
    expect(b.sellAll).toBe(false);
    expect(b.stopAll).toBe(false);
  });
});

/* ------------------------------------------------------------ refit pane */

describe('pW refit pane (WID_VR_*, vehicle_gui.cpp:1006-1117)', () => {
  const capacityOf = (): number => 40;
  const costOf = (cargo: string): number => (cargo === 'oil' ? 120 : 60);

  it('builds one option per cargo in the refit mask', () => {
    const opts = refitOptions(['coal', 'oil'], 'coal', capacityOf, costOf);
    expect(opts.map((o) => o.cargo)).toEqual(['coal', 'oil']);
    expect(opts.every((o) => o.capacity === 40)).toBe(true);
  });

  it('the cargo already carried is marked current and costs nothing (:293)', () => {
    const opts = refitOptions(['coal', 'oil'], 'coal', capacityOf, costOf);
    expect(opts[0]!.current).toBe(true);
    expect(opts[0]!.cost).toBe(0);
    expect(opts[1]!.current).toBe(false);
    expect(opts[1]!.cost).toBe(120);
  });

  it('a vehicle carrying nothing has no current option', () => {
    const opts = refitOptions(['coal'], null, capacityOf, costOf);
    expect(opts[0]!.current).toBe(false);
    expect(opts[0]!.cost).toBe(60);
  });

  it('an empty mask yields no options', () => {
    expect(refitOptions([], 'coal', capacityOf, costOf)).toEqual([]);
  });

  it('marks the current option in the matrix row text', () => {
    const opts = refitOptions(['coal', 'oil'], 'coal', capacityOf, costOf);
    expect(refitOptionLine(opts[0]!)).toBe('▸ coal');
    expect(refitOptionLine(opts[1]!)).toBe('  oil');
  });

  it('the info row shows capacity + cost, free when already carried (:1111)', () => {
    const opts = refitOptions(['coal', 'oil'], 'coal', capacityOf, costOf);
    expect(refitInfoLine(opts[0]!)).toBe('Capacity: 40 coal · Cost: free');
    expect(refitInfoLine(opts[1]!)).toBe('Capacity: 40 oil · Cost: £120');
    expect(refitInfoLine(null)).toBe('Select a cargo to refit to.');
  });

  it('a zero-capacity option is called out instead of drawing nothing', () => {
    const opts = refitOptions(['coal'], null, () => 0, costOf);
    expect(refitInfoLine(opts[0]!)).toBe('coal: no capacity');
  });

  it('the matrix selection clamps to the option list', () => {
    expect(moveRefitSelection(0, 1, 3)).toBe(1);
    expect(moveRefitSelection(2, 1, 3)).toBe(2); // already at the end
    expect(moveRefitSelection(0, -1, 3)).toBe(0); // already at the start
    expect(moveRefitSelection(1, 0, 0)).toBe(0); // empty list
  });
});
