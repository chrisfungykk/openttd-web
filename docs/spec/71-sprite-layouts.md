# Spec 71 — NewGRF sprite layouts (D7)

Upstream pin: OpenTTD 15.3 (`14ec60f2`). Sources:
- `src/newgrf_commons.h:33-66` — `TileLayoutFlags`
- `src/newgrf_commons.h:80-100` — `TileLayoutRegisters`
- `src/newgrf_commons.h:113-137` — `NewGRFSpriteLayout`
- `src/sprite.h:33-60` — `DrawTileSeqStruct`, `IsParentSprite`
- `src/newgrf/newgrf_act2.cpp:63-111` — `ReadSpriteLayoutSprite`
- `src/newgrf/newgrf_act2.cpp:120-172` — `ReadSpriteLayoutRegisters`
- `src/newgrf/newgrf_act2.cpp:174-262` — `ReadSpriteLayout`
- `src/newgrf_commons.cpp:603-657` — `SpriteLayoutProcessor` (PrepareLayout)
- `src/newgrf_commons.cpp:665-729` — `ProcessRegisters`

D1's last deferral: *"features other than the four vehicle ones — stations,
houses and industries carry tile **layouts** rather than plain sprite sets, which
is a different resolver."*

A vehicle's Action 2 names a sprite set and the resolver picks one sprite by
direction. A *station tile* is not one sprite: it is a ground sprite plus a stack
of building sprites, each with its own position and 3D bounding box, some of them
children of the one before. That structure is the sprite **layout**, and it is
what this spec ports.

---

## 1. A layout entry (`DrawTileSeqStruct`, sprite.h:33-60)

```
origin  (x, y, z)   int8 each
extent  (x, y, z)   uint8 each — parent sprites only
image   (sprite, palette)
```

`IsParentSprite()` is `(uint8)origin.z != 0x80` (sprite.h:44). That single
sentinel is the entire parent/child distinction:

- a **parent** sprite has a bounding box, so it reads three extent bytes and its
  registers address `delta.parent[0..2]`;
- a **child** sprite is positioned *relative to the previous parent*, reads no
  extents, and its registers address `delta.child[0..1]`.

`0x80` as `int8` is −128, which is why upstream stores the ground sprite by
setting `origin.z = 0x80` (newgrf_commons.cpp:620): the ground is a child of
nothing, and marking it that way lets one loop walk ground and buildings alike.

## 2. Reading one sprite reference (`ReadSpriteLayoutSprite`, act2.cpp:63-111)

```
sprite  u16
palette u16
flags   u16   (only when has_flags)

custom_sprite = bit15(palette) != invert_action1_flag
clear bit15(palette)
if custom_sprite:
  index = GB(sprite, 0, 14)
  if the set is unknown or empty: sprite = SPR_IMG_QUERY, pal = PAL_NONE
  else: sprite = spriteset_base(index); mark SPRITE_MODIFIER_CUSTOM_SPRITE
if flags & TLF_CUSTOM_PALETTE:  (same, on the palette field)
```

Two things are load-bearing:

**Bit 15 of the *palette* selects an Action 1 sprite** — not a bit of the sprite
field. A GRF says "this is one of my own sprites" by flagging the palette word,
and the *sprite* word then holds a 14-bit **set index** rather than a sprite id.
Reading it as a sprite id is the failure mode that draws arbitrary base-set art.

**An unknown or empty set degrades to `SPR_IMG_QUERY`** (the question-mark
sprite) rather than failing the GRF. Only a *flag* we do not know disables the
GRF (`TLF_KNOWN_FLAGS`, :57).

`max_sprite_offset` is recorded as the set's entry count, because a register
offset is later range-checked against it (§5).

## 3. The register block (`ReadSpriteLayoutRegisters`, act2.cpp:120-172)

Present only when `flags & TLF_DRAWING_FLAGS`, and read **immediately after**
each sprite's position data — so the layout is a stream whose shape depends on
flags read three fields earlier. Order:

```
if TLF_DODRAW:   dodraw  u8
if TLF_SPRITE:   sprite  u8
if TLF_PALETTE:  palette u8
if parent:  if TLF_BB_XY_OFFSET: parent[0], parent[1]
            if TLF_BB_Z_OFFSET:  parent[2]
else:       if TLF_CHILD_X_OFFSET: child[0]
            if TLF_CHILD_Y_OFFSET: child[1]
if TLF_SPRITE_VAR10:  sprite_var10  u8   (> TLR_MAX_VAR10 disables the GRF)
if TLF_PALETTE_VAR10: palette_var10 u8
```

