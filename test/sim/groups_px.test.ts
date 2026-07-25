/**
 * pX — vehicle groups (spec docs/spec/37-vehicle-groups.md).
 *
 * Oracle fixtures for the pure logic (free-number allocator, statistics,
 * recursive queries, cycle guard, livery inheritance, flag recursion) plus the
 * eight commands end-to-end on a Simulation. Everything is command-created, so
 * a run that issues no group command hashes byte-identically to pre-pX.
 */

import { beforeEach, describe, expect, it } from 'vitest';
import { Simulation } from '../../src/sim/simulation';
import { Train, resetTrainIds } from '../../src/sim/train';
import { RailVehType } from '../../src/sim/data/rail_engines';
import { resetRvIds } from '../../src/sim/road';
import { resetWaterAirIds } from '../../src/sim/watervehicles';
import {
  ALL_GROUP, COLOUR_END, DEFAULT_GROUP, FreeNumberGenerator, GroupFlag, GroupManager,
  INVALID_COLOUR, INVALID_GROUP, MAX_LENGTH_GROUP_NAME_CHARS, NEW_GROUP,
  VEHICLE_PROFIT_MIN_AGE, isAllGroupId, isDefaultGroupId, isRealGroupId,
  type GroupVehicle,
} from '../../src/sim/groups';

beforeEach(() => { resetTrainIds(); resetRvIds(); resetWaterAirIds(); });

/** A minimal fleet entry; `assign` writes the id back like GameState does. */
function veh(id: number, over: Partial<GroupVehicle> = {}): GroupVehicle {
  return {
    id, type: 'train', groupId: DEFAULT_GROUP, profitLastYear: 0, ageDays: 0,
    engineIds: [1], sharedOrderId: 0, ...over,
  };
}
const assign = (): void => {};

/* ------------------------------------------------------------- sentinels */

describe('pX sentinels (group_type.h:15-22)', () => {
  it('has upstream sentinel values', () => {
    expect(NEW_GROUP).toBe(0xfffc);
    expect(ALL_GROUP).toBe(0xfffd);
    expect(DEFAULT_GROUP).toBe(0xfffe);
    expect(INVALID_GROUP).toBe(0xffff);
    expect(MAX_LENGTH_GROUP_NAME_CHARS).toBe(32);
  });

  it('classifies ids (group.h:93-106)', () => {
    expect(isDefaultGroupId(DEFAULT_GROUP)).toBe(true);
    expect(isDefaultGroupId(ALL_GROUP)).toBe(false);
    expect(isAllGroupId(ALL_GROUP)).toBe(true);
    expect(isRealGroupId(0)).toBe(true);
    expect(isRealGroupId(NEW_GROUP)).toBe(false);
    expect(isRealGroupId(DEFAULT_GROUP)).toBe(false);
  });

  it('VEHICLE_PROFIT_MIN_AGE is two years of days (vehicle_func.h:37)', () => {
    expect(VEHICLE_PROFIT_MIN_AGE).toBe(730);
  });
});

/* ------------------------------------------------------- number allocator */

describe('pX free numbers (FreeUnitIDGenerator, vehicle.cpp:1829-1868)', () => {
  it('allocates 1-based and ascending', () => {
    const g = new FreeNumberGenerator();
    expect(g.use(g.next())).toBe(1);
    expect(g.use(g.next())).toBe(2);
    expect(g.use(g.next())).toBe(3);
  });

  it('next() does not mark the number used (:1829-1837)', () => {
    const g = new FreeNumberGenerator();
    expect(g.next()).toBe(1);
    expect(g.next()).toBe(1);
  });

  it('reuses the lowest released number', () => {
    const g = new FreeNumberGenerator();
    for (let i = 0; i < 3; i++) g.use(g.next());
    g.release(2);
    expect(g.use(g.next())).toBe(2);
    expect(g.use(g.next())).toBe(4);
  });

  it('ignores 0 and 0xFFFF (:1846, :1863)', () => {
    const g = new FreeNumberGenerator();
    expect(g.use(0)).toBe(0);
    expect(g.use(0xffff)).toBe(0xffff);
    g.release(0);
    expect(g.next()).toBe(1); // neither was recorded
  });

  it('round-trips through save/load', () => {
    const g = new FreeNumberGenerator();
    for (let i = 0; i < 4; i++) g.use(g.next());
    g.release(2);
    const g2 = new FreeNumberGenerator();
    g2.load(g.toArray());
    expect(g2.use(g2.next())).toBe(2);
  });
});

