/**
 * Vehicle groups (pX) — GAP_CODE v2 backlog row 4.
 *
 * Upstream: ref/openttd @ 15.3 (`14ec60f2`)
 *   src/group_type.h:15-22    GroupID sentinels + MAX_LENGTH_GROUP_NAME_CHARS
 *   src/group.h:24-90         GroupStatistics / GroupFlag / Group
 *   src/group_cmd.cpp:33-919  the whole subsystem
 *   src/vehicle.cpp:1829-1868 FreeUnitIDGenerator (group numbers)
 *   src/vehicle_func.h:37     VEHICLE_PROFIT_MIN_AGE
 *   src/gfx_type.h:282-302    Colours
 * Spec: docs/spec/37-vehicle-groups.md
 *
 * Integer-only and free of map/RNG/DOM. Vehicles are seen through the
 * `GroupVehicle` view so the manager never imports a vehicle module.
 */

/* --------------------------------------------------------------- constants */

/** group_type.h:16-19 — the three pseudo-group sentinels + "invalid". */
export const NEW_GROUP = 0xfffc;
export const ALL_GROUP = 0xfffd;
export const DEFAULT_GROUP = 0xfffe;
export const INVALID_GROUP = 0xffff;

/** group_type.h:21 — cap includes the NUL, so 31 code points are usable. */
export const MAX_LENGTH_GROUP_NAME_CHARS = 32;

/** vehicle_func.h:37 — DAYS_IN_YEAR * 2. Only older vehicles have meaningful profit. */
export const VEHICLE_PROFIT_MIN_AGE = 365 * 2;

/** gfx_type.h:282-302 — 16 company colours; 0xFF means "not set". */
export const COLOUR_END = 16;
export const INVALID_COLOUR = 0xff;

/** group.h:93-96 / :103-106 */
export function isDefaultGroupId(id: number): boolean { return id === DEFAULT_GROUP; }
export function isAllGroupId(id: number): boolean { return id === ALL_GROUP; }
/** A real (pool-allocated) group id, i.e. not one of the sentinels. */
export function isRealGroupId(id: number): boolean { return id < NEW_GROUP; }

/** group.h:66-70 — GroupFlag, by bit. */
export enum GroupFlag {
  ReplaceProtection = 1,
  ReplaceWagonRemoval = 2,
}

/** Vehicle types a group can hold (IsCompanyBuildableVehicleType). */
export type GroupVehicleType = 'train' | 'road' | 'ship' | 'air';
const VEHICLE_TYPES: readonly GroupVehicleType[] = ['train', 'road', 'ship', 'air'];

/* ------------------------------------------------------------- free numbers */

/**
 * FreeUnitIDGenerator (vehicle.cpp:1829-1868) — the per-company allocator for a
 * group's display `number`. Upstream keeps a bitmap; we keep the used set, with
 * the same 1-based "lowest free" scan, so the emitted sequence (including reuse
 * after a delete) is identical.
 */
export class FreeNumberGenerator {
  private used = new Set<number>();

  /** NextID (:1829-1837) — first free number, without marking it used. */
  next(): number {
    let n = 1;
    while (this.used.has(n)) n++;
    return n;
  }
  /** UseID (:1844-1855) — 0 and 0xFFFF are ignored, as upstream. */
  use(index: number): number {
    if (index === 0 || index === 0xffff) return index;
    this.used.add(index);
    return index;
  }
  /** ReleaseID (:1861-1868). */
  release(index: number): void {
    if (index === 0 || index === 0xffff) return;
    this.used.delete(index);
  }
  /** Save/load: the used numbers, ascending. */
  toArray(): number[] { return [...this.used].sort((a, b) => a - b); }
  load(nums: readonly number[]): void { this.used = new Set(nums); }
}

/* -------------------------------------------------------------- statistics */

/** group.h:24-64 — per-group caches. NOSAVE upstream; we recompute the same way. */
export interface GroupStatistics {
  profitLastYear: number;
  profitLastYearMinAge: number;
  /** engine id → count of engine-countable units. */
  numEngines: Map<number, number>;
  numVehicle: number;
  numVehicleMinAge: number;
  autoreplaceDefined: boolean;
  autoreplaceFinished: boolean;
}

