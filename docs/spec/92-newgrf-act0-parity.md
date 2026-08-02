# Spec 92 — Action 0 parity audit (Z1)

Roadmap v5, the audit phase. Three earlier phases each hit the same corner of
upstream's Action 0 machinery from a different angle, recorded what they saw,
and deliberately did **not** change one feature's behaviour under an unrelated
commit. This resolves all three.

Source: `ref/openttd` @ 15.3 (`14ec60f2`) — `src/newgrf/newgrf_act0*.cpp`,
`src/newgrf.cpp`, `src/newgrf_commons.cpp`.

Files: `src/sim/newgrf_{objects,houses,industries,industry_tiles,airports,airport_tiles,canals,stations}.ts`.
Tests: `test/sim/newgrf_disable_z1.test.ts`, `test/sim/ignore_tables_z1.test.ts`,
`test/sim/nearby_offset_z1.test.ts`.

## The three recorded items

| # | recorded by | claim | audit verdict |
|---|-------------|-------|---------------|
| 1 | N2 (canals, spec 80) | our tree holds two readings of `CIR_UNKNOWN` — the train path disables the GRF, the station and canal paths skip | **real divergence, fixed** (§1) |
| 2 | N4 (houses) + N5 (industry tiles) | two ignore tables lack their badge-list case; "the ignore tables drift from the parsers" | **upstream's own gaps, correctly ported; pinned** (§3) |
| 3 | N5 (industries, spec 83) | nearby-tile offset signedness "splits by variable, not by feature" | **exactly upstream's split; no change, pinned** (§2) |

Two of three needed no code change. Writing that down is the point of an audit
phase — the alternative is each future phase re-deriving the same conclusion
from the same C++.

## 1. `CIR_UNKNOWN` disables the whole GRF

`HandleChangeInfoResult` (`newgrf_act0.cpp:112-139`) is the single place every
feature's `ChangeInfoResult` lands:

```
case CIR_UNKNOWN:
    GrfMsg(0, "…Unknown property…, disabling");
    [[fallthrough]];
case CIR_INVALID_ID: {
    GRFError *error = DisableGrf(…);
    …
    return true;
}
```

`DisableGrf` (`newgrf.cpp:135-157`) sets `config->status = GCS_DISABLED` and
sets `skip_sprites = -1`, so **nothing that GRF defined is used**. Two things
follow that our tree got wrong:

- **`CIR_UNKNOWN` is not "skip this property" or "bail this record".** Every
  feature's property switch ends `default: ret = CIR_UNKNOWN` — verified in
  `newgrf_act0_{stations,canals,objects,houses,industries,roadstops}.cpp` —
  so an unknown property anywhere disables the file.
- **`CIR_INVALID_ID` shares the path**, by an explicit `[[fallthrough]]`. A
  malformed id range is not a skippable record either.

### What changed

The train path (`newgrf.ts`) already disabled and discarded its drafts; it was
right all along. The other eight parsers now carry a `grfDisabled` flag, set at
every bail site:

| feature | carrier |
|---------|---------|
| objects, houses, industries, industry tiles, airports, airport tiles, canals | `grfDisabled` field on the registry class |
| stations | `stationScanDisabledGrf(specs)`, backed by a `WeakSet` |

Stations are the odd one out because `scanStationSpecs` returns a plain `Map`
rather than a registry class. Changing its return type would churn all
eighteen call sites to carry a flag none of them reads yet; a `WeakSet` keyed
by the returned map says the same thing, and is collected with it.

Canals additionally moved their `last > CF_END` check from `continue` (skip the
record) to disabling, per the fallthrough above.

### What deliberately did *not* change

**The partially-built specs are still returned.** Upstream drops everything
because its consumer reads a global; ours hands back a value, and a caller that
respects `grfDisabled` is in the same position while a developer debugging a
malformed GRF can still see how far the scan got. The tests assert the *flag*,
not an empty registry, and say so.

**Nothing yet reads the flag**, because nothing yet wires these registries into
GRF loading — every `scan*Specs` caller in the tree is a test. The flag is the
part that has to exist before that wiring can be correct; adding it afterwards
would mean auditing eight call sites instead of eight parsers.

