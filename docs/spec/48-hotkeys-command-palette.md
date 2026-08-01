# 48 — Hotkey registry + command palette (U2)

Upstream pin: OpenTTD 15.3 (`14ec60f2`). Sources:
`src/hotkeys.h`, `src/hotkeys.cpp`, `src/gfx_type.h:28-106` (`WindowKeyCodes`),
`src/window.cpp:2653-2700` (`HandleKeypress`), `src/main_gui.cpp:279-330,481-530`
(the `global` hotkey list), `src/toolbar_gui.cpp:2023-2160` (`maintoolbar`),
`src/terraform_gui.cpp:305-316,716-726`, `src/rail_gui.cpp:844-861`,
`src/road_gui.cpp:860-903`, `src/dock_gui.cpp:322-334`,
`src/airport_gui.cpp:196-202`.

The **command palette** has no upstream equivalent — it is a SOTA addition
(Roadmap v4 U2 / `docs/DESIGN_SPEC.md:53`). Only §6 is unported design; §1-§4
are a faithful port.

---

## 1. Keycode model (`gfx_type.h:28-106`)

A keycode is a `uint16`: a base code in the low bits OR'd with modifier bits.

```
WKC_SHIFT         = 0x8000
WKC_CTRL          = 0x4000
WKC_ALT           = 0x2000
WKC_META          = 0x1000
WKC_GLOBAL_HOTKEY = 0x0800   // fake bit marking a global binding
WKC_SPECIAL_KEYS  = SHIFT|CTRL|ALT|META|GLOBAL
```

Base codes (`gfx_type.h:40-106`), used verbatim:

| Code | Value | Code | Value | Code | Value |
|---|---|---|---|---|---|
| `WKC_NONE` | 0 | `WKC_LEFT` | 9 | `WKC_F12` | 44 |
| `WKC_ESC` | 1 | `WKC_UP` | 10 | `WKC_BACKQUOTE` | 45 |
| `WKC_BACKSPACE` | 2 | `WKC_RIGHT` | 11 | `WKC_PAUSE` | 46 |
| `WKC_INSERT` | 3 | `WKC_DOWN` | 12 | `WKC_NUM_DIV` | 138 |
| `WKC_DELETE` | 4 | `WKC_RETURN` | 13 | `WKC_NUM_MUL` | 139 |
| `WKC_PAGEUP` | 5 | `WKC_TAB` | 14 | `WKC_NUM_MINUS` | 140 |
| `WKC_PAGEDOWN` | 6 | `WKC_SPACE` | 32 | `WKC_NUM_PLUS` | 141 |
| `WKC_END` | 7 | `WKC_F1`…`WKC_F12` | 33…44 | `WKC_NUM_ENTER` | 142 |
| `WKC_HOME` | 8 | | | `WKC_NUM_DECIMAL` | 143 |

Punctuation: `SLASH` 144, `SEMICOLON` 145, `EQUALS` 146, `L_BRACKET` 147,
`BACKSLASH` 148, `R_BRACKET` 149, `SINGLEQUOTE` 150, `COMMA` 151, `PERIOD` 152,
`MINUS` 153. Letters and digits are their ASCII code, **upper-cased**
(`ParseCode`, `hotkeys.cpp:105-108`).

### 1.1 Browser event → keycode

Upstream gets a keycode from SDL; we derive it from `KeyboardEvent`. The
**physical** key (`event.code`) is authoritative, because `event.key` changes
under Shift (`Shift+1` yields `!`, `Shift+=` yields `+`) and under non-US
layouts, and every upstream binding is expressed physically. `event.key` is only
consulted as a fallback for codes we do not enumerate.

`KeyA`…`KeyZ` → `'A'`…`'Z'`; `Digit0`…`Digit9` → `'0'`…`'9'`; `F1`…`F12` →
`WKC_F1 + n − 1`; `Numpad*` → the `WKC_NUM_*` block; `Escape`/`Backspace`/…
→ their named codes; `Slash`/`Semicolon`/`Equal`/`BracketLeft`/`Backslash`/
`BracketRight`/`Quote`/`Comma`/`Period`/`Minus` → the punctuation block.
Modifier bits come from `ctrlKey`/`shiftKey`/`altKey`/`metaKey`. A press of a
bare modifier key resolves to `WKC_NONE` and never matches.

## 2. String form (`hotkeys.cpp:97-203`)

`ParseKeycode` splits on `+`, resolving each part through `_keycode_to_name`
(`:35-91`) or a single character; a part with a special-keys bit ORs a modifier,
otherwise it sets the base code, and a **second** base code is a parse error
(`:130-136`). `KeycodeToString` (`:163-202`) emits the modifiers in the fixed
order `GLOBAL, SHIFT, CTRL, ALT, META`, then the base name — so `CTRL+SHIFT+3`
normalises to `SHIFT+CTRL+3` on the way out. Multiple keycodes for one hotkey
join with `,` (`SaveKeycodes`, `:205-215`); we sort them by keycode first, since
upstream's source is a `std::set` and ours is an array.

