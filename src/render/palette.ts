/**
 * Default OpenTTD DOS palette (256 RGBA entries) — table/palettes.h:13-108.
 * Generated (see gen); index 0 is transparent. Used to render 8bpp indexed sprites.
 *
 * Company-colour (2CC) remap (V1a, spec 39 §1): sprites that are team-colourable
 * paint placeholder pixels in the 8-index range [PALETTE_CC_START, +RANGE) —
 * palette.cpp:85-86 (`PALETTE_INDEX_CC_START`/`_END`, 198-205). `COLOUR_GRADIENT`
 * (palette.cpp:388-391 `GetColourGradient()`, cross-checked against
 * docs/company_colour_indexes.html) resolves each of the 16 `Colours`
 * (gfx_type.h:282-302) to the 8 *destination* DOS_PALETTE indices its shades map
 * to; `remapPaletteIndex` applies that before the normal RGB lookup.
 */

export const DOS_PALETTE: Readonly<Uint8Array> = new Uint8Array([
  0, 0, 0, 0,  16, 16, 16, 255,  32, 32, 32, 255,  48, 48, 48, 255,
  65, 64, 65, 255,  82, 80, 82, 255,  98, 101, 98, 255,  115, 117, 115, 255,
  131, 133, 131, 255,  148, 149, 148, 255,  168, 168, 168, 255,  184, 184, 184, 255,
  200, 200, 200, 255,  216, 216, 216, 255,  232, 232, 232, 255,  252, 252, 252, 255,
  52, 60, 72, 255,  68, 76, 92, 255,  88, 96, 112, 255,  108, 116, 132, 255,
  132, 140, 152, 255,  156, 160, 172, 255,  176, 184, 196, 255,  204, 208, 220, 255,
  48, 44, 4, 255,  64, 60, 12, 255,  80, 76, 20, 255,  96, 92, 28, 255,
  120, 120, 64, 255,  148, 148, 100, 255,  176, 176, 132, 255,  204, 204, 168, 255,
  72, 44, 4, 255,  88, 60, 20, 255,  104, 80, 44, 255,  124, 104, 72, 255,
  152, 132, 92, 255,  184, 160, 120, 255,  212, 188, 148, 255,  244, 220, 176, 255,
  64, 0, 4, 255,  88, 4, 16, 255,  112, 16, 32, 255,  136, 32, 52, 255,
  160, 56, 76, 255,  188, 84, 108, 255,  204, 104, 124, 255,  220, 132, 144, 255,
  236, 156, 164, 255,  252, 188, 192, 255,  252, 212, 0, 255,  252, 232, 60, 255,
  252, 248, 128, 255,  76, 40, 0, 255,  96, 60, 8, 255,  116, 88, 28, 255,
  136, 116, 56, 255,  156, 136, 80, 255,  176, 156, 108, 255,  196, 180, 136, 255,
  68, 24, 0, 255,  96, 44, 4, 255,  128, 68, 8, 255,  156, 96, 16, 255,
  184, 120, 24, 255,  212, 156, 32, 255,  232, 184, 16, 255,  252, 212, 0, 255,
  252, 248, 128, 255,  252, 252, 192, 255,  32, 4, 0, 255,  64, 20, 8, 255,
  84, 28, 16, 255,  108, 44, 28, 255,  128, 56, 40, 255,  148, 72, 56, 255,
  168, 92, 76, 255,  184, 108, 88, 255,  196, 128, 108, 255,  212, 148, 128, 255,
  8, 52, 0, 255,  16, 64, 0, 255,  32, 80, 4, 255,  48, 96, 4, 255,
  64, 112, 12, 255,  84, 132, 20, 255,  104, 148, 28, 255,  128, 168, 44, 255,
  28, 52, 24, 255,  44, 68, 32, 255,  60, 88, 48, 255,  80, 104, 60, 255,
  104, 124, 76, 255,  128, 148, 92, 255,  152, 176, 108, 255,  180, 204, 124, 255,
  16, 52, 24, 255,  32, 72, 44, 255,  56, 96, 72, 255,  76, 116, 88, 255,
  96, 136, 108, 255,  120, 164, 136, 255,  152, 192, 168, 255,  184, 220, 200, 255,
  32, 24, 0, 255,  56, 28, 0, 255,  72, 40, 4, 255,  88, 52, 12, 255,
  104, 64, 24, 255,  124, 84, 44, 255,  140, 108, 64, 255,  160, 128, 88, 255,
  76, 40, 16, 255,  96, 52, 24, 255,  116, 68, 40, 255,  136, 84, 56, 255,
  164, 96, 64, 255,  184, 112, 80, 255,  204, 128, 96, 255,  212, 148, 112, 255,
  224, 168, 128, 255,  236, 188, 148, 255,  80, 28, 4, 255,  100, 40, 20, 255,
  120, 56, 40, 255,  140, 76, 64, 255,  160, 100, 96, 255,  184, 136, 136, 255,
  36, 40, 68, 255,  48, 52, 84, 255,  64, 64, 100, 255,  80, 80, 116, 255,
  100, 100, 136, 255,  132, 132, 164, 255,  172, 172, 192, 255,  212, 212, 224, 255,
  40, 20, 112, 255,  64, 44, 144, 255,  88, 64, 172, 255,  104, 76, 196, 255,
  120, 88, 224, 255,  140, 104, 252, 255,  160, 136, 252, 255,  188, 168, 252, 255,
  0, 24, 108, 255,  0, 36, 132, 255,  0, 52, 160, 255,  0, 72, 184, 255,
  0, 96, 212, 255,  24, 120, 220, 255,  56, 144, 232, 255,  88, 168, 240, 255,
  128, 196, 252, 255,  188, 224, 252, 255,  16, 64, 96, 255,  24, 80, 108, 255,
  40, 96, 120, 255,  52, 112, 132, 255,  80, 140, 160, 255,  116, 172, 192, 255,
  156, 204, 220, 255,  204, 240, 252, 255,  172, 52, 52, 255,  212, 52, 52, 255,
  252, 52, 52, 255,  252, 100, 88, 255,  252, 144, 124, 255,  252, 184, 160, 255,
  252, 216, 200, 255,  252, 244, 236, 255,  72, 20, 112, 255,  92, 44, 140, 255,
  112, 68, 168, 255,  140, 100, 196, 255,  168, 136, 224, 255,  204, 180, 252, 255,
  204, 180, 252, 255,  232, 208, 252, 255,  60, 0, 0, 255,  92, 0, 0, 255,
  128, 0, 0, 255,  160, 0, 0, 255,  196, 0, 0, 255,  224, 0, 0, 255,
  252, 0, 0, 255,  252, 80, 0, 255,  252, 108, 0, 255,  252, 136, 0, 255,
  252, 164, 0, 255,  252, 192, 0, 255,  252, 220, 0, 255,  252, 252, 0, 255,
  204, 136, 8, 255,  228, 144, 4, 255,  252, 156, 0, 255,  252, 176, 48, 255,
  252, 196, 100, 255,  252, 216, 152, 255,  8, 24, 88, 255,  12, 36, 104, 255,
  20, 52, 124, 255,  28, 68, 140, 255,  40, 92, 164, 255,  56, 120, 188, 255,
  72, 152, 216, 255,  100, 172, 224, 255,  92, 156, 52, 255,  108, 176, 64, 255,
  124, 200, 76, 255,  144, 224, 92, 255,  224, 244, 252, 255,  204, 240, 252, 255,
  180, 220, 236, 255,  132, 188, 216, 255,  88, 152, 172, 255,  212, 0, 212, 255,
  212, 0, 212, 255,  212, 0, 212, 255,  212, 0, 212, 255,  212, 0, 212, 255,
  212, 0, 212, 255,  212, 0, 212, 255,  212, 0, 212, 255,  212, 0, 212, 255,
  212, 0, 212, 255,  212, 0, 212, 255,  212, 0, 212, 255,  0, 0, 0, 255,
  0, 0, 0, 255,  0, 0, 0, 255,  0, 0, 0, 255,  0, 0, 0, 255,
  0, 0, 0, 255,  0, 0, 0, 255,  0, 0, 0, 255,  0, 0, 0, 255,
  0, 0, 0, 255,  0, 0, 0, 255,  0, 0, 0, 255,  0, 0, 0, 255,
  0, 0, 0, 255,  0, 0, 0, 255,  0, 0, 0, 255,  0, 0, 0, 255,
  0, 0, 0, 255,  0, 0, 0, 255,  0, 0, 0, 255,  0, 0, 0, 255,
  0, 0, 0, 255,  0, 0, 0, 255,  0, 0, 0, 255,  0, 0, 0, 255,
  0, 0, 0, 255,  0, 0, 0, 255,  0, 0, 0, 255,  252, 252, 252, 255,

]);