## 2. Nearby-tile offset signedness (N5's item)

`GetNearbyTile(parameter, tile, signed_offsets = true, axis = INVALID_AXIS)`
(`newgrf_commons.cpp:411-425`, declared `newgrf_commons.h:303`):

```cpp
int8_t x = GB(parameter, 0, 4);
int8_t y = GB(parameter, 4, 4);
if (signed_offsets && x >= 8) x -= 16;
if (signed_offsets && y >= 8) y -= 16;
if (axis == INVALID_AXIS && HasStationTileRail(tile)) axis = GetRailStationAxis(tile);
if (axis == AXIS_Y) std::swap(x, y);
```

**The default is signed.** The only callers passing `false` are
`newgrf_industries.cpp:262, 267, 279` — industries' own variables 0x60-0x63.
Industries' 0x65/0x66 pass `true` (`:296, 302`), and every other feature uses
the default. So N5's "splits by variable, not by feature" is precisely
upstream's own shape, and our six decoders match it.

**The axis swap is stations-only, and for a structural reason.** It triggers on
`HasStationTileRail(tile)` — the *base* tile of the offset. A house, object,
industry, industry tile or airport tile is a different `MP_*` tile type
(`station_map.h:146-149`), so the swap is unreachable for them; only
`newgrf_station.cpp:287` passes an explicit axis. Our station decoder is the
only one that takes one.

`test/sim/nearby_offset_z1.test.ts` asserts all six signed decoders agree byte
for byte over all 256 parameter values, that the unsigned form differs exactly
where the sign bit is set, and that the swap happens *after* the rebase. Six
near-identical decoders in six files is the shape that drifts; the test is what
stops it.

## 3. The ignore-table gaps (N4/N5's item)

Upstream has five `Ignore*Property` functions, used when a non-allocator
property names an id that has not been allocated yet:

| table | where | badge property | covered? |
|-------|-------|----------------|----------|
| `IgnoreObjectProperty` | `act0_objects.cpp:25` | 0x19 | yes |
| `IgnoreIndustryProperty` | `act0_industries.cpp:210` | 0x29 | yes |
| `IgnoreRoadStopProperty` | `act0_roadstops.cpp:26` | 0x16 | yes |
| `IgnoreTownHouseProperty` | `act0_houses.cpp:29` | 0x24 | **no** |
| `IgnoreIndustryTileProperty` | `act0_industries.cpp:32` | 0x14 | **no** |

Three of five cover their badge property; two do not, while their *real*
parsers handle it (`act0_houses.cpp:345`, `act0_industries.cpp:191`). The
consequence is asymmetric and worth stating plainly: a GRF setting a badge list
on an **unallocated** house or industry-tile id is disabled, while the same GRF
doing it to an object or industry id is not.

**Both gaps are upstream's and both stay.** "Fixing" one would make a GRF that
upstream disables load cleanly here — a divergence in the direction that
matters, since it means a file the author never tested silently half-applying.
`test/sim/ignore_tables_z1.test.ts` pins all four cases plus the
"after allocation it parses fine" control, so a later tidy-up that adds the
missing cases has to argue with a test naming the upstream line it contradicts.

N4's original framing — "the ignore tables are maintained by hand and drift
from the real parsers" — is correct as a description of upstream, and the two
instances are the evidence. It is not a defect in the port.

## Deferred, documented

- **Road stops** have an ignore table upstream but no parser here yet; when one
  lands it should carry `grfDisabled` from the start and cover prop 0x16.
- **Applying the flag.** Nothing wires these registries into GRF loading, so
  nothing consumes `grfDisabled` yet. The consumer is where "disabled" becomes
  "and therefore this GRF's specs are not used", and it belongs with the
  wiring rather than ahead of it.
- **The error strings.** Upstream attaches `STR_NEWGRF_ERROR_UNKNOWN_PROPERTY`
  / `STR_NEWGRF_ERROR_INVALID_ID` with the offending property number for the
  NewGRF-management UI. We record only the boolean; the message belongs with
  P1's manager window when it can show it.
