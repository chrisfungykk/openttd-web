/**
 * pY — autoreplace / autorenew (spec docs/spec/38-autoreplace.md).
 *
 * Oracle fixtures for the pure logic (renew list + ALL_GROUP fallback +
 * replace-when-old resolution, validity guards, cargo choice, NeedsAutorenewing,
 * GetNewEngineType) plus the two commands end-to-end. Both commands are
 * command-created ⇒ the determinism corpus is byte-identical.
 */

import { beforeEach, describe, expect, it } from 'vitest';
import { Simulation } from '../../src/sim/simulation';
import { Train, TrainState, resetTrainIds } from '../../src/sim/train';
import { resetRvIds } from '../../src/sim/road';
import { resetWaterAirIds } from '../../src/sim/watervehicles';
import { RailVehType } from '../../src/sim/data/rail_engines';
import { ALL_GROUP, DEFAULT_GROUP, GroupFlag } from '../../src/sim/groups';
import {
  CARGO_IMPOSSIBLE, NO_REFIT, RenewList, checkAutoreplaceValidity,
  defaultAutoreplaceSettings, enginesHaveCargoInCommon, isEngineBuildable,
  needsAutorenewing, newCargoTypeForReplace, newEngineType,
  type AutoreplaceSettings, type RenewEngine, type RenewVehicle,
} from '../../src/sim/autoreplace';

beforeEach(() => { resetTrainIds(); resetRvIds(); resetWaterAirIds(); });

function eng(id: number, over: Partial<RenewEngine> = {}): RenewEngine {
  return {
    id, type: 'train', introDate: 0, railType: 0, isWagon: false,
    refitMask: ['coal'], defaultCargo: 'coal', ...over,
  };
}
function rv(over: Partial<RenewVehicle> = {}): RenewVehicle {
  return {
    engineId: 1, type: 'train', groupId: DEFAULT_GROUP,
    ageDays: 0, maxAgeDays: 3660, cargoes: [], isEngine: true, ...over,
  };
}
/** No groups exist: every id is its own group, no flags, none real. */
const noGroups = {
  inGroup: (search: number, g: number): boolean => search === g,
  hasFlag: (): boolean => false,
  isRealGroup: (): boolean => false,
};

/* -------------------------------------------------------------- renew list */