export function newStatistics(): GroupStatistics {
  return {
    profitLastYear: 0, profitLastYearMinAge: 0, numEngines: new Map(),
    numVehicle: 0, numVehicleMinAge: 0,
    autoreplaceDefined: false, autoreplaceFinished: false,
  };
}

/** GroupStatistics::Clear (group_cmd.cpp:33-45). */
export function clearStatistics(s: GroupStatistics): void {
  s.numVehicle = 0;
  s.profitLastYear = 0;
  s.numVehicleMinAge = 0;
  s.profitLastYearMinAge = 0;
  s.numEngines.clear();
}
/** GroupStatistics::ClearProfits (group.h:36-42). */
export function clearProfits(s: GroupStatistics): void {
  s.profitLastYear = 0;
  s.numVehicleMinAge = 0;
  s.profitLastYearMinAge = 0;
}
/** GroupStatistics::ClearAutoreplace (group.h:44-48). */
export function clearAutoreplace(s: GroupStatistics): void {
  s.autoreplaceDefined = false;
  s.autoreplaceFinished = false;
}
/** GroupStatistics::GetNumEngines (group_cmd.cpp:68-74). */
export function statNumEngines(s: GroupStatistics, engine: number): number {
  return s.numEngines.get(engine) ?? 0;
}

/* ------------------------------------------------------------------- livery */

/** livery.h:79-90 — two colours, each flagged "explicitly in use" or inherited. */
export interface GroupLivery {
  colour1: number;
  colour2: number;
  primaryInUse: boolean;
  secondaryInUse: boolean;
}

/* -------------------------------------------------------------------- group */

/** group.h:73-90. `children` is derived (NOSAVE upstream), rebuilt on load. */
export class Group {
  name = '';
  readonly vehicleType: GroupVehicleType;
  flags = 0;
  livery: GroupLivery = { colour1: 0, colour2: 0, primaryInUse: false, secondaryInUse: false };
  statistics = newStatistics();
  children = new Set<number>();
  parent = INVALID_GROUP;
  number = 0;

  constructor(readonly id: number, vehicleType: GroupVehicleType) {
    this.vehicleType = vehicleType;
  }
}

/**
 * The slice of a vehicle the group manager needs. Kept structural so trains,
 * RVs, ships and aircraft all fit without the manager importing them.
 */
export interface GroupVehicle {
  id: number;
  type: GroupVehicleType;
  /** Current group id; DEFAULT_GROUP when ungrouped. */
  groupId: number;
  /** profit_last_year (vehicle_base.h:235). */
  profitLastYear: number;
  /** economy_age in days — feeds the VEHICLE_PROFIT_MIN_AGE split. */
  ageDays: number;
  /** Engine-countable units, engine id per unit (a train contributes each part). */
  engineIds: readonly number[];
  /** Order-list identity; vehicles sharing it are a shared-order group (0 = none). */
  sharedOrderId?: number;
}

/** Result of a group command: false = upstream CMD_ERROR. */
export interface GroupResult {
  ok: boolean;
  groupId?: number;
}
const FAIL: GroupResult = { ok: false };

/* ------------------------------------------------------------------ manager */

export class GroupManager {
  /** Real groups by id, in insertion (= id) order. */
  readonly groups = new Map<number, Group>();
  private nextId = 0;
  private readonly freeNumbers = new FreeNumberGenerator();

  /** Company-level statistics for the two pseudo-groups, per vehicle type. */
  private readonly statsDefault = new Map<GroupVehicleType, GroupStatistics>();
  private readonly statsAll = new Map<GroupVehicleType, GroupStatistics>();

  /**
   * Company settings this subsystem reads (company_settings.ini:83-85 default
   * false): wagon removal on autoreplace, seeded into new root groups.
   */
  renewKeepLength = false;
  /** Company LS_DEFAULT livery colours, seeded into new root groups. */
  companyLivery: { colour1: number; colour2: number } = { colour1: 0, colour2: 0 };

