# Spec 31 — Build tools (tool-state machine + viewport placement)

Upstream `ref/openttd` @ `14ec60f2`. The build-tool layer lives in `src/app/tools/` (app-side, not sim). It turns pointer input over the 3D viewport into build commands, with drag selection, a green/red ghost, and cost/error feedback. Pure tile-geometry (`place.ts`) is unit-tested; the FSM + ghost + toolbar wiring is browser-tier.

## 1. Place methods — `tilesForDrag`

Ports `ViewportPlaceMethod` (`viewport_type.h:96-108`) + `VpSelectTilesWithMethod` (`viewport.cpp:3291-3450`) + `OrthogonalTileIterator` (`tilearea_type.h:168-215`). Our version works in **tile coordinates** (the app's `TilePicker` yields whole tiles), not pixel coordinates — sub-tile autorail sectoring (`GetAutorailHT`, `viewport.cpp:2636` + `table/autorail.h:62-79`) needs pixel-accurate picking and is deferred to B1 (drag-rail).

`PlaceMethod`:

| Ours | Upstream | Behaviour |
|---|---|---|
| `point` | HT_POINT | single tile at the start |
| `lineX` | VPM_FIX_Y (line along X) | vary x over [x0..x1], y fixed = y0 |
| `lineY` | VPM_FIX_X (line along Y) | vary y over [y0..y1], x fixed = x0 |
| `lineAuto` | VPM_X_OR_Y | pick axis by drag length: `|dy| < |dx|` → `lineX`, else `lineY` (tie → lineY, matching upstream's `<`) |
| `rect` | VPM_X_AND_Y | inclusive W×H box, row-major (y outer, x inner) |

`tilesForDrag(method, x0, y0, x1, y1): {x,y}[]`:
- **point** → `[{x0,y0}]`.
- **lineX** → for x from x0 to x1 (inclusive, step ±1): `{x, y0}`.
- **lineY** → for y from y0 to y1 (inclusive, step ±1): `{x0, y}`.
- **lineAuto** → compute `dx=|x1-x0|`, `dy=|y1-y0|`; if `dy < dx` behave as lineX else lineY (upstream `VpSelectTilesWithMethod` VPM_X_OR_Y: `if abs(sy-y) < abs(sx-x) { y = sy }`).
- **rect** → `minX=min(x0,x1)…maxX`, `minY…maxY`; emit row-major: outer `y` in [minY..maxY], inner `x` in [minX..maxX] (OrthogonalTileIterator order: `(minX,minY)→(maxX,minY)→(minX,minY+1)…`).

Optional `limit` (upstream VPM_*_LIMITED, `viewport.cpp:3332`: `limit = (sizelimit-1)` tiles) clamps the drag extent per axis; used later for the station spread / signal-drag caps.

## 2. Highlight styles

`HighLightStyle` (`tilehighlight_type.h:19-81`): HT_POINT (single), HT_RECT (area), HT_LINE|dir, HT_RAIL|dir. Our ghost renders the covered tile set from `tilesForDrag`; colour encodes validity (§4), not the upstream direction bits (U2b keeps it simple — a per-tile ghost, not a stretched selector sprite).

## 3. Tool-state machine — `Tool`

Active-tool enum + FSM in `tools/tool.ts`:

- State: `idle` (no tool) or an active tool `{ kind, method, opts }` where `kind` names the command family (`rail`/`rail_depot`/`signal`/`station`/`road`/`tram`/`road_depot`/`bay_stop`/`terraform`/`level`/`tree`/`clear`/`canal`/`lock`/`dock`/`airport`/`bridge`/`tunnel`), `method` ∈ PlaceMethod.
- `setTool(kind, opts)` — toolbar buttons call this; sets the active tool + method + cursor.
- Pointer flow over the viewport: `onPointerDown(tile)` records `dragStart`; `onPointerMove(tile)` recomputes `tilesForDrag(method, start, cur)` → ghost + running cost estimate; `onPointerUp(tile)` commits (§4).
- Cancel: Esc or right-click → clear active tool / abort drag (`idle`), hide ghost. Mirrors upstream `ResetObjectToPlace`.

## 4. Cost estimate + error feedback (dry-run)

Reuses the sim builders' `execute=false` path (returns `{ ok, cost, error? }` without mutating state — the DC_EXEC-less analog). No new command-layer flag.

- **Estimate (per move):** for each tile in the drag set, call the matching builder with `execute=false` on `sim.state`; sum `cost`, AND the `ok` flags. Ghost tile is green (`--go #3fd17a`) if `ok`, red (`--red #ff5c5c`) if not. Total cost shown near the cursor / in a cost label.
- **Commit (pointer-up):** submit one command per tile via `sim.commands.submit` (single-tile commands until the B-phases add faithful drag commands). If the whole set is invalid, show a red error window (pixel engine) with the first `error` string and submit nothing.
- **Determinism:** preview calls MUST pass `execute=false` (never mutate outside the command queue); only `commands.submit` mutates. The tool layer adds no hashed sim state.

## 5. Toolbars (U2b→U2d)

Main toolbar (`pix/toolbar_main.ts`) opens the build sub-toolbars and the existing HTML windows. Each build toolbar button calls `tool.setTool(kind, opts)`. Sub-toolbar specs (rail/road/land/water/air widget sets) are appended in later sections as those phases land, citing `rail_gui.cpp` / `road_gui.cpp` / `terraform_gui.cpp` / `dock_gui.cpp` / `airport_gui.cpp`.

## 6. Tests

`test/app/tools/place.test.ts` (pure): point=1 tile; lineX (2,5)→(6,5)=5 tiles in order; lineY vertical; lineAuto picks the longer axis (and tie→lineY); rect 2×3=6 tiles row-major; reversed drags normalise. Values from §1.

## 7. Drag commands (B1)

Faithful single-command drag builds over the existing single-tile builders. Ports the line-walk + "skip-and-succeed-if-any" semantics of `CmdBuildRailroadTrack` (`rail_cmd.cpp:873`), `CmdBuildLongRoad` (`road_cmd.cpp:966`), `CmdRemoveLongRoad` (`road_cmd.cpp:1063`) and `CmdBuildSignalTrack` (`rail_cmd.cpp:1255`). **Straight (X/Y-axis) lines only** — diagonal autorail lines (trackdir toggling every 2 steps, `_trackdelta`, `rail_cmd.cpp:804`) are a later refinement.

- **Line walk** (`straightLineTiles`): pick the dominant axis (`|dy| < |dx|` → horizontal), walk it inclusive, hold the other coordinate at the start. Matches the FSM's `lineAuto` tile set (§1) so the ghost equals what gets built.
- **Per-tile piece by axis**: rail track = `Track.X` (horizontal) / `Track.Y` (vertical); road bits = `RoadBits.X`=10 / `RoadBits.Y`=5. A single tile (start==end) uses the toolbar-selected piece.
- **Single cost + skip**: accumulate cost over buildable tiles; already-built/invalid tiles are skipped; the command succeeds (charges the total) iff at least one tile was placed (`had_success`).
- **Signals**: `build_signal_line` places a signal every `spacing` tiles along the derived track (density stride; upstream `signal_density` scales by `TILE_AXIAL/CORNER_DISTANCE`).
- **Commands**: `build_rail_line` / `remove_rail_line` / `build_long_road` (`tram:1` for tram) / `remove_long_road` / `build_signal_line` — one replay-log entry per drag, one cost. New command types, inert unless dragged → determinism snapshot unchanged.
- **FSM wiring**: rail / rail_remove / road / road_remove / tram / signal tools use `method: 'lineAuto'` + a `rectCommand` emitting the line command; `rectEstimate` walks the line dry-running each tile (`execute=false`) for the ghost colour + cost.

## 8. Generic demolish (B2)

`demolish` command — ports `CmdLandscapeClear` (`landscape.cpp:679`) + the per-type `ClearTile_*` procs. Dispatches by `GetTileType(tile)`:

- **Clear** → grass clear cost (`ClearTile_Clear`); **Trees** → clear + a town-rating drop (`RATING_TREE_DOWN_STEP`).
- **Railway** → remove every track present on the tile via `removeSingleRail` (refund each) (`ClearTile_Track`).
- **Road** → `roadBuilder.remove(all present bits)` (refund) (`ClearTile_Road`).
- **House** → `TownManager.clearHouseTile`: the local authority **refuses** when our rating with the nearest town is below the house removal penalty (`HOUSE_REMOVE_RATING_DECREASE`), else demolishes and drops the rating by it (`ClearTile_Town`, town_cmd.cpp:717). The rating change goes through `changeTownRating` directly (not the `vanillaTownsEnabled`-gated `applyConstructionRating`) — it's command-driven and absent from the replay corpus, so still determinism-safe.
- **Industry** → PROTECTED: no-op (`ClearTile_Industry` — industries can't be demolished normally).
- **Station / Water / Tunnel-bridge / Void** → no generic remover yet; must be removed with their own tool (later B-phases).

Area demolish = the FSM's `rect` drag calling `demolish` per tile. New command type, inert unless the demolish tool fires → determinism snapshot unchanged.

## 9. Land purchase + signs (B6)

**Signs** (`SignManager`, signs_cmd.cpp): free text markers `{ id, tile, text, owner }`. `place_sign {tile,text}` / `rename_sign {id,text}` / `remove_sign {id}`. Sign-list window (`ui/pix/window_signs.ts`) lists them.

**Land purchase** (`LandManager`, misc_cmd.cpp CmdPurchaseLandArea): a per-company tile claim. `buy_land {tile}` (charges PR_PURCHASE_LAND, blocks re-purchase) / `sell_land {tile}` (owner-checked, partial refund). Area buy = the FSM's rect drag.

Both live on `GameState` (`signs`, `land`) and are command-created → inert in the determinism replay corpus (snapshot byte-identical). FSM tools: `sign` (point), `buy_land` (rect); landscape toolbar buttons Sign / Buy land / Sign list. Save/load of signs + owned land is a persistence-layer follow-up.