describe('pY renew list (autoreplace.cpp:26-150)', () => {
  it('finds a rule by (from, group)', () => {
    const l = new RenewList();
    l.add(1, 2, DEFAULT_GROUP, false);
    const r = l.replacementFor(1, DEFAULT_GROUP, noGroups.inGroup, noGroups.hasFlag, noGroups.isRealGroup);
    expect(r.to).toBe(2);
    expect(r.replaceWhenOld).toBe(false);
  });

  it('add overwrites an existing (from, group) rule in place (:100-106)', () => {
    const l = new RenewList();
    l.add(1, 2, ALL_GROUP, false);
    l.add(1, 3, ALL_GROUP, true);
    expect(l.size).toBe(1);
    const r = l.replacementFor(1, ALL_GROUP, noGroups.inGroup, noGroups.hasFlag, noGroups.isRealGroup);
    expect(r.to).toBe(3);
    expect(r.replaceWhenOld).toBe(true);
  });

  it('new rules go to the head, newest-first (:112)', () => {
    const l = new RenewList();
    l.add(1, 2, ALL_GROUP, false);
    l.add(5, 6, ALL_GROUP, false);
    expect(l.all().map((r) => r.from)).toEqual([5, 1]);
  });

  it('falls back to the ALL_GROUP rule for DEFAULT_GROUP vehicles (:67)', () => {
    const l = new RenewList();
    l.add(1, 9, ALL_GROUP, false);
    const r = l.replacementFor(1, DEFAULT_GROUP, noGroups.inGroup, noGroups.hasFlag, noGroups.isRealGroup);
    expect(r.to).toBe(9);
  });

  it('ReplaceProtection blocks the ALL_GROUP fallback (:67)', () => {
    const l = new RenewList();
    l.add(1, 9, ALL_GROUP, false);
    const protectedGroup = {
      inGroup: (s: number, g: number) => s === g,
      hasFlag: (_g: number, f: GroupFlag) => f === GroupFlag.ReplaceProtection,
      isRealGroup: () => true,
    };
    const r = l.replacementFor(1, 0, protectedGroup.inGroup, protectedGroup.hasFlag, protectedGroup.isRealGroup);
    expect(r.to).toBeNull();
    // …and an unprotected real group still gets it.
    const open = { ...protectedGroup, hasFlag: () => false };
    expect(l.replacementFor(1, 0, open.inGroup, open.hasFlag, open.isRealGroup).to).toBe(9);
  });

  it('a rule on a parent group covers its children (GroupIsInGroup, :31)', () => {
    const l = new RenewList();
    l.add(1, 4, 0, false); // rule on group 0
    // group 1's parent is group 0.
    const tree = {
      inGroup: (search: number, g: number) => search === g || (search === 1 && g === 0),
      hasFlag: () => false,
      isRealGroup: () => true,
    };
    expect(l.replacementFor(1, 1, tree.inGroup, tree.hasFlag, tree.isRealGroup).to).toBe(4);
  });

  it('replacing with the same model forces replace_when_old (:75-77)', () => {
    const l = new RenewList();
    l.add(7, 7, ALL_GROUP, false); // explicitly NOT when-old
    const r = l.replacementFor(7, ALL_GROUP, noGroups.inGroup, noGroups.hasFlag, noGroups.isRealGroup);
    expect(r.replaceWhenOld).toBe(true);
  });

  it('remove needs an exact group match, unlike the lookup (:132)', () => {
    const l = new RenewList();
    l.add(1, 2, ALL_GROUP, false);
    expect(l.remove(1, DEFAULT_GROUP)).toBe(false); // wrong group
    expect(l.remove(1, ALL_GROUP)).toBe(true);
    expect(l.size).toBe(0);
  });

  it('removeGroup drops every rule for a deleted group', () => {
    const l = new RenewList();
    l.add(1, 2, 0, false);
    l.add(3, 4, 0, false);
    l.add(5, 6, ALL_GROUP, false);
    l.removeGroup(0);
    expect(l.all().map((r) => r.from)).toEqual([5]);
  });

  it('round-trips through save/load', () => {
    const l = new RenewList();
    l.add(1, 2, ALL_GROUP, true);
    const l2 = new RenewList();
    l2.load(l.toJSON());
    expect(l2.all()).toEqual(l.all());
  });
});

/* ---------------------------------------------------------------- validity */

describe('pY CheckAutoreplaceValidity (autoreplace_cmd.cpp:60-101)', () => {
  it('accepts a same-railtype, same-cargo engine swap', () => {
    expect(checkAutoreplaceValidity(eng(1), eng(2), 1000)).toBe(true);
  });

  it('rejects an engine not yet introduced (IsEngineBuildable)', () => {
    expect(checkAutoreplaceValidity(eng(1), eng(2, { introDate: 5000 }), 1000)).toBe(false);
    expect(checkAutoreplaceValidity(eng(1), eng(2, { introDate: 5000 }), 5000)).toBe(true);
  });

  it('rejects engine ↔ wagon swaps (:77)', () => {
    expect(checkAutoreplaceValidity(eng(1, { isWagon: false }), eng(2, { isWagon: true }), 1000)).toBe(false);
    expect(checkAutoreplaceValidity(eng(1, { isWagon: true }), eng(2, { isWagon: true }), 1000)).toBe(true);
  });

  it('rail and electric are compatible; monorail is not (:74)', () => {
    expect(checkAutoreplaceValidity(eng(1, { railType: 0 }), eng(2, { railType: 1 }), 1000)).toBe(true);
    expect(checkAutoreplaceValidity(eng(1, { railType: 0 }), eng(2, { railType: 2 }), 1000)).toBe(false);
  });

  it('rejects tram ↔ road swaps (:87)', () => {
    const a = eng(1, { type: 'road', isTram: true });
    const b = eng(2, { type: 'road', isTram: false });
    expect(checkAutoreplaceValidity(a, b, 1000)).toBe(false);
    expect(checkAutoreplaceValidity(a, eng(3, { type: 'road', isTram: true }), 1000)).toBe(true);
  });

  it('rejects plane ↔ helicopter swaps (:92)', () => {
    const plane = eng(1, { type: 'air', isPlane: true });
    const heli = eng(2, { type: 'air', isPlane: false });
    expect(checkAutoreplaceValidity(plane, heli, 1000)).toBe(false);
  });

  it('rejects a swap with no cargo in common (:100)', () => {
    expect(checkAutoreplaceValidity(
      eng(1, { refitMask: ['coal'] }), eng(2, { refitMask: ['oil'] }), 1000,
    )).toBe(false);
  });

  it('an empty refit mask counts as compatible with anything (:56)', () => {
    expect(enginesHaveCargoInCommon(eng(1, { refitMask: [] }), eng(2, { refitMask: ['oil'] }))).toBe(true);
  });

  it('IsEngineBuildable checks type and intro date', () => {
    expect(isEngineBuildable(eng(1), 'road', 9999)).toBe(false);
    expect(isEngineBuildable(eng(1, { introDate: 100 }), 'train', 99)).toBe(false);
    expect(isEngineBuildable(eng(1, { introDate: 100 }), 'train', 100)).toBe(true);
  });
});

