# Spec 02 — TGP terrain generator (Perlin)

Upstream: ref/openttd @ 15.3, `src/tgp.cpp` (whole file, 1009 lines). Canonical after write.

## Fixed-point types

- `Height` = int16, 4 fractional bits: `I2H(i) = i<<4`, `H2I(h) = h>>4` (tgp.cpp:152-195). **Arithmetic-shift semantics for negatives** (`>>` in TS, not `>>>`).
- `Amplitude` = int, 10 fractional bits: `A2H(a) = a >> 6` (tgp.cpp:198-201).
- Height map array size `(size_x+1) * (size_y+1)`, index `h[x + y*(size_x+1)]` (tgp.cpp:161-180).

## Parameters (defaults)

- terrain_type: 0..5 (0=very flat,1=flat def,2=hilly,3=mountainous,4=alpinist,5=custom) — difficulty_settings.ini def=1
- quantity_sea_lakes: 0..4 (0=very low def..3=high, 4=custom) — def=0; water_percent table `[70,170,270,420]/1024` (tgp.cpp:206-209)
- tgen_smoothness: 0..3 def=1 (world_settings.ini)
- variety: 0..5 def=0
- MAX_TGP_FREQUENCIES = 10 (tgp.cpp:204)

## Max height (tgp.cpp:217-254)

`max_height[terrain_type][min(logX,logY)-6]`:
```
            64 128 256 512 1024 2048 4096
very flat:   3   3   3   3    4    5    7
flat:        5   7   8   9   14   19   31
hilly:       8   9  10  15   23   37   61
mountainous:10  11  17  19   49   63   73
alpinist:   12  19  25  31   67   75   87
```
Clamp by construction.map_height_limit if ≠0 (0=auto default). Return I2H(value).

## Amplitudes (tgp.cpp:270-309)

`amplitudes[smoothness][7]` (×1024, indexed by log2 frequency, last = every-corner):
```
very smooth: 16000  5600  1968   688   240    16    16
smooth:      24000 12800  6400  2700  1024   128    16
rough:       32000 19200 12800  8000  3200   256    64
very rough:  48000 24000 19200 16000  8000   512   320
```
`index = frequency - 10 + 7`; if index≥0 return table[index]. Else extrapolate: factor `[3.3,2.8,2.3,1.8][smoothness]`, `height_range = I2H(16)`; loop `{amp = trunc(factor*amp); height_range <<= 1; index++}` while index<0; return `Clamp((maxH - height_range)/height_range, 0, 1) * amp` (integer division; C++ int arithmetic → JS trunc).

## HeightMapGenerate (tgp.cpp:363-420)

```
start = max(10 - min(logX, logY), 0)
first = true
for frequency = start..9:
  amplitude = GetAmplitude(frequency); if 0: continue
  step = 1 << (10 - frequency - 1)
  if first:
    for y=0..size_y step step: for x=0..size_x step step:
      height(x,y) = amplitude>0 ? RandomHeight(amplitude) : 0
    first=false; continue
  # interpolate odd x, even y:
  for y=0..size_y step 2*step: for x=0..size_x-2*step step 2*step:
    height(x+step,y) = (height(x,y)+height(x+2*step,y))/2      # C++ int div → trunc
  # interpolate odd y:
  for y=0..size_y-2*step step 2*step: for x=0..size_x step step:
    height(x,y+step) = (height(x,y)+height(x,y+2*step))/2
  # add noise:
  for y=0..size_y step step: for x=0..size_x step step:
    height(x,y) += RandomHeight(amplitude)
```
`RandomHeight(amp) = A2H(RandomRange(2*amp+1) - amp)` (tgp.cpp:350-354) — **consumes _random stream**; RandomRange = scaleToLimit(random.next(), limit).
Loop bounds **inclusive** (`<=` in C++ becomes `<= size` here — careful: uses `size_x` as inclusive limit).

## Normalize pipeline (tgp.cpp:865-887)

1. `water_percent = table[quantity_sea_lakes]` (or custom*1024/100); `h_max_new = TGPGetMaxHeight()`; `roughness = 7 + 3*smoothness`.
2. AdjustWaterLevel (tgp.cpp:668-703): min/max via scan; histogram; raise water level until `water_tiles >= water_percent*size_x*size_y/1024`; then remap every h: `h = trunc(h_max_new * (h - h_water_level) / (h_max - h_water_level)) + I2H(1)`; clamp `<0→0`, `>=h_max_new→h_max_new-1`.
3. water_borders: freeform_edges(default true) → use game_creation.water_borders (default all 4? — water_borders def = 15 BORDERFLAGS_ALL); if Random flag → GB(Random(),0,4) (consumes stream).
4. CoastLines (tgp.cpp:727-780): per border edge, lower strip to 0 using perlin_coast_noise_2D with primes 53/179 (NE), 101/67 (SW), 167/211 (NW), 71/193 (SE); `max_x/max_y` formulas exact per source; margin=4; `smallest_size²/64` base. **`smallest_size = min(game_creation.map_x, map_y)` = log2 sizes (world_settings.ini def=8), not tile counts.**
5. SmoothSlopes(roughness) (tgp.cpp:842-856): two passes (forward, backward), `h(x,y) = min(h(x,y), min(h(x-1,y), h(x,y-1)) + dh_max)` style.
6. SmoothCoasts (tgp.cpp:820-833) per water border: scan inward ≤35 to find coast, then soften ≤35 deep: `h = min(h, h_prev + I2H-scaled (4+depth))` — note formula uses raw `(4+depth)` added to fixed-point h_prev (upstream adds int to Height — it's in height_t units, i.e. tiny; faithful port keeps raw add).
7. SmoothSlopes again.
8. SineTransform(I2H(1), h_max_new) (tgp.cpp:460-532): per-climate f64 sine redistribution — formulas exact per source (temperate/toyland simple sine; arctic upper-linear 0.75/2; tropic lower-linear 0.5/2). Doubles OK here (upstream uses double too; determinism holds cross-platform for IEEE754 sin? — upstream accepts libm variance in worldgen since single-machine; we use Math.sin, document).
9. variety>0 → HeightMapCurves(variety) (tgp.cpp:550-665) — 4 control-point curve maps, grid RandomRange(4) per cell (consumes stream), double-sine bilinear blend, float math per source.

## int_noise (tgp.cpp:896-904)

```
n = x + y*prime + seed          (C++ long)
n = (n << 13) ^ n
return 1.0 - ((n*(n*n*15731 + 789221) + 1376312589) & 0x7fffffff) / 1073741824.0
```
**Platform note**: `long` is 32-bit on Windows MSVC, 64-bit LP64 elsewhere — upstream same-seed maps differ Windows vs Linux. We port **64-bit semantics** (BigInt, worldgen-only path). ADR note in spec.
Used only by perlin_coast_noise_2D (coast sculpting): 6 octaves, `total += interpolated_noise(x*2^i/64, y*2^i/64, prime) * p^i`.

## Final transfer (tgp.cpp:979-1009)

- Freeform: MakeVoid row y=0, col x=0.
- Every inner tile: `SetTileHeight(clamp(H2I(h(x,y)), 0, max_height))`; MakeClear(grass, density 3).
- Our port: tile MP_CLEAR, m5 = clear grass density 3 semantics deferred to P2 (landscape); heights + water classification now.

## RNG consumption order (determinism-critical)

1. HeightMapGenerate: RandomHeight per grid point, exact loop order above.
2. water_borders if Random flag: one Random().
3. HeightMapCurves: sx*sy RandomRange(4) calls (only if variety>0).
All on the `_random` stream (game-state randomizer).
