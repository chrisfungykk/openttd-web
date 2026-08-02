# Spec 74 — Container-v1 GRF sprites (D10)

Upstream pin: OpenTTD 15.3 (`14ec60f2`). Sources:
- `src/spritecache.cpp:614-640` — `LoadNextSprite`'s version split
- `src/spriteloader/grf.cpp:215-254` — `LoadSpriteV1`
- `src/spriteloader/grf.cpp:57-118` — `DecodeSingleSprite`, and the row-offset
  table's v1/v2 width difference

P2's deferral: *"container-v1 GRFs, whose real sprites are inline rather than in
a data section."* Our v1 record walk *skips* real sprites — it advances past
them so pseudo-sprites stay aligned, and never decodes one. So a v1 GRF's Action
5 overrides and Action 1 sets parse correctly and then have no pixels.

That matters more than it sounds: **most third-party GRFs in circulation are
container v1**, because v2 is the newer format and old sets were never
reissued. D1, D8 and D9 all resolve *to* a GRF sprite index; without this they
resolve into an empty data section for any v1 file.

---

## 1. Where a v1 sprite lives

There is no data section. Each real sprite sits **inline** in the record
stream, immediately after its own header, which is why the record walk can skip
it by size but a *reader* must know the header's shape.

```
LoadNextSprite (spritecache.cpp:618-621):
  num      = container >= 2 ? u32 : u16     # v1 is a WORD
  grf_type = u8
  if grf_type == 0xFF: pseudo-sprite (or, with num == 1, an empty one)
```

So the size field is **two bytes in v1 and four in v2** — the single difference
that makes one walk unable to read the other.

## 2. The v1 sprite header (`LoadSpriteV1`, grf.cpp:222-246)

```
num    u16          # already read by the record walk
type   u8
if type == 0xFF: not a sprite (a recolour map or other info)
height u8
width  u16
x_offs u16   (signed)
y_offs u16   (signed)
colours = Palette                       # v1 is always 8bpp
num = (type & 0x02) ? width * height    # compressed: `num` is not the data size
                    : num - 8           # uncompressed: minus this 8-byte header
```

Three things to get right:

**Height is one byte, width two.** The reverse of what a symmetric reader would
guess, and it comes straight from the original TTD format where a sprite could
be 255 tall and 640 wide.

**Bit 0x02 means "compressed", and it changes what `num` means.** For a
compressed sprite `num` is the *encoded* length and the decompressed size is
`width × height`; for an uncompressed one `num` is the whole record and the data
is `num − 8`. Using `num` as the decompressed size either way truncates every
compressed sprite.

**The *skip* is a different quantity from the *decode*.** Deciding how many
bytes a record occupies is `SkipSpriteData`, and it is always given `num − 8`,
with no `width × height` branch anywhere (spritecache.cpp:652). `width × height`
is the decompressed size a compressed sprite *decodes* to; it is never a skip
length. The distinction only shows up at `num == 8`: the skip must consume
nothing (`while (num > 0)` never runs), while `width × height` would consume the
next record's bytes and desynchronise the walk from that point on.

**`num` is unsigned in the skip loop**, which decides what a malformed stream
does. A literal run longer than what remains is rejected outright
(`if (size > num) return false`), but an over-long *back-reference* underflows
`num` to a huge value and the loop reads until the file ends — also a failure,
by a different route. A port using a signed counter must reject the
back-reference explicitly, or it exits quietly with a short extent and treats
corrupt input as valid.

**v1 is always 8bpp palette.** There is no colour-format byte — `colours` is set
to `Palette` outright (grf.cpp:237). So a v1 sprite always resolves through the
DOS palette, which is what our `isIndexed` reports.

## 3. Decoding is the same, with one difference

`DecodeSingleSprite` (grf.cpp:57-118) is shared between the versions — the same
run-length scheme our `decodeSprite` already ports:

```
code >= 0: copy `code == 0 ? 0x80 : code` literal bytes
code <  0: copy -(code >> 3) bytes from `((code & 7) << 8) | u8` back
```

The one version-dependent part is the **transparency row-offset table** for
`type & 0x08` (grf.cpp:112-118):

```
if container >= 2 and dest_size > UINT16_MAX: offset = u32 at dest[y*4]
else:                                          offset = u16 at dest[y*2]
```

A v1 sprite always takes the u16 branch — it cannot exceed 64 KiB decompressed —
so the existing decoder's `containerVersion` parameter already selects correctly
once it is *given* 1.

## 4. Our binding

`readV1Sprites(buf)` walks the record stream a second time, in the same order,
and records each real sprite's `{ index, header, dataStart, dataEnd }`. The
record walk stays as it is: it is the alignment authority (spec 62 §4) and
changing it would risk every id the override table depends on.

`GrfAssets` grows a v1 mode: constructed from a v1 buffer it indexes those
inline sprites by their file-order index, and `getSpriteByIndex` / `entryByIndex`
serve them exactly as the v2 data-section path does. Everything above —
D1's vehicle atlas keys, D8's station pieces, P2's override table — is unchanged,
because all of them address sprites by *file-order index*, which both containers
have.

`detectContainerVersion` already returns 1 for these files, and the loader
currently throws on them ("OpenGFX loader expects container v2"). That throw
becomes the branch.

## 5. Deferred (documented)

- **32bpp in v1**, which does not exist: the format is 8bpp only (§2).
- **Zoom levels in v1**, likewise — v2 introduced them.
- **`SpriteType::MapGen`'s `ZoomLevel::Min`** (grf.cpp:231), a mapgen-only path
  with no consumer here.
- **v1 recolour sprites** (`grf_type == 0xFF` with a 257-byte payload): the
  record walk classifies them as pseudo-sprites, which is where the Action
  parser expects them; decoding one as a *palette* is D3's deferral, not this
  one.