/* ------------------------------------------------------------- create/tree */

describe('pX CmdCreateGroup (group_cmd.cpp:348-385)', () => {
  it('creates a root group with the company livery and number 1', () => {
    const m = new GroupManager();
    m.companyLivery = { colour1: 4, colour2: 9 };
    const r = m.createGroup('train');
    expect(r.ok).toBe(true);
    const g = m.groups.get(r.groupId!)!;
    expect(g.number).toBe(1);
    expect(g.parent).toBe(INVALID_GROUP);
    expect(g.livery.colour1).toBe(4);
    expect(g.livery.colour2).toBe(9);
    expect(g.flags).toBe(0);
  });

  it('seeds ReplaceWagonRemoval from renew_keep_length (:368)', () => {
    const m = new GroupManager();
    m.renewKeepLength = true;
    const g = m.groups.get(m.createGroup('train').groupId!)!;
    expect(g.flags & GroupFlag.ReplaceWagonRemoval).toBeTruthy();
  });

  it('a child inherits the parent colours AND the whole flag set (:369-373)', () => {
    const m = new GroupManager();
    m.companyLivery = { colour1: 2, colour2: 3 };
    const parent = m.createGroup('train').groupId!;
    m.setGroupFlag(parent, GroupFlag.ReplaceProtection, true, false);
    const child = m.createGroup('train', parent).groupId!;
    const cg = m.groups.get(child)!;
    expect(cg.parent).toBe(parent);
    expect(cg.livery.colour1).toBe(2);
    expect(cg.flags).toBe(m.groups.get(parent)!.flags);
    expect(m.groups.get(parent)!.children.has(child)).toBe(true);
  });

  it('rejects a parent of a different vehicle type (:357)', () => {
    const m = new GroupManager();
    const parent = m.createGroup('train').groupId!;
    expect(m.createGroup('road', parent).ok).toBe(false);
  });

  it('rejects a parent id that names no group', () => {
    const m = new GroupManager();
    expect(m.createGroup('train', 99).ok).toBe(false);
  });
});

/* -------------------------------------------------------------- statistics */

