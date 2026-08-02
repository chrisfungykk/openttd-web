/**
 * K2 — command orphans: vehicle/naming.
 *
 * Covers the rename family (station, waypoint, town, depot, engine, company,
 * president), CmdMoveRailVehicle and CmdForceTrainProceed. Oracle values are
 * derived from the upstream validation rules cited in each subsystem (see
 * station.ts, town.ts, companies.ts, state.ts, train.ts).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { Simulation } from '../../src/sim';
import { saveGame, loadGame } from '../../src/sim/save';
import { ClearGround, makeClear } from '../../src/sim/clear';
import { RailType } from '../../src/sim/rail';
import {
  Train, TrainState, ForceProceedState, resetTrainIds, determineNextForceProceeding,
} from '../../src/sim/train';
import { RAIL_ENGINES, RailVehType } from '../../src/sim/data/rail_engines';
import { renameCompany, renamePresident } from '../../src/sim/companies';

function flatSim(seed = 1): Simulation {
  const sim = new Simulation(seed);
  const m = sim.state.map;
  m.height.fill(2);
  for (let t = 0; t < m.size; t++) makeClear(m, t, ClearGround.Grass, 0);
  sim.state.money = 5_000_000;
  return sim;
}

beforeEach(() => { resetTrainIds(); });

const LOCO = RAIL_ENGINES.find((e) => e.vehType !== RailVehType.Wagon)!;
const WAGON = RAIL_ENGINES.find((e) => e.vehType === RailVehType.Wagon && e.cargo === 'coal')!;
const MULTIHEAD = RAIL_ENGINES.find((e) => e.vehType === RailVehType.MultiHead);

/* --------------------------------------------------------------- station */

describe('CmdRenameStation (station_cmd.cpp:4449-4493)', () => {
  it('empty resets, too-long rejected, duplicates rejected among stations only', () => {
    const sim = flatSim();
    const sm = sim.state.stationManager;
    const a = sm.build(5, 5, 0, 1, 1, RailType.Rail, true);
    const b = sm.build(20, 20, 0, 1, 1, RailType.Rail, true);

    expect(sm.renameStation(a.stationId!, 'Central')).toEqual({ ok: true });
    expect(sm.stations.get(a.stationId!)!.name).toBe('Central');

    expect(sm.renameStation(b.stationId!, 'Central')).toEqual({ ok: false, error: 'not-unique' });
    expect(sm.renameStation(b.stationId!, 'a'.repeat(32))).toEqual({ ok: false, error: 'too-long' });
    expect(sm.renameStation(b.stationId!, 'a'.repeat(31))).toEqual({ ok: true });

    expect(sm.renameStation(a.stationId!, '')).toEqual({ ok: true });
    expect(sm.stations.get(a.stationId!)!.name).toBe('');
    // now free again
    expect(sm.renameStation(b.stationId!, 'Central')).toEqual({ ok: true });
  });
});

describe('CmdRenameWaypoint (waypoint_cmd.cpp:560-610)', () => {
  it('scoped to waypoints only — a station name does not collide', () => {
    const sim = flatSim();
    const sm = sim.state.stationManager;
    const st = sm.build(5, 5, 0, 1, 1, RailType.Rail, true);
    sm.renameStation(st.stationId!, 'Dup');

    const m = sim.state.map;
    const t1 = m.tileXY(8, 8);
    sim.state.rail.buildSingleRail(t1, 0, 0, true);
    const wp = sm.buildRailWaypoint(t1, 0, true);

    // Same text as the station name — legal, waypoints are a separate pool.
    expect(sm.renameWaypoint(wp.stationId!, 'Dup')).toEqual({ ok: true });

    const t2 = m.tileXY(9, 8);
    sim.state.rail.buildSingleRail(t2, 0, 0, true);
    const wp2 = sm.buildRailWaypoint(t2, 0, true);
    expect(sm.renameWaypoint(wp2.stationId!, 'Dup')).toEqual({ ok: false, error: 'not-unique' });
    expect(sm.renameWaypoint(wp2.stationId!, '')).toEqual({ ok: true });
  });
});

/* ------------------------------------------------------------------ town */