/**
 * Animated palette range (V1c) — `PALETTE_ANIM_START = 227` (gfx_type.h:341),
 * 28 entries through 254. Upstream ships these as *zeros* in `_palettes` and
 * fills them every frame from `_extra_palette_values` (table/palettes.h:113-142)
 * in `DoPaletteAnimations` (palette.cpp:268-345): fizzy drinks (5), oil-refinery
 * fire (7), radio-tower blink (2), lighthouse/stadium (4), dark blue water (5),
 * glittery water (5 of the 15-entry cycle, stepped by 3).
 *
 * We don't animate yet, so this fills the range with each cycle's **phase-0**
 * colours. Without it, every water pixel — which is exactly what these indices
 * paint — resolved to opaque black, so retro-tier water and coast rendered as
 * black diamonds.
 */
export const PALETTE_ANIM_START = 227;

/** Phase-0 RGB for indices 227..254, in upstream's fill order. */
const PALETTE_ANIM_PHASE0: readonly (readonly [number, number, number])[] = [
  // Fizzy drinks (EPV_CYCLES_FIZZY_DRINK = 5) — palettes.h:131-132.
  [76, 24, 8], [108, 44, 24], [144, 72, 52], [176, 108, 84], [212, 148, 128],
  // Oil refinery fire (7) — palettes.h:127-128.
  [252, 60, 0], [252, 84, 0], [252, 108, 0], [252, 124, 0], [252, 148, 0],
  [252, 172, 0], [252, 196, 0],
  // Radio tower blink (2) — palette.cpp:288-310, phase 0 = full red then half.
  [255, 0, 0], [128, 0, 0],
  // Lighthouse & stadium (4) — palettes.h:123.
  [240, 208, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0],
  // Dark blue water (5) — palettes.h:115-116.
  [32, 68, 112], [36, 72, 116], [40, 76, 120], [44, 80, 124], [48, 84, 128],
  // Glittery water: 5 entries taken from the 15-cycle stepping by 3
  // (palette.cpp:337-343) — palettes.h:135-138 indices 0, 3, 6, 9, 12.
  [216, 244, 252], [100, 132, 168], [72, 100, 144], [72, 100, 144], [100, 132, 168],
];