`TLF_BB_XY_OFFSET` and `TLF_CHILD_X_OFFSET` are **the same bit** (0x10), as are
`TLF_BB_Z_OFFSET` and `TLF_CHILD_Y_OFFSET` (0x20) — the meaning depends on
whether the entry is a parent. Misjudging parenthood therefore does not merely
misplace a sprite, it desynchronises the byte stream for everything after it.

## 4. The layout as a whole (`ReadSpriteLayout`, act2.cpp:174-262)

```
has_flags = bit6(num_building_sprites); clear it
ground: ReadSpriteLayoutSprite(has_flags, …) + registers[0]
  (ground rejects TLF_NON_GROUND_FLAGS — a ground sprite has no bounding box)
per building sprite i:
  image  = ReadSpriteLayoutSprite(has_flags, …)
  origin.x u8, origin.y u8
  if !no_z_position: origin.z u8
  if IsParentSprite(): extent.x, extent.y, extent.z
  registers[i+1]
```

Then the **consistency check** (:227-247): every referenced set must have the
same entry count, or `consistent_max_offset` is 0 and the per-entry
`max_sprite_offset`/`max_palette_offset` registers are what matter. That is the
difference between a layout that can be offset as a unit and one where each
sprite must be range-checked on its own.

Bit 6 of the sprite count carrying "flags follow" is why a layout with 64+
building sprites cannot exist: the field is six bits.

## 5. Drawing: prepare, then process (newgrf_commons.cpp:603-729)

Two passes, and the split matters because the action-1-2-3 chain is resolved
*between* them — possibly several times, once per distinct var10 value.

**Prepare** (`SpriteLayoutProcessor`, :613-657) copies the layout, prepends the
ground as an entry with `origin.z = 0x80`, records which var10 values need
resolving, and applies the default offsets:

```
if !(flags & TLF_SPRITE):
  if custom sprite: sprite += (ground ? newgrf_ground_offset : newgrf_offset)
                    if constr_stage > 0: += GetConstructionStageOffset(…)
  else:             sprite += orig_offset
```

**Process** (`ProcessRegisters`, :671-729) runs once per resolved var10 and only
touches entries whose var10 matches:

```
if TLF_DODRAW and register[dodraw] == 0: sprite = 0   (drop the entry)
if custom sprite: sprite += resolved_sprite
if TLF_SPRITE:
  offset = (int16)register[sprite]
  in range → sprite += offset;  out of range → sprite = SPR_IMG_QUERY
if parent: TLF_BB_XY_OFFSET → origin.x/y += regs;  TLF_BB_Z_OFFSET → origin.z += reg
else:      TLF_CHILD_X_OFFSET → origin.x += reg;   TLF_CHILD_Y_OFFSET → origin.y += reg
```

`sprite = 0` is how `TLF_DODRAW` removes an entry — a zero sprite is skipped at
draw, and the palette pass explicitly checks `result.image.sprite != 0` before
touching it (:715), so a dropped entry cannot be revived by its palette.

The register offset is masked to **int16** before the range check, so a register
holding 0xFFFF is −1, not 65535. Getting that wrong turns a small negative
offset into an enormous positive one that fails the range check and paints a
question mark.

## 6. Our binding

`parseSpriteLayout(reader, numSprites, opts)` (`src/sim/newgrf_layout.ts`)
returns `{ ground, seq[], registers[], consistentMaxOffset }` — a pure parse, no
sprite access. `prepareLayout` and `processRegisters` are the two draw-time
passes, also pure: registers come in as a `readonly number[]`, which is what our
VarAction2 temporaries already are.

The station *renderer* is not in scope here and stays a deferral: what D7
delivers is the layout format, which is the part every layout-carrying feature
(stations, houses, industries, objects, airports) shares. Wiring one of them to
the retro renderer is a phase of its own, and it now has a parser to build on.

## 7. Deferred (documented)

- **Drawing a station from a layout.** The tile renderer needs parent/child
  bounding-box placement in the 3D view, which is a render-tier change of the
  same size as D1's atlas work.
- **Action 0 feature 04's other properties** (platform counts, class ids,
  callback flags) — this is the layout format only.
- **`TLF_SPRITE_VAR10` / `TLF_PALETTE_VAR10` multi-chain resolution**: we parse
  and store the var10 values and expose the set that needs resolving, but
  resolving the same layout several times over different var10 values is the
  renderer's loop, not the parser's.
- **Construction stages** (`GetConstructionStageOffset`), which apply to
  industries under construction — no consumer yet.