/* ------------------------------------------------------------ autorenewing */

describe('pY NeedsAutorenewing (vehicle.cpp:156-172)', () => {
  const on = (over: Partial<AutoreplaceSettings> = {}): AutoreplaceSettings =>
    ({ ...defaultAutoreplaceSettings(), engineRenew: true, ...over });

  it('is off when the company setting is off (:164)', () => {
    expect(needsAutorenewing(rv({ ageDays: 99999 }), defaultAutoreplaceSettings())).toBe(false);
  });

  it('ignores the setting when use_renew_setting is false (:164)', () => {
    expect(needsAutorenewing(rv({ ageDays: 99999 }), defaultAutoreplaceSettings(), false)).toBe(true);
  });

  it('fires engine_renew_months × 30 days past max_age (:165)', () => {
    const s = on({ engineRenewMonths: 6 });
    expect(needsAutorenewing(rv({ ageDays: 3660 + 179, maxAgeDays: 3660 }), s)).toBe(false);
    expect(needsAutorenewing(rv({ ageDays: 3660 + 180, maxAgeDays: 3660 }), s)).toBe(true);
  });

  it('a negative months setting renews before max_age', () => {
    const s = on({ engineRenewMonths: -6 });
    expect(needsAutorenewing(rv({ ageDays: 3660 - 180, maxAgeDays: 3660 }), s)).toBe(true);
    expect(needsAutorenewing(rv({ ageDays: 3660 - 181, maxAgeDays: 3660 }), s)).toBe(false);
  });

  it('wagons never autorenew (:169)', () => {
    const s = on();
    expect(needsAutorenewing(rv({ ageDays: 99999, isEngine: false }), s)).toBe(false);
  });
});

/* ---------------------------------------------------------------- cargo */

describe('pY GetNewCargoTypeForReplace (autoreplace_cmd.cpp:231-271)', () => {
  it('an engine with no capacity needs no refit (:237)', () => {
    expect(newCargoTypeForReplace(rv({ cargoes: ['coal'] }), eng(2, { refitMask: [] }), true)).toBe(NO_REFIT);
  });

  it('carrying nothing means any replacement is fine (:250)', () => {
    expect(newCargoTypeForReplace(rv({ cargoes: [] }), eng(2), false)).toBe(NO_REFIT);
  });

  it('refits to the carried cargo when the new engine can take it (:270)', () => {
    expect(newCargoTypeForReplace(
      rv({ cargoes: ['oil'] }), eng(2, { refitMask: ['coal', 'oil'] }), true,
    )).toBe('oil');
  });

  it('rejects when the new engine cannot carry it (:266)', () => {
    expect(newCargoTypeForReplace(
      rv({ cargoes: ['oil'] }), eng(2, { refitMask: ['coal'] }), true,
    )).toBe(CARGO_IMPOSSIBLE);
  });

  it('mixed cargo only survives when the new engine takes it by default (:241-247)', () => {
    expect(newCargoTypeForReplace(
      rv({ cargoes: ['coal', 'oil'] }), eng(2, { refitMask: ['coal', 'oil'], defaultCargo: 'coal' }), true,
    )).toBe(CARGO_IMPOSSIBLE);
  });
});

/* ------------------------------------------------------------ engine type */

