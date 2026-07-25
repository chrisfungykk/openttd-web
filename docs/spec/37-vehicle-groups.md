# 37 — Vehicle groups

Upstream: `ref/openttd` @ 15.3 (`14ec60f2`). Covers `docs/GAP_CODE.md` v2 backlog
**row 4** (vehicle groups, `group_cmd.cpp`, 8 commands) — fleet-management depth
and the prerequisite for autoreplace (row 5, spec 38) and the autoreplace /
group-list windows (`GAP_SCREENS.md` row 18).

Sources:

| file | what |
|---|---|
| `src/group_type.h:15-22` | `GroupID` pool id + the `NEW_GROUP` / `ALL_GROUP` / `DEFAULT_GROUP` sentinels, `MAX_LENGTH_GROUP_NAME_CHARS` |
| `src/group.h:24-90` | `GroupStatistics`, `GroupFlag`, `Group` |
| `src/group_cmd.cpp:33-45` | `GroupStatistics::Clear` |
| `src/group_cmd.cpp:68-74` | `GroupStatistics::GetNumEngines` |
| `src/group_cmd.cpp:152-170` | `GroupStatistics::CountVehicle` |
| `src/group_cmd.cpp:177-183` | `GroupStatistics::CountEngine` |
| `src/group_cmd.cpp:188-215` | `AddProfitLastYear` / `VehicleReachedMinAge` |
| `src/group_cmd.cpp:220-233` | `GroupStatistics::UpdateProfits` |
| `src/group_cmd.cpp:239-263` | `GroupStatistics::UpdateAutoreplace` |
| `src/group_cmd.cpp:273-286` | `UpdateNumEngineGroup` |
| `src/group_cmd.cpp:285-297` | `GetParentLivery` |
| `src/group_cmd.cpp:302-325` | `PropagateChildLivery` |
| `src/group_cmd.cpp:348-385` | `CmdCreateGroup` |
| `src/group_cmd.cpp:393-437` | `CmdDeleteGroup` |
| `src/group_cmd.cpp:449-513` | `CmdAlterGroup` |
| `src/group_cmd.cpp:524-551` | `AddVehicleToGroup` |
| `src/group_cmd.cpp:561-614` | `CmdAddVehicleGroup` |
| `src/group_cmd.cpp:626-650` | `CmdAddSharedVehicleGroup` |
| `src/group_cmd.cpp:657-681` | `CmdRemoveAllVehiclesGroup` |
| `src/group_cmd.cpp:687-711` | `CmdSetGroupLivery` |
| `src/group_cmd.cpp:718-756` | `SetGroupFlag` / `CmdSetGroupFlag` |
| `src/group_cmd.cpp:765-807` | `SetTrainGroupID` / `UpdateTrainGroupID` |
| `src/group_cmd.cpp:819-889` | `GetGroupNumEngines` / `…NumVehicle` / `…NumVehicleMinAge` / `…ProfitLastYearMinAge` |
| `src/group_cmd.cpp:909-919` | `GroupIsInGroup` |
| `src/vehicle.cpp:1829-1868` | `FreeUnitIDGenerator` (`NextID` / `UseID` / `ReleaseID`) — the per-company group *number* allocator |
| `src/vehicle_func.h:37` | `VEHICLE_PROFIT_MIN_AGE = DAYS_IN_YEAR * 2` |
| `src/gfx_type.h:282-302` | `Colours` (16 values + `INVALID_COLOUR = 0xFF`) |
| `src/livery.h:79-90` | `Livery` (`colour1`, `colour2`, `in_use` primary/secondary flags) |

**Single-company note.** This project runs one player company (`GameState.money`
/ `.loan` are scalars). Every upstream `g->owner != _current_company` /
`CheckOwnership` guard is therefore trivially satisfied and is *not* re-encoded
as a runtime check; it is recorded here so a later multi-company phase knows
exactly where the checks belong (create, delete, alter, add-vehicle,
remove-all, set-flag, set-livery — all seven).

---

## 1. Identifiers and sentinels (`group_type.h:15-22`)

```
GroupID   : uint16, pool max 64000, invalid = 0xFFFF
NEW_GROUP     = 0xFFFC   // "create one for me" sentinel, only valid in CmdAddVehicleGroup
ALL_GROUP     = 0xFFFD   // pseudo-group: every vehicle of a type
DEFAULT_GROUP = 0xFFFE   // pseudo-group: ungrouped vehicles
INVALID_GROUP = 0xFFFF
MAX_LENGTH_GROUP_NAME_CHARS = 32   // including the '\0' ⇒ 31 usable code points
```