describe('CmdRenameTown (town_cmd.cpp:3065-3110)', () => {
  it('empty resets to the auto-generated name; too-long rejected; no uniqueness check', () => {
    const sim = flatSim();
    const tm = sim.state.townManager;
    const t = tm.foundTown(sim.state.map.tileXY(30, 30))!;
    expect(t).not.toBeNull();
    const generated = t.name;

    expect(tm.renameTown(t.id, 'New Name')).toEqual({ ok: true });
    expect(t.name).toBe('New Name');
    expect(t.generatedName).toBe(generated); // unchanged

    expect(tm.renameTown(t.id, 'a'.repeat(32))).toEqual({ ok: false, error: 'too-long' });

    expect(tm.renameTown(t.id, '')).toEqual({ ok: true });
    expect(t.name).toBe(generated); // reset

    expect(tm.renameTown(999999, 'x')).toEqual({ ok: false, error: 'not-found' });
  });
});

/* ----------------------------------------------------------------- depot */

describe('CmdRenameDepot', () => {
  it('empty resets, too-long rejected, duplicates rejected, invalid id rejected', () => {
    const sim = flatSim();
    const m = sim.state.map;
    const t = m.tileXY(6, 6);
    const depotId = sim.state.nextDepotId++;
    sim.state.rail.buildDepot(t, RailType.Rail, 0, depotId, true);

    expect(sim.state.renameDepot(depotId, 'North Yard')).toEqual({ ok: true });
    expect(sim.state.depotNames.get(depotId)).toBe('North Yard');

    const t2 = m.tileXY(7, 6);
    const depotId2 = sim.state.nextDepotId++;
    sim.state.rail.buildDepot(t2, RailType.Rail, 0, depotId2, true);
    expect(sim.state.renameDepot(depotId2, 'North Yard')).toEqual({ ok: false, error: 'not-unique' });
    expect(sim.state.renameDepot(depotId2, 'a'.repeat(32))).toEqual({ ok: false, error: 'too-long' });

    expect(sim.state.renameDepot(depotId, '')).toEqual({ ok: true });
    expect(sim.state.depotNames.has(depotId)).toBe(false);

    expect(sim.state.renameDepot(0, 'x')).toEqual({ ok: false, error: 'not-found' });
    expect(sim.state.renameDepot(sim.state.nextDepotId, 'x')).toEqual({ ok: false, error: 'not-found' });
  });
});

/* ---------------------------------------------------------------- engine */

describe('CmdRenameEngine (engine.cpp:1180-1225)', () => {
  it('id spaces are kind-qualified for lookup, but IsUniqueEngineName is global (engine.cpp:1196-1203)', () => {
    const sim = flatSim();
    const s = sim.state;

    expect(s.renameEngine('train', 0, 'Iron Duke')).toEqual({ ok: true });
    expect(s.engineNames.get('train:0')).toBe('Iron Duke');
    // Same text, different kind: upstream checks uniqueness across ALL engines
    // regardless of type (IsUniqueEngineName has no vehtype filter) — rejected.
    expect(s.renameEngine('road', 0, 'Iron Duke')).toEqual({ ok: false, error: 'not-unique' });
    expect(s.renameEngine('road', 0, 'Iron Duke Road')).toEqual({ ok: true });
    expect(s.engineNames.get('road:0')).toBe('Iron Duke Road');

    expect(s.renameEngine('train', 1, 'Iron Duke')).toEqual({ ok: false, error: 'not-unique' });
    expect(s.renameEngine('train', 1, 'a'.repeat(32))).toEqual({ ok: false, error: 'too-long' });
    expect(s.renameEngine('train', -1, 'x')).toEqual({ ok: false, error: 'not-found' });
    expect(s.renameEngine('train', 999999, 'x')).toEqual({ ok: false, error: 'not-found' });

    expect(s.renameEngine('train', 0, '')).toEqual({ ok: true });
    expect(s.engineNames.has('train:0')).toBe(false);
  });
});

/* ---------------------------------------------------------- company/president */