// Patch the animated range into DOS_PALETTE at module load: it's the same table
// upstream mutates in place, and every consumer (spriteToRgba) reads it directly.
{
  const pal = DOS_PALETTE as Uint8Array;
  PALETTE_ANIM_PHASE0.forEach(([r, g, b], i) => {
    const o = (PALETTE_ANIM_START + i) * 4;
    pal[o] = r;
    pal[o + 1] = g;
    pal[o + 2] = b;
    pal[o + 3] = 255;
  });
}

/** First raw palette index of the 8-index company-colour placeholder range. */
export const PALETTE_CC_START = 198;
/** Width of the company-colour placeholder range (8 shades). */
export const PALETTE_CC_RANGE = 8;

/**
 * `Colours` (gfx_type.h:282-302) → 8 destination `DOS_PALETTE` indices
 * (palette.cpp:388-391). Index order matches the upstream enum: 0=DARK_BLUE,
 * 1=PALE_GREEN, 2=PINK, 3=YELLOW, 4=RED, 5=LIGHT_BLUE, 6=GREEN, 7=DARK_GREEN,
 * 8=BLUE, 9=CREAM, 10=MAUVE, 11=PURPLE, 12=ORANGE, 13=BROWN, 14=GREY, 15=WHITE.
 */
export const COLOUR_GRADIENT: readonly (readonly number[])[] = [
  [198, 199, 200, 201, 202, 203, 204, 205], // DARK_BLUE
  [96, 97, 98, 99, 100, 101, 102, 103],     // PALE_GREEN
  [42, 43, 44, 45, 46, 47, 48, 49],         // PINK
  [62, 63, 64, 65, 66, 67, 68, 69],         // YELLOW
  [179, 180, 181, 182, 183, 164, 165, 166], // RED
  [154, 155, 156, 157, 158, 159, 160, 161], // LIGHT_BLUE
  [82, 83, 84, 85, 206, 207, 208, 209],     // GREEN
  [88, 89, 90, 91, 92, 93, 94, 95],         // DARK_GREEN
  [146, 147, 148, 149, 150, 151, 152, 153], // BLUE
  [114, 115, 116, 117, 118, 119, 120, 121], // CREAM
  [128, 129, 130, 131, 132, 133, 134, 135], // MAUVE
  [136, 137, 138, 139, 140, 141, 142, 143], // PURPLE
  [64, 192, 193, 194, 195, 196, 197, 39],   // ORANGE
  [32, 33, 34, 35, 36, 37, 38, 39],         // BROWN
  [4, 5, 6, 7, 8, 9, 10, 11],               // GREY
  [8, 9, 10, 11, 12, 13, 14, 15],           // WHITE
];

/**
 * Resolve a raw sprite palette index through a company's 2CC gradient when it
 * falls in the recolour placeholder range; every other index (and
 * `companyColour === null`, meaning "no recolour") passes through unchanged.
 */
export function remapPaletteIndex(paletteIndex: number, companyColour: number | null): number {
  if (companyColour === null) return paletteIndex;
  const shade = paletteIndex - PALETTE_CC_START;
  if (shade < 0 || shade >= PALETTE_CC_RANGE) return paletteIndex;
  return COLOUR_GRADIENT[companyColour]?.[shade] ?? paletteIndex;
}