`IsDefaultGroupID(id) == (id == DEFAULT_GROUP)` (`group.h:93-96`);
`IsAllGroupID(id) == (id == ALL_GROUP)` (`group.h:103-106`).

Every vehicle carries `group_id`, defaulting to `DEFAULT_GROUP`. That default is
what makes the whole feature hash-neutral: a game that never issues a group
command has every vehicle at `DEFAULT_GROUP` and zero `Group` objects.

## 2. `Group` (`group.h:73-90`)

| field | default | notes |
|---|---|---|
| `name` | `""` | empty ⇒ the generated "Group N" name |
| `owner` | INVALID | single-company ⇒ always the player |
| `vehicle_type` | INVALID | fixed at creation; parent/child and add-vehicle must match |
| `flags` | `{}` | `GroupFlag::ReplaceProtection = 0`, `ReplaceWagonRemoval = 1` (`group.h:66-70`) |
| `livery` | `{colour1: 0, colour2: 0, in_use: {}}` | |
| `children` | `{}` | NOSAVE — rebuilt by `UpdateGroupChildren` (`:47-64`) |
| `folded` | false | NOSAVE, GUI-only |
| `parent` | INVALID | |
| `number` | 0 | per-company display number, from the free-number allocator |

### Group numbers (`vehicle.cpp:1829-1868`)

`c->freegroups` is a `FreeUnitIDGenerator` over a bitmap:

- `NextID()` — the first clear bit, **1-based** (`slot*BITS + FindFirstBit + 1`);
  if every word is full, `used_bitmap.size()*BITS + 1`. Does *not* mark it used.
- `UseID(i)` — ignores `0` and `0xFFFF`; else sets bit `i-1` and returns `i`.
- `ReleaseID(i)` — ignores `0` and `0xFFFF`; else clears bit `i-1`.

So group numbers are *reused*: delete group 2 of {1,2,3} and the next create
gets 2 again. Ported as a `Set<number>` of used numbers with the same 1-based
"lowest free" scan — identical observable sequence, no bitmap words needed.

## 3. `GroupStatistics` (`group.h:24-64`)

| field | meaning |
|---|---|
| `profit_last_year` | Σ `GetDisplayProfitLastYear()` over the group's primary vehicles |
| `profit_last_year_min_age` | same, restricted to `economy_age > VEHICLE_PROFIT_MIN_AGE` |
| `num_engines` | `EngineID → count`, over *engine-countable* units (a train counts each countable part, not just the head) |
| `num_vehicle` | primary vehicles in the group |
| `num_vehicle_min_age` | of those, the ones past `VEHICLE_PROFIT_MIN_AGE` |
| `autoreplace_defined` | any renew rule targets this group |
| `autoreplace_finished` | …and no vehicle of the "from" engine is left |

`VEHICLE_PROFIT_MIN_AGE = DAYS_IN_YEAR * 2 = 730` days of *economy* age
(`vehicle_func.h:37`); we use the existing build-tick-derived age in days.

Statistics live for three group ids: each real group (`g->statistics`), plus the
company's `group_default[type]` and `group_all[type]` (`group_cmd.cpp:100-107`).
`GroupStatistics::Get(company, id, type)` routes to those three
(`:88-107`); `GetAllGroup(v)` is `Get(owner, ALL_GROUP, type)` (`:127-130`).

### Updates

- `CountVehicle(v, ±1)` (`:152-170`) — applies the delta to **both** the ALL
  statistics and the vehicle's own group: `num_vehicle`, `profit_last_year`, and
  (when `economy_age > MIN_AGE`) the two `_min_age` fields.
- `CountEngine(v, ±1)` (`:177-183`) — `num_engines[engine_type]` on ALL + own.
- `UpdateNumEngineGroup(v, old_g, new_g)` (`:273-286`) — no-op when
  `old_g == new_g`; else `--` on old, `++` on new.
- `UpdateProfits()` (`:220-233`) — clear every group's profit fields, then
  re-add each primary vehicle's `profit_last_year` and, past min age, its
  min-age counterparts. Runs at the year boundary, after the per-vehicle roll.