describe('CmdRenameCompany / CmdRenamePresident (company_cmd.cpp:1193-1260)', () => {
  it('both enforce the 32-char cap; separate name pools', () => {
    const sim = flatSim();
    sim.state.enableCompanies(2);
    const c0 = sim.state.companies.get(0)!;
    const c1 = sim.state.companies.get(1)!;

    expect(renameCompany(c0, 'a'.repeat(32), sim.state.companies.all())).toEqual({ ok: false, error: 'too-long' });
    expect(renameCompany(c0, 'Acme Rail', sim.state.companies.all())).toEqual({ ok: true });
    expect(renameCompany(c1, 'Acme Rail', sim.state.companies.all())).toEqual({ ok: false, error: 'not-unique' });
    expect(renameCompany(c0, '', sim.state.companies.all())).toEqual({ ok: true });
    expect(c0.name).toBe('');

    expect(renamePresident(c0, 'a'.repeat(32), sim.state.companies.all())).toEqual({ ok: false, error: 'too-long' });
    expect(renamePresident(c0, 'J. Smith', sim.state.companies.all())).toEqual({ ok: true });
    expect(renamePresident(c1, 'J. Smith', sim.state.companies.all())).toEqual({ ok: false, error: 'not-unique' });
    // Company name and president name are separate namespaces — reusing text is fine.
    expect(renamePresident(c1, 'Acme Rail', sim.state.companies.all())).toEqual({ ok: true });
    expect(renamePresident(c0, '', sim.state.companies.all())).toEqual({ ok: true });
    expect(c0.presidentName).toBe('');
  });
});

/* ---------------------------------------------------------- moveRailVehicle */

function buildTrain(sim: Simulation, depotTile: number, specs: readonly typeof LOCO[]): Train {
  const tm = sim.state.trainManager;
  const t = new Train(depotTile);
  for (const spec of specs) t.addPart(spec);
  tm.trains.set(t.id, t);
  return t;
}