  /**
   * Renew-rule probe, installed by the autoreplace manager (spec 38). Returns
   * the [group, fromEngine] pairs that drive UpdateAutoreplace (:239-263).
   * Empty until autoreplace rules exist ⇒ the pair stays false everywhere.
   */
  renewRules: () => Iterable<{ groupId: number; fromEngine: number; type: GroupVehicleType }> = () => [];

  constructor() {
    for (const t of VEHICLE_TYPES) {
      this.statsDefault.set(t, newStatistics());
      this.statsAll.set(t, newStatistics());
    }
  }

  /** GroupStatistics::Get (group_cmd.cpp:88-107) — real group, DEFAULT or ALL. */
  statisticsOf(groupId: number, type: GroupVehicleType): GroupStatistics {
    const g = this.groups.get(groupId);
    if (g) return g.statistics;
    if (isAllGroupId(groupId)) return this.statsAll.get(type)!;
    return this.statsDefault.get(type)!; // DEFAULT_GROUP (and any stray id)
  }

  /* ------------------------------------------------------------ statistics */

  /** GroupStatistics::CountVehicle (:152-170) — ALL + own group, ± delta. */
  countVehicle(v: GroupVehicle, delta: number): void {
    for (const s of [this.statisticsOf(ALL_GROUP, v.type), this.statisticsOf(v.groupId, v.type)]) {
      s.numVehicle += delta;
      s.profitLastYear += v.profitLastYear * delta;
      if (v.ageDays > VEHICLE_PROFIT_MIN_AGE) {
        s.numVehicleMinAge += delta;
        s.profitLastYearMinAge += v.profitLastYear * delta;
      }
    }
  }

  /** GroupStatistics::CountEngine (:177-183) — every countable unit. */
  countEngine(v: GroupVehicle, delta: number): void {
    for (const s of [this.statisticsOf(ALL_GROUP, v.type), this.statisticsOf(v.groupId, v.type)]) {
      for (const e of v.engineIds) s.numEngines.set(e, (s.numEngines.get(e) ?? 0) + delta);
    }
  }

  /** UpdateNumEngineGroup (:273-286) — move a vehicle's engine counts old → new. */
  private updateNumEngineGroup(v: GroupVehicle, oldG: number, newG: number): void {
    if (oldG === newG) return;
    const from = this.statisticsOf(oldG, v.type);
    const to = this.statisticsOf(newG, v.type);
    for (const e of v.engineIds) {
      from.numEngines.set(e, (from.numEngines.get(e) ?? 0) - 1);
      to.numEngines.set(e, (to.numEngines.get(e) ?? 0) + 1);
    }
  }

  /**
   * GroupStatistics::UpdateProfits (:220-233) — clear then re-sum every primary
   * vehicle. Called at the year boundary, after the per-vehicle profit roll.
   */
  updateProfits(vehicles: Iterable<GroupVehicle>): void {
    for (const t of VEHICLE_TYPES) {
      clearProfits(this.statsAll.get(t)!);
      clearProfits(this.statsDefault.get(t)!);
    }
    for (const g of this.groups.values()) clearProfits(g.statistics);
    for (const v of vehicles) {
      for (const s of [this.statisticsOf(ALL_GROUP, v.type), this.statisticsOf(v.groupId, v.type)]) {
        s.profitLastYear += v.profitLastYear;
        if (v.ageDays > VEHICLE_PROFIT_MIN_AGE) {
          s.numVehicleMinAge++;
          s.profitLastYearMinAge += v.profitLastYear;
        }
      }
    }
  }