- `UpdateAutoreplace(company)` (`:239-263`) — clear the autoreplace pair on every
  statistics record, then for each renew-list entry set
  `autoreplace_defined = true`, `autoreplace_finished = true` on that entry's
  group, and clear `finished` when `GetGroupNumEngines(company, group, from) > 0`.
  (Spec 38 owns the renew list; the hook lives here.)

### Recursive queries (`:819-889`)

`GetGroupNumEngines`, `GetGroupNumVehicle`, `GetGroupNumVehicleMinAge` and
`GetGroupProfitLastYearMinAge` all follow the same shape: sum over
`g->children` recursively, then add the group's own statistic. For the
pseudo-groups (no `Group` object) only the own-statistic term applies.

## 4. Livery (`livery.h:79-90`, `group_cmd.cpp:285-325`)

`GetParentLivery(g)` (`:285-297`): the parent group's livery, or the company's
`LS_DEFAULT` livery when the group is a root.

`PropagateChildLivery(g, reset_cache)` (`:302-325`): for every child, copy
`colour1` when the child does not have `Flag::Primary` in use, `colour2` when it
does not have `Flag::Secondary`, then recurse. `reset_cache` only clears vehicle
colourmap caches (presentation) — no simulation effect.

`CmdSetGroupLivery(group, primary, colour)` (`:687-711`):

```
if (colour >= COLOUR_END && colour != INVALID_COLOUR) → error   // 16 colours, or "unset"
primary  : in_use.Primary   = (colour != INVALID_COLOUR);
           if unset → colour = GetParentLivery(g)->colour1
           g->livery.colour1 = colour
!primary : the same on Secondary / colour2
then PropagateChildLivery(g, true)
```

## 5. Commands

### 5.1 `CmdCreateGroup(vt, parent_group)` (`:348-385`)

1. `IsCompanyBuildableVehicleType(vt)` — train / road / ship / aircraft.
2. Pool space (`Group::CanAllocateItem`).
3. If `parent_group` names a real group: same owner **and** same `vehicle_type`.
4. Execute: allocate; `number = freegroups.UseID(freegroups.NextID())`.
   - no parent ⇒ livery colours from the company `LS_DEFAULT` livery, and
     `ReplaceWagonRemoval` set iff the company setting `renew_keep_length`.
   - parent ⇒ `parent`, the parent's two colours, **and the parent's whole flag
     set**; the group is inserted into `pg->children`.
5. Returns the new `GroupID`.

### 5.2 `CmdDeleteGroup(group_id)` (`:393-437`)

1. Valid + owned.
2. `CMD_REMOVE_ALL_VEHICLES_GROUP` on it (§5.6) — its vehicles fall to
   `DEFAULT_GROUP`.
3. Recursively delete every child (over a **copy** of `children`, `:400`).
4. Execute: drop any renew rules pointing at this group (spec 38), release the
   group number, unlink from the parent's `children`, delete.

Note the ordering consequence: children are deleted *after* the vehicle sweep of
the parent, and each child's own delete sweeps its own vehicles — so every
vehicle in the whole subtree ends at `DEFAULT_GROUP`.

### 5.3 `CmdAlterGroup(mode, group_id, parent_id, text)` (`:449-513`)

`AlterGroupMode::Rename` (`group_cmd.h:23-26`):

- empty text ⇒ reset to the default name;
- else `Utf8StringLength(text) >= MAX_LENGTH_GROUP_NAME_CHARS (32)` ⇒ error.
- **No uniqueness check** — unlike vehicle names (spec 35 §1), duplicate group
  names are legal upstream.

`AlterGroupMode::SetParent`:

- `g->parent == parent_id` ⇒ success, no change (`:471`).
- A real new parent must be same-owner and same-`vehicle_type`.
- `GroupIsInGroup(pg->index, g->index)` ⇒ **recursion error** (`:483`). This is
  the only cycle guard in the whole subsystem.
- Execute: unlink from the old parent, set the new one, link into its children,
  `GroupStatistics::UpdateAutoreplace`, then — when either livery colour is not
  explicitly in use — take the new parent's colours and `PropagateChildLivery`.

`GroupIsInGroup(search, group)` (`:909-919`): if `search` is not a real group id
it is simply `search == group`; else walk `search`'s parent chain looking for
`group`. Read as "is `search` equal to, or a descendant of, `group`".

### 5.4 `CmdAddVehicleGroup(group_id, veh_id, add_shared)` (`:561-614`)