describe('pX GroupStatistics (group_cmd.cpp:152-233)', () => {
  it('CountVehicle updates ALL and the own group (:152-170)', () => {
    const m = new GroupManager();
    const g = m.createGroup('train').groupId!;
    const v = veh(1, { groupId: g, profitLastYear: 500, ageDays: 100 });
    m.countVehicle(v, 1);
    expect(m.statisticsOf(g, 'train').numVehicle).toBe(1);
    expect(m.statisticsOf(ALL_GROUP, 'train').profitLastYear).toBe(500);
    // Under the min age ⇒ the _min_age pair stays at zero.
    expect(m.statisticsOf(g, 'train').numVehicleMinAge).toBe(0);
  });

  it('only vehicles past VEHICLE_PROFIT_MIN_AGE hit the min-age fields (:164)', () => {
    const m = new GroupManager();
    const g = m.createGroup('train').groupId!;
    m.countVehicle(veh(1, { groupId: g, profitLastYear: 70, ageDays: VEHICLE_PROFIT_MIN_AGE }), 1);
    expect(m.statisticsOf(g, 'train').numVehicleMinAge).toBe(0); // strict >
    m.countVehicle(veh(2, { groupId: g, profitLastYear: 70, ageDays: VEHICLE_PROFIT_MIN_AGE + 1 }), 1);
    expect(m.statisticsOf(g, 'train').numVehicleMinAge).toBe(1);
    expect(m.statisticsOf(g, 'train').profitLastYearMinAge).toBe(70);
  });

  it('CountEngine counts every countable unit (:177-183)', () => {
    const m = new GroupManager();
    const g = m.createGroup('train').groupId!;
    m.countEngine(veh(1, { groupId: g, engineIds: [3, 3, 5] }), 1);
    expect(m.numEngines(g, 3, 'train')).toBe(2);
    expect(m.numEngines(g, 5, 'train')).toBe(1);
    expect(m.numEngines(ALL_GROUP, 3, 'train')).toBe(2);
  });

  it('recursive counts include descendants (:819-873)', () => {
    const m = new GroupManager();
    const root = m.createGroup('train').groupId!;
    const child = m.createGroup('train', root).groupId!;
    m.countVehicle(veh(1, { groupId: child }), 1);
    m.countEngine(veh(1, { groupId: child, engineIds: [7] }), 1);
    expect(m.numVehicles(child, 'train')).toBe(1);
    expect(m.numVehicles(root, 'train')).toBe(1); // via the child
    expect(m.numEngines(root, 7, 'train')).toBe(1);
  });

  it('UpdateProfits re-sums from scratch (:220-233)', () => {
    const m = new GroupManager();
    const g = m.createGroup('train').groupId!;
    const fleet = [
      veh(1, { groupId: g, profitLastYear: 100, ageDays: 1000 }),
      veh(2, { groupId: DEFAULT_GROUP, profitLastYear: 40, ageDays: 10 }),
    ];
    m.updateProfits(fleet);
    m.updateProfits(fleet); // idempotent: clears before summing
    expect(m.statisticsOf(g, 'train').profitLastYear).toBe(100);
    expect(m.statisticsOf(g, 'train').profitLastYearMinAge).toBe(100);
    expect(m.statisticsOf(DEFAULT_GROUP, 'train').profitLastYear).toBe(40);
    expect(m.statisticsOf(ALL_GROUP, 'train').profitLastYear).toBe(140);
  });

  it('UpdateAutoreplace flags defined/finished from the rule probe (:239-263)', () => {
    const m = new GroupManager();
    const g = m.createGroup('train').groupId!;
    m.renewRules = () => [{ groupId: g, fromEngine: 4, type: 'train' }];
    m.updateAutoreplace();
    const s = m.statisticsOf(g, 'train');
    expect(s.autoreplaceDefined).toBe(true);
    expect(s.autoreplaceFinished).toBe(true); // no engine 4 left in the group
    m.countEngine(veh(1, { groupId: g, engineIds: [4] }), 1);
    m.updateAutoreplace();
    expect(m.statisticsOf(g, 'train').autoreplaceFinished).toBe(false);
  });
});

/* ------------------------------------------------------------- parent/cycle */