describe('CmdMoveRailVehicle (train_cmd.cpp:1211-1405)', () => {
  it('reorders within the same consist', () => {
    const sim = flatSim();
    const depot = sim.state.map.tileXY(4, 4);
    const t = buildTrain(sim, depot, [LOCO, WAGON, WAGON]);
    const specs = t.parts.map((p) => p.spec);

    // Move part 0 (the loco) to after part 1 (first wagon): [W, L, W]
    const res = sim.state.trainManager.moveRailVehicle(t.id, 0, t.id, 1, false);
    expect(res).toEqual({ ok: true, newTrainId: t.id });
    expect(t.parts.map((p) => p.spec)).toEqual([specs[1], specs[0], specs[2]]);
  });

  it('moves a single wagon to a brand new train', () => {
    const sim = flatSim();
    const depot = sim.state.map.tileXY(4, 4);
    const t = buildTrain(sim, depot, [LOCO, WAGON, WAGON]);

    const res = sim.state.trainManager.moveRailVehicle(t.id, 1, -1, -1, false);
    expect(res.ok).toBe(true);
    expect(res.newTrainId).not.toBe(t.id);
    expect(t.parts).toHaveLength(2);
    const nt = sim.state.trainManager.trains.get(res.newTrainId!)!;
    expect(nt.parts).toHaveLength(1);
    expect(nt.depotTile).toBe(depot);
  });

  it('moving the whole chain (index 0, moveChain) to a new train is a true no-op', () => {
    const sim = flatSim();
    const depot = sim.state.map.tileXY(4, 4);
    const t = buildTrain(sim, depot, [LOCO, WAGON]);
    const partsBefore = t.parts;

    const res = sim.state.trainManager.moveRailVehicle(t.id, 0, -1, -1, true);
    expect(res).toEqual({ ok: true, newTrainId: t.id });
    expect(t.parts).toBe(partsBefore); // untouched
    expect(sim.state.trainManager.trains.size).toBe(1);
  });

  it('merges into another consist stopped in the same depot, after a given part', () => {
    const sim = flatSim();
    const depot = sim.state.map.tileXY(4, 4);
    const a = buildTrain(sim, depot, [LOCO, WAGON]);
    const b = buildTrain(sim, depot, [LOCO, WAGON]);
    const bWagonSpec = b.parts[1]!.spec;

    // Move a's wagon (index 1) into b, after b's part 0 (the loco): b = [L, aWagon, bWagon]
    const aWagonSpec = a.parts[1]!.spec;
    const res = sim.state.trainManager.moveRailVehicle(a.id, 1, b.id, 0, false);
    expect(res).toEqual({ ok: true, newTrainId: b.id });
    expect(a.parts).toHaveLength(1); // just the loco left
    expect(b.parts.map((p) => p.spec)).toEqual([b.parts[0]!.spec, aWagonSpec, bWagonSpec]);
  });

  it('emptying the source train deletes it', () => {
    const sim = flatSim();
    const depot = sim.state.map.tileXY(4, 4);
    const a = buildTrain(sim, depot, [WAGON]);
    const b = buildTrain(sim, depot, [LOCO]);
    const res = sim.state.trainManager.moveRailVehicle(a.id, 0, b.id, 0, false);
    expect(res.ok).toBe(true);
    expect(sim.state.trainManager.trains.has(a.id)).toBe(false);
    expect(b.parts).toHaveLength(2);
  });

  it('rejects moving a crashed train', () => {
    const sim = flatSim();
    const depot = sim.state.map.tileXY(4, 4);
    const t = buildTrain(sim, depot, [LOCO, WAGON]);
    t.state = TrainState.Crashed;
    expect(sim.state.trainManager.moveRailVehicle(t.id, 0, -1, -1, false))
      .toEqual({ ok: false, error: 'crashed' });
  });

  it('rejects a source not stopped in a depot', () => {
    const sim = flatSim();
    const depot = sim.state.map.tileXY(4, 4);
    const t = buildTrain(sim, depot, [LOCO, WAGON]);
    t.state = TrainState.Moving;
    expect(sim.state.trainManager.moveRailVehicle(t.id, 0, -1, -1, false))
      .toEqual({ ok: false, error: 'not-in-depot' });
  });

  it('rejects merging trains from different depots', () => {
    const sim = flatSim();
    const a = buildTrain(sim, sim.state.map.tileXY(4, 4), [LOCO, WAGON]);
    const b = buildTrain(sim, sim.state.map.tileXY(9, 9), [LOCO]);
    expect(sim.state.trainManager.moveRailVehicle(a.id, 1, b.id, 0, false))
      .toEqual({ ok: false, error: 'different-depot' });
  });

  it('rejects direct-moving the rear half of a MultiHead pair', () => {
    if (!MULTIHEAD) return; // no MultiHead engine in this roster subset
    const sim = flatSim();
    const t = buildTrain(sim, sim.state.map.tileXY(4, 4), [MULTIHEAD, WAGON]);
    // parts: [front, rear (auto-added), wagon] — index 1 is the rear.
    expect(t.parts).toHaveLength(3);
    expect(sim.state.trainManager.moveRailVehicle(t.id, 1, -1, -1, false))
      .toEqual({ ok: false, error: 'rear-engine' });
  });

  it('keeps an intact MultiHead pair together on a single-part move', () => {
    if (!MULTIHEAD) return;
    const sim = flatSim();
    const t = buildTrain(sim, sim.state.map.tileXY(4, 4), [MULTIHEAD, WAGON]);
    // Move the pair (index 0, not chain) to a new train — both halves travel.
    const res = sim.state.trainManager.moveRailVehicle(t.id, 0, -1, -1, false);
    expect(res.ok).toBe(true);
    const nt = sim.state.trainManager.trains.get(res.newTrainId!)!;
    expect(nt.parts).toHaveLength(2);
    expect(t.parts).toHaveLength(1); // just the wagon left
  });

  it('rejects a dst that would split a MultiHead pair', () => {
    if (!MULTIHEAD) return;
    const sim = flatSim();
    const depot = sim.state.map.tileXY(4, 4);
    const a = buildTrain(sim, depot, [WAGON]);
    const b = buildTrain(sim, depot, [MULTIHEAD, WAGON]); // [front, rear, wagon]
    // Inserting after b's part 0 (the pair's front) would split the pair.
    expect(sim.state.trainManager.moveRailVehicle(a.id, 0, b.id, 0, false))
      .toEqual({ ok: false, error: 'would-split-pair' });
  });

  it('rejects an out-of-range index and an unknown train', () => {
    const sim = flatSim();
    const t = buildTrain(sim, sim.state.map.tileXY(4, 4), [LOCO]);
    expect(sim.state.trainManager.moveRailVehicle(t.id, 5, -1, -1, false))
      .toEqual({ ok: false, error: 'bad-index' });
    expect(sim.state.trainManager.moveRailVehicle(999999, 0, -1, -1, false))
      .toEqual({ ok: false, error: 'no-such-train' });
    expect(sim.state.trainManager.moveRailVehicle(t.id, 0, 999999, 0, false))
      .toEqual({ ok: false, error: 'no-such-train' });
  });
});

/* ----------------------------------------------------------- forceProceed */