  /**
   * GroupStatistics::UpdateAutoreplace (:239-263): a group has autoreplace
   * "defined" when a renew rule targets it, and "finished" once no vehicle of
   * the rule's source engine is left in it.
   */
  updateAutoreplace(): void {
    for (const t of VEHICLE_TYPES) {
      clearAutoreplace(this.statsAll.get(t)!);
      clearAutoreplace(this.statsDefault.get(t)!);
    }
    for (const g of this.groups.values()) clearAutoreplace(g.statistics);
    for (const rule of this.renewRules()) {
      const s = this.statisticsOf(rule.groupId, rule.type);
      if (!s.autoreplaceDefined) {
        s.autoreplaceDefined = true;
        s.autoreplaceFinished = true;
      }
      if (this.numEngines(rule.groupId, rule.fromEngine, rule.type) > 0) s.autoreplaceFinished = false;
    }
  }

  /* -------------------------------------------------------- recursive reads */

  /** GetGroupNumEngines (:819-833) — own + all descendants. */
  numEngines(groupId: number, engineId: number, type: GroupVehicleType): number {
    let count = 0;
    const g = this.groups.get(groupId);
    if (g) for (const c of g.children) count += this.numEngines(c, engineId, type);
    return count + statNumEngines(this.statisticsOf(groupId, type), engineId);
  }

  /** GetGroupNumVehicle (:840-852). */
  numVehicles(groupId: number, type: GroupVehicleType): number {
    let count = 0;
    const g = this.groups.get(groupId);
    if (g) for (const c of g.children) count += this.numVehicles(c, type);
    return count + this.statisticsOf(groupId, type).numVehicle;
  }

  /** GetGroupNumVehicleMinAge (:861-873). */
  numVehiclesMinAge(groupId: number, type: GroupVehicleType): number {
    let count = 0;
    const g = this.groups.get(groupId);
    if (g) for (const c of g.children) count += this.numVehiclesMinAge(c, type);
    return count + this.statisticsOf(groupId, type).numVehicleMinAge;
  }

  /** GetGroupProfitLastYearMinAge (:882-894). */
  profitLastYearMinAge(groupId: number, type: GroupVehicleType): number {
    let sum = 0;
    const g = this.groups.get(groupId);
    if (g) for (const c of g.children) sum += this.profitLastYearMinAge(c, type);
    return sum + this.statisticsOf(groupId, type).profitLastYearMinAge;
  }

  /** GroupIsInGroup (:909-919) — is `search` `group`, or a descendant of it? */
  isInGroup(search: number, group: number): boolean {
    if (!this.groups.has(search)) return search === group;
    let cur = search;
    do {
      if (cur === group) return true;
      cur = this.groups.get(cur)?.parent ?? INVALID_GROUP;
    } while (cur !== INVALID_GROUP);
    return false;
  }

  /** ReplaceProtection test used by spec 38's ALL_GROUP fallback. */
  hasFlag(groupId: number, flag: GroupFlag): boolean {
    return ((this.groups.get(groupId)?.flags ?? 0) & flag) !== 0;
  }

  /* -------------------------------------------------------------- livery */

  /** GetParentLivery (:285-297) — parent's livery, else the company default. */
  private parentLivery(g: Group): { colour1: number; colour2: number } {
    const pg = this.groups.get(g.parent);
    return pg ? pg.livery : this.companyLivery;
  }

  /** PropagateChildLivery (:302-325) — children inherit any non-explicit colour. */
  private propagateChildLivery(g: Group): void {
    for (const cid of g.children) {
      const cg = this.groups.get(cid);
      if (!cg) continue;
      if (!cg.livery.primaryInUse) cg.livery.colour1 = g.livery.colour1;
      if (!cg.livery.secondaryInUse) cg.livery.colour2 = g.livery.colour2;
      this.propagateChildLivery(cg);
    }
  }

  /* ------------------------------------------------------------- commands */