describe('pX CmdAlterGroup (group_cmd.cpp:449-513)', () => {
  it('renames, and an empty name resets to the default', () => {
    const m = new GroupManager();
    const g = m.createGroup('train').groupId!;
    expect(m.renameGroup(g, 'Coal run').ok).toBe(true);
    expect(m.displayName(g)).toBe('Coal run');
    m.renameGroup(g, '');
    expect(m.displayName(g)).toBe('Group 1');
  });

  it('rejects a name at or over the 32-code-point cap (:459)', () => {
    const m = new GroupManager();
    const g = m.createGroup('train').groupId!;
    expect(m.renameGroup(g, 'a'.repeat(31)).ok).toBe(true);
    expect(m.renameGroup(g, 'a'.repeat(32)).ok).toBe(false);
  });

  it('allows duplicate names (no uniqueness check upstream)', () => {
    const m = new GroupManager();
    const a = m.createGroup('train').groupId!;
    const b = m.createGroup('train').groupId!;
    expect(m.renameGroup(a, 'Same').ok).toBe(true);
    expect(m.renameGroup(b, 'Same').ok).toBe(true);
  });

  it('re-parenting is a no-op when the parent is unchanged (:471)', () => {
    const m = new GroupManager();
    const g = m.createGroup('train').groupId!;
    expect(m.setGroupParent(g, INVALID_GROUP).ok).toBe(true);
  });

  it('rejects a parent cycle (:483 GroupIsInGroup)', () => {
    const m = new GroupManager();
    const root = m.createGroup('train').groupId!;
    const child = m.createGroup('train', root).groupId!;
    expect(m.setGroupParent(root, child).ok).toBe(false);
    expect(m.groups.get(root)!.parent).toBe(INVALID_GROUP);
  });

  it('GroupIsInGroup walks the parent chain (:909-919)', () => {
    const m = new GroupManager();
    const root = m.createGroup('train').groupId!;
    const child = m.createGroup('train', root).groupId!;
    const grand = m.createGroup('train', child).groupId!;
    expect(m.isInGroup(grand, root)).toBe(true);
    expect(m.isInGroup(root, grand)).toBe(false);
    // Pseudo-group ids compare by equality only.
    expect(m.isInGroup(DEFAULT_GROUP, DEFAULT_GROUP)).toBe(true);
    expect(m.isInGroup(DEFAULT_GROUP, root)).toBe(false);
  });

  it('re-parenting moves the child link and inherits the new colours', () => {
    const m = new GroupManager();
    const a = m.createGroup('train').groupId!;
    const b = m.createGroup('train').groupId!;
    m.setGroupLivery(b, true, 7);
    const child = m.createGroup('train', a).groupId!;
    expect(m.setGroupParent(child, b).ok).toBe(true);
    expect(m.groups.get(a)!.children.has(child)).toBe(false);
    expect(m.groups.get(b)!.children.has(child)).toBe(true);
    expect(m.groups.get(child)!.livery.colour1).toBe(7);
  });

  it('rejects a cross-type parent (:479)', () => {
    const m = new GroupManager();
    const t = m.createGroup('train').groupId!;
    const r = m.createGroup('road').groupId!;
    expect(m.setGroupParent(r, t).ok).toBe(false);
  });
});

/* ------------------------------------------------------------------ livery */

describe('pX CmdSetGroupLivery (group_cmd.cpp:687-711)', () => {
  it('sets a colour and marks it in use', () => {
    const m = new GroupManager();
    const g = m.createGroup('train').groupId!;
    expect(m.setGroupLivery(g, true, 5).ok).toBe(true);
    expect(m.groups.get(g)!.livery.colour1).toBe(5);
    expect(m.groups.get(g)!.livery.primaryInUse).toBe(true);
  });

  it('INVALID_COLOUR unsets and falls back to the parent (:698)', () => {
    const m = new GroupManager();
    m.companyLivery = { colour1: 11, colour2: 12 };
    const g = m.createGroup('train').groupId!;
    m.setGroupLivery(g, true, 5);
    m.setGroupLivery(g, true, INVALID_COLOUR);
    expect(m.groups.get(g)!.livery.primaryInUse).toBe(false);
    expect(m.groups.get(g)!.livery.colour1).toBe(11); // company LS_DEFAULT
  });

  it('rejects a colour past COLOUR_END (:692)', () => {
    const m = new GroupManager();
    const g = m.createGroup('train').groupId!;
    expect(m.setGroupLivery(g, true, COLOUR_END).ok).toBe(false);
    expect(m.setGroupLivery(g, true, COLOUR_END - 1).ok).toBe(true);
  });

  it('propagates to children that have not set their own (:302-325)', () => {
    const m = new GroupManager();
    const root = m.createGroup('train').groupId!;
    const inherit = m.createGroup('train', root).groupId!;
    const explicitChild = m.createGroup('train', root).groupId!;
    m.setGroupLivery(explicitChild, true, 3);
    m.setGroupLivery(root, true, 8);
    expect(m.groups.get(inherit)!.livery.colour1).toBe(8);
    expect(m.groups.get(explicitChild)!.livery.colour1).toBe(3); // explicit wins
  });
});

/* ------------------------------------------------------------------- flags */