We keep both directions (`parseKeycode` / `keycodeToString`) so a binding is
readable in storage and in the UI, and round-trips.

## 3. `HotkeyList` (`hotkeys.cpp:255-311`)

A hotkey is `{ name, num, keycodes:set }` — **a set**, so one action can have
several bindings (`Hotkey::AddKeycode`, `:246-250`). `CheckMatch` (`:301-311`)
returns the first hotkey whose set contains `keycode | WKC_GLOBAL_HOTKEY`, or —
when not restricted to globals — plain `keycode`. `Load` (`:269-284`) **clears**
an entry's defaults when the config names it, so a stored empty string means
"unbound", not "use the default".

Ours: `HotkeyRegistry` holds one flat list (we have no per-window hotkey lists;
see §4), persisted to `localStorage['ottd.hotkeys']` as
`{ [commandId]: "CTRL+K,F1" }`. Same clear-on-load rule: a key present in
storage replaces the defaults entirely, `""` unbinds. A malformed entry is
dropped and the default kept (the V5 mask policy).

## 4. Dispatch (`window.cpp:2653-2700`, `hotkeys.cpp:343-351`)

Upstream walks windows front-to-back, skipping `WC_MAIN_TOOLBAR`, and offers the
keycode to each window's own `HotkeyList`; unclaimed, it falls through to the
main toolbar, then to `HandleGlobalHotkeys`, which only matches keycodes carrying
`WKC_GLOBAL_HOTKEY`. Editbox focus short-circuits everything (`:2674-2681`).

We have no per-window hotkey lists — every binding in this port is global — so
the ladder collapses to:

1. If the **command palette** is open it owns the keyboard entirely (our analogue
   of `EditBoxInGlobalFocus`).
2. If the **hotkey capture** row is armed, the press is consumed as a binding.
3. Otherwise `registry.match(keycode)` runs that command.

`preventDefault` fires only on a match, so unbound keys still reach the camera's
WASD pan and the browser.

## 5. Default bindings

Ported names keep upstream's `Hotkey(...)` name so a future config import is
mechanical. `—` = deliberately unbound (either upstream binds nothing, or the key
collides with an older binding of ours; see §5.1).

### `maintoolbar` (`toolbar_gui.cpp:2118-2157`)

| Upstream name | Default | Our command |
|---|---|---|
| `pause` | `F1`, `PAUSE`, `SPACE`¹ | `game.pause` |
| `fastforward` | — | `game.speed` |
| `settings` | `F2` | `win.settings` |
| `saveload` | `F3`, `CTRL+S`¹ | `game.save` |
| `smallmap` | `F4`, `M` | `view.map` |
| `town_list` | `F5` | `win.towns` |
| `subsidies` | `F6` | `win.subsidies` |
| `station_list` | `F7` | `win.stations` |
| `finances` | `F8` | `win.finances` |
| `companies` | `F9` | `win.company` |
| `graphs` | `F10` | `win.graphs` |
| `league` | `F11` | `win.costats` |
| `industry_list` | `F12` | `win.industries` |
| `train_list` | `SHIFT+F1` | `win.fleet`² |
| `zoomin` | `NUM_PLUS`, `EQUALS`, `SHIFT+F5` | `view.zoomIn` |
| `zoomout` | `NUM_MINUS`, `MINUS`, `SHIFT+F6` | `view.zoomOut` |
| `build_rail` | `SHIFT+F7` | `build.rail` |
| `build_road` | `SHIFT+F8` | `build.road` |
| `build_docks` | `SHIFT+F9` | `build.water` |
| `build_airport` | `SHIFT+F10` | `build.air` |
| `build_trees` | `SHIFT+F11` | `tool.tree` |
| `terraform` | `L` | `build.land` |
| `sign_list` | — | `win.signs` |
| `land_info` | — | `win.landinfo` |

¹ our addition, kept from the pre-U2 keyboard handling.
² upstream has four per-type lists (`SHIFT+F1..F4`); our vehicle list is one
window with a type filter, so only `train_list` maps. Per-type lists land with
U4's vehicle windows.

### `global` (`main_gui.cpp:481-524`)