describe('pY GetNewEngineType (autoreplace_cmd.cpp:281-317)', () => {
  const deps = { ...noGroups, available: (): boolean => true };

  it('an explicit rule wins outright (:297)', () => {
    const l = new RenewList();
    l.add(1, 5, ALL_GROUP, false);
    expect(newEngineType(rv(), l, defaultAutoreplaceSettings(), false, deps)).toBe(5);
  });

  it('a when-old rule waits until the vehicle is old (:294)', () => {
    const l = new RenewList();
    l.add(1, 5, ALL_GROUP, true);
    const s = { ...defaultAutoreplaceSettings(), engineRenew: true, engineRenewMonths: 0 };
    expect(newEngineType(rv({ ageDays: 100, maxAgeDays: 3660 }), l, s, false, deps)).toBeNull();
    expect(newEngineType(rv({ ageDays: 4000, maxAgeDays: 3660 }), l, s, false, deps)).toBe(5);
  });

  it('always_replace overrides the when-old wait (:294)', () => {
    const l = new RenewList();
    l.add(1, 5, ALL_GROUP, true);
    expect(newEngineType(rv({ ageDays: 1 }), l, defaultAutoreplaceSettings(), true, deps)).toBe(5);
  });

  it('an unavailable replacement falls through to autorenew (:299-302)', () => {
    const l = new RenewList();
    l.add(1, 5, ALL_GROUP, false);
    const s = { ...defaultAutoreplaceSettings(), engineRenew: true, engineRenewMonths: 0 };
    const only1 = { ...noGroups, available: (id: number): boolean => id === 1 };
    // Old enough ⇒ renews in place with its own engine.
    expect(newEngineType(rv({ ageDays: 4000, maxAgeDays: 3660 }), l, s, false, only1)).toBe(1);
  });

  it('no rule and not old ⇒ leave it alone', () => {
    expect(newEngineType(rv(), new RenewList(), defaultAutoreplaceSettings(), false, deps)).toBeNull();
  });
});

/* -------------------------------------------------------------- commands */

describe('pY commands over a Simulation (spec §7)', () => {
  function simWithTrain(): { sim: Simulation; train: Train } {
    const sim = new Simulation(0xfeed);
    const tm = sim.state.trainManager;
    const spec = tm.roster.find((e) => e.vehType !== RailVehType.Wagon && e.introDate === 0)
      ?? tm.roster.find((e) => e.vehType !== RailVehType.Wagon)!;
    const t = new Train(0);
    t.addPart(spec);
    t.state = TrainState.InDepot;
    tm.trains.set(t.id, t);
    return { sim, train: t };
  }

  it('autoreplace_set adds a rule and autoreplace_vehicle applies it', () => {
    const { sim, train } = simWithTrain();
    const tm = sim.state.trainManager;
    const from = train.parts[0]!.spec;
    const to = tm.roster.find((e) => e.id !== from.id && e.vehType === from.vehType
      && e.railType === from.railType && e.cargo === from.cargo && e.introDate <= tm.dateDays)!;
    sim.commands.submit({ tick: 1, type: 'autoreplace_set', payload: { from: from.id, to: to.id } });
    sim.commands.submit({ tick: 2, type: 'autoreplace_vehicle', payload: { id: train.id } });
    sim.run(3);
    expect(tm.renewList.size).toBe(1);
    expect(train.parts[0]!.spec.id).toBe(to.id);
  });

  it('autoreplace_set with no `to` removes the rule (:857)', () => {
    const { sim, train } = simWithTrain();
    const tm = sim.state.trainManager;
    const from = train.parts[0]!.spec;
    const to = tm.roster.find((e) => e.id !== from.id && e.vehType === from.vehType
      && e.railType === from.railType && e.cargo === from.cargo && e.introDate <= tm.dateDays)!;
    sim.commands.submit({ tick: 1, type: 'autoreplace_set', payload: { from: from.id, to: to.id } });
    sim.commands.submit({ tick: 2, type: 'autoreplace_set', payload: { from: from.id } });
    sim.run(3);
    expect(tm.renewList.size).toBe(0);
  });

  it('rejects a rule that fails CheckAutoreplaceValidity (:853)', () => {
    const { sim, train } = simWithTrain();
    const tm = sim.state.trainManager;
    const from = train.parts[0]!.spec;
    const wagon = tm.roster.find((e) => e.vehType === RailVehType.Wagon)!;
    sim.commands.submit({ tick: 1, type: 'autoreplace_set', payload: { from: from.id, to: wagon.id } });
    sim.run(2);
    expect(tm.renewList.size).toBe(0); // engine → wagon is invalid
  });

  it('autoreplace_vehicle refuses a train that is not in a depot (:759)', () => {
    const { sim, train } = simWithTrain();
    const tm = sim.state.trainManager;
    train.state = TrainState.Moving;
    const from = train.parts[0]!.spec;
    const to = tm.roster.find((e) => e.id !== from.id && e.vehType === from.vehType
      && e.railType === from.railType && e.cargo === from.cargo && e.introDate <= tm.dateDays)!;
    tm.renewList.add(from.id, to.id, ALL_GROUP, false);
    expect(tm.autoreplaceVehicle(train.id)).toBe(false);
    expect(train.parts[0]!.spec.id).toBe(from.id);
  });

  it('autoreplace_vehicle reports NOTHING_TO_DO when no rule fires (:821)', () => {
    const { sim, train } = simWithTrain();
    expect(sim.state.trainManager.autoreplaceVehicle(train.id)).toBe(false);
  });

  it('autoreplace_settings clamps engine_renew_months to −12..12', () => {
    const sim = new Simulation(0xfeed);
    sim.commands.submit({ tick: 1, type: 'autoreplace_settings', payload: { renew: 1, months: 99 } });
    sim.run(2);
    expect(sim.state.trainManager.autoreplaceSettings.engineRenewMonths).toBe(12);
    sim.commands.submit({ tick: 3, type: 'autoreplace_settings', payload: { months: -99 } });
    sim.run(3);
    expect(sim.state.trainManager.autoreplaceSettings.engineRenewMonths).toBe(-12);
  });
});

