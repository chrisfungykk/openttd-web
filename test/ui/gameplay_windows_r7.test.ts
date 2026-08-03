/**
 * R7 (spec 106) — the pure UI models behind the gameplay windows.
 *
 * The windows themselves are browser-tier (no vitest), so what is testable is
 * the geometry and the shape decisions underneath them: which tiles an
 * authority zone covers, what a drag means, which series a history draws.
 * Those are where the rules live, and where getting it wrong is silent.
 */

import { describe, expect, it } from 'vitest';
import {
  authorityZoneTiles, closestTown, distanceManhattan, toggleZone,
  DIST_LOCAL_AUTHORITY,
} from '../../src/ui/authority_zone';
import { cargoHistorySeries, historyXLabels } from '../../src/ui/cargo_history';
import {
  depotPartRows, depotPartLines, depotDragMove, depotButtons,
} from '../../src/ui/depot_model';
import {
  manageItems, manageCommands, ManageAction,
} from '../../src/ui/vehicle_manage_actions';

/** A 64×64 map's coordinate helpers, matching GameMap's row-major layout. */
const W = 64;
const tileX = (t: number): number => t % W;
const tileY = (t: number): number => Math.floor(t / W);
const tileXY = (x: number, y: number): number => y * W + x;

describe('authority zone geometry (spec 106 §10)', () => {
  const centre = tileXY(32, 32);
  const q = (towns: { id: number; tile: number }[], houseOwner = -1) => ({
    towns,
    mapW: W,
    mapH: W,
    tileX,
    tileY,
    tileXY,
    isHouseOf: (_t: number, townId: number): boolean => townId === houseOwner,
  });

  it('covers a diamond, not a square — the metric is Manhattan', () => {
    const tiles = new Set(authorityZoneTiles({ id: 1, tile: centre }, q([{ id: 1, tile: centre }])));
    // Straight out along an axis: inside up to but not including `dist`.
    expect(tiles.has(tileXY(32 + DIST_LOCAL_AUTHORITY - 1, 32))).toBe(true);
    expect(tiles.has(tileXY(32 + DIST_LOCAL_AUTHORITY, 32))).toBe(false);
    // The square's corner is far outside the diamond (viewport.cpp:1104).
    expect(tiles.has(tileXY(32 + 15, 32 + 15))).toBe(false);
  });

  it('excludes the outermost ring — upstream tests `>=`, not `>`', () => {
    const tiles = authorityZoneTiles({ id: 1, tile: centre }, q([{ id: 1, tile: centre }]));
    for (const t of tiles) {
      expect(distanceManhattan(t, centre, tileX, tileY)).toBeLessThan(DIST_LOCAL_AUTHORITY);
    }
  });

  it('yields tiles to a nearer town', () => {
    // viewport.cpp:1109 — a tile inside the highlighted town's radius but
    // closer to another town is in *that* town's authority. Dropping this check
    // paints a zone that overlaps a neighbour's and misstates who governs.
    const other = tileXY(40, 32);
    const both = [{ id: 1, tile: centre }, { id: 2, tile: other }];
    const mine = new Set(authorityZoneTiles({ id: 1, tile: centre }, q(both)));
    // A tile 4 from the neighbour and 4 from us: the tie goes to the lower id.
    expect(mine.has(tileXY(36, 32))).toBe(true);
    // A tile clearly nearer the neighbour is not ours, though it is in range.
    expect(mine.has(tileXY(38, 32))).toBe(false);
    expect(distanceManhattan(tileXY(38, 32), centre, tileX, tileY))
      .toBeLessThan(DIST_LOCAL_AUTHORITY);
  });

  it('keeps a house of this town even where a neighbour is nearer', () => {
    // viewport.cpp:1094 — a house tile belongs to its town outright.
    const other = tileXY(40, 32);
    const both = [{ id: 1, tile: centre }, { id: 2, tile: other }];
    const mine = new Set(authorityZoneTiles({ id: 1, tile: centre }, q(both, 1)));
    expect(mine.has(tileXY(38, 32))).toBe(true);
  });

  it('clamps to the map edges', () => {
    const corner = tileXY(1, 1);
    const tiles = authorityZoneTiles({ id: 1, tile: corner }, q([{ id: 1, tile: corner }]));
    for (const t of tiles) {
      expect(tileX(t)).toBeGreaterThanOrEqual(0);
      expect(tileY(t)).toBeGreaterThanOrEqual(0);
      expect(tileX(t)).toBeLessThan(W);
      expect(tileY(t)).toBeLessThan(W);
    }
  });

  it('breaks a closest-town tie deterministically', () => {
    // Ties must not depend on iteration order, or the same map paints
    // differently depending on which town was founded first.
    const a = { id: 7, tile: tileXY(10, 10) };
    const b = { id: 3, tile: tileXY(14, 10) };
    const mid = tileXY(12, 10);
    expect(closestTown(mid, [a, b], tileX, tileY)).toBe(3);
    expect(closestTown(mid, [b, a], tileX, tileY)).toBe(3);
  });

  it('lights several towns at once, unlike the station catchment', () => {
    // `show_zone` is a per-town flag (town.h:153), not one global id.
    let set: ReadonlySet<number> = new Set();
    set = toggleZone(set, 1);
    set = toggleZone(set, 2);
    expect([...set].sort()).toEqual([1, 2]);
    set = toggleZone(set, 1);
    expect([...set]).toEqual([2]);
  });
});

