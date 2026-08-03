# 93 — NewGRF load-wiring, override managers, climate rosters (Q1)

Upstream: `ref/openttd` @ 15.3, commit `14ec60f2` (PROVENANCE.md).

Roadmap v5 shipped nine Action 0 feature parsers (trains, canals, objects,
houses, industries, industry tiles, airports, airport tiles, stations) plus the
Z1 unknown-property audit. Every one of them is *correct* and none of them is
*connected*: `grfDisabled` is written and never read, ids are GRF-local with no
translation to game ids, airport specs live in their own registry rather than
the table the sim buys from, names are raw 16-bit text ids, and engines appear
in every climate. This spec closes those six gaps.

---

## §1 — The disable boundary

### 1.1 `DisableGrf` (newgrf.cpp:135-157)

```cpp
GRFError *DisableGrf(StringID message, GRFConfig *config)
{
    ...
    config->status = GCS_DISABLED;
    if (file != nullptr) ClearTemporaryNewGRFData(file);
    if (config == _cur_gps.grfconfig) _cur_gps.skip_sprites = -1;

    if (message == STR_NULL) return nullptr;

    auto it = std::ranges::find(config->errors, _cur_gps.nfo_line, &GRFError::nfo_line);
    if (it == std::end(config->errors)) {
        it = config->errors.emplace(it, STR_NEWGRF_ERROR_MSG_FATAL, _cur_gps.nfo_line, message);
    }
    if (config == _cur_gps.grfconfig) it->param_value[0] = _cur_gps.nfo_line;
    return &*it;
}
```

Three effects, and all three matter here:

1. **`config->status = GCS_DISABLED`** — the config-level flag. This is what
   later load stages test.
2. **`skip_sprites = -1`** — a sentinel meaning "abandon the rest of *this
   file*, in this pass". Distinct from (1): status governs whether the GRF is
   visited again at all; `skip_sprites` governs the current walk.
3. **An error is appended, deduplicated by `nfo_line`** — one error per source
   line, so a property list that trips repeatedly reports once.

`GRFError` (newgrf_config.h:109-119):

```cpp
struct GRFError {
    std::string custom_message{};
    std::string data{};
    StringID message{};
    StringID severity{};     // Info / Warning / Error / Fatal
    uint32_t nfo_line;
    std::array<uint32_t, 2> param_value{};
};
```

### 1.2 The skip at load (newgrf.cpp:1830-1831)

```cpp
for (const auto &c : _grfconfig) {
    if (c->status == GCS_DISABLED || c->status == GCS_NOT_FOUND) continue;
```

A disabled GRF is skipped **entirely** on every later stage. Disabled at
`GLS_INIT` ⇒ excluded from `GLS_RESERVE` and `GLS_ACTIVATION`. Note the
condition also covers `GCS_NOT_FOUND`, which we model as the same skip.

`LoadNewGRF` disables one more way (newgrf.cpp:1845-1848) — more than
`NETWORK_MAX_GRF_COUNT` non-static GRFs:

```cpp
c->status = GCS_DISABLED;
c->errors.emplace_back(STR_NEWGRF_ERROR_MSG_FATAL, 0, STR_NEWGRF_ERROR_TOO_MANY_NEWGRFS_LOADED);
continue;
```

### 1.3 `ChangeInfoResult` → action (newgrf_internal.h:20-26, newgrf_act0.cpp:112-139)

```cpp
enum ChangeInfoResult : uint8_t {
    CIR_SUCCESS,    ///< Variable was parsed and read
    CIR_DISABLED,   ///< GRF was disabled due to error
    CIR_UNHANDLED,  ///< Variable was parsed but unread
    CIR_UNKNOWN,    ///< Variable is unknown
    CIR_INVALID_ID, ///< Attempt to modify an invalid ID
};
```

`HandleChangeInfoResult` maps them: `CIR_SUCCESS`/`CIR_UNHANDLED` → keep
parsing (`false`); `CIR_DISABLED` → stop, already disabled; `CIR_UNKNOWN` falls
through into `CIR_INVALID_ID`, which calls `DisableGrf` with
`STR_NEWGRF_ERROR_UNKNOWN_PROPERTY` or `STR_NEWGRF_ERROR_INVALID_ID` — and for
`CIR_UNKNOWN` only, stamps `param_value[1] = property` so the message can name
the offending property number.

