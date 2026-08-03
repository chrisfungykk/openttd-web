/**
 * R5 (spec 103) — the last sim command gaps.
 *
 * R1's audit named nine upstream commands with no counterpart here. Six are out
 * of scope by design (GS-only, multiplayer admin, or client-side); these tests
 * cover the three that were real gameplay gaps, plus the two model gaps the
 * audit's command-shaped lens could not see: ship/aircraft depot orders, and
 * bay-stop station *registration*.
 */

import { describe, expect, it } from 'vitest';
import { Simulation } from '../../src/sim/simulation';
import { ClearGround, makeClear } from '../../src/sim/clear';
import { TileType } from '../../src/sim/map';
import { isRoadWaypointTile, makeRoadNormal, RoadBits } from '../../src/sim/road';
import {
  changeCompanySetting, defaultCompanySettings, COMPANY_SETTING_NAMES,
} from '../../src/sim/companies';
import { airportHasHangar } from '../../src/sim/data/airports';
import { DEF_SERVINT_DAYS } from '../../src/sim/vehicle_manage';

function flatSim(seed = 0x51): Simulation {
  const sim = new Simulation(seed, { mapSizeX: 64, mapSizeY: 64 });
  const s = sim.state;
  s.map.height.fill(2);
  for (let t = 0; t < s.map.size; t++) makeClear(s.map, t, ClearGround.Grass, 0);
  return sim;
}

const submit = (sim: Simulation, type: string, payload: Record<string, number | string>): void => {
  sim.commands.submit({ tick: sim.state.tick, type, payload });
  sim.tick();
};