1. Target must be a real group, `DEFAULT_GROUP`, or `NEW_GROUP`.
2. The vehicle list is either the single `veh_id` or a whole list-window
   selection; every entry must be owned and `IsPrimaryVehicle()`.
3. A real target group must match the list's vehicle type.
4. `NEW_GROUP` ⇒ `CmdCreateGroup(vtype, INVALID)` first, then use that id.
5. Execute: `AddVehicleToGroup` per vehicle; with `add_shared`, also every
   vehicle in the same shared-order list that is not already in the group.
6. `GroupStatistics::UpdateAutoreplace`.

`AddVehicleToGroup(v, new_g)` (`:524-551`) is `CountVehicle(v, -1)`, the type
switch, `CountVehicle(v, +1)`:

- **train** ⇒ `SetTrainGroupID(v, new_g)` (`:765-787`), which walks the whole
  chain: `UpdateNumEngineGroup` for each engine-countable unit and sets
  `group_id` on *every* part, head included.
- **road / ship / aircraft** ⇒ `UpdateNumEngineGroup` when countable, then set
  `group_id` on the vehicle (and its articulated parts).

`UpdateTrainGroupID(v)` (`:793-807`) is the consist-edit counterpart: a front
engine keeps its own group, a free wagon chain drops to `DEFAULT_GROUP`, and the
new id is written to every part.

### 5.5 `CmdAddSharedVehicleGroup(id_g, type)` (`:626-650`)

For each primary vehicle of `type` already in `id_g`, add every vehicle sharing
its order list to `id_g`. Requires a *real* group id (not a pseudo-group).

### 5.6 `CmdRemoveAllVehiclesGroup(group_id)` (`:657-681`)

Every primary vehicle whose `group_id` is exactly this group is re-added to
`DEFAULT_GROUP` (children are *not* swept — `CmdDeleteGroup` handles them by
recursing).

### 5.7 `CmdSetGroupFlag(group_id, flag, value, recursive)` (`:718-756`)

Flag must be `ReplaceProtection` or `ReplaceWagonRemoval`; `SetGroupFlag`
(`:718-733`) sets/clears it and, when `recursive`, recurses into children.

`ReplaceProtection` is consumed by spec 38: it blocks the `ALL_GROUP` fallback
in `EngineReplacement`. `ReplaceWagonRemoval` overrides the company
`renew_keep_length` setting for vehicles in the group.

### 5.8 `CmdSetGroupLivery` — §4.

## 6. Our command surface

Eight commands, matching `group_cmd.h:38-45`, in `src/sim/commands/groups.ts`:

| ours | upstream |
|---|---|
| `group_create` | `CMD_CREATE_GROUP` |
| `group_delete` | `CMD_DELETE_GROUP` |
| `group_alter` | `CMD_ALTER_GROUP` (`mode: 'rename' \| 'parent'`) |
| `group_add_vehicle` | `CMD_ADD_VEHICLE_GROUP` |
| `group_add_shared` | `CMD_ADD_SHARED_VEHICLE_GROUP` |
| `group_remove_all` | `CMD_REMOVE_ALL_VEHICLES_GROUP` |
| `group_set_flag` | `CMD_SET_GROUP_FLAG` |
| `group_set_livery` | `CMD_SET_GROUP_LIVERY` |

Command surface 73 → **81**.

## 7. Determinism

Every group command is command-created, and the pinned replay corpus issues
none. The hash contribution is guarded on "differs from default" exactly like
spec 35 §9:

- the group table is hashed only when `groups.size > 0`;
- a vehicle's `groupId` is hashed only when it is not `DEFAULT_GROUP`.

So a run without group commands hashes byte-identically to pre-pX. Groups are
iterated in ascending id order (insertion order = id order, since ids are a
monotonic counter) so the hash is order-stable.

## 8. Deferrals

| upstream | why |
|---|---|
| `folded`, window invalidation, colourmap caches | presentation-only (NOSAVE upstream too) |
| `UpdateGroupChildren` (`:47-64`) | a save-load repair path for corrupt parents; our save stores parents and rebuilds children on load, so the bug it works around cannot occur |
| `OrderBackup::ClearGroup` | we have no order-backup pool |
| `RemoveAllGroupsForCompany` | single-company; nothing can trigger it until bankruptcy (GAP_CODE row 6) |
| `UpdateCompanyGroupLiveries` | needs the company-livery window (not built) |
| articulated-part iteration in `AddVehicleToGroup` | our RVs/ships/aircraft are single-unit |
