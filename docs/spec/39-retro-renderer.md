# 39 — Retro renderer core (V1a)

Roadmap v4, RUN V phase V1a. Upstream pin: 15.3 `14ec60f2` (PROVENANCE.md). Reworks `src/render/retro.ts` + `src/render/sprite_billboard.ts` from per-sprite `THREE.Sprite` + `THREE.SpriteMaterial` (capped at `MAX_SPRITES = 6000`, one draw call per unique sprite id) to a **texture-atlas + instanced-quad** pipeline with no count cap, plus the company-colour (2CC) palette remap mechanism.

## 1. Company-colour (2CC) remap — upstream data

Located via `caveman:cavecrew-investigator` against `ref/openttd` @ `14ec60f2`.

### 1.1 `Colours` enum

`src/gfx_type.h:282-302` — 16 named liveries, values 0-15:

```
0  COLOUR_DARK_BLUE     4  COLOUR_RED         8  COLOUR_BLUE     12 COLOUR_ORANGE
1  COLOUR_PALE_GREEN    5  COLOUR_LIGHT_BLUE  9  COLOUR_CREAM    13 COLOUR_BROWN
2  COLOUR_PINK          6  COLOUR_GREEN       10 COLOUR_MAUVE    14 COLOUR_GREY
3  COLOUR_YELLOW        7  COLOUR_DARK_GREEN  11 COLOUR_PURPLE   15 COLOUR_WHITE
```

### 1.2 Source palette range (the sprite-side placeholder pixels)