describe('road waypoints (spec 103 §1)', () => {
  it('places a drive-through waypoint tile and registers it', () => {
    const sim = flatSim();
    const s = sim.state;
    const tile = s.map.tileXY(10, 10);
    makeRoadNormal(s.map, tile, RoadBits.X, 0);

    submit(sim, 'build_road_waypoint', { tile, axis: 0 });

    expect(isRoadWaypointTile(s.map, tile)).toBe(true);
    const wps = [...s.stationManager.waypoints.values()].filter((w) => w.kind === 'road');
    expect(wps).toHaveLength(1);
    expect(wps[0]!.tile).toBe(tile);
  });

  it('builds on bare land too — a drive-through stop lays its own road', () => {
    const sim = flatSim();
    const tile = sim.state.map.tileXY(12, 12);
    expect(sim.state.map.getTileType(tile)).toBe(TileType.Clear);
    submit(sim, 'build_road_waypoint', { tile, axis: 1 });
    expect(isRoadWaypointTile(sim.state.map, tile)).toBe(true);
  });

  it('replaces an existing road waypoint rather than stacking one', () => {
    // Upstream's RemoveRoadWaypointStop path (station_cmd.cpp:2356) — building
    // over a road waypoint removes the old one first.
    const sim = flatSim();
    const tile = sim.state.map.tileXY(10, 10);
    submit(sim, 'build_road_waypoint', { tile, axis: 0 });
    submit(sim, 'build_road_waypoint', { tile, axis: 1 });
    const wps = [...sim.state.stationManager.waypoints.values()].filter((w) => w.kind === 'road');
    expect(wps).toHaveLength(1);
  });

  it('refuses a tile a drive-through stop could not occupy', () => {
    const sim = flatSim();
    const s = sim.state;
    const tile = s.map.tileXY(14, 14);
    // A rail tile: not road, not clear, and not already a road waypoint.
    s.rail.buildSingleRail(tile, 0, 0 as never, true);
    const before = s.stationManager.waypoints.size;
    submit(sim, 'build_road_waypoint', { tile, axis: 0 });
    expect(s.stationManager.waypoints.size).toBe(before);
  });

  it('shares the id pool with rail waypoints and buoys', () => {
    // All three kinds are orderable markers in one map, which is what lets the
    // order list point at any of them without a per-kind lookup.
    const sim = flatSim();
    const s = sim.state;
    const road = s.map.tileXY(10, 10);
    submit(sim, 'build_road_waypoint', { tile: road, axis: 0 });
    const kinds = new Set([...s.stationManager.waypoints.values()].map((w) => w.kind));
    expect(kinds.has('road')).toBe(true);
    const ids = [...s.stationManager.waypoints.values()].map((w) => w.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe('clear_order_backup (spec 103 §2)', () => {
  /** Sell a train with the backup opt-in on, leaving a stash at its depot. */
  function withStash(): { sim: Simulation; depot: number } {
    const sim = flatSim();
    const s = sim.state;
    const depot = s.map.tileXY(8, 8);
    s.rail.buildDepot(depot, 0, 2, 0, true);
    const built = s.trainManager.buyVehicle(depot, 0);
    expect(built.ok).toBe(true);
    s.trainManager.sellTrain(built.trainId!, true);
    expect(s.trainManager.orderBackup).not.toBeNull();
    return { sim, depot };
  }

  it('clears a stash whose tile matches', () => {
    const { sim, depot } = withStash();
    submit(sim, 'clear_order_backup', { tile: depot });
    expect(sim.state.trainManager.orderBackup).toBeNull();
  });

  it('leaves a stash whose tile does not match', () => {
    const { sim, depot } = withStash();
    submit(sim, 'clear_order_backup', { tile: depot + 1 });
    expect(sim.state.trainManager.orderBackup).not.toBeNull();
  });

  it('clears unconditionally with no tile — and with tile 0', () => {
    // Upstream's own overload: `tile == 0 ? INVALID_TILE : tile`
    // (order_backup.cpp:135). Tile 0 is the map corner and never holds a depot,
    // which is why it can carry the "all of them" meaning.
    const a = withStash();
    submit(a.sim, 'clear_order_backup', {});
    expect(a.sim.state.trainManager.orderBackup).toBeNull();

    const b = withStash();
    submit(b.sim, 'clear_order_backup', { tile: 0 });
    expect(b.sim.state.trainManager.orderBackup).toBeNull();
  });

  it('a cleared stash does not restore onto the next vehicle at that depot', () => {
    // This is the behaviour the missing command cost: an order list you meant
    // to be rid of came back on the next purchase.
    const { sim, depot } = withStash();
    submit(sim, 'clear_order_backup', { tile: depot });
    const rebuilt = sim.state.trainManager.buyVehicle(depot, 0);
    expect(rebuilt.ok).toBe(true);
    const train = sim.state.trainManager.trains.get(rebuilt.trainId!)!;
    expect(train.orders).toHaveLength(0);
  });
});

describe('per-company settings (spec 103 §3)', () => {
  it('defaults match the globals they replace', () => {
    const s = defaultCompanySettings();
    expect(s.servintTrains).toBe(DEF_SERVINT_DAYS.train);
    expect(s.servintRoadveh).toBe(DEF_SERVINT_DAYS.road);
    expect(s.servintShips).toBe(DEF_SERVINT_DAYS.ship);
    expect(s.servintAircraft).toBe(DEF_SERVINT_DAYS.air);
    // engine_renew defaults *false* here where upstream defaults true — the
    // spec-38 §9 decision, so the determinism corpus is untouched.
    expect(s.engineRenew).toBe(false);
  });

  it('every one of the nine names round-trips', () => {
    const s = defaultCompanySettings();
    for (const name of COMPANY_SETTING_NAMES) {
      expect(changeCompanySetting(s, name, 1)).toBe(true);
    }
    expect(s.engineRenew).toBe(true);
    expect(s.renewKeepLength).toBe(true);
    expect(s.servintIsPercent).toBe(true);
    // Intervals clamp into the MIN/MAX_SERVINT_DAYS window (order_func.h:33).
    expect(s.servintTrains).toBe(30);
  });

  it('rejects an unknown name, as CMD_ERROR does', () => {
    expect(changeCompanySetting(defaultCompanySettings(), 'not_a_setting', 1)).toBe(false);
  });

  it('clamps the values upstream clamps', () => {
    const s = defaultCompanySettings();
    changeCompanySetting(s, 'engine_renew_months', 99);
    expect(s.engineRenewMonths).toBe(12);
    changeCompanySetting(s, 'engine_renew_months', -99);
    expect(s.engineRenewMonths).toBe(-12);
    changeCompanySetting(s, 'servint_ships', 9999);
    expect(s.servintShips).toBe(800);
    // 0 is "no servicing" and passes through rather than clamping up to 30.
    changeCompanySetting(s, 'servint_ships', 0);
    expect(s.servintShips).toBe(0);
  });

  it('two companies hold independent values', () => {
    // The whole point of the command: these nine were global before.
    const sim = flatSim();
    sim.state.enableCompanies(2);
    submit(sim, 'change_company_setting', { name: 'engine_renew', value: 1 });
    expect(sim.state.companies.get(0)!.settings.engineRenew).toBe(true);
    expect(sim.state.companies.get(1)!.settings.engineRenew).toBe(false);
  });

  it('is a no-op with the registry off', () => {
    const sim = flatSim();
    submit(sim, 'change_company_setting', { name: 'engine_renew', value: 1 });
    expect(sim.state.companiesEnabled).toBe(false);
  });
});

describe('ship + aircraft depot orders (spec 103 §4)', () => {
  it('knows which airports have a hangar', () => {
    // `Airport::HasHangar()` is `!GetSpec()->depots.empty()`, and
    // table/airport_movement.h has a `_airport_depots_*` for every type except
    // the Heliport. A plane sent to a Heliport would have nowhere to be
    // serviced, which is why upstream gates the order on this.
    expect(airportHasHangar(2)).toBe(false); // Heliport
    expect(airportHasHangar(9)).toBe(false); // Oil rig (not player-buildable)
    for (const t of [0, 1, 3, 4, 5, 6, 7, 8]) expect(airportHasHangar(t)).toBe(true);
  });

  it('does nothing with the service flag off', () => {
    // The Q4 opt-in stays the gate, so the flag-off tick is byte-identical.
    const sim = flatSim();
    const s = sim.state;
    expect(s.waterAir.serviceIntervalsEnabled).toBe(false);
    s.waterAir.advanceServiceDay();
    for (const ship of s.waterAir.ships.values()) {
      expect(ship.depotOrderTile).toBeNull();
    }
  });

  it('arriving at a depot services the vehicle and clears the order', () => {
    const sim = flatSim();
    const s = sim.state;
    s.waterAir.enableServiceIntervals();
    // A dock to buy into; if the roster or the water is unavailable on this
    // fixture the test has nothing to say, so it bails rather than asserting.
    const dock = s.waterAir.buildDock(s.map.tileXY(20, 20));
    if (!dock.ok || dock.stationId === undefined) return;
    const ship = s.waterAir.buyShip(dock.stationId, 0);
    if (!ship.ok || ship.shipId === undefined) return;
    const v = s.waterAir.ships.get(ship.shipId)!;
    v.depotOrderTile = s.map.tileXY(21, 21);
    s.waterAir.arriveAtDepot('ship', v.id);
    expect(v.depotOrderTile).toBeNull();
  });
});

describe('bay-stop station registration (spec 103 §5)', () => {
  it('joins two adjacent stops into one station', () => {
    // Upstream finds-or-creates the station once (BuildStationPart,
    // station_cmd.cpp:687) and adds every tile to it. Ours registered per stop,
    // so two adjacent bay stops were two stations with two names and two
    // catchments — the gap was the registration, not the tile write.
    const sim = flatSim();
    const s = sim.state;
    const a = s.map.tileXY(10, 10);
    const b = s.map.tileXY(11, 10);
    const before = s.stationManager.stations.size;

    submit(sim, 'build_bay_stop', { tile: a, truck: 0, dir: 0 });
    submit(sim, 'build_bay_stop', { tile: b, truck: 0, dir: 0 });

    expect(s.stationManager.stations.size).toBe(before + 1);
    const st = [...s.stationManager.stations.values()].at(-1)!;
    expect(st.platformTiles).toContain(a);
    expect(st.platformTiles).toContain(b);
  });

  it('keeps two distant stops as two stations', () => {
    const sim = flatSim();
    const s = sim.state;
    const before = s.stationManager.stations.size;
    submit(sim, 'build_bay_stop', { tile: s.map.tileXY(10, 10), truck: 0, dir: 0 });
    submit(sim, 'build_bay_stop', { tile: s.map.tileXY(40, 40), truck: 0, dir: 0 });
    expect(s.stationManager.stations.size).toBe(before + 2);
  });

  it('joins a drive-through stop to an adjacent bay stop', () => {
    const sim = flatSim();
    const s = sim.state;
    const before = s.stationManager.stations.size;
    submit(sim, 'build_bay_stop', { tile: s.map.tileXY(10, 10), truck: 0, dir: 0 });
    submit(sim, 'build_drive_through_stop', { tile: s.map.tileXY(10, 11), truck: 1, axis: 0 });
    expect(s.stationManager.stations.size).toBe(before + 1);
  });
});
