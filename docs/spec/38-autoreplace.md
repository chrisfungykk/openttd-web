# 38 — Autoreplace / autorenew

Upstream: `ref/openttd` @ 15.3 (`14ec60f2`). Covers `docs/GAP_CODE.md` v2 backlog
**row 5** (autoreplace, `autoreplace_cmd.cpp`) and unblocks `GAP_SCREENS.md`
row 18 (`WC_REPLACE_VEHICLE`). Builds on spec 37 (groups) — the renew list is
keyed by **(from-engine, group)**, so it cannot exist without groups.

Sources:

| file | what |
|---|---|
| `src/autoreplace_base.h:33-44` | `EngineRenew` (from, to, next, group_id, replace_when_old) |
| `src/autoreplace.cpp:26-35` | `GetEngineReplacement` — the (from, group) lookup |
| `src/autoreplace.cpp:42-53` | `RemoveAllEngineReplacement` |
| `src/autoreplace.cpp:64-84` | `EngineReplacement` — the ALL_GROUP fallback + `replace_when_old` resolution |
| `src/autoreplace.cpp:96-116` | `AddEngineReplacement` |
| `src/autoreplace.cpp:126-150` | `RemoveEngineReplacement` |
| `src/autoreplace_func.h:31-99` | the per-company inline wrappers |
| `src/autoreplace_cmd.cpp:46-57` | `EnginesHaveCargoInCommon` |
| `src/autoreplace_cmd.cpp:60-101` | `CheckAutoreplaceValidity` |
| `src/autoreplace_cmd.cpp:231-271` | `GetNewCargoTypeForReplace` |
| `src/autoreplace_cmd.cpp:281-317` | `GetNewEngineType` |
| `src/autoreplace_cmd.cpp:320-384` | `BuildReplacementVehicle` |
| `src/autoreplace_cmd.cpp:525-737` | `ReplaceChain` |
| `src/autoreplace_cmd.cpp:739-822` | `CmdAutoreplaceVehicle` |
| `src/autoreplace_cmd.cpp:827-869` | `CmdSetAutoReplace` |
| `src/vehicle.cpp:156-172` | `Vehicle::NeedsAutorenewing` |
| `src/vehicle.cpp:1040-1070` | the depot-visit trigger + the `engine_renew_money` bracket |
| `src/engine.cpp:1246-1280` | `IsEngineBuildable` |
| `src/table/settings/company_settings.ini:51-88` | `engine_renew` (true), `engine_renew_months` (6, −12..12), `engine_renew_money` (100000), `renew_keep_length` (false) |

---

## 1. The renew list (`autoreplace_base.h:33-44`)

Per company, a singly-linked list of rules:

```
EngineRenew { from: EngineID, to: EngineID, group_id: GroupID, replace_when_old: bool }
```

The key is the **pair** (`from`, `group_id`) — one rule per engine per group.
`group_id` may be a real group, `DEFAULT_GROUP` or `ALL_GROUP`.

### `GetEngineReplacement(erl, engine, group)` (`autoreplace.cpp:26-35`)

Walk the list; match when `er->from == engine` **and**
`GroupIsInGroup(group, er->group_id)` — i.e. a rule on a parent group also
covers its children (spec 37 §5.3).

### `EngineReplacement(erl, engine, group, &replace_when_old)` (`:64-84`)

1. Look up (`engine`, `group`).
2. **ALL_GROUP fallback** (`:67`): when nothing matched *and* the group is
   `DEFAULT_GROUP`, or is a real group **without** `GroupFlag::ReplaceProtection`,
   retry the lookup against `ALL_GROUP`. `ReplaceProtection` is exactly what
   opts a group out of the global rule.
3. `replace_when_old` resolution (`:71-82`):
   - no rule ⇒ `false`;
   - `er->to == engine` (replace with the same model) ⇒ **forced `true`** —
     renewing in place only ever happens when old;
   - otherwise the rule's own flag.
