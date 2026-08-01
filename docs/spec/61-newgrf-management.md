# 61 — NewGRF management: Action 14, parameters, load order (P1)

Upstream pin: OpenTTD 15.3 (`14ec60f2`). Sources:
`src/newgrf_config.h:33-38` (`GRFStatus`), `:120-156` (`GRFParameterInfo`),
`:158-205` (`GRFConfig`), `src/newgrf_config.cpp:164-196`
(`GetValue`/`SetValue`), `:200-240` (`Finalize`, `SetParameterDefaults`),
`src/newgrf/newgrf_act14.cpp:18-130` (the `INFO` leaf handlers),
`:148-230` (the `PARA` parameter handlers), `:232-300` (`AllowedSubtags`,
the node grammar), `:330-450` (`SkipUnknownInfo`, `HandleNode`, `HandleNodes`),
`src/newgrf_gui.cpp` (`NewGRFWindow`: the list, reorder, parameter dialogue).

P1. We can already **parse** a GRF (`sim/newgrf.ts`, P14a/b: container framing,
Action 8 identity, Action 0 train overrides) and **apply** one at boot
(`newgrf_apply.ts` → `state.loadedGrfs`). What is missing is everything a
player touches: reading a GRF's *declared parameters* (Action 14), setting
them, ordering several GRFs, and seeing why one was rejected.

---

## 1. Action 14: a tagged tree, not a record

Action 14 is a nested structure with three node kinds
(`newgrf_act14.cpp:232-240`):

```
'C' — a branch (choice): children until a 0 type byte
'B' — a binary leaf:     uint16 length, then that many bytes
'T' — a text leaf:       uint8 language, then a NUL-terminated string
```

Every node is `type:uint8, id:uint32, …`, and a `0` type byte ends the current
branch. The id is a **four-character tag read as a dword** — `'INFO'`, `'PARA'`,
`'NAME'` — which is why the upstream code compares against multi-character
literals.

The grammar that matters:

```
root
 └── INFO  (C)
      ├── NAME (T)   the GRF's display name
      ├── DESC (T)   its description
      ├── URL_ (T)   its URL
      ├── NPAR (B1)  number of valid parameters
      ├── PALS (B1)  palette
      ├── VRSN (B4)  version
      ├── MINV (B4)  minimum compatible version
      └── PARA (C)   one branch per parameter, id = parameter index
           ├── NAME (T)   parameter name
           ├── DESC (T)   parameter description
           ├── TYPE (B1)  0 = uint/enum, 1 = bool
           ├── LIMI (B8)  min:uint32, max:uint32 — uint/enum only
           ├── MASK (B1-3) param_nr, [first_bit], [num_bit]
           ├── DFLT (B4)  default value
           └── VALU (C)   value → name, for enums
```

**Unknown nodes are skipped, not fatal** (`SkipUnknownInfo`, `:343-373`): a
branch is walked to its terminating zero, a text leaf reads a language byte and
a string, and a binary leaf reads its own length. That is what lets an old
client load a newer GRF, and it is the single most important property to port —
without it any unrecognised tag desynchronises the whole parse.

## 2. Parameter packing (`newgrf_config.h:129-156`, `.cpp:164-196`)

A declared parameter is a **bit field inside one of the GRF's 0x80 parameter
dwords**:

```
GetValue(info):
    if info.param_nr >= param.size(): return 0
    if info.num_bit == 32: return param[info.param_nr]   # GB breaks at 32
    return GB(param[info.param_nr], info.first_bit, info.num_bit)

SetValue(info, value):
    value = Clamp(value, info.min_value, info.max_value)
    grow param to param_nr+1 if needed
    if info.num_bit == 32: param[info.param_nr] = value
    else: SB(param[info.param_nr], info.first_bit, info.num_bit, value)
```

The `num_bit == 32` special-case is not defensive noise: `GB`/`SB` build their
mask as `(1 << n) - 1`, which overflows at 32, so the full-dword case must be
handled separately. Several GRFs pack four 8-bit options into one dword, so
this is exercised in practice.

`MASK`'s clamps are also load-bearing (`:198-201`): `first_bit` is capped at 31
and `num_bit` at `32 - first_bit`, so a malformed mask cannot address past the
end of its dword.

Defaults: `SetParameterDefaults` walks the declared parameters and writes each
`def_value` through `SetValue`, so a GRF with defaults arrives configured rather
than zeroed.

## 3. `GRFStatus` (`newgrf_config.h:33-38`)

```
GCS_UNKNOWN      not yet examined
GCS_DISABLED     rejected (an unknown Action 0 property, a fatal Action B, …)
GCS_NOT_FOUND    referenced but absent
GCS_INITIALISED  parsed, not yet active
GCS_ACTIVATED    in the running game
```

Our parser already sets a `disabled` flag from the Action 0 path (P14a's
`CIR_UNKNOWN`); P1 turns that into the status enum so the UI can distinguish
"broken" from "not loaded yet".

## 4. Load order

The list is ordered, and order is meaning: later GRFs override earlier ones,
because each applies its Action 0 property sets in turn over the accumulated
roster. Our `applyGrfToState` already re-derives the roster from
`RAIL_ENGINES` + one GRF's overrides; P1 makes it fold the whole list in order,
so reordering has the effect a player expects.

## 5. The management window (`newgrf_gui.cpp`)

- an ordered list of loaded GRFs, each with its name, status and grfid;
- move up / move down / remove;
- add, from a file the user supplies (browser: a file input, so no filesystem
  scan — upstream's `_all_grfs` scan has no analogue here);
- a parameter pane for the selected GRF: one row per declared parameter,
  rendered as a checkbox for `PTYPE_BOOL` and a stepper for `PTYPE_UINT_ENUM`
  (with the value's label where `VALU` supplied one);
- an "apply" that rebuilds the roster from the list.

## 6. Deferred, documented

- **Presets.** Upstream stores named GRF sets in its config file; we have no
  config file, and a preset over a list the user supplies each session is not
  useful yet.
- **The online content service** (`_all_grfs`, BaNaNaS downloads). Out of scope
  and out of reach from a browser.
- **MD5 identity.** Upstream identifies a GRF by grfid *and* md5sum, so it can
  tell two versions apart; we key on grfid alone, which is enough for a
  user-supplied list and wrong only when the same id ships twice.
- **Non-train features.** Action 0 decoding still covers feature 0x00 only
  (P14b), so parameters that gate, say, house or industry properties are read
  and stored but change nothing yet.
- **Action 0x0B fatal errors.** Parsed as an inventory count; the severity and
  message text are not surfaced.
