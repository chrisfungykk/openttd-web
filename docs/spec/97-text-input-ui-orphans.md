# 97 — Text input, rename dialogs, console, and the UI orphan sweep (Q6)

Upstream: `ref/openttd` @ 15.3, commit `14ec60f2` (PROVENANCE.md).

K2 shipped eight `rename_*` commands with no way to reach them. The console
engine (`src/sim/console.ts`) has no window. The settings-tree search box is
"driven by the *keyboard* rather than a text widget the pix engine has" — its
own comment.

All three are the same missing thing: **the UI has never had a text-input
widget**. §1-§3 build it, §4 spends it on the rename family and the console,
and §5 is the rest of the sweep.

---

## §1 — `Textbuf`: the byte/char accounting

`textbuf_type.h:30-83`. The field set at this pin is `afilter`, `max_bytes`,
`max_chars`, `chars`, `pixels`, `caret`, `caretpos`, `caretxoffs`, `markpos`,
`markend`, `markxoffs`, `marklength`, and a private `buf`.

**There is no `bytes` field** — byte length is `buf.size()`. And `chars` counts
characters **including the terminating NUL**, which is why every bound below
reads `+ 1` or `- 1` where you would not expect it.

`InsertChar` (textbuf.cpp:128-144):

```cpp
bool Textbuf::InsertChar(char32_t key)
{
    auto [src, len] = EncodeUtf8(key);
    if (this->buf.size() + len < this->max_bytes && this->chars + 1 <= this->max_chars) {
        this->buf.insert(this->caretpos, src, len);
        this->chars++;
        this->caretpos += len;
        ...
        return true;
    }
    return false;
}
```

Two independent limits, tested with **different comparisons**: bytes use `<`
(because `max_bytes` includes the NUL) and chars use `<=`. A UTF-8 character
costs 1 char and 1-4 bytes, so a name can hit either ceiling first.

`DeleteChar` (textbuf.cpp:51-107) is where the split really shows. Byte
offsets (`caretpos`, `start`, `len`, `buf.erase`) and the character counter are
maintained separately, and the counter is decremented by
`Utf8StringLength(...)` over the erased *byte* slice — except in the single
non-word backspace case, which is known to be exactly one code point and uses
`this->chars--`.

`Ctrl` widens both directions to a word (`ITER_WORD`), and `CanDelChar` gates
on whether there is anything in that direction at all.

`HandleKeyPress` (textbuf.cpp:475-514) is the whole keyboard contract:

| Key | Result |
|---|---|
| Esc | `HKPR_CANCEL` |
| Return / NumEnter | `HKPR_CONFIRM` |
| Ctrl+V, Shift+Ins | insert clipboard |
| Ctrl+U | delete all |
| Backspace / Delete (± Ctrl) | `DeleteChar` |
| arrows / Home / End | `MovePos` |
| a valid character | `InsertChar` |
| anything else | `HKPR_NOT_HANDLED` |

`Assign` (:420-437) truncates twice — first to `max_bytes - 1` via
`StrMakeValid`, then to `max_chars - 1` by walking the string — because a
byte-truncation can land mid-character.

---

## §2 — `QueryString` and the widget contract

`querystring_gui.h:20-50`: a `Textbuf` plus `caption`, `ok_button`,
`cancel_button`, `orig` and `handled`. The button fields carry sentinels:

```
ACTION_NOTHING  = -1
ACTION_DESELECT = -2   (the cancel_button default)
ACTION_CLEAR    = -3
```

`Window::HandleEditBoxKey` (window.cpp:2564-2629) turns a `Textbuf` result into
window behaviour: `HKPR_CONFIRM` synthesises a click on `ok_button`,
`HKPR_CANCEL` on `cancel_button`, and a **negative** button value instead runs
the sentinel action — `ACTION_DESELECT` unfocuses, `ACTION_CLEAR` empties a
non-empty box or unfocuses an already-empty one.

That last rule is worth keeping: Esc in a filled box clears it, Esc in an empty
box leaves it.

---

## §3 — `ShowQueryString` (misc_gui.cpp:1064)

```cpp
void ShowQueryString(std::string_view str, StringID caption, uint maxsize, Window *parent,
                     CharSetFilter afilter, QueryStringFlags flags)
{
    CloseWindowByClass(WC_QUERY_STRING);
    new QueryStringWindow(str, caption,
        (flags.Test(QueryStringFlag::LengthIsInChars) ? MAX_CHAR_LENGTH : 1) * maxsize,
        maxsize, _query_string_desc, parent, afilter, flags);
}
```

**`maxsize` means chars or bytes depending on a flag**, and when it means chars
the byte cap is `MAX_CHAR_LENGTH × maxsize`. Every rename site passes
`LengthIsInChars`, so their `MAX_LENGTH_*_CHARS` constants are character
counts — which matters because our `isValidVehicleName`-style checks currently
count JS string units.

`QueryStringFlag` (textbuf_gui.h:18-25): `AcceptUnchanged`, `EnableDefault`,
`LengthIsInChars`, `EnableMove`.

Dispatch (`QueryStringWindow::OnClick`, misc_gui.cpp:950-979) uses deliberate
C++ fallthrough: `DEFAULT` → `DeleteAll()` then falls into `OK` → `OnOk()` then
falls into `CANCEL` → `Close()`. So "Default" means *clear and confirm*, not
"restore the original".