4. Returns `er->to`, or invalid.

### `AddEngineReplacement` (`:96-116`)

If a rule for (`from`, `group`) already exists, overwrite its `to` and
`replace_when_old`; else prepend a new one (`:112` — insert at the head, so the
list is newest-first).

### `RemoveEngineReplacement` (`:126-150`)

Delete the first node with `er->from == engine` **and an exact
`er->group_id == group`** — note this is exact equality, not `GroupIsInGroup`,
unlike the lookup. Errors when nothing matched.

## 2. `CheckAutoreplaceValidity(from, to)` (`autoreplace_cmd.cpp:60-101`)

Guards, in order:

1. `IsEngineBuildable(to, type)` (`engine.cpp:1246-1280`) — same vehicle type,
   available to the company, and (train) a compatible rail type / (road) a
   powered road type.
2. **Train** (`:72-79`): the two rail types must share a compatible set, **and**
   wagon-ness must match (`RAILVEH_WAGON == RAILVEH_WAGON`) — you cannot replace
   a wagon with an engine or vice versa.
3. **Road** (`:82-88`): compatible road types, and the tram flag must match.
4. **Aircraft** (`:90-93`): the `AIR_CTOL` bit must match — no plane↔helicopter.
5. `EnginesHaveCargoInCommon(from, to)` (`:46-57`): the union refit masks must
   intersect, **or** either mask is empty (an engine with no capacity replaces
   anything).

## 3. `GetNewEngineType(v, always_replace)` (`autoreplace_cmd.cpp:281-317`)

```
e = EngineReplacement(company, v->engine_type, v->group_id, &replace_when_old)
if (!always_replace && replace_when_old && !v->NeedsAutorenewing(c, false)) e = invalid
if (e valid && IsEngineBuildable(e)) return e            // autoreplace wins
if (v->NeedsAutorenewing(c)) e = v->engine_type           // else autorenew in place
if (e invalid || IsEngineBuildable(e)) return e
return ERROR_VEHICLE_NOT_AVAILABLE
```

Read: an explicit replacement takes precedence; a "when old" rule only fires
once the vehicle *is* old; failing both, plain autorenew rebuilds the same
engine when the company's renew setting says so.

### `NeedsAutorenewing(c, use_renew_setting=true)` (`vehicle.cpp:156-172`)

```
if (use_renew_setting && !c->settings.engine_renew) return false
if (age - max_age < engine_renew_months * 30)        return false
if (train && !IsEngine())                            return false   // only engines renew
return true
```

`engine_renew_months` is signed (−12..12, default **6**): negative renews that
many months *before* `max_age`, positive that many after. `max_age` is
`lifelength × DAYS_IN_LEAP_YEAR` (engine.cpp:445) — already ported in
`TrainManager.maxAgeDays`.

## 4. Cargo for the replacement — `GetNewCargoTypeForReplace` (`:231-271`)

1. New engine's union refit mask empty ⇒ `NO_REFIT` (nothing to carry).
2. Old vehicle carries **mixed** cargoes: if the new engine's *default* cargoes
   already cover that set ⇒ `NO_REFIT`; else **invalid** — mixed cargo cannot be
   refitted automatically.
3. Old vehicle carries nothing: non-train, or not part of a chain ⇒ `NO_REFIT`;
   for a train, scan the consist for a carried cargo the new engine can take and
   refit to that, else `NO_REFIT`.
4. Otherwise: the cargo must be in the new engine's available mask (else
   invalid), and any refit order in the vehicle's order list must survive
   (`VerifyAutoreplaceRefitForOrders`, `:182-203`); then refit to it.

## 5. Executing a replacement

`BuildReplacementVehicle` (`:320-384`): pick the engine, pick the cargo, build
the new vehicle (with `DoCommandFlag::AutoReplace`), refit it, and copy the
"flipped" flag for trains.