  /** CmdCreateGroup (:348-385). Returns the new id, or ok:false. */
  createGroup(vehicleType: GroupVehicleType, parentGroup = INVALID_GROUP): GroupResult {
    const pg = this.groups.get(parentGroup);
    if (parentGroup !== INVALID_GROUP && !pg) return FAIL;
    if (pg && pg.vehicleType !== vehicleType) return FAIL;

    const g = new Group(this.nextId++, vehicleType);
    g.number = this.freeNumbers.use(this.freeNumbers.next());
    if (!pg) {
      g.livery.colour1 = this.companyLivery.colour1;
      g.livery.colour2 = this.companyLivery.colour2;
      if (this.renewKeepLength) g.flags |= GroupFlag.ReplaceWagonRemoval;
    } else {
      g.parent = pg.id;
      g.livery.colour1 = pg.livery.colour1;
      g.livery.colour2 = pg.livery.colour2;
      g.flags = pg.flags; // :369 — the parent's whole flag set
      pg.children.add(g.id);
    }
    this.groups.set(g.id, g);
    return { ok: true, groupId: g.id };
  }

  /**
   * CmdDeleteGroup (:393-437): sweep this group's vehicles to DEFAULT_GROUP,
   * recursively delete the children, then release the number and unlink.
   * `vehicles` is the full company fleet (the sweep filters by group).
   */
  deleteGroup(groupId: number, vehicles: Iterable<GroupVehicle>): GroupResult {
    const g = this.groups.get(groupId);
    if (!g) return FAIL;

    const fleet = [...vehicles];
    this.removeAllVehicles(groupId, fleet);
    for (const child of [...g.children]) this.deleteGroup(child, fleet); // :400 copy

    // Renew rules pointing at this group go with it (:414-416; spec 38 owns the
    // list and installs this hook).
    this.onGroupDeleted?.(groupId);
    this.freeNumbers.release(g.number);
    const pg = this.groups.get(g.parent);
    if (pg) pg.children.delete(groupId);
    this.groups.delete(groupId);
    return { ok: true };
  }

  /** Installed by the autoreplace manager so deletes drop that group's rules. */
  onGroupDeleted: ((groupId: number) => void) | null = null;

  /** CmdAlterGroup / AlterGroupMode::Rename (:449-470). */
  renameGroup(groupId: number, name: string): GroupResult {
    const g = this.groups.get(groupId);
    if (!g) return FAIL;
    // :459 — Utf8StringLength counts code points. No uniqueness check upstream.
    if (name !== '' && [...name].length >= MAX_LENGTH_GROUP_NAME_CHARS) return FAIL;
    g.name = name;
    return { ok: true };
  }

  /** CmdAlterGroup / AlterGroupMode::SetParent (:471-505). */
  setGroupParent(groupId: number, parentId: number): GroupResult {
    const g = this.groups.get(groupId);
    if (!g) return FAIL;
    if (g.parent === parentId) return { ok: true }; // :471 no-op

    const pg = this.groups.get(parentId);
    if (pg) {
      if (pg.vehicleType !== g.vehicleType) return FAIL;
      // :483 — the only cycle guard in the subsystem.
      if (this.isInGroup(pg.id, g.id)) return FAIL;
    } else if (parentId !== INVALID_GROUP) {
      return FAIL;
    }

    const old = this.groups.get(g.parent);
    if (old) old.children.delete(g.id);
    g.parent = pg ? pg.id : INVALID_GROUP;
    if (pg) pg.children.add(g.id);
    this.updateAutoreplace();

    // :492-501 — inherit whichever colour is not explicitly set.
    if (!g.livery.primaryInUse || !g.livery.secondaryInUse) {
      const lv = this.parentLivery(g);
      if (!g.livery.primaryInUse) g.livery.colour1 = lv.colour1;
      if (!g.livery.secondaryInUse) g.livery.colour2 = lv.colour2;
      this.propagateChildLivery(g);
    }
    return { ok: true };
  }

  /**
   * AddVehicleToGroup (:524-551) — the count-out / move / count-in triple. The
   * caller writes `groupId` back onto the concrete vehicle via `assign`.
   */
  private addVehicleToGroup(v: GroupVehicle, newG: number, assign: (v: GroupVehicle, g: number) => void): void {
    this.countVehicle(v, -1);
    this.updateNumEngineGroup(v, v.groupId, newG);
    assign(v, newG);
    v.groupId = newG;
    this.countVehicle(v, 1);
  }