/* -------------------------------------------------------- group interaction */

describe('pY × groups (spec §1)', () => {
  it('deleting a group drops its renew rules (group_cmd.cpp:414-416)', () => {
    const sim = new Simulation(0xfeed);
    sim.commands.submit({ tick: 1, type: 'group_create', payload: { kind: 'train' } });
    sim.run(2);
    const gid = [...sim.state.groups.groups.keys()][0]!;
    sim.state.trainManager.renewList.add(1, 2, gid, false);
    sim.commands.submit({ tick: 3, type: 'group_delete', payload: { group: gid } });
    sim.run(3);
    expect(sim.state.trainManager.renewList.size).toBe(0);
  });

  it('a group rule marks the group statistics as autoreplace-defined', () => {
    const sim = new Simulation(0xfeed);
    sim.commands.submit({ tick: 1, type: 'group_create', payload: { kind: 'train' } });
    sim.run(2);
    const gid = [...sim.state.groups.groups.keys()][0]!;
    sim.state.trainManager.renewList.add(1, 2, gid, false);
    sim.state.groups.updateAutoreplace();
    expect(sim.state.groups.statisticsOf(gid, 'train').autoreplaceDefined).toBe(true);
  });
});

/* --------------------------------------------------------------- hash guard */

describe('pY determinism guard (spec §8)', () => {
  it('a run with no rule hashes identically', () => {
    const a = new Simulation(0xc0de);
    const b = new Simulation(0xc0de);
    a.run(400); b.run(400);
    expect(a.hash()).toBe(b.hash());
    expect(a.state.trainManager.renewList.size).toBe(0);
  });

  it('setting a rule diverges the hash, and both converge when both set it', () => {
    const a = new Simulation(0xc0de);
    const b = new Simulation(0xc0de);
    const from = a.state.trainManager.roster.find((e) => e.vehType !== RailVehType.Wagon)!;
    const to = a.state.trainManager.roster.find((e) => e.id !== from.id
      && e.vehType === from.vehType && e.railType === from.railType && e.cargo === from.cargo)!;
    const payload = { from: from.id, to: to.id };
    a.commands.submit({ tick: 10, type: 'autoreplace_set', payload });
    a.run(50); b.run(50);
    expect(a.hash()).not.toBe(b.hash());
    b.commands.submit({ tick: 60, type: 'autoreplace_set', payload });
    a.run(50); b.run(50);
    expect(a.hash()).toBe(b.hash());
  });
});