### 1.4 The error strings (lang/english.txt:3627-3628, and family)

```
STR_NEWGRF_ERROR_MSG_FATAL          :{RED}Fatal: {SILVER}{RAW_STRING}
STR_NEWGRF_ERROR_UNKNOWN_PROPERTY   :Unknown Action 0 property {4:HEX} (sprite {3:NUM})
STR_NEWGRF_ERROR_INVALID_ID         :Attempt to use invalid ID (sprite {3:NUM})
STR_NEWGRF_ERROR_TOO_MANY_NEWGRFS_LOADED :Too many NewGRFs are loaded
STR_NEWGRF_ERROR_READ_BOUNDS        :Read past end of pseudo-sprite (sprite {3:NUM})
STR_NEWGRF_ERROR_UNEXPECTED_SPRITE  :Unexpected sprite (sprite {3:NUM})
STR_NEWGRF_ERROR_MULTIPLE_ACTION_8  :Contains multiple Action 8 entries (sprite {3:NUM})
STR_NEWGRF_ERROR_INVALID_SPRITE_LAYOUT :Invalid/unknown sprite layout format (sprite {3:NUM})
STR_NEWGRF_ERROR_GRM_FAILED         :Requested NewGRF resources not available (sprite {3:NUM})
STR_NEWGRF_ERROR_LIST_PROPERTY_TOO_LONG :Too many elements in property value list (sprite {3:NUM}, property {4:HEX})
STR_NEWGRF_ERROR_CORRUPT_SPRITE     :{YELLOW}{RAW_STRING} contains a corrupt sprite. …
```

Parameter numbering is upstream's: `{3:NUM}` is the sprite (NFO) line,
`{4:HEX}` the property. We keep both ids and both parameter positions.

### 1.5 What we implement

`applyGrfToState` currently reads `info.disabled` for the *train* decode only,
and the eight registry scans are not called from the load path at all. Q1 adds
a **single load boundary**: one function that runs every scanner over a GRF's
records, collects each registry, and returns a result carrying

- `disabled: boolean` — true if **any** scanner set `grfDisabled`, or the
  train decode set `info.disabled`;
- `errors: GrfLoadError[]` — `{ severity, nfoLine, stringId, params }`,
  deduplicated by `nfoLine` exactly as upstream's `emplace`-if-absent does;
- the registries themselves, which callers must ignore when `disabled`.

The dedup key is the record index (our `nfoLine` analogue — we walk records,
not NFO source lines, and record index is the same monotonic identity).

---

## §2 — Road stops, feature 0x14

The eighth Action 0 feature, and the one Z1 explicitly deferred with an
instruction: carry `grfDisabled` from the start, and cover prop 0x16.

### 2.1 Properties (newgrf_act0_roadstops.cpp:90-178)

| Prop | Reads | Writes |
|---|---|---|
| 0x08 | dword (byteswapped) | class id — **and allocates the spec** |
| 0x09 | byte | `stop_type` (`RoadStopAvailabilityType`) |
| 0x0A | word | `name` (GRF string id) |
| 0x0B | word | class name (GRF string id) |
| 0x0C | byte | `draw_mode` (`RoadStopDrawModes`) |
| 0x0D | dword | `cargo_triggers`, through `TranslateRefitMask` |
| 0x0E | byte, byte | `animation.frames`, `animation.status` |
| 0x0F | byte | `animation.speed` |
| 0x10 | word | `animation.triggers` |
| 0x11 | byte | `callback_mask` |
| 0x12 | dword | `flags` (sized 4 bytes for future-proofing; 2 used) |
| 0x13 | extbyte count, then that many bytes | `bridgeable_info[j].height` |
| 0x14 | extbyte count, then that many bytes | `bridgeable_info[j].disallowed_pillars` |
| 0x15 | byte, byte | `build_cost_multiplier`, `clear_cost_multiplier` |
| 0x16 | badge list | `badges` |
| else | — | `CIR_UNKNOWN` |