  /**
   * CmdAddVehicleGroup (:561-614). `groupId` may be a real group, DEFAULT_GROUP
   * or NEW_GROUP. `addShared` also moves the vehicle's shared-order partners.
   * `fleet` is the company fleet (needed for the shared-order sweep).
   */
  addVehicle(
    groupId: number,
    vehicle: GroupVehicle,
    addShared: boolean,
    fleet: Iterable<GroupVehicle>,
    assign: (v: GroupVehicle, g: number) => void,
  ): GroupResult {
    let newG = groupId;
    if (!this.groups.has(newG) && !isDefaultGroupId(newG) && newG !== NEW_GROUP) return FAIL;

    const target = this.groups.get(newG);
    if (target && target.vehicleType !== vehicle.type) return FAIL;

    if (newG === NEW_GROUP) {
      const created = this.createGroup(vehicle.type);
      if (!created.ok) return created;
      newG = created.groupId!;
    }

    this.addVehicleToGroup(vehicle, newG, assign);
    if (addShared && vehicle.sharedOrderId) {
      for (const other of fleet) {
        if (other.id === vehicle.id || other.type !== vehicle.type) continue;
        if (other.sharedOrderId !== vehicle.sharedOrderId) continue;
        if (other.groupId !== newG) this.addVehicleToGroup(other, newG, assign);
      }
    }
    this.updateAutoreplace();
    return { ok: true, groupId: newG };
  }

  /**
   * CmdAddSharedVehicleGroup (:626-650): pull every shared-order partner of the
   * group's current members into the group. Real group ids only.
   */
  addSharedVehicles(
    groupId: number,
    type: GroupVehicleType,
    fleet: Iterable<GroupVehicle>,
    assign: (v: GroupVehicle, g: number) => void,
  ): GroupResult {
    if (!this.groups.has(groupId)) return FAIL;
    const all = [...fleet];
    for (const v of all) {
      if (v.type !== type || v.groupId !== groupId || !v.sharedOrderId) continue;
      for (const other of all) {
        if (other.type !== type || other.sharedOrderId !== v.sharedOrderId) continue;
        if (other.groupId !== groupId) this.addVehicleToGroup(other, groupId, assign);
      }
    }
    return { ok: true };
  }

  /**
   * CmdRemoveAllVehiclesGroup (:657-681): the group's own vehicles fall back to
   * DEFAULT_GROUP (children are untouched — deleteGroup recurses instead).
   */
  removeAllVehicles(
    groupId: number,
    fleet: Iterable<GroupVehicle>,
    assign: (v: GroupVehicle, g: number) => void = () => {},
  ): GroupResult {
    if (!this.groups.has(groupId)) return FAIL;
    for (const v of fleet) {
      if (v.groupId === groupId) this.addVehicleToGroup(v, DEFAULT_GROUP, assign);
    }
    return { ok: true };
  }

  /** SetGroupFlag (:718-733) + CmdSetGroupFlag (:742-756). */
  setGroupFlag(groupId: number, flag: GroupFlag, value: boolean, recursive: boolean): GroupResult {
    const g = this.groups.get(groupId);
    if (!g) return FAIL;
    if (flag !== GroupFlag.ReplaceProtection && flag !== GroupFlag.ReplaceWagonRemoval) return FAIL;
    this.applyFlag(g, flag, value, recursive);
    return { ok: true };
  }
  private applyFlag(g: Group, flag: GroupFlag, value: boolean, recursive: boolean): void {
    g.flags = value ? (g.flags | flag) : (g.flags & ~flag);
    if (!recursive) return;
    for (const c of g.children) {
      const cg = this.groups.get(c);
      if (cg) this.applyFlag(cg, flag, value, true);
    }
  }

