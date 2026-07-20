# Spec 14 — NewGRF Action 1 / 2 / 3 (sprite-group linkage)

Upstream: ref/openttd @ 15.3 (`14ec60f2`).
- `src/newgrf/newgrf_act1.cpp:19-62` — Action 1 (NewSpriteSet)
- `src/newgrf/newgrf_act2.cpp:337-722` — Action 2 (NewSpriteGroup)
- `src/newgrf/newgrf_act3.cpp:78-155,369-435` — Action 3 (FeatureMapSpriteGroup)

Canonical for the P14e parser (`src/sim/newgrf_groups.ts`). Parses the record byte
formats into an in-memory sprite-group model; the deterministic groups reuse the
P14c `Var2Group`/`Var2Adjust` types so a parsed group can be fed straight into
`resolveVar2`. All multi-byte reads are little-endian. `ReadVarSize(n)` reads `n`
bytes (1/2/4). `ExtendedByte` = 1 byte, or a following LE word if that byte is 0xFF.

## Action 1 — sprite sets (act1.cpp:19-62)

```
feature u8
b1      u8
if b1 == 0:                    # extended form
  firstSet u=ExtendedByte
  numSets  u=ExtendedByte
  numEnts  u=ExtendedByte
else:                          # basic form
  numSets  = b1
  numEnts  = ExtendedByte
  firstSet = 0
```
`numSets × numEnts` real sprites follow the pseudo-sprite (consumed by the loader).

## Action 2 — sprite groups (act2.cpp:337-722)

```
feature u8
setid   u8    # this group's id
type    u8    # dispatch
```

Dispatch on `type` (act2.cpp:365):
- `0x81/0x82/0x85/0x86/0x89/0x8A` → **DeterministicSpriteGroup**
- `0x80/0x83/0x84` → **RandomizedSpriteGroup**
- else (`< 0x80`) → **RealSpriteGroup** (`num_loaded = type`)

### DeterministicSpriteGroup (VarAction2)

`scope = bit1 ? PARENT : SELF`. `size = GB(type,2,2)` → 0 byte(varsize 1) / 1 word(2) /
2 dword(4).

Adjust loop (act2.cpp:391-419), repeat while bit 5 of `varadjust` is set:
```
operation = (first adjust) ? DSGA_OP_ADD : u8      # first op is implicit ADD
variable  = u8
if variable == 0x7E: subroutine = u8               # group id of the procedure
elif 0x60 <= variable < 0x80: parameter = u8        # else parameter = 0
varadjust = u8
shift_num = GB(varadjust,0,5)
type      = GB(varadjust,6,2)                        # 0 none / 1 div / 2 mod
and_mask  = ReadVarSize(varsize)
if type != none:
  add_val    = ReadVarSize(varsize)
  divmod_val = ReadVarSize(varsize); if 0 -> 1       # div-by-zero guard
continue while bit5(varadjust)
```
`operation` values are the `Var2Op` enum (spec 12). Ranges (act2.cpp:421-436):
```
num_ranges u8
per range:
  groupid u16    # 0x7FFE = calculated_result, else linked group id
  low     ReadVarSize(varsize)
  high    ReadVarSize(varsize)
default groupid u16   # 0x7FFE = calculated
```
`error_group = ranges.empty ? default : ranges[0]` (act2.cpp:441). `0x7FFE` =
`GROUPID_CALCULATED_RESULT` (act2.cpp:26) → the group returns `value & 0x7FFF`.

### RealSpriteGroup (type < 0x80), act2.cpp:546-585

```
num_loaded  = type
num_loading = u8
loaded[num_loaded]   = u16 each   # sprite-set / group ids
loading[num_loading] = u16 each
```
(The upstream `total == 1` shortcut reads the same single word, so a plain
`num_loaded` + `num_loading` word read consumes identical bytes.)

### RandomizedSpriteGroup (type 0x80/0x83/0x84), act2.cpp:498-520

```
if bit2(type): count = u8   (scope RELATIVE for vehicle features)
triggers      u8   # bits0-6 trigger set, bit7 = cmp-all
lowest_randbit u8
num_groups    u8   # power of 2
groups[num_groups] = u16 each
```
Resolution (RNG-driven selection) deferred — parse only.

## Action 3 — feature → group map (act3.cpp:78-155)

```
feature u8
idcount u8       # bit7 = wagon-override (vehicles); low7 = count
wagover = bit7(idcount); idcount = GB(idcount,0,7)
ids[idcount] = ExtendedByte each          # local item ids (engine ids etc.)
cidcount u8
per cargo mapping:
  ctype   u8
  groupid u16
default groupid u16
```
`ctype 0xFF` = purchase list, `0xFE` (stations/roadstops) = default-NA; otherwise a
cargo-translation index (translation deferred). `idcount == 0` is the generic-feature
callback form (separate handler) — header parsed, generic mapping deferred.

## Deferred (documented)

Group-id link resolution across the whole GRF (forward refs; parser records ids),
randomized-group RNG resolution, cargo-translation table, generic (idcount 0) Action 3,
wagon-override application, and live binding of feature `GetVariable` — all wiring on
top of this parse layer.