| Upstream name | Default | Our command |
|---|---|---|
| `transparency_signs`…`transparency_loading` | `CTRL+1`…`CTRL+9` | `transparency.0`…`.8` |
| `invisibility_signs`…`invisibility_catenary` | `CTRL+SHIFT+1`…`CTRL+SHIFT+8` | `invisibility.0`…`.7` |
| `transparency_toolbar` | `CTRL+X` | `view.transparency` |
| `toggle_transparency` | `X` | `view.transparencyReset` |
| `reset_object_to_place` | `ESC` | `tool.cancel` |
| `delete_windows` | `DEL` | `win.closeAll` |

`TO_TEXT` (index 8) has no invisibility binding, matching
`transparency_gui.cpp:62`.

### Build tools (`rail_gui.cpp:848-861`, `terraform_gui.cpp:309-316`, `dock_gui.cpp:326-333`)

Upstream scopes these to the open toolbar window. We have no per-window lists, so
they are global commands that **set a tool on the FSM** (§7). Digits follow
`rail_gui`'s numbering; the terraform letters are ours (§5.1).

| Command | Default | Tool |
|---|---|---|
| `tool.railX` | `1` | `rail {track:0}` |
| `tool.railY` | `2` | `rail {track:1}` |
| `tool.railDepot` | `3` | `rail_depot {dir:2}` |
| `tool.railRemove` | `4` | `rail_remove {track:0}` |
| `tool.terraformUp` | `T` | `terraform {up:1}` |
| `tool.terraformDown` | `G` | `terraform {up:0}` |
| `tool.tree` | `SHIFT+F11` | `tree` |
| `tool.clear` | `D` (`dynamite`) | `clear` |

### Ours (no upstream equivalent)

| Command | Default |
|---|---|
| `ui.palette` (command palette) | `CTRL+K` |
| `win.hotkeys` (rebinding window) | — |
| `view.rotateCCW` / `view.rotateCW` | `Q` / `E` |
| `view.iso` | `I` |
| `view.perf` | `P` |
| `view.postfx` | `O` |
| `view.retro` | `R` |
| `view.labels` | — |
| `debug.demoLine` / `debug.coverage` | `5` / `6` |

### 5.1 Documented collisions with upstream

Our camera predates the port: `Q`/`E` rotate and `WASD` pans. Upstream's
terraform toolbar binds `Q` lower / `W` raise / `E` level, and its `global` list
binds `C`/`Z` to centre-view. Those five would all shadow live camera controls,
so terraform keeps the pre-U2 `T`/`G` pair and centre-view is left unbound. Every
one of them is rebindable, so the upstream layout is reachable by choice rather
than by default.

## 6. Command palette (SOTA — no upstream source)

A registry of `{ id, title, category, run, keywords? }` over exactly the same
command objects the hotkey registry binds, so anything with a hotkey is in the
palette and vice versa.

**Matching** is a case-insensitive subsequence over `"<category> <title>"` plus
`keywords`. `fuzzyScore` returns `null` for a non-match, else a score built from:

- `+12` per character matched at a word boundary (index 0, or after a space/`.`/`/`),
- `+6` per character contiguous with the previous match,
- `+2` otherwise,
- `−1` per character skipped before the first match (earliness), floored at `−20`,
- `−1` per character skipped *between* two matches, floored at `−4` per gap,
- `+8` when the whole query appears as a substring of the title.

The per-gap penalty is what separates a prefix from a scattered match: without
it, `"rail"` against *"Restore all invisible layers"* lands on four word
boundaries and scores exactly as high as against *"Rail construction"*.

Ranking is by score descending, then title ascending — total and deterministic,
so the oracle can pin an exact order. An empty query lists every command in
registration order (categories stay grouped).

**State** is `{ query, index }`, and `paletteKey` is a pure transition:
`Escape` closes, `ArrowDown`/`ArrowUp` move the selection (clamped, no wrap —
the list is filtered live and wrapping past a shrinking list is disorienting),
`Enter` executes the selected result, `Backspace` trims the query, and any single
printable character appends. Any query edit resets `index` to 0.

## 7. Tool-FSM routing

Before U2, `main.ts` bound `1`-`4`/`T`/`G`/`B`/`X` to *direct*
`sim.commands.submit` calls at the picked tile — bypassing `ToolController`, so
those builds had no ghost, no cost estimate, no drag, and no error window. U2
deletes that listener: every tool command now calls `setTool`, and the existing
pointer handlers drive the placement. The acceptance test is structural — no
`keydown` path in `src/app` may reach `commands.submit`.

## 8. Rebinding window

`win.hotkeys` lists every command as `category · title · binding`, sorted by
category then title. Clicking a row arms capture: the next keypress becomes the
binding (`Escape` cancels, `Delete` unbinds). A capture that would duplicate an
existing binding is still accepted — upstream's config permits duplicates, and
`CheckMatch` resolves them first-wins — but the window flags the loser, since a
shadowed binding is otherwise invisible.