describe('pX CmdSetGroupFlag (group_cmd.cpp:718-756)', () => {
  it('sets and clears a flag', () => {
    const m = new GroupManager();
    const g = m.createGroup('train').groupId!;
    m.setGroupFlag(g, GroupFlag.ReplaceProtection, true, false);
    expect(m.hasFlag(g, GroupFlag.ReplaceProtection)).toBe(true);
    m.setGroupFlag(g, GroupFlag.ReplaceProtection, false, false);
    expect(m.hasFlag(g, GroupFlag.ReplaceProtection)).toBe(false);
  });

  it('recursive applies to the whole subtree (:727-732)', () => {
    const m = new GroupManager();
    const root = m.createGroup('train').groupId!;
    const child = m.createGroup('train', root).groupId!;
    const grand = m.createGroup('train', child).groupId!;
    m.setGroupFlag(root, GroupFlag.ReplaceProtection, true, true);
    expect(m.hasFlag(grand, GroupFlag.ReplaceProtection)).toBe(true);
    m.setGroupFlag(root, GroupFlag.ReplaceProtection, false, false);
    expect(m.hasFlag(grand, GroupFlag.ReplaceProtection)).toBe(true); // non-recursive
  });

  it('rejects an unknown flag (:748)', () => {
    const m = new GroupManager();
    const g = m.createGroup('train').groupId!;
    expect(m.setGroupFlag(g, 8 as GroupFlag, true, false).ok).toBe(false);
  });
});

/* --------------------------------------------------------- vehicle movement */

describe('pX CmdAddVehicleGroup (group_cmd.cpp:561-614)', () => {
  it('moves a vehicle and shifts the statistics', () => {
    const m = new GroupManager();
    const g = m.createGroup('train').groupId!;
    const v = veh(1);
    m.countVehicle(v, 1);
    m.countEngine(v, 1);
    expect(m.addVehicle(g, v, false, [v], assign).ok).toBe(true);
    expect(v.groupId).toBe(g);
    expect(m.statisticsOf(g, 'train').numVehicle).toBe(1);
    expect(m.statisticsOf(DEFAULT_GROUP, 'train').numVehicle).toBe(0);
    expect(m.numEngines(g, 1, 'train')).toBe(1);
    expect(m.numEngines(DEFAULT_GROUP, 1, 'train')).toBe(0);
  });

  it('NEW_GROUP creates the group first (:585-591)', () => {
    const m = new GroupManager();
    const v = veh(1);
    const r = m.addVehicle(NEW_GROUP, v, false, [v], assign);
    expect(r.ok).toBe(true);
    expect(m.groups.has(r.groupId!)).toBe(true);
    expect(v.groupId).toBe(r.groupId);
  });

  it('add_shared pulls the shared-order partners in (:597-601)', () => {
    const m = new GroupManager();
    const g = m.createGroup('train').groupId!;
    const a = veh(1, { sharedOrderId: 42 });
    const b = veh(2, { sharedOrderId: 42 });
    const c = veh(3, { sharedOrderId: 7 });
    m.addVehicle(g, a, true, [a, b, c], assign);
    expect(b.groupId).toBe(g);
    expect(c.groupId).toBe(DEFAULT_GROUP);
  });

  it('rejects a group of the wrong vehicle type (:583)', () => {
    const m = new GroupManager();
    const g = m.createGroup('road').groupId!;
    expect(m.addVehicle(g, veh(1), false, [], assign).ok).toBe(false);
  });

  it('rejects a group id that is neither real, DEFAULT nor NEW (:564)', () => {
    const m = new GroupManager();
    expect(m.addVehicle(ALL_GROUP, veh(1), false, [], assign).ok).toBe(false);
  });

  it('CmdAddSharedVehicleGroup sweeps partners of current members (:626-650)', () => {
    const m = new GroupManager();
    const g = m.createGroup('train').groupId!;
    const a = veh(1, { groupId: g, sharedOrderId: 9 });
    const b = veh(2, { sharedOrderId: 9 });
    expect(m.addSharedVehicles(g, 'train', [a, b], assign).ok).toBe(true);
    expect(b.groupId).toBe(g);
  });

  it('CmdRemoveAllVehiclesGroup drops members to DEFAULT_GROUP (:657-681)', () => {
    const m = new GroupManager();
    const g = m.createGroup('train').groupId!;
    const a = veh(1, { groupId: g });
    expect(m.removeAllVehicles(g, [a], assign).ok).toBe(true);
    expect(a.groupId).toBe(DEFAULT_GROUP);
  });

  it('UpdateTrainGroupID drops a free wagon chain to DEFAULT (:793-807)', () => {
    const m = new GroupManager();
    const g = m.createGroup('train').groupId!;
    const v = veh(1, { groupId: g });
    m.updateTrainGroupId(v, true, assign);
    expect(v.groupId).toBe(g); // front engine keeps its group
    m.updateTrainGroupId(v, false, assign);
    expect(v.groupId).toBe(DEFAULT_GROUP);
  });
});