describe('cargo history series (spec 106 §3)', () => {
  const hist = [
    { production: 30, transported: 10 }, // newest
    { production: 20, transported: 20 },
    { production: 10, transported: 0 },
  ];

  it('emits two series per cargo — produced and transported', () => {
    const s = cargoHistorySeries('coal', hist);
    expect(s).toHaveLength(2);
    expect(s[0]!.label).toContain('produced');
    expect(s[1]!.label).toContain('transported');
  });

  it('reverses to oldest-first, because the x-axis runs forward in time', () => {
    const s = cargoHistorySeries('coal', hist);
    expect(s[0]!.values).toEqual([10, 20, 30]);
    expect(s[1]!.values).toEqual([0, 20, 10]);
  });

  it('keeps the pair visually related — one cargo, one hue', () => {
    // Upstream gives the pair one `legend_colour` and separates them by range;
    // two unrelated colours would read as two unrelated cargoes.
    const s = cargoHistorySeries('coal', hist);
    expect(s[0]!.colour).not.toBe(s[1]!.colour);
    expect(s[0]!.colour).toMatch(/^#[0-9a-f]{6}$/i);
    expect(s[1]!.colour).toMatch(/^#[0-9a-f]{6}$/i);
  });

  it('handles an empty history without inventing points', () => {
    const s = cargoHistorySeries('mail', []);
    expect(s[0]!.values).toEqual([]);
    expect(s[1]!.values).toEqual([]);
  });

  it('counts the x-axis origin back from the current month', () => {
    expect(historyXLabels(1950, 5, 3)).toEqual({ year: 1950, month: 2 });
    // ...and across a year boundary.
    expect(historyXLabels(1950, 1, 3)).toEqual({ year: 1949, month: 10 });
  });

  it('gives no labels for an empty history', () => {
    expect(historyXLabels(1950, 5, 0)).toBeUndefined();
  });
});

describe('depot part matrix (spec 106 §4)', () => {
  const consists = [
    { id: 1, label: 'Train #1', inDepot: true, parts: [{ name: 'Loco' }, { name: 'Wagon' }] },
    { id: 2, label: 'Train #2', inDepot: false, parts: [{ name: 'Loco' }] },
    { id: 3, label: 'Train #3', inDepot: true, parts: [{ name: 'Railbus' }] },
  ];

  it('lists parts, not consists — that is what makes the gestures mean anything', () => {
    const rows = depotPartRows(consists);
    expect(rows).toHaveLength(3); // 2 parts of #1 + 1 of #3
    expect(rows.map((r) => r.trainId)).toEqual([1, 1, 3]);
    expect(rows.map((r) => r.index)).toEqual([0, 1, 0]);
  });

  it('omits a train that is not in the depot', () => {
    // You cannot take a wagon off a train that is out on the network.
    expect(depotPartRows(consists).some((r) => r.trainId === 2)).toBe(false);
  });

  it('marks the head part of each consist', () => {
    expect(depotPartRows(consists).map((r) => r.isHead)).toEqual([true, false, true]);
  });

  it('says so when the depot is empty', () => {
    expect(depotPartLines([])).toEqual(['(depot empty)']);
  });

  it('turns a drag into a move naming both ends', () => {
    const rows = depotPartRows(consists);
    expect(depotDragMove(rows, 1, 0)).toEqual({
      srcTrain: 1, srcIndex: 1, dstTrain: 1, dstIndex: 0,
    });
  });

  it('expresses a cross-consist drag as a join', () => {
    const rows = depotPartRows(consists);
    expect(depotDragMove(rows, 2, 0)).toEqual({
      srcTrain: 3, srcIndex: 0, dstTrain: 1, dstIndex: 0,
    });
  });

  it('rejects a drag that means nothing', () => {
    // In a lockstep game every submitted command is one every peer executes,
    // so a "harmless no-op" is not free.
    const rows = depotPartRows(consists);
    expect(depotDragMove(rows, 1, 1)).toBeNull();
    expect(depotDragMove(rows, 0, 99)).toBeNull();
    expect(depotDragMove(rows, -1, 0)).toBeNull();
  });

  it('offers sell-chain only for a train depot', () => {
    // depot_gui.cpp:1109 guards the flag on VEH_TRAIN: no other vehicle type
    // has a chain, so the button is dead rather than a duplicate of sell.
    const held = [{ id: 1, text: 'x', inDepot: true, stopped: true }];
    expect(depotButtons(held, 0, true).sellChain).toBe(true);
    expect(depotButtons(held, 0, false).sellChain).toBe(false);
    // ...and never without a selection.
    expect(depotButtons(held, null, true).sellChain).toBe(false);
  });
});

describe('vehicle-list manage actions (spec 106 §8)', () => {
  const listed = [{ kind: 'train', id: 1 }, { kind: 'train', id: 2 }];

  it('offers nothing for an empty list', () => {
    // Every action acts on the listed vehicles, and there are none.
    expect(manageItems(0)).toEqual([]);
  });

  it('acts on every listed vehicle — the filter is the selection', () => {
    const cmds = manageCommands(ManageAction.Depot, listed);
    expect(cmds).toHaveLength(2);
    expect(cmds.map((c) => c.payload['id'])).toEqual([1, 2]);
  });

  it('distinguishes servicing from a full depot stop', () => {
    // Same command, different flag (DepotCommandFlag::Service,
    // vehicle_cmd.cpp:1032) — one releases the vehicle, the other halts it.
    const service = manageCommands(ManageAction.Service, listed);
    const depot = manageCommands(ManageAction.Depot, listed);
    expect(service[0]!.type).toBe('vehicle_send_to_depot');
    expect(depot[0]!.type).toBe('vehicle_send_to_depot');
    expect(service[0]!.payload['service']).toBe(1);
    expect(depot[0]!.payload['service']).toBe(0);
  });

  it('issues no command for Replace — it opens a window', () => {
    expect(manageCommands(ManageAction.Replace, listed)).toEqual([]);
  });

  it('groups every listed vehicle in one go', () => {
    const cmds = manageCommands(ManageAction.CreateGroup, listed);
    expect(cmds).toHaveLength(2);
    expect(cmds[0]!.type).toBe('group_add_vehicle');
  });
});