**The highest defined property is 0x16, not 0x1A.** 0x17-0x1A do not exist for
road stops and must land in the `CIR_UNKNOWN` default.

Two traps the table encodes:

- **0x13/0x14 read past the array.** `bridgeable_info` is `std::array<…, 6>`;
  the loop reads `tiles` bytes but only *stores* the first 6, discarding the
  rest (`} else { buf.ReadByte(); }`). Reading fewer bytes desynchronises the
  property stream.
- **0x08's dword is byteswapped** (`std::byteswap(classid)`) — the class id is
  a four-character label stored big-endian, like a GRF id.

### 2.2 The ignore table (newgrf_act0_roadstops.cpp:26-67)

```
byte:  0x09 0x0C 0x0F 0x11
word:  0x0A 0x0B 0x0E 0x10 0x15
dword: 0x08 0x0D 0x12
skip(extbyte): 0x13 0x14
badge list: 0x16
default: CIR_UNKNOWN
```

Note the asymmetry, which is upstream's and which we mirror: 0x0E and 0x15 each
read **two bytes** in the real parser and are listed under `word` in the ignore
table — same byte count, different framing. And 0x16 **is** covered here (road
stops are one of the three features whose ignore table handles its badge list;
houses and industry tiles are the two that do not — Z1 documented that split).

### 2.3 Enums (newgrf_roadstop.h:33-73)

```cpp
enum RoadStopClassID : uint16_t { ROADSTOP_CLASS_BEGIN = 0, ROADSTOP_CLASS_DFLT = 0, ROADSTOP_CLASS_WAYP, ROADSTOP_CLASS_MAX = UINT16_MAX };
enum RoadStopAvailabilityType : uint8_t { ROADSTOPTYPE_PASSENGER, ROADSTOPTYPE_FREIGHT, ROADSTOPTYPE_ALL, ROADSTOPTYPE_END };
enum class RoadStopDrawMode : uint8_t { Road = 0, Overlay = 1, WaypGround = 2 };
enum class RoadStopSpecFlag : uint8_t {
    Cb141RandomBits = 0, NoCatenary = 2, DriveThroughOnly = 3,
    NoAutoRoadConnection = 4, RoadOnly = 5, TramOnly = 6, DrawModeRegister = 8,
};
```

Defaults from `RoadStopSpec` (newgrf_roadstop.h:129-146): `stop_type =
ROADSTOPTYPE_ALL`, `draw_mode = {Road, Overlay}`, `build_cost_multiplier = 16`,
`clear_cost_multiplier = 16`.

---

## §3 — Override managers (cross-GRF id translation)

`OverrideManagerBase` (newgrf_commons.h:198-227) maps a **(GRF-local id, GRF
id)** pair to a **game id**. Every feature whose ids are global but whose GRFs
name them locally needs one.

```cpp
class OverrideManagerBase {
    std::vector<uint16_t> entity_overrides;
    std::vector<uint32_t> grfid_overrides;
    uint16_t max_offset;   ///< length of the original entity's spec array
    uint16_t max_entities; ///< amount of entities, old and new summed
    uint16_t invalid_id;   ///< ID used to detect invalid entities
    virtual bool CheckValidNewID(uint16_t testid) { return true; }
    std::vector<EntityIDMapping> mappings;
    void Add(uint16_t local_id, uint32_t grfid, uint entity_type);
    virtual uint16_t AddEntityID(uint16_t grf_local_id, uint32_t grfid, uint16_t substitute_id);
    uint32_t GetGRFID(uint16_t entity_id) const;
    uint16_t GetSubstituteID(uint16_t entity_id) const;
    virtual uint16_t GetID(uint16_t grf_local_id, uint32_t grfid) const;
};
```

(The field is `max_entities`, not `max_new_entities`.)

### 3.1 `SetEntitySpec` differs per feature — deliberately

Four managers run the same "claim an override slot" loop; two do not.

**House** (newgrf_commons.cpp:160-185), **IndustryTile** (:273-295),
**Airport** (newgrf_airport.cpp:137-159), **AirportTile**
(newgrf_airporttiles.cpp:69-91) all do:

```cpp
id = AddEntityID(local_id, grfid, subst_id);
if (id == invalid_id) { GrfMsg(1, "…Too many … allocated. Ignoring."); return; }
specs[id] = std::move(spec);
for (int i = 0; i < max_offset; i++) {
    if (entity_overrides[i] != specs[id].grf_prop.local_id ||
        grfid_overrides[i] != specs[id].grf_prop.grfid) continue;
    overridden->grf_prop.override_id = id;
    overridden->enabled = false;           // (not on House)
    entity_overrides[i] = invalid_id;
    grfid_overrides[i] = 0;
}
```

**The House loop does not set `enabled = false`** on the overridden spec; the
other three do. A house override replaces the *graphics* of an original house
that stays in the rotation, whereas an overridden industry tile / airport /
airport tile is withdrawn.

**Industry** (:248-271) has no loop at all — it looks the spec up by `GetID`
first, allocates only if absent, sets `grf_prop.override_id = invalid_id` on
the fresh path, and finishes with `enabled = true`:

```cpp
IndustryType ind_id = this->GetID(inds.grf_prop.local_id, inds.grf_prop.grfid);
if (ind_id == this->invalid_id) {
    ind_id = this->AddEntityID(inds.grf_prop.local_id, inds.grf_prop.grfid, inds.grf_prop.subst_id);
    inds.grf_prop.override_id = this->invalid_id;
}
if (ind_id == this->invalid_id) { …Ignoring…; return; }
_industry_specs[ind_id] = std::move(inds);
_industry_specs[ind_id].enabled = true;
```

**Object** (:303-326) also has no loop, and additionally defaults the
substitute to `OBJECT_TRANSMITTER` rather than a spec-supplied one:

```cpp
ObjectType type = this->GetID(spec.grf_prop.local_id, spec.grf_prop.grfid);
if (type == this->invalid_id) type = this->AddEntityID(spec.grf_prop.local_id, spec.grf_prop.grfid, OBJECT_TRANSMITTER);
if (type == this->invalid_id) { …Ignoring…; return; }
if (type >= _object_specs.size()) _object_specs.resize(type + 1);
_object_specs[type] = std::move(spec);
```

`ObjectOverrideManager` also overrides `CheckValidNewID` to reject `0xFF`
(newgrf_commons.h:287) — object id 0xFF is reserved.

### 3.2 The `0xFE` layout convention

Two *different* `0xFE` meanings live in the industry layout parser
(newgrf_act0_industries.cpp:419-469), and confusing them corrupts the stream:

- **`it.ti.x == 0xFE` at `k == 0`** (the *first* tile of a layout) — "borrow
  the whole layout from an original industry". Two bytes follow: an
  `IndustryType` and a layout index. Both are bounds-checked against
  `_origin_industry_specs`, and a failure is `DisableGrf` → `CIR_DISABLED`,
  not a skip.
- **`it.gfx == 0xFE`** on any tile — "this tile's graphics come from an
  industry tile defined by this same GRF". A **word** follows: the GRF-local
  tile id, resolved via `_industile_mngr.GetID(local_tile_id, grfid)`. An
  unresolved id logs and **leaves `gfx` as 0xFE** rather than failing.

The size-only first pass (:249-268) must skip exactly the same shapes, which is
why it has its own `0xFE`-aware walk.

Airports carry the analogous convention (newgrf_act0_airports.cpp:101-118):
`tile.gfx == 0xFE` reads a word and resolves through `_airporttile_mngr`, while
`tile.gfx == 0xFF` re-signs the tile offsets:

```cpp
tile.ti.x = static_cast<int8_t>(GB(tile.ti.x, 0, 8));
tile.ti.y = static_cast<int8_t>(GB(tile.ti.y, 0, 8));
```

---

## §4 — Airport specs: the id-remap trap

`AirportTypes` (airport.h:28-44) with **exact** values:

```
AT_SMALL = 0, AT_LARGE = 1, AT_HELIPORT = 2, AT_METROPOLITAN = 3,
AT_INTERNATIONAL = 4, AT_COMMUTER = 5, AT_HELIDEPOT = 6, AT_INTERCON = 7,
AT_HELISTATION = 8, AT_OILRIG = 9, NEW_AIRPORT_OFFSET = 10,
NUM_AIRPORTS_PER_GRF = 128, NUM_AIRPORTS = 128, AT_INVALID = 254, AT_DUMMY = 255
```

