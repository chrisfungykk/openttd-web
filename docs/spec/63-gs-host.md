# 63 — Game-script host: goals, story book, league tables (P3)

Upstream pin: OpenTTD 15.3 (`14ec60f2`). Sources:
`src/goal_type.h:15-38` (`GoalQuestionType`, `GoalType`, button count),
`src/goal_base.h:22-42` (`Goal`), `src/goal.cpp:60-107` (`CmdCreateGoal`),
`:109-136` (`CmdRemoveGoal`), `:138-158` (`CmdSetGoalDestination`),
`:160-241` (text / progress / completed), `:243-320` (`CmdGoalQuestion`,
`CmdGoalQuestionAnswer`),
`src/story_base.h:31-40` (`StoryPageElementType`), `:42-60`
(`StoryPageButtonFlags`), `:167-180` (`StoryPage`),
`src/story.cpp:200-460` (the page/element commands),
`src/league_base.h:30-70` (`LeagueTableElement`, `LeagueTable`),
`src/league_cmd.cpp:40-170` (the table commands),
`src/goal_gui.cpp`, `src/story_gui.cpp`, `src/league_gui.cpp` (the windows).

P3. GAP_CODE catalogues goals, story pages and league tables as "GS-only" — the
commands exist upstream purely so a *game script* can call them, and we have no
script host. P3 builds the host-side state and its three windows, so a script
(or, for now, the console and the QA driver) can post a goal, a story page or a
league update and see it rendered.

The scripting *language* is not in scope. What P3 provides is the API surface
those commands form, as a deterministic, saveable part of the sim.

---

## 1. Goals (`goal_base.h:22-42`, `goal.cpp:60-241`)

```
Goal { company, type, dst, text, progress, completed }
```

`company` is `INVALID_COMPANY` for a **global** goal — one every company sees —
and a company id for a private one. That single field is what makes the goal
list per-company without a second collection.

`GoalType` (`goal_type.h:26-34`) says what `dst` refers to:

```
GT_NONE 0   GT_TILE 1   GT_INDUSTRY 2   GT_TOWN 3   GT_COMPANY 4   GT_STORY_PAGE 5
```

`IsValidGoalDestination` rejects a `dst` that does not resolve — a goal pointing
at a demolished industry is refused rather than left dangling — so the
destination is validated on **create** and again on every `SetGoalDestination`.

The commands are deliberately granular: text, progress and completion are three
separate commands, because a script updates progress far more often than it
rewrites the goal.

## 2. Goal questions (`goal.cpp:243-320`)

A question is a modal with up to `GOAL_QUESTION_BUTTON_COUNT = 18` buttons
(`goal_type.h:15`), selected by a **bitmask**:

```
CmdGoalQuestion(uniqueid, target, is_client, button_mask, type, text)
```

- `type` is `GQT_QUESTION` / `INFORMATION` / `WARNING` / `ERROR`
  (`goal_type.h:17-23`), which chooses the icon and, upstream, the sound;
- `button_mask` has one bit per available button, so a question offering
  "Yes"/"No" sets two bits rather than carrying a list;
- **at least one bit must be set** — a question with no buttons could never be
  dismissed, so it is refused;
- the answer comes back as `CmdGoalQuestionAnswer(uniqueid, button)`, and the
  button must be one the mask actually offered.

`uniqueid` is the script's own handle, not ours: the answer is routed back by
it, so the host stores it verbatim.

## 3. Story pages (`story_base.h:31-180`, `story.cpp:200-460`)

A story page is a titled, dated container of **elements**:

```
SPET_TEXT 0   SPET_LOCATION 1   SPET_GOAL 2
SPET_BUTTON_PUSH 3   SPET_BUTTON_TILE 4   SPET_BUTTON_VEHICLE 5
```

`SPET_LOCATION` carries a tile and scrolls the viewport to it; `SPET_GOAL`
references a goal by id and renders its current text, so a story page stays in
step with a goal it points at. The three button types differ in what they ask
for: a push button fires immediately, the other two put the player into a
select-a-tile or select-a-vehicle mode and fire with what was chosen.

Pages carry a `sort_value` that increases with every page created — the display
order is *creation* order, not id order, so a page removed and recreated moves
to the end. `company` works as it does for goals: invalid = global.

Element ids are pool-wide, not per-page, which is why
`CmdRemoveStoryPageElement` takes only the element id.

## 4. League tables (`league_base.h:30-70`, `league_cmd.cpp:40-170`)

```
LeagueTable   { title, header, footer }
LeagueTableElement { table, rating, company, text, score, link }
```

Elements are sorted by `rating`, **higher first**, and that is the only ordering
rule — the score string is display-only, so a script can show "£1.2M" while
sorting on the raw number. `company` is optional and only selects the colour
blob. `link` is a `(type, target)` pair that makes a row clickable, validated by
`IsValidLink` so a link to a removed town is refused.

The commands are again granular: `UpdateLeagueTableElementData` rewrites the
text/company/link, `UpdateLeagueTableElementScore` the rating and score. A
script updating a scoreboard every month touches only the second.

## 5. The host

`src/sim/gs_host.ts` holds the three pools with their own id allocators, keeps
them deterministic (ascending-id iteration, no RNG), and is hashed and saved
only when non-empty — so a game with no script is byte-identical to one before
P3.

Windows: a goals list (global + this company's, with progress and a
click-to-scroll destination), a story book (pages in `sort_value` order with
their elements), and a league table view.

## 6. Deferred, documented

- **The script language.** Upstream embeds Squirrel; we expose the host API and
  drive it from the console and the QA harness. A JS-sandbox script host is its
  own phase.
- **`EncodedString`.** Upstream strings are string-ids with parameters, resolved
  at display time; ours are plain strings, so a script cannot use the built-in
  string table's formatting.
- **Story page buttons' select modes.** The button elements are stored and
  rendered, and a push button fires its callback, but the tile/vehicle select
  modes need a tool-FSM mode that reports back to the host.
- **Goal question sounds** and the modal's exact upstream layout.
- **`CmdCompanyCtrl` from a script**, and the rest of the AI/GS control surface.