`OnOk` (:940-948) fires `parent->OnQueryTextFinished(text)` only if the text
changed or `AcceptUnchanged` is set, and marks `handled`. `Close` (:1011-1025)
calls `OnQueryTextFinished(std::nullopt)` when `!handled` — so **cancel is an
explicit callback**, not merely an absence.

---

## §4 — The rename family

Every call site, from the grep:

| Window | Caption | Max | Command |
|---|---|---|---|
| station view | `STR_STATION_VIEW_EDIT_STATION_SIGN` | `MAX_LENGTH_STATION_NAME_CHARS` | `CMD_RENAME_STATION` |
| waypoint view | `STR_WAYPOINT_VIEW_EDIT_WAYPOINT_SIGN` | `MAX_LENGTH_STATION_NAME_CHARS` | `CMD_RENAME_WAYPOINT` |
| town view | `STR_TOWN_VIEW_RENAME_TOWN_BUTTON` | `MAX_LENGTH_TOWN_NAME_CHARS` | `CMD_RENAME_TOWN` |
| depot | `STR_DEPOT_RENAME_DEPOT_CAPTION` | `MAX_LENGTH_DEPOT_NAME_CHARS` | `CMD_RENAME_DEPOT` |
| build-vehicle | `STR_QUERY_RENAME_TRAIN_TYPE_CAPTION` + type | `MAX_LENGTH_ENGINE_NAME_CHARS` | `CMD_RENAME_ENGINE` |
| vehicle view | `STR_QUERY_RENAME_TRAIN_CAPTION` + type | `MAX_LENGTH_VEHICLE_NAME_CHARS` | `CMD_RENAME_VEHICLE` |
| company view | `STR_COMPANY_VIEW_COMPANY_NAME_QUERY_CAPTION` | `MAX_LENGTH_COMPANY_NAME_CHARS` | `CMD_RENAME_COMPANY` |
| company view | `STR_COMPANY_VIEW_PRESIDENT_S_NAME_QUERY_CAPTION` | `MAX_LENGTH_PRESIDENT_NAME_CHARS` | `CMD_RENAME_PRESIDENT` |
| group list | `STR_GROUP_RENAME_CAPTION` | `MAX_LENGTH_GROUP_NAME_CHARS` | `CMD_ALTER_GROUP` |

All pass `{EnableDefault, LengthIsInChars}`; station and waypoint add
`EnableMove` (a second button that re-places the sign, dispatching
`CMD_MOVE_STATION_NAME`).

**Signs are the outlier and must not be folded in.** `signs_gui.cpp` runs its
own window with an inline editbox, and its rename helper treats *empty text as
deletion* (:384-389):

```cpp
static bool RenameSign(SignID index, std::string_view text)
{
    bool remove = text.empty();
    Command<CMD_RENAME_SIGN>::Post(remove ? STR_ERROR_CAN_T_DELETE_SIGN : STR_ERROR_CAN_T_CHANGE_SIGN_NAME, ...);
    return remove;
}
```

Routing signs through the shared dialog would turn "clear the name" into
"delete the sign" for everything else, or lose the deletion for signs.

---

## §5 — The console window

`IConsoleWindow` (console_gui.cpp:147-379) is a single custom-painted panel
over a `std::deque<IConsoleLine>` backlog, drawn **bottom-up** from a scroll
offset. Its key handling (:239-319):

- `Up`/`Down` walk command history (`IConsoleHistoryNavigate`).
- `Shift+PageUp/PageDown/Up/Down` scroll the backlog.
- `Return` echoes `] {cmd}`, adds to history, clears the line, then executes.
- `Ctrl+L` runs `clear`; `Tab` completes the first token against command names.
- Everything else goes to `Textbuf::HandleKeyPress` **directly** — the console
  keeps its own static `Textbuf`, not a `QueryString`, so it has no OK/Cancel
  buttons to synthesise clicks on.

That distinction is why §2's `HandleEditBoxKey` and the console's key handler
stay separate paths over one shared `Textbuf`.

Our `src/sim/console.ts` already has the command registry and execution; the
window supplies input, backlog and history.

---

## §6 — The rest of the sweep

Smaller, and each independent:

- **Depot**: sell-whole-chain, an autoreplace button, drag-reorder of the
  vehicle list (K2 left the hook).
- **Orders**: refit-in-order (the `order_refit` command exists and Q4 gave it
  bounds), and a shared-order list showing every vehicle on the list plus
  stop-sharing.
- **Vehicle details**: the train tab row (cargo / info / capacity / total).
- **Station view**: per-type vehicle buttons, and close-airport over K1's
  `open_close_airport`.
- **Town / waypoint view**: catchment display; a proper waypoint window.
- **Smalls**: highscore, custom currency, textfile viewer, an autosave row in
  the settings tree (H3's tail), AI-config polish, and the signal-convert
  tooltip that still says "not yet implemented"
  (`picker_signal.ts:91`).

---

## §7 — Determinism

None of this is sim state: every dialog ends in a command submission, and the
command layer is unchanged. The text buffer is pure and unit-testable; the
window layer is browser-tier and covered by a QA driver, as every UI phase has
been.