- `src/palette.cpp:85-86` — `PALETTE_INDEX_CC_START = 198` (0xC6), `PALETTE_INDEX_CC_END = 206` (0xCE) exclusive → 8 raw palette indices per sprite, **198-205**, painted into company-colourable sprites (vehicles, some depot/HQ/waypoint art) as placeholders at art-creation time.
- `src/palette_func.h:72-83` — `enum ColourShade` — 8 shade levels per colour (`SHADE_BEGIN=0 .. SHADE_END=8`), matching the 8-wide source range.
- `src/table/sprites.h:1588` — `PALETTE_RECOLOUR_START = 775` (recolour-sprite id base; not needed for our CPU-side remap — we remap palette indices directly instead of loading a recolour sprite).
- `src/sprite.h:188` — `GetColourPalette()` maps a `Colours` value → `PALETTE_RECOLOUR_START + colour` (the mechanism upstream's *GPU/blitter* path uses); we replicate the *effect* (index 198+k → gradient[colour][k]) without needing the recolour-sprite indirection, since we resolve straight to RGB via `DOS_PALETTE` (see §2).

### 1.3 Colour gradient table (16 × 8 → destination DOS-palette index)

`src/palette.cpp:388-391` (`GetColourGradient()`), cross-checked against `docs/company_colour_indexes.html` and `src/main_gui.cpp:556-561` (gradient init from recolour-sprite data, `b[0xC6 + j]`). Destination values are indices **into the same `DOS_PALETTE`** already ported at `src/render/palette.ts` (upstream `table/palettes.h:13-108`):

| Colours | shade0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 |
|---|---|---|---|---|---|---|---|---|
| DARK_BLUE | 198 | 199 | 200 | 201 | 202 | 203 | 204 | 205 |
| PALE_GREEN | 96 | 97 | 98 | 99 | 100 | 101 | 102 | 103 |
| PINK | 42 | 43 | 44 | 45 | 46 | 47 | 48 | 49 |
| YELLOW | 62 | 63 | 64 | 65 | 66 | 67 | 68 | 69 |
| RED | 179 | 180 | 181 | 182 | 183 | 164 | 165 | 166 |
| LIGHT_BLUE | 154 | 155 | 156 | 157 | 158 | 159 | 160 | 161 |
| GREEN | 82 | 83 | 84 | 85 | 206 | 207 | 208 | 209 |
| DARK_GREEN | 88 | 89 | 90 | 91 | 92 | 93 | 94 | 95 |
| BLUE | 146 | 147 | 148 | 149 | 150 | 151 | 152 | 153 |
| CREAM | 114 | 115 | 116 | 117 | 118 | 119 | 120 | 121 |
| MAUVE | 128 | 129 | 130 | 131 | 132 | 133 | 134 | 135 |
| PURPLE | 136 | 137 | 138 | 139 | 140 | 141 | 142 | 143 |
| ORANGE | 64 | 192 | 193 | 194 | 195 | 196 | 197 | 39 |
| BROWN | 32 | 33 | 34 | 35 | 36 | 37 | 38 | 39 |
| GREY | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 |
| WHITE | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15 |

DARK_BLUE's gradient is the identity mapping (198→198…205→205) — it's the palette's own baseline company-colour placeholder range, which is why DOS_PALETTE already carries plausible (if unremapped) colours at 198-205 (`palette.ts:60-61`, the repeating `212,0,212` entries are actually the *magic-pink* debug range further down, 198-205 sit earlier — see palette.ts source table for the literal RGB, unaffected by this port).

### 1.4 Remap function

New in `src/render/palette.ts`:

```ts
export const PALETTE_CC_START = 198;
export const PALETTE_CC_RANGE = 8;
export const COLOUR_GRADIENT: readonly (readonly number[])[] = [ /* 16×8 table above */ ];

/** Resolve a raw sprite palette index through a company's 2CC gradient if it
 *  falls in the recolour range [198,206); otherwise pass through unchanged. */
export function remapPaletteIndex(paletteIndex: number, companyColour: number | null): number {
  if (companyColour === null) return paletteIndex;
  const shade = paletteIndex - PALETTE_CC_START;
  if (shade < 0 || shade >= PALETTE_CC_RANGE) return paletteIndex;
  return COLOUR_GRADIENT[companyColour]![shade]!;
}
```

`src/render/sprite.ts`'s `spriteToRgba` gains an optional `companyColour: number | null = null` parameter, calling `remapPaletteIndex` before the `DOS_PALETTE` RGB lookup for indexed sprites. Pure, three.js-free, unit-tested (16 colours × known shade-0 index each; identity pass-through for non-CC indices and `companyColour = null`).

**Scope note**: the sim has no per-company `Colours` state yet (`CmdSetCompanyColour` is unported — GAP_CODE row "Company | 7 company cmds ✗", scheduled RUN S4). V1a's own sprite coverage (trees/houses) is not upstream-team-coloured either (only vehicles/some infra are). This phase therefore ships the remap **mechanism** — correct, cited, unit-tested against the exact upstream indices above — ready for V1b (infra/depots) and V1c (vehicles) to consume live; it is not yet wired to a differentiated in-game multi-company render (there is only ever one implicit company today).

## 2. Atlas + instanced-quad pipeline

Replaces one `THREE.Sprite`(+`SpriteMaterial`+`DataTexture`) per rendered entity with:

1. **Variant resolution**: each renderable (tile, spriteId) resolves to a *variant key* = `spriteId` (or `` `${spriteId}:${companyColour}` `` once a consumer passes a colour). Variants are decoded once via `spriteToRgba` (now company-colour-aware) and cached (`Map<variantKey, DecodedRgba>`), same caching intent as today's `materials` map but keyed on final pixel content rather than a live `THREE.Material`.
2. **Packing** (new pure module `src/render/atlas.ts`): shelf/row bin-packing of the variant RGBA bitmaps into one or more fixed-size atlas pages (`ATLAS_SIZE = 2048`, next-page opened when a page fills). Packing is deterministic (input order = first-seen variant order) and unit-tested independent of three.js:
   ```ts
   export interface AtlasRect { page: number; x: number; y: number; w: number; h: number; }
   export function packAtlas(sprites: { key: string; w: number; h: number }[], pageSize: number): { rects: Map<string, AtlasRect>; pages: number };
   ```
3. **Page textures**: for each page, a `THREE.DataTexture` (RGBA, `NearestFilter`, matching today's `spriteTexture` settings) is built once by blitting each packed variant's RGBA bytes into the page's backing `Uint8Array` at its rect (pure blit helper, also unit-testable: `blitRgba(dst, dstW, rect, srcRgba)`).
4. **Instancing**: one `THREE.InstancedMesh` per atlas page, geometry = a shared unit `THREE.PlaneGeometry(1,1)` (vertical, matching the old billboard's screen-space quad), material = a `THREE.SpriteNodeMaterial`-free custom `THREE.MeshBasicNodeMaterial` (`transparent: true`, `depthWrite: false`) whose `colorNode` samples the page texture through a **per-instance UV rect**:
   ```ts
   import { attribute, texture, uv, vec2 } from 'three/tsl';
   const rect = attribute('instanceUvRect', 'vec4'); // (u0, v0, uw, vh), InstancedBufferAttribute
   mat.colorNode = texture(pageTexture, uv().mul(vec2(rect.z, rect.w)).add(rect.xy));
   ```
   `instanceUvRect` is set via `geometry.setAttribute('instanceUvRect', new THREE.InstancedBufferAttribute(new Float32Array(count*4), 4))`, one call per instance at build time (four floats derived from the packed `AtlasRect` ÷ page size).
5. **Per-instance transform**: unchanged in spirit from the old `s.position.set(x, h + sh/2, z); s.scale.set(sw, sh, 1)` — now written into `THREE.Matrix4` via a shared `THREE.Object3D` (`d.position/scale.set(...); d.updateMatrix(); mesh.setMatrixAt(i, d.matrix)`), same pattern `water.ts`'s `WaterRenderer.rebuild()` already uses for its instanced quads.
6. **No count cap**: the `MAX_SPRITES = 6000` constant and the tree-stride thinning loop are deleted; `build()` iterates every matching tile once. Instance buffers scale with the map's actual tile count (256² max ⇒ ≤65536 instances per variant class, well within `InstancedMesh`/GPU limits; multiple pages only trigger once >~a few hundred unique *variants*, not per-instance, since instances share pages by variant).

### 2.1 Billboard orientation (Y-axis, camera-azimuth-locked)

`THREE.Sprite` billboards were always screen-facing for free (built into the `Sprite` object type); `InstancedMesh` has no such behavior. Upstream OpenTTD itself has no continuous camera rotation at all (fixed iso projection, 4 discrete rotations) — sprites are pre-drawn per direction, never billboarded. Rather than add a per-vertex GPU billboard shader (real perf/complexity for a marginal gain given our iso camera's pitch range `[0.15, π/2−0.05]` always looks down-and-in, where a **Y-axis-only billboard** — quad always upright, rotated around world-Y to face the camera's current azimuth — reads visually identically to a full billboard), `RetroRenderer` bakes the Y-rotation into each instance's matrix, matching `OrbitIsoCamera.azimuth`:

```ts
setCameraAzimuth(azimuth: number): void {
  if (Math.abs(azimuth - this.lastAzimuth) < 1e-3) return; // dirty-check: skip steady state (pan/zoom/iso-lock)
  this.lastAzimuth = azimuth;
  this.rebuildOrientation(azimuth); // O(instance count) matrix rewrite, only while actually rotating
}
```
Called every frame from `main.ts`'s render loop with `camera.azimuth` (cheap early-out when unchanged — the common case: iso-locked default, panning, zooming). Only during an active free-orbit drag or a Q/E snap ease does the O(N) matrix rewrite run, bounded to the rotation's duration (~200 ms for snap, drag-length for manual orbit).

## 3. Landing default + toggle

- `src/ui/landing.ts`: new-game/quick-start config gains `visualTier: 'retro' | 'modern'`, defaulting to `'retro'`; landing UI shows a two-way toggle (styled to match the existing `theme.ts` transit-console controls) next to the world-size/landscape options.
- `src/app/main.ts`: `boot(cfg)` reads `cfg.visualTier`, sets `retroOn = cfg.visualTier === 'retro'` at start (instead of the current hardcoded `retroOn = false`), applies it once `retro` finishes loading (existing `.then()` callback), and keeps the in-game `R` hotkey as a live override (unchanged binding, now toggling from a `true` starting state by default). A menubar toggle button (matching `R`) is **deferred**: the camera-group icons documented in DESIGN_SPEC ("⟲ ◇ ⟳") turned out to be wired through the newer `menubar_model`/command-map system (`main.ts`'s `'view.*'` command table), not the `ToolbarHooks.onRotateCW`-style fields that look like the obvious hook (those are dead, superseded by pM's menubar redesign) — adding a new command id there also means extending the menubar oracle's exhaustive hook-list test. Landing toggle + `R` hotkey satisfy decision #1's "both places" for this phase; the menubar affordance folds into RUN U's window/menubar work instead of this render-only phase.

## 4. Files touched

| File | Change |
|---|---|
| `src/render/palette.ts` | + `PALETTE_CC_START/RANGE`, `COLOUR_GRADIENT`, `remapPaletteIndex` |
| `src/render/sprite.ts` | `spriteToRgba` gains `companyColour` param |
| `src/render/atlas.ts` | new — `packAtlas`, `blitRgba` (pure, unit-tested) |
| `src/render/retro.ts` | rework `build()`/`RetroRenderer` onto atlas + InstancedMesh; delete `MAX_SPRITES`/stride thinning; add `setCameraAzimuth` |
| `src/render/sprite_billboard.ts` | `spriteTexture` reused for page textures; old per-sprite `spriteBillboard()` helper removed (dead once retro.ts stops using `THREE.Sprite`) if no longer referenced elsewhere (grep before delete) |
| `src/ui/landing.ts` | `visualTier` config field + toggle control |
| `src/app/main.ts` | wire default tier, toolbar toggle, per-frame `setCameraAzimuth` call |

## 5. Verification

- Vitest: `remapPaletteIndex` (all 16×8 table entries + pass-through cases), `packAtlas` (deterministic layout, page overflow), `blitRgba` (pixel-exact placement).
- Determinism: render-only phase — no `src/sim` changes — the pinned replay snapshot must stay byte-identical.
- `/browse` QA: landing shows retro pre-selected with a working toggle; a 256² world's tree/house tiles all render (no visible thinning vs. tile count) as sprite billboards; rotating the camera (Q/E) keeps sprites upright and readable; screenshot saved to the benchmark folder (harness itself lands in V5 — V1a saves an ad hoc screenshot manually).