`_origin_airport_specs` (table/airport_defaults.h:379-390), decoded through the
`AS`/`AS_ND` argument order `(ap_name, size_x, size_y, min_year, max_year,
catchment, noise, maint_cost, ttdpatch_type, class_id, name, preview)`:

| id | name | size | min_year | max_year | catchment | noise | maint | class |
|---|---|---|---|---|---|---|---|---|
| 0 | country (small) | 4×3 | 0 | 1959 | 4 | 3 | 7 | APC_SMALL |
| 1 | city | 6×6 | 1955 | MAX | 5 | 5 | 24 | APC_LARGE |
| 2 | heliport | 1×1 | 1963 | MAX | 4 | 1 | 4 | APC_HELIPORT |
| 3 | metropolitan | 6×6 | 1980 | MAX | 6 | 8 | 28 | APC_LARGE |
| 4 | international | 7×7 | 1990 | MAX | 8 | 17 | 42 | APC_HUB |
| 5 | commuter | 5×4 | 1983 | MAX | 4 | 4 | 20 | APC_SMALL |
| 6 | helidepot | 2×2 | 1976 | MAX | 4 | 2 | 7 | APC_HELIPORT |
| 7 | intercontinental | 9×11 | 2002 | MAX | 10 | 25 | 72 | APC_HUB |
| 8 | helistation | 4×2 | 1980 | MAX | 4 | 3 | 14 | APC_HELIPORT |
| 9 | oilrig | 1×1 | 0 | 0 | 4 | 0 | 0 | APC_HELIPORT |

**Our table has seven entries and two ids swapped.** `data/airports.ts` reads
`0 Small, 1 City, 2 Metropolitan, 3 International, 4 Commuter, 5 Heliport,
6 Helidepot` — so our 2 is upstream's 3, our 5 is upstream's 2, and 3/4 are
likewise shifted. Upstream's 7 (intercontinental), 8 (helistation) and 9
(oilrig) are absent entirely.

That id ordering is **load-bearing in three places**, and this is why the merge
cannot be a table edit alone:

1. `FTA_BY_TYPE` (airport_fta_move.ts:30) is positional and explicitly
   documents the `AIRPORT_SPECS` order.
2. `WaterAirManager.airportType` is a **saved** map from station id to type id
   (watervehicles.ts:274, 469) — renumbering silently reinterprets every
   existing save.
3. `ui/pix/toolbar_air.ts:15` says "Order + ids must match AIRPORT_SPECS" and
   sends `{ type: i }` positionally.

So the merge is: extend the table to upstream's **ten** entries in upstream's
**order**, with upstream's real `min_year`/`max_year`/`catchment`/`noise`/
`maint_cost` — and carry a save-load remap for `airportType` on old saves,
since the two ids that move (2↔3-ish, 5↔2) would otherwise turn a saved
Metropolitan into a Heliport. `FTA_BY_TYPE` is reordered to match, and the
three new types map to the nearest existing graph until their own FTA lands
(intercontinental → international, helistation → heliport, oilrig → heliport),
which is a documented approximation, not a claim of parity.

Availability also becomes real: `min_year`/`max_year` gate which airports the
build toolbar offers, which the current table cannot express.

---

## §5 — Per-climate vehicle rosters

`LandscapeType` (landscape_type.h:16-22) is `{Temperate = 0, Arctic = 1,
Tropic = 2, Toyland = 3}` with `LandscapeTypes = EnumBitSet<LandscapeType,
uint8_t>` — a **bitmask**, one bit per climate.

`EngineInfo::climates` (engine_type.h:204) holds it. In `table/engines.h` the
letters are macros (`:98-101`): `T`/`A`/`S`/`Y` for Temperate/Arctic/Tropic/
Toyland. Sample rows (`:107-134`):