`CmdAutoreplaceVehicle` (`:739-822`) is the whole-consist driver:

1. Not crashed; a train must not be an articulated/rear-dual part; the whole
   chain must be in a depot (`IsChainInDepot`).
2. `wagon_removal` = the company's `renew_keep_length`, **overridden by the
   vehicle's group's `ReplaceWagonRemoval` flag** when it is in a real group
   (`:768-771`).
3. Dry run: `GetNewEngineType(w, always=false)` over the chain — bail out early
   when nothing would change (`any_replacements`).
4. Stop the vehicle if it was running, replace the chain (test pass then execute
   pass, with the RNG seeds saved/restored around the test so callbacks do not
   desync), restart it.
5. Nothing changed ⇒ `STR_ERROR_AUTOREPLACE_NOTHING_TO_DO`.

The depot-visit trigger (`vehicle.cpp:1040-1070`) brackets the command with
`engine_renew_money` (default 100000): the money is subtracted before and added
back after, so the replacement only proceeds while the company can afford that
reserve.

## 6. `CmdSetAutoReplace(id_g, old_engine, new_engine, when_old)` (`:827-869`)

1. The group must be a real owned group, `ALL_GROUP` or `DEFAULT_GROUP`.
2. `old_engine` must be valid; a real group's `vehicle_type` must match the
   engine's type.
3. `new_engine` valid ⇒ `CheckAutoreplaceValidity` then `AddEngineReplacement`;
   `new_engine` invalid ⇒ `RemoveEngineReplacement` (this is how the GUI clears
   a rule).
4. `GroupStatistics::UpdateAutoreplace` (spec 37 §3).

## 7. Our surface

`src/sim/autoreplace.ts` (pure) + two commands in
`src/sim/commands/autoreplace.ts`:

| ours | upstream |
|---|---|
| `autoreplace_set` | `CMD_SET_AUTOREPLACE` |
| `autoreplace_vehicle` | `CMD_AUTOREPLACE_VEHICLE` (manual "replace now" from the depot) |

Company autoreplace settings ride `AutoreplaceManager`: `engineRenew` (default
**false** here, not upstream's true — see §9), `engineRenewMonths` (6),
`engineRenewMoney` (100000), `renewKeepLength` (false, shared with
`GroupManager.renewKeepLength` per spec 37 §5.1).

Command surface 81 → **83**.

## 8. Determinism

Both commands are command-created, and the rule list is empty in the pinned
corpus. The hash contribution is guarded on non-emptiness:

- the rule list is hashed only when it has entries, walked in list order
  (newest-first, exactly as upstream's prepend produces);
- the per-company settings are hashed only when they differ from the defaults.

The legacy P11d `TrainManager.autoreplace` engine→engine map is re-expressed as
an `ALL_GROUP` rule so its existing behaviour and tests are unchanged, and the
old map is gone — one code path, not two.

## 9. Deferrals

| upstream | why / what we do instead |
|---|---|
| `ReplaceChain` wagon-removal length arithmetic (`:585-620`) | needs per-part `cached_veh_length` + the mammoth-train setting; we replace parts in place (the consist keeps its part count), which is the `wagon_removal = false` outcome. `ReplaceWagonRemoval` is still stored and reported. |
| `engine_renew` default `true` | upstream defaults it on; we default **off** so the pinned corpus is untouched. Flipping it is a one-line company setting. |
| `SavedRandomSeeds` around the test pass (`:797-806`) | our replacement draws no RNG, so there is nothing to restore. |
| `GetBestFittingSubType` | we have no NewGRF cargo subtypes. |
| `VerifyAutoreplaceRefitForOrders` (`:182-203`) | our orders carry no refit field yet (GAP_CODE row 7). The `GetNewCargoTypeForReplace` branch that consults it is ported without that clause and the omission is noted here. |
| `AdviceType::AutorenewFailed` news | needs the advice-news channel; the failure is reported through the command result instead. |
