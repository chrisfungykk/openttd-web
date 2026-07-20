# Spec 13 — NewGRF real sprite decode

Upstream: ref/openttd @ 15.3 (`14ec60f2`).
- `src/spriteloader/grf.cpp:57-213` — `DecodeSingleSprite` (LZ pass + chunked/plain interpret)
- `src/spriteloader/grf.cpp:215-254` — `LoadSpriteV1` (container v1 header)
- `src/spriteloader/grf.cpp:256-357` — `LoadSpriteV2` (container v2 header)
- `src/spriteloader/spriteloader.hpp:22-28,48-54` — `SpriteComponent` bits + `CommonPixel`

Canonical for the P14d decoder (`src/sim/newgrf_sprite.ts`). Pure byte→pixel
transform. Real sprites are **not** zlib'd — compression is the custom LZ below;
the container itself is uncompressed.

## Sprite header

`type` byte bits (`spriteloader.hpp:22-28`, used at grf.cpp:110):
- bits 0-2 = colour components bitset: `RGB=0x01`, `Alpha=0x02`, `Palette=0x04`
- bit 3 = `0x08` chunked/tile-compressed (transparency scanline format)

Container v1 header (grf.cpp:215-254): `num u16`, `type u8`, `height u8`,
`width u16`, `xoff s16`, `yoff s16`, data. Container v2 (grf.cpp:256-357):
`id u32`, `size u32`, `type u8`, `zoom u8`, `height u16`, `width u16`,
`xoff s16`, `yoff s16`, then `decompSize u32` **iff** `type & 0x08` (else the
decompressed size is `w*h*bpp`), then data.

`bpp = (RGB?3:0) + (Alpha?1:0) + (Palette?1:0)` (grf.cpp:104-107). Valid combos:
1 (palette/8bpp), 3 (rgb), 4 (rgba), 5 (rgba+palette-remap).

## Pass 1 — LZ decompression (grf.cpp:73-96)

Always run; fills `dest` of `decompSize` bytes from the compressed stream. Read a
**signed** control byte `code`:
- `code >= 0`: literal run of `size = (code==0 ? 0x80 : code)` bytes, copied verbatim.
- `code < 0`: back-reference. `offset = ((code & 7) << 8) | nextByte` (11-bit,
  0..2047). `size = -(code >> 3)` (arithmetic shift of the signed byte → 1..16).
  Copy `size` bytes from `dest - offset` (may overlap, byte-by-byte).

`code & 7` / `code >> 3` operate on the **sign-extended** byte.

## Pass 2 — interpret `dest`

### Chunked (`type & 0x08`), grf.cpp:110-183

`dest` begins with a per-row **offset table**: `height` entries, each pointing at
the byte in `dest` where that row's chunks start.
- table entry width: `(container>=2 && decompSize > 0xFFFF) ? 4 : 2` bytes,
  little-endian (`dest[y*2] | dest[y*2+1]<<8`, or the 4-byte LE form).

For each row `y`, from `dest + offset`, read chunks until the last-item flag:
- **wide form** (`container>=2 && width > 256`), 4-byte header:
  `length = ((h[1] & 0x7F) << 8) | h[0]`, `last = h[1] & 0x80`,
  `skip = (h[3] << 8) | h[2]`, advance 4.
- **narrow form**, 2-byte header: `length = h[0] & 0x7F`, `last = h[0] & 0x80`,
  `skip = h[1]`, advance 2.

Write `length` pixels starting at output column `skip` of row `y` (reading `bpp`
bytes per pixel from `dest`). Columns not covered by any chunk stay at the
zero-initialised default (`a=0`, transparent).

### Plain (no `0x08`), grf.cpp:184-210

`dest` is exactly `w*h*bpp` bytes; read pixels sequentially (row-major). Extra
trailing bytes are ignored (warning upstream).

## Per-pixel read (grf.cpp:157-181, identical in both paths)

In component order, consuming `bpp` bytes:
1. if RGB: `r,g,b = next 3 bytes`.
2. `a = Alpha ? nextByte : 0xFF`.
3. if Palette: `m = nextByte` (SpriteType::Normal without palette remap — see
   deferred). **Magic blue:** if the sprite is *palette-only* (`colourFmt ==
   Palette`) and that index byte is `0`, set `a = 0` (transparent).

Output is SoA `CommonPixel`: `r,g,b,a,m` (`spriteloader.hpp:48-54`), one `Uint8Array`
per channel, length `w*h`, zero-initialised before decode.

## Deferred (documented)

Windows→DOS palette remap (`_palmap_w2d`, `NeedsPaletteRemap()` — only for the
built-in base set on a mismatched palette; GRF sprites decode raw), `SpriteType::Font`
`min(m,2)` clamp (font glyphs, not vehicle/tile sprites), zoom-level collection
selection + the container v1/v2 *file* framing (this decoder takes an already-split
sprite header + stream), and the three.js billboard render that consumes these
buffers (render tier).