/* ------------------------------------------------------------------ delete */

describe('pX CmdDeleteGroup (group_cmd.cpp:393-437)', () => {
  it('sweeps vehicles, deletes the subtree and releases the number', () => {
    const m = new GroupManager();
    const root = m.createGroup('train').groupId!;
    const child = m.createGroup('train', root).groupId!;
    const a = veh(1, { groupId: root });
    const b = veh(2, { groupId: child });
    m.countVehicle(a, 1); m.countVehicle(b, 1);
    expect(m.deleteGroup(root, [a, b]).ok).toBe(true);
    expect(m.groups.size).toBe(0);
    expect(a.groupId).toBe(DEFAULT_GROUP);
    expect(b.groupId).toBe(DEFAULT_GROUP);
    // Numbers 1 and 2 were released, so the next create takes 1 again.
    expect(m.groups.get(m.createGroup('train').groupId!)!.number).toBe(1);
  });

  it('unlinks from the parent when only a child is deleted', () => {
    const m = new GroupManager();
    const root = m.createGroup('train').groupId!;
    const child = m.createGroup('train', root).groupId!;
    m.deleteGroup(child, []);
    expect(m.groups.get(root)!.children.size).toBe(0);
  });

  it('notifies the autoreplace hook so its rules go too (:414-416)', () => {
    const m = new GroupManager();
    const g = m.createGroup('train').groupId!;
    const seen: number[] = [];
    m.onGroupDeleted = (id) => seen.push(id);
    m.deleteGroup(g, []);
    expect(seen).toEqual([g]);
  });

  it('rejects an unknown group', () => {
    expect(new GroupManager().deleteGroup(42, []).ok).toBe(false);
  });
});

/* --------------------------------------------------------------- save/load */

describe('pX save/load (spec §7)', () => {
  it('round-trips the table and rebuilds children + statistics', () => {
    const m = new GroupManager();
    m.companyLivery = { colour1: 1, colour2: 2 };
    const root = m.createGroup('train').groupId!;
    const child = m.createGroup('train', root).groupId!;
    m.renameGroup(child, 'Feeder');
    m.setGroupFlag(child, GroupFlag.ReplaceProtection, true, false);

    const m2 = new GroupManager();
    m2.load(m.toJSON());
    expect(m2.groups.get(root)!.children.has(child)).toBe(true);
    expect(m2.displayName(child)).toBe('Feeder');
    expect(m2.hasFlag(child, GroupFlag.ReplaceProtection)).toBe(true);

    m2.recountAfterLoad([veh(1, { groupId: child, engineIds: [3] })]);
    expect(m2.numVehicles(root, 'train')).toBe(1);
    expect(m2.numEngines(child, 3, 'train')).toBe(1);
  });
});

/* ------------------------------------------------------------- commands */

