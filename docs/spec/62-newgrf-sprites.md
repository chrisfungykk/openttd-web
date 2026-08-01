# 62 — NewGRF sprites: Action 1/5 blocks and the sprite override table (P2)

Upstream pin: OpenTTD 15.3 (`14ec60f2`). Sources:
`src/newgrf/newgrf_act1.cpp:18-90` (`NewSpriteSet`, `SkipAct1`),
`src/newgrf/newgrf_act5.cpp:30-48` (`SanitizeSpriteOffset`),
`:51-82` (`_action5_types`), `:94-185` (`GraphicsNew`),
`src/table/sprites.h:56-300` (the `SPR_*_BASE` chain and its counts),
`src/spritecache.cpp` (`LoadNextSprite`, the id → file-position index).

P2. P14/V1 gave us a *base-set* sprite reader (`render/grf_assets.ts`: an
OpenGFX container-v2 file, Action 0x0A's sprite-number map, lazy decode) and a
retro renderer that draws those sprites as billboards. A NewGRF's own sprites go
through a different door: **Action 5** replaces a numbered block of built-in
graphics, and **Action 1** defines vehicle sprite sets consumed by Action 2/3.
Neither is read today, so a loaded NewGRF's art never reaches the screen.

---

## 1. How a GRF's sprites are numbered

Real sprites in a GRF are positional: `LoadNextSprite` assigns each one the next
id from a running counter, and the *action* preceding them decides what that
counter is:

- **Action 1** (`newgrf_act1.cpp:32-42`) allocates `num_sets × num_ents`
  consecutive ids from the GRF's own sprite space and records the block as a
  sprite *set* for feature `F`. Action 2 later refers to sets by index, so these
  ids never collide with the base set.
- **Action 5** (`newgrf_act5.cpp:151-160`) points the counter at a **built-in
  base**: `replace = sprite_base + offset`, and each following real sprite
  overwrites the built-in graphic at that id.

That difference is the whole of P2: an Action 5 block is a *replacement* the
renderer must honour, while an Action 1 block is new art addressed indirectly.

## 2. `_action5_types` (`newgrf_act5.cpp:51-82`)

Each type has a block kind, a base sprite id, a minimum and a maximum count.
The bases are a chain of `SPR_*_BASE = previous + previous_COUNT` starting from
`SPR_OPENTTD_BASE = 4896` with `OPENTTD_SPRITE_COUNT = 192`
(`sprites.h:56-57`), which resolves to:

| type | name | base | max sprites | block |
|---|---|---|---|---|
| 0x04 | Signal graphics | 5088 | 240 | allow-offset |
| 0x05 | Rail catenary | 5632 | 48 | allow-offset |
| 0x06 | Foundations | 5413 | 90 | allow-offset |
| 0x08 | Canals | 5328 | 65 | allow-offset |
| 0x09 | One-way road | 6105 | 18 | allow-offset |
| 0x0A | 2CC colour maps | 5680 | 256 | allow-offset |
| 0x0B | Tramway | 5986 | 119 | allow-offset |
| 0x0D | Shore | 5936 | 18 | **fixed**, min 16 |
| 0x0F | Sloped rail track | 5401 | 12 | allow-offset |
| 0x10 | Airport | 5954 | 15 | allow-offset |
| 0x11 | Road stop | 5978 | 8 | allow-offset |
| 0x12 | Aqueduct | 5393 | 8 | allow-offset |
| 0x13 | Autorail | 5577 | 55 | allow-offset |
| 0x15 | OpenTTD GUI | 4896 | 192 | allow-offset |
| 0x16 | Airport preview | 5969 | 9 | allow-offset |

Types 0x00-0x03, 0x07, 0x0C, 0x0E and 0x14 are `A5BLOCK_INVALID` — an
unimplemented type is **skipped by its sprite count**, not an error (`:127-131`).
Types beyond the table are skipped the same way, which is what lets an old
client load a GRF using a newer block.

## 3. `GraphicsNew`'s framing (`:94-185`)

```
<05> <type:B> <num:E> [<offset:E> if type bit 7]
type &= 0x7f
```

`num` and `offset` are **extended bytes**: one byte, or `0xff` followed by a
little-endian word. Three rules then apply, in order:

1. an unknown or invalid type skips `num` sprites;
2. a non-`ALLOW_OFFSET` block ignores any offset it was given (`:138-141`);
3. a `FIXED` block with `num < min_sprites` is skipped entirely (`:145-149`) —
   which is why a short shore block is dropped rather than partially applied.

Then `SanitizeSpriteOffset` (`:30-48`) clamps:

- `offset >= max_sprites` → load nothing, skip all `num`;
- `offset + num > max_sprites` → truncate to `max_sprites - offset` and skip the
  rest.

So a GRF can never write past the end of the block it claimed, however wrong its
own numbers are.

## 4. The override table

Our renderer resolves a sprite by global id through `GrfAssets`. P2 adds a
**sprite override table**: `global id → (grf, index within that grf's real
sprites)`, built by walking a GRF's records and simulating the id counter.

Building it needs the same walk `LoadNextSprite` performs: pseudo-sprites carry
actions, real sprites consume ids, and the *number* of real sprites an action
consumes is what keeps the two in step. An Action 1 or an unhandled Action 5
therefore still has to advance the counter by its declared count, or every
subsequent id is wrong. That is the same alignment property Action 14's
unknown-node skipping has, and it fails the same way when missed.

Overrides are applied in **list order**, so a later GRF replacing the same block
wins — consistent with P1's roster folding.

## 5. Rendering

`RetroRenderer` already draws a billboard from a `DecodedSprite`. P2 gives its
sprite source an override lookup before the base set: an id with an override
decodes from the overriding GRF's data, everything else falls through to
OpenGFX exactly as now. No change to the billboard path itself.

## 6. Sprite inspector

A debug window listing the loaded overrides — block type, id range, source GRF —
and a preview of a chosen id, so a GRF that *should* have replaced something can
be checked against what the renderer actually resolves.

## 7. Deferred, documented

- **Action 1 sprite sets in-world.** The sets are counted and their ids
  allocated (which the alignment requires), but drawing a NewGRF *vehicle* needs
  the Action 2/3 resolver chain to select a set, and our Action 2 support
  (P14e-g) covers property resolution rather than sprite-group selection.
- **Container v1 GRFs.** Real sprites in a v1 file are inline rather than in a
  data section; the override table records their positions but the decoder path
  is only wired for v2, which is what OpenGFX and every modern GRF uses.
- **Recolour sprites** (Action 5 type 0x0A, the 2CC maps) are recorded as an
  override block but not consumed: our 2CC remap uses the ported
  `COLOUR_GRADIENT` table rather than a sprite-driven map.
- **`DupSprite` for one-way slopes** (`:169-175`) — the pre-#10282
  compatibility duplication.