  /** CmdSetGroupLivery (:687-711). `colour` may be INVALID_COLOUR to unset. */
  setGroupLivery(groupId: number, primary: boolean, colour: number): GroupResult {
    const g = this.groups.get(groupId);
    if (!g) return FAIL;
    if (colour >= COLOUR_END && colour !== INVALID_COLOUR) return FAIL;

    const inUse = colour !== INVALID_COLOUR;
    let c = colour;
    if (primary) {
      g.livery.primaryInUse = inUse;
      if (!inUse) c = this.parentLivery(g).colour1;
      g.livery.colour1 = c;
    } else {
      g.livery.secondaryInUse = inUse;
      if (!inUse) c = this.parentLivery(g).colour2;
      g.livery.colour2 = c;
    }
    this.propagateChildLivery(g);
    return { ok: true };
  }

  /**
   * UpdateTrainGroupID (:793-807): after a consist edit, a front engine keeps
   * its group and a free wagon chain drops to DEFAULT_GROUP.
   */
  updateTrainGroupId(v: GroupVehicle, isFrontEngine: boolean, assign: (v: GroupVehicle, g: number) => void): void {
    const newG = isFrontEngine ? v.groupId : DEFAULT_GROUP;
    if (newG === v.groupId) return;
    this.updateNumEngineGroup(v, v.groupId, newG);
    assign(v, newG);
    v.groupId = newG;
  }

  /** Default display name when `name` is empty (group_gui "Group N"). */
  displayName(groupId: number): string {
    const g = this.groups.get(groupId);
    if (!g) return isAllGroupId(groupId) ? 'All vehicles' : 'Ungrouped';
    return g.name !== '' ? g.name : `Group ${g.number}`;
  }

  /** Groups of one vehicle type, ascending id (the group-list window order). */
  listOf(type: GroupVehicleType): Group[] {
    return [...this.groups.values()].filter((g) => g.vehicleType === type);
  }

  /* ------------------------------------------------------------ save/load */

  toJSON(): GroupManagerState {
    return {
      nextId: this.nextId,
      freeNumbers: this.freeNumbers.toArray(),
      renewKeepLength: this.renewKeepLength,
      companyLivery: { ...this.companyLivery },
      groups: [...this.groups.values()].map((g) => ({
        id: g.id, name: g.name, vehicleType: g.vehicleType, flags: g.flags,
        parent: g.parent, number: g.number, livery: { ...g.livery },
      })),
    };
  }

  load(st: GroupManagerState): void {
    this.groups.clear();
    this.nextId = st.nextId ?? 0;
    this.freeNumbers.load(st.freeNumbers ?? []);
    this.renewKeepLength = st.renewKeepLength ?? false;
    this.companyLivery = { ...(st.companyLivery ?? { colour1: 0, colour2: 0 }) };
    for (const row of st.groups ?? []) {
      const g = new Group(row.id, row.vehicleType);
      g.name = row.name;
      g.flags = row.flags;
      g.parent = row.parent;
      g.number = row.number;
      g.livery = { ...row.livery };
      this.groups.set(g.id, g);
    }
    // children is NOSAVE upstream too (group.h:82) — rebuild from parents.
    for (const g of this.groups.values()) {
      const pg = this.groups.get(g.parent);
      if (pg) pg.children.add(g.id);
    }
  }

  /**
   * Rebuild every statistic from the fleet (GroupStatistics::UpdateAfterLoad,
   * :112-145): clear, then count each countable engine and primary vehicle.
   */
  recountAfterLoad(fleet: Iterable<GroupVehicle>): void {
    for (const t of VEHICLE_TYPES) {
      clearStatistics(this.statsAll.get(t)!);
      clearStatistics(this.statsDefault.get(t)!);
    }
    for (const g of this.groups.values()) clearStatistics(g.statistics);
    for (const v of fleet) {
      this.countEngine(v, 1);
      this.countVehicle(v, 1);
    }
    this.updateAutoreplace();
  }
}

export interface GroupManagerState {
  nextId: number;
  freeNumbers: number[];
  renewKeepLength: boolean;
  companyLivery: { colour1: number; colour2: number };
  groups: Array<{
    id: number; name: string; vehicleType: GroupVehicleType; flags: number;
    parent: number; number: number; livery: GroupLivery;
  }>;
}
