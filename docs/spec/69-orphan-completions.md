# Spec 69 — Orphan completions: order speed limits, tunnel/bridge conversion (D5)

Upstream pin: OpenTTD 15.3 (`14ec60f2`). Sources:
- `src/train_cmd.cpp:425` — `Train::GetCurrentMaxSpeed`'s order clamp
- `src/roadveh_cmd.cpp:484`, `src/ship.h:52`, `src/ship_cmd.cpp:418` — the
  `× 2` form for road vehicles and ships
- `src/order_base.h:55,207,231` — `max_speed`, `GetMaxSpeed`, `SetMaxSpeed`
- `src/rail_cmd.cpp:1666-1730` — `CmdConvertRail`'s `MP_TUNNELBRIDGE` case

Two deferrals from different phases, both small, both the last thing standing
between a shipped feature and the thing a player expects it to do.

**S5:** *"`MTF_TRAVEL_SPEED` is stored and validated (rejected on aircraft, as
upstream does) but the vehicle tick does not yet cap speed to it."* — so the
timetable editor accepts a speed limit and nothing obeys it.

**S6:** *"conversion across tunnels and bridges, which needs both ends handled
together."* — so a converted line stops at the tunnel mouth.

---

## 1. The order speed clamp (train_cmd.cpp:425)

```
max_speed = min(max_speed, this->current_order.GetMaxSpeed())
return min(max_speed, this->gcache.cached_max_track_speed)
```

It is the **last** clamp before the track-speed one, applied after the curve
limit, the station-approach ramp, the depot cap and the bridge cap. So an order
limit can only ever slow a train down — never lift it past a physical limit,
which the trailing `cached_max_track_speed` clamp guarantees even if the order
asked for something absurd.

`UINT16_MAX` (65535) is "no limit" (order_base.h:55), and our `NO_SPEED_LIMIT`
is the same value, so the clamp is unconditional: `min(max, 65535)` is a no-op
for an unlimited order and needs no branch.

**Trains clamp at the raw value; road vehicles and ships clamp at `× 2`**
(roadveh_cmd.cpp:484, ship.h:52). That is not a rounding detail — it is the
unit difference between the two speed scales, and applying the train form to a
road vehicle would halve every limit. Aircraft have no order clamp at all, which
is why upstream rejects `MTF_TRAVEL_SPEED` on them (and S5 already ports that
rejection).

## 2. Tunnels and bridges in `CmdConvertRail` (rail_cmd.cpp:1666-1730)

The `MP_TUNNELBRIDGE` case, with the three rules that make it more than "convert
this tile too":

**Both ends convert together, once.**

```
endtile = GetOtherTunnelBridgeEnd(tile)
if endtile < tile and area.Contains(endtile): continue
```

A drag box usually contains *both* ends. Converting from each would double-count
the cost and (upstream) trip an assert between the test and exec runs. The rule
is to skip the tile whose other end is *lower* and also inside the box — so the
pair converts exactly once, from the lower-numbered end. If only one end is in
the box, that end does the conversion and both tiles change: converting half a
tunnel is not a thing.

**Occupancy is checked over the whole span.**

```
if !IsCompatibleRail(GetRailType(tile), totype):
  ret = TunnelBridgeIsFree(tile, endtile)
  if ret.Failed(): error; continue
```

Same rule as a plain tile (rail↔electric can convert under a train, anything
else cannot) but the check covers the tunnel interior, not just the head. A
train inside a tunnel is on neither head tile.

**The cost is by length, not by track bits.**

```
cost += (GetTunnelBridgeLength(tile, endtile) + 2) * RailConvertCost(type, totype)
```

`+2` for the two heads. A plain tile costs `RailConvertCost × trackPieces`; a
tunnel costs it per tile of span. The infrastructure counter uses the same span
times `TUNNELBRIDGE_TRACKBIT_FACTOR` (:1700), which is a separate accounting
scale and not part of the price.

Upstream also reroutes a reserved train whose engine has no power on the new
type (:1690-1697). Our signal reservation model does not hold tunnel
reservations separately, so the occupancy check above is what protects the same
case: a train that is *in* the tunnel blocks an incompatible conversion outright,
which is the conservative side of upstream's behaviour.

## 3. Our binding

`convertRailTile` gains a tunnel/bridge branch returning the same
`ConvertTileResult` shape plus the `endTile` it also converts, and
`convertRailArea` collects both tiles. The de-duplication needs the area, so it
lives in the area walk — the per-tile function reports the pair and the walk
decides whether it has already seen it, which keeps the per-tile function pure
and independently testable.

The speed clamp goes in `currentMaxSpeed` (train.ts), after the curve limit,
reading the current order's `maxSpeed`. Our road/ship tick paths take the `× 2`
form.

**Determinism:** both are opt-in-free but behaviour-changing, so they are gated:
the clamp only bites when an order carries a `maxSpeed` (which nothing sets
unless a player edits a timetable), and the tunnel conversion only triggers on
tunnel tiles inside a conversion box, which no existing fixture contains.

## 4. Deferred (documented)

- **Reservation rerouting on conversion** (rail_cmd.cpp:1690-1697), per §2 —
  our occupancy check refuses the conversion instead, which is stricter.
- **`TUNNELBRIDGE_TRACKBIT_FACTOR` in the infrastructure counter**: we count a
  converted tunnel as its span, not span × factor, because our infrastructure
  totals already use a single scale (spec 36).
- **Aircraft order speed limits**, which upstream does not have either — the
  rejection S5 ported is the whole behaviour.