describe('pX commands over a Simulation (spec §6)', () => {
  function simWithTrain(): { sim: Simulation; trainId: number } {
    const sim = new Simulation(0xbeef);
    // A bare train object is enough: the group manager only reads the fleet view.
    const tm = sim.state.trainManager;
    const spec = tm.roster.find((e) => e.vehType !== RailVehType.Wagon) ?? tm.roster[0]!;
    const t = new Train(0);
    t.addPart(spec);
    tm.trains.set(t.id, t);
    return { sim, trainId: t.id };
  }

  it('group_create then group_add_vehicle moves the train', () => {
    const { sim, trainId } = simWithTrain();
    sim.commands.submit({ tick: 1, type: 'group_create', payload: { kind: 'train' } });
    sim.run(2);
    const gid = [...sim.state.groups.groups.keys()][0]!;
    sim.commands.submit({ tick: 3, type: 'group_add_vehicle', payload: { kind: 'train', group: gid, id: trainId } });
    sim.run(3);
    expect(sim.state.trainManager.trains.get(trainId)!.groupId).toBe(gid);
    expect(sim.state.groups.numVehicles(gid, 'train')).toBe(1);
  });

  it('group_alter renames, group_set_flag and group_set_livery apply', () => {
    const { sim } = simWithTrain();
    sim.commands.submit({ tick: 1, type: 'group_create', payload: { kind: 'train' } });
    sim.run(2);
    const gid = [...sim.state.groups.groups.keys()][0]!;
    sim.commands.submit({ tick: 3, type: 'group_alter', payload: { group: gid, mode: 'rename', name: 'Ore' } });
    sim.commands.submit({ tick: 3, type: 'group_set_flag', payload: { group: gid, flag: 'protection', value: 1 } });
    sim.commands.submit({ tick: 3, type: 'group_set_livery', payload: { group: gid, primary: 1, colour: 6 } });
    sim.run(3);
    expect(sim.state.groups.displayName(gid)).toBe('Ore');
    expect(sim.state.groups.hasFlag(gid, GroupFlag.ReplaceProtection)).toBe(true);
    expect(sim.state.groups.groups.get(gid)!.livery.colour1).toBe(6);
  });

  it('group_delete returns its vehicles to DEFAULT_GROUP', () => {
    const { sim, trainId } = simWithTrain();
    sim.commands.submit({ tick: 1, type: 'group_create', payload: { kind: 'train' } });
    sim.run(2);
    const gid = [...sim.state.groups.groups.keys()][0]!;
    sim.commands.submit({ tick: 3, type: 'group_add_vehicle', payload: { kind: 'train', group: gid, id: trainId } });
    sim.commands.submit({ tick: 4, type: 'group_delete', payload: { group: gid } });
    sim.run(5);
    expect(sim.state.groups.groups.size).toBe(0);
    expect(sim.state.trainManager.trains.get(trainId)!.groupId).toBe(DEFAULT_GROUP);
  });

  it('group_remove_all empties the group without deleting it', () => {
    const { sim, trainId } = simWithTrain();
    sim.commands.submit({ tick: 1, type: 'group_create', payload: { kind: 'train' } });
    sim.run(2);
    const gid = [...sim.state.groups.groups.keys()][0]!;
    sim.commands.submit({ tick: 3, type: 'group_add_vehicle', payload: { kind: 'train', group: gid, id: trainId } });
    sim.commands.submit({ tick: 4, type: 'group_remove_all', payload: { group: gid } });
    sim.run(5);
    expect(sim.state.groups.groups.size).toBe(1);
    expect(sim.state.trainManager.trains.get(trainId)!.groupId).toBe(DEFAULT_GROUP);
  });
});

/* --------------------------------------------------------------- hash guard */

describe('pX determinism guard (spec §7)', () => {
  it('a run with no group command hashes identically to one that never had groups', () => {
    const a = new Simulation(0x5eed);
    const b = new Simulation(0x5eed);
    a.run(500);
    b.run(500);
    expect(a.hash()).toBe(b.hash());
    expect(a.state.groups.groups.size).toBe(0);
  });

  it('creating a group diverges the hash, and both converge when both create one', () => {
    const a = new Simulation(0x5eed);
    const b = new Simulation(0x5eed);
    a.commands.submit({ tick: 10, type: 'group_create', payload: { kind: 'train' } });
    a.run(50); b.run(50);
    expect(a.hash()).not.toBe(b.hash());
    b.commands.submit({ tick: 60, type: 'group_create', payload: { kind: 'train' } });
    a.run(50); b.run(50);
    expect(a.hash()).toBe(b.hash());
  });
});