```cpp
MT(  1827,  20,  15,  30, CT_NONE      , LandscapeTypes({T      })), //   0 Kirby Paul Tank (Steam)
MT( 12784,  20,  22,  30, CT_NONE      , LandscapeTypes({  A,S  })), //   1 MJS 250 (Diesel)
MT(  9497,  20,  20,  50, CT_NONE      , LandscapeTypes({      Y})), //   2 Ploddyphut Choo-Choo
MW(  1827,  20,  20,  50, CT_PASSENGERS, LandscapeTypes({T,A,S,Y})), //  27 Passenger Carriage
```

The runtime test (engine.cpp:148, and again at :701 and :788):

```cpp
return this->info.string_id != STR_NEWGRF_INVALID_ENGINE &&
       this->info.climates.Test(_settings_game.game_creation.landscape);
```

We already carry `climates` on all three roster tables (`rail_engines.ts:61`,
`road_engines.ts:25`, `water_air_engines.ts`) as the raw mask — parsed, stored,
and **never tested**. Q1 adds the test at the one place it belongs:
`isEngineBuildable` (autoreplace.ts:102), which is already the shared gate for
purchase and autoreplace:

```ts
export function isEngineBuildable(e: RenewEngine, type: GroupVehicleType, dateDays: number): boolean {
  return e.type === type && dateDays >= e.introDate;
}
```

becomes climate-aware via an optional `climates` on `RenewEngine` plus an
optional landscape argument — **optional so that omitting it is byte-identical
to today**, which is what keeps the determinism corpus stable. `TrainManager`
and the build UI pass the real landscape; the flag is the opt-in.

Bit order is upstream's enum order, so `1 << 0` is temperate.

---

## §6 — GRF string ids

`MapGRFStringID` (newgrf/newgrf_stringmapping.cpp:129-154):

```cpp
StringID MapGRFStringID(uint32_t grfid, GRFStringID str)
{
    if (IsInsideMM(str.base(), 0xD800, 0x10000)) {
        return GetGRFStringID(grfid, str);       // general GRF text
    } else if (IsInsideMM(str.base(), 0xD000, 0xD800)) {
        str = GRFStringID(str.base() & ~0x400);  // callback text; mask the 0x400 bit
        return GetGRFStringID(grfid, str);
    } else {
        return TTDPStringIDToOTTDStringIDMapping(str);   // original TTD string
    }
}
```

Three ranges, in this order:

| Range | Meaning |
|---|---|
| `0xD800`–`0xFFFF` | General text supplied by the GRF (the old `0xDCxx` range, extended) |
| `0xD000`–`0xD7FF` | Callback text. Texts included via control code 0x80/0x81 add 0x400 to the id; upstream masks that bit out because it does not care about the difference |
| everything else | A reference to an original TTD string, mapped by `TTDPStringIDToOTTDStringIDMapping` |

`GetGRFStringID(grfid, stringid)` (newgrf_text.cpp:580-589) linear-scans
`_grf_text` for a matching `{grfid, stringid}` pair and returns
`MakeStringID(TEXT_TAB_NEWGRF_START, id)`, or **`STR_UNDEFINED`** when absent —
an unresolved id is not an error.

Name properties do not resolve at parse time. `AddStringForMapping`
(newgrf_stringmapping.cpp:42-56) records a *deferred* binding — e.g.
`AddStringForMapping(GRFStringID{buf.ReadWord()}, &as->name)` at
newgrf_act0_airports.cpp:156 — and `FinaliseStringMapping` (:159-165) resolves
every recorded binding through `MapGRFStringID` once the whole file is read.
That two-phase shape is required: a name may reference an Action 4 string that
appears *later* in the same file.

We implement the same two phases: parsers keep storing the raw word (they
already do), and the load boundary runs a resolve pass that walks the recorded
bindings after all records are consumed.

`0xC500` is **not** part of this scheme — it is an Action 4 text id (station
name, newgrf_act4.cpp:129), a different mechanism.

---

## §7 — What stays out

- **Applying** the resolved house/industry/airport/object specs to live
  gameplay is Q3; Q1 stops at making them loadable, translated and named.
- Road-stop *rendering* and the road-stop class picker are Q6 UI work; Q1 adds
  the parser and its registry only.
- `TTDPStringIDToOTTDStringIDMapping`'s full table is not ported — we resolve
  GRF-supplied text and return a marker for original-TTD references, because we
  have no TTD string table to map into. The marker is visible, not silent.
