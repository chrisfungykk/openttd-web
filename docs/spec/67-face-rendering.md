# Spec 67 — Company manager face rendering (D3)

Upstream pin: OpenTTD 15.3 (`14ec60f2`). Sources:
- `src/company_gui.cpp:1114-1161` — `DrawCompanyManagerFace`
- `src/company_manager_face.h:20-111` — `FaceVarType`, `FaceVar`, `GetSprite`
- `src/company_manager_face.h:140-151` — `GetActiveFaceVars` (ported S4)
- `src/table/sprites.h:336` — `SPR_GRADIENT = 874`
- `src/table/sprites.h:1595-1603` — `PALETTE_TO_GREEN` 781, `PALETTE_TO_BLUE`
  783, `PALETTE_TO_BROWN` 788

S4's deferral, verbatim: *"face **rendering** (the tables are transcribed and
validated, but drawing needs the OpenGFX face sprites composited in layer order —
a RUN P concern)"*. The four style tables, the bit accessors, the active-variable
mask and the validator all shipped in S4 (spec 58 §7); what did not is the
twenty lines that turn a `(style, bits)` pair into an ordered list of sprites.

The face window has been showing `style 0 / 0x00000000` in a box ever since.

## 1. The composition (company_gui.cpp:1120-1161)

```
d = GetSpriteSize(SPR_GRADIENT)
x = centre(r.left, r.right, d.width)
y = centre(r.top, r.bottom, d.height)

vars        = GetCompanyManagerFaceVars(cmf.style)
active_vars = GetActiveFaceVars(cmf, vars)

# 1. palettes: which *other* variables each palette var recolours
palettes = {}
for var in bits(active_vars) where vars[var].type == Palette:
  pal = [BROWN, BLUE, GREEN][vars[var].GetBits(cmf)]
  for affected in bits(vars[var].data): palettes[affected] = pal

# 2. background
DrawSprite(SPR_GRADIENT, GetColourPalette(colour), x, y)

# 3. the face, in table order
for var in bits(active_vars) where vars[var].type == Sprite:
  DrawSprite(vars[var].GetSprite(cmf), palettes.get(var, PAL_NONE), x, y)
```

Four properties fall out of this, and each is a thing that would be wrong if
guessed:

**Table order is layer order.** The iteration is over `active_vars`' set bits,
which are *variable indices* in table order, so the array order in
`company_faces.ts` is the z-order. Hair is listed after nose for a reason.

**Every sprite is drawn at the same `(x, y)`.** There are no per-part offsets:
each face sprite is a full-size bitmap with its own transparent margins, and the
compositing is pure overdraw. The whole face is positioned once, by the
*gradient's* dimensions, not by any face part.

**`GetSprite` is `data + GetBits`** (company_manager_face.h:104-108) — the base
SpriteID plus the variable's current value. A variable with `length == 0` reads
0 bits and always draws its base sprite; those are the fixed base layers (the
head shape), which is why they are in the table at all.

**A Palette var draws nothing.** Its `data` is a mask over *variable indices*,
and its effect is to recolour those variables' sprites. Eye colour is one palette
var pointing at the eye sprites; it has no sprite of its own.

## 2. Palette values (sprites.h:1595-1603)

```
0 -> PALETTE_TO_BROWN = 788
1 -> PALETTE_TO_BLUE  = 783
2 -> PALETTE_TO_GREEN = 781
```

`valid_values` is 3 for every palette var in the four original styles, so the
`default: NOT_REACHED()` arm is unreachable for a *valid* face — and S4's
validator (`isValidFace`) is what guarantees that. We take the same three and
clamp rather than throw, because a face loaded from a save can be anything.

These are recolour-sprite ids, not palettes in the OpenGFX-index sense: each is
a 257-byte index→index remap table stored as a sprite
(`ReadRecolourSprite`, spritecache.cpp:417-441; index 0 is never used, and the
blit is `m = remap[src]; if (m != 0) dst = m`, 8bpp_optimized.cpp:85-94).

But they are not *arbitrary* remap tables — they are the **company-colour**
ones. `GetColourPalette(colour)` is `PALETTE_RECOLOUR_START + colour`
(sprite.h:188) with `PALETTE_RECOLOUR_START = 775` (sprites.h:1589), and against
the `Colours` enum (gfx_type.h:282-302):

```
788 - 775 = 13 = COLOUR_BROWN
783 - 775 =  8 = COLOUR_BLUE
781 - 775 =  6 = COLOUR_GREEN
```

So the three eye colours are the company-colour recolours for brown, blue and
green, and our existing 2CC remap (`remapPaletteIndex` / `COLOUR_GRADIENT`,
spec 41) resolves them with no new decode path: a recolour sprite id maps to a
company-colour index as `id - 775`. That equivalence is what makes this phase
small; discovering it the other way round — writing a 257-byte recolour reader
first — would have been a day's work for the same pixels.

## 3. The gradient background (sprites.h:336)

`SPR_GRADIENT = 874`, drawn with `GetColourPalette(colour)` — the *company's*
colour recolour, the same one liveries use. It is drawn before any face part and
its size defines the drawing rectangle, so a face is always exactly one gradient
sprite tall and wide.

## 4. Our binding

`composeFace(style, bits)` (`src/sim/company_face_draw.ts`) returns the ordered
layer list — pure, no DOM, no sprite access:

```
{ gradient: 874, layers: [{ sprite, recolour|null }, ...] }
```

That is deliberately the whole sim-side surface: *which* sprites, in *what*
order, with *what* recolour. Fetching pixels and blitting them is the render
tier's job, and keeping the split here means the layer list is unit-testable
against upstream's tables without a canvas.

The face window (`window_companyface.ts`) draws the list into its portrait
widget through the same OpenGFX asset reader the retro renderer uses. When the
assets are absent — the 3D tier with no base set loaded — it keeps S4's
placeholder box rather than drawing nothing, so the steppers stay usable.

## 5. Deferred (documented)

- **Per-company-colour gradient variety.** We draw the gradient with the
  company's colour, as upstream does; what we do not have is upstream's full
  `GetColourPalette` table for every one of the sixteen colours, so the gradient
  uses our existing company-colour remap (spec 41's `COLOUR_GRADIENT`).
- **The face in the news window and the error window**
  (`news_gui.cpp:529`, `error_gui.cpp:186`). The composer is shared, so wiring
  either is a call site rather than a feature; neither surface has a portrait
  slot yet.
- **NewGRF face styles.** `FaceSpec` (company_manager_face.h:113-116) lets a GRF
  supply its own variable table; we carry the four original styles only.
