# 99 — Scenario editor completion (Q8)

Upstream: `ref/openttd` @ 15.3, commit `14ec60f2` (PROVENANCE.md).

**More of this existed than the plan assumed.** E3 shipped editor mode with
free construction, hand-placed towns and industries, the terraform/clear/tree
tools and an editor toolbar; S6 added the scenario-only decorations. Auditing
before writing found four real gaps, and this spec is only those.

---

## §1 — House placement

Upstream restricts `CmdPlaceHouse` to the scenario editor, and the reason is
structural rather than a policy choice: a house placed outside a town's growth
loop has no `Town` to belong to, and `numHouses`, the population, the zone
radius and every per-town statistic read that link.

Ours attaches the house to the **nearest town** and refuses when there is
none — inventing a town would be worse, and leaving the link null would break
every counter that follows it.

Unlike `tryBuildHouse` it does not consult zone, year or climate. The editor is
exactly where a designer overrides those deliberately.

---

## §2 — Rivers

`WaterClass` (water_map.h:39-44) distinguishes `Sea`, `Canal`, `River` and
`Invalid`. The editor paints **`River`**, and the difference is not cosmetic: a
canal is *owned* — its owner paid for it and can be charged to remove it —
while a river belongs to nobody. Writing a canal would look identical on screen
and behave wrong the first time anyone tried to remove one.

The tool is a `lineAuto` drag rather than a point brush, because a river is a
line and painting one tile at a time would be unusable for the thing the tool
exists to draw.

---

## §3 — The start year

`_settings_game.game_creation.starting_year` — what a scenario exists to set.

It moves the **calendar**, not anything's age: a scenario says when play
begins, and vehicles or towns the designer placed are not retroactively aged to
match. `TownManager.currentYear` moves with it because house availability reads
the year.

The toolbar steps in decades. A scenario's start year is a broad choice, and
stepping by one would take fifty clicks to move a useful distance.

---

## §4 — Scenario save, and playing from one

Two flags, and the distinction between them is the whole feature:

| Flag | Means |
|---|---|
| `editorMode` | the editor is open *right now* |
| `isScenario` | this file is a designed starting position |

A scenario is still a scenario after the editor closes, and a player loading
one wants a fresh game rather than someone's editing session. So
`playScenario`:

- closes the editor,
- **clears** `isScenario` — the result is a game, not a scenario,
- restores the standard opening finances (company_cmd.cpp:617-619), because the
  designer's session balance is not the player's start,
- and keeps the map, towns, industries, decorations and start year exactly as
  saved, which is the point of a scenario.

`saveScenarioToFile` sets the flag before serialising and **restores its
previous value** afterwards rather than clearing it — a designer who saves and
keeps editing is still editing, and the case that looks identical and is not is
saving a scenario that was itself loaded as one.

The load path sniffs `isScenarioSave` and routes accordingly, so an ordinary
save still resumes exactly as before.

---

## §5 — Determinism

Every editor action is a command, and the corpus contains none of them. The
new fields are optional in the save (absent = not a scenario), so pre-Q8 saves
load unchanged and no version bump is needed.
