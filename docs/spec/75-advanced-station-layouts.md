# Spec 75 — Advanced station sprite layouts (D11)

Upstream pin: OpenTTD 15.3 (`14ec60f2`). Sources:
- `src/newgrf/newgrf_act0_stations.cpp:251-268` — prop 0x1A
- (D7, spec 71) `ReadSpriteLayout` and the flag/register machinery
- (D8, spec 72) prop 09, the older per-tile format

D7 ported the general tile-layout format and D8 drew stations from prop 09 — but
prop 09 is the *old* way. Property **0x1A** is the one that uses D7's format, and
it is what every modern station set is written against, because prop 09 cannot
express any of the following:

- `TLF_DODRAW` — hide a sprite from a register, so one layout serves several
  states (a platform with and without a shelter);
- `TLF_SPRITE` / `TLF_PALETTE` — offset the sprite or recolour it from a
  register, so one sprite set covers a whole animation or a colour range;
- **child sprites** — prop 09 has none at all (spec 72 §1), because its
  terminator *is* the child marker;
- var10 chains, so a layout can resolve different parts through different
  action-1-2-3 chains.

So D11 is small in code and large in coverage: it is the difference between
loading a station set from 2005 and loading one from 2015.

---

## 1. The property (act0_stations.cpp:251-268)

```
tiles = ExtendedByte
per tile:
  num_building_sprites u8
  ReadSpriteLayout(buf, num_building_sprites,
                   use_cur_spritesets = false,
                   feature = GSF_STATIONS,
                   allow_var10 = true,
                   no_z_position = false)
if tiles is odd: drop the last          # same X/Y alternation as prop 09
```

Two differences from prop 09 that matter to the parse:

**Each tile is length-prefixed**, by a byte before its layout, where prop 09
runs until a `0x80` terminator. So the two formats cannot be told apart by
content — only by which property carried them, which is why they are separate
parse entry points rather than one function with a flag.

**`use_cur_spritesets` is false.** The Action 1 sets are not yet known when the
property is read, so a custom sprite keeps its *set index* rather than being
resolved to a sprite id, and `max_sprite_offset` is left at `UINT16_MAX`. D7's
parser already takes `sets: null` for exactly this.

`allow_var10` is true here where prop 09 has no flag word at all, so an
advanced layout may name var10 values — and a value above `TLR_MAX_VAR10`
disables the GRF, as D7 already implements.

## 2. Which one wins

Both properties write `renderdata`, and both **clear it first** (`:253` and
`:66`). So a GRF that sets 09 and then 0x1A keeps only the advanced layouts, and
one that sets them the other way round keeps only the old ones — last write
wins, per station id. Our Action 0 walk assigns in the same order, so this falls
out rather than being implemented.

## 3. Drawing

Unchanged from D8. `stationTileLayout` selects by the same
`grid[p * length + l] * 2 + axis` rule, and the renderer turns the entries into
the same `InfraPiece` list. An advanced layout simply arrives with `registers`
attached.

**Register evaluation is deferred**: D7's `prepareLayout` / `processRegisters`
exist and are tested, but running them needs a resolved action-1-2-3 chain per
var10 value, which is station Action 2/3 — spec 72 §5's deferral, unchanged. So
an advanced layout currently draws its *base* sprites, which is what upstream
draws when every register reads zero, and is a correct rendering of a layout
whose GRF does not use the register features.

## 4. Deferred (documented)

- **Register evaluation**, per §3 — the layouts carry their registers and the
  machinery to apply them; what is missing is the chain that supplies the
  register *values*.
- **Prop 0x1B** (minimum bridge height), which upstream reads and does not
  implement either.
- **Prop 0x19** (road routing), likewise unimplemented upstream.