describe('CmdForceTrainProceed / DetermineNextTrainForceProceeding (train_cmd.cpp:2140-2185)', () => {
  it('crashed trains always resolve to None', () => {
    const sim = flatSim();
    const t = buildTrain(sim, sim.state.map.tileXY(4, 4), [LOCO]);
    t.state = TrainState.Crashed;
    expect(determineNextForceProceeding(sim.state.map, t)).toBe(ForceProceedState.None);
  });

  it('an already-granted Signal pass clears back to None', () => {
    const sim = flatSim();
    const t = buildTrain(sim, sim.state.map.tileXY(4, 4), [LOCO]);
    t.forceProceed = ForceProceedState.Signal;
    expect(determineNextForceProceeding(sim.state.map, t)).toBe(ForceProceedState.None);
  });

  it('not stuck: InDepot resolves to Stuck, anything else resolves to Signal', () => {
    const sim = flatSim();
    const t = buildTrain(sim, sim.state.map.tileXY(4, 4), [LOCO]);
    expect(t.stuck).toBe(false);
    expect(t.state).toBe(TrainState.InDepot);
    expect(determineNextForceProceeding(sim.state.map, t)).toBe(ForceProceedState.Stuck);

    t.state = TrainState.Moving;
    expect(determineNextForceProceeding(sim.state.map, t)).toBe(ForceProceedState.Signal);
  });

  it('stuck with no path resolves to Stuck', () => {
    const sim = flatSim();
    const t = buildTrain(sim, sim.state.map.tileXY(4, 4), [LOCO]);
    t.state = TrainState.Moving;
    t.stuck = true;
    expect(t.path).toHaveLength(0);
    expect(determineNextForceProceeding(sim.state.map, t)).toBe(ForceProceedState.Stuck);
  });

  it('forceProceed(trainId) command wiring installs the computed state', () => {
    const sim = flatSim();
    const t = buildTrain(sim, sim.state.map.tileXY(4, 4), [LOCO]);
    expect(sim.state.trainManager.forceProceed(t.id)).toBe(true);
    expect(t.forceProceed).toBe(ForceProceedState.Stuck); // InDepot, not stuck
    expect(sim.state.trainManager.forceProceed(999999)).toBe(false);
  });
});

/* --------------------------------------------------------------- save/load */

describe('K2 save/load round-trip', () => {
  it('persists station, waypoint, town, depot, engine and president names', () => {
    const sim = flatSim(7);
    const s = sim.state;
    const sm = s.stationManager;

    const st = sm.build(5, 5, 0, 1, 1, RailType.Rail, true);
    sm.renameStation(st.stationId!, 'Central');

    const m = s.map;
    const wpTile = m.tileXY(8, 8);
    s.rail.buildSingleRail(wpTile, 0, 0, true);
    const wp = sm.buildRailWaypoint(wpTile, 0, true);
    sm.renameWaypoint(wp.stationId!, 'Signal Post');

    const town = s.townManager.foundTown(m.tileXY(30, 30))!;
    s.townManager.renameTown(town.id, 'Renamed Town');

    const depotTile = m.tileXY(6, 6);
    const depotId = s.nextDepotId++;
    s.rail.buildDepot(depotTile, RailType.Rail, 0, depotId, true);
    s.renameDepot(depotId, 'North Yard');

    s.renameEngine('train', 0, 'Iron Duke');

    s.enableCompanies(1);
    const c0 = s.companies.get(0)!;
    renameCompany(c0, 'Acme Rail', s.companies.all());
    renamePresident(c0, 'J. Smith', s.companies.all());

    const loaded = loadGame(saveGame(sim));
    const ls = loaded.state;

    expect(ls.stationManager.stations.get(st.stationId!)!.name).toBe('Central');
    expect(ls.stationManager.waypoints.get(wp.stationId!)!.name).toBe('Signal Post');
    expect(ls.townManager.towns.get(town.id)!.name).toBe('Renamed Town');
    expect(ls.townManager.towns.get(town.id)!.generatedName).toBe(town.generatedName);
    expect(ls.depotNames.get(depotId)).toBe('North Yard');
    expect(ls.engineNames.get('train:0')).toBe('Iron Duke');
    expect(ls.companies.get(0)!.name).toBe('Acme Rail');
    expect(ls.companies.get(0)!.presidentName).toBe('J. Smith');

    expect(loaded.hash()).toBe(sim.hash());
  });

  it('a save with no renames at all keeps the pre-K2 shape (nothing spurious written)', () => {
    const sim = flatSim(3);
    const loaded = loadGame(saveGame(sim));
    expect(loaded.state.depotNames.size).toBe(0);
    expect(loaded.state.engineNames.size).toBe(0);
    expect(loaded.state.stationManager.waypoints.size).toBe(0);
    expect(loaded.hash()).toBe(sim.hash());
  });
});
