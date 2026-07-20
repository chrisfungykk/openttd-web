# Spec 05 — Rail construction

Upstream: ref/openttd @ 15.3. Canonical after write.

## Track model (track_type.h:19-54)

Track: X=0 (NE-SW), Y=1 (NW-SE), UPPER=2 (N corner), LOWER=3 (S), LEFT=4 (W), RIGHT=5 (E).
TrackBits = 1<<Track. CROSS=X|Y(3), HORZ=UPPER|LOWER(12), VERT=LEFT|RIGHT(48), ALL=63.
TracksOverlap: >1 bit set and not HORZ and not VERT and not... upstream: overlap unless subset of {HORZ} or {VERT} or single bit — precisely: no overlap iff bits∈{single, HORZ, VERT}.

## Rail tile encoding (rail_map.h:518-563)

- Normal rail: type=MP_RAILWAY; m1=owner; m5 = RailTileType<<6 | trackbits (Normal=0<<6? upstream RailTileType: Normal=0, Signals=1, Depot=3 — verify: `RailTileType { Normal, Signals, Depot }` with values 0,1,3? Actually m5 bits 7..6: 0=normal, 1=signals, 3=depot); m8 bits 0..5 = railtype.
- Depot: m2=depot_id; m5 = Depot<<6 | DiagDirection (exit dir); m8=railtype.

RailTileType values (rail_map.h:20-26): NORMAL=0, SIGNALS=1, DEPOT=3.

## Railtypes (table/railtypes.h)

RAIL=0 (cost_mult 8), ELECTRIC=1 (12), MONORAIL=2 (16), MAGLEV=3 (24).
Compatibility: electric powered on rail & vice versa (rail compatible_railtypes includes electric); mono/maglev isolated.
RailBuildCost = (PR_BUILD_RAIL(100) × cost_mult) >> 3 (rail.h:428-432). Defaults (price 75): rail 75, elec 112, mono 150, maglev 225.
RailClearCost = max(PR_CLEAR_RAIL(-70 → -52 default), -build×3/4) (rail.h:439-448). Rail: max(-52, -56)= -52; elec: max(-52,-84)=-52... wait -52 > -84 → -52. All types: -52 (earn).
RailConvertCost (rail.h:455-...): compatible → min(build(to)/8 + max(0, build(to)-build(from)), rebuild); else rebuild = build(to)+clear(from).

## Foundations (rail_cmd.cpp:258-300, 302-380)

`_valid_tracks_without_foundation[15]` (indexed by non-steep slope 0..14): [ALL, RIGHT, UPPER, X, LEFT, NONE, Y, LOWER, LOWER, Y, NONE, LEFT, X, UPPER, RIGHT].
`_valid_tracks_on_leveled_foundation[15]`: [NONE, LEFT, LOWER, Y|LOWER|LEFT, RIGHT, ALL, X|LOWER|RIGHT, ALL, UPPER, X|UPPER|LEFT, ALL, ALL, Y|UPPER|RIGHT, ALL, ALL].
GetRailFoundation: steep → special (upper track on raised corner needs steep foundation variants); non-steep: if bits fit no-foundation table → NONE; single-corner tracks → halftile foundations; X/Y on one-corner-raised → inclined; else leveled if allowed else INVALID.
P3 port simplification: we track foundation *cost* exactly (new≠old foundation → PR_BUILD_FOUNDATION 250→187 default) and validity exactly; halftile/steep-variant geometry detail encoded as foundation enum for renderer.
CheckRailSlope (rail_cmd.cpp:389-406): compute f_new for bits|existing; INVALID or (≠NONE and !build_on_slopes) → error; cost = f_new≠f_old ? PR_BUILD_FOUNDATION : 0. build_on_slopes default true (world_settings.ini def=true).

## CmdBuildSingleRail (rail_cmd.cpp:423-604)

- MP_RAILWAY: must be plain rail; compatible railtype; CheckTrackCombination (no dup bit, no overlap without signals-permission...): upstream CheckTrackCombination: existing==bit → "already built"; overlap allowed only if both current+new form crossing (X+Y) etc.? — simplified exact rule: adding bit to existing is allowed; error if trackbit already present. Signals overlap → must remove (P5). Cost: CheckRailSlope foundation delta + RailBuildCost.
- MP_CLEAR/default: CheckRailSlope(bits, none) + landscape clear cost + RailBuildCost. Execute: MakeRailNormal.
- MP_ROAD (level crossings): P7.
Ground set to barren on build (regrows via tile loop).

## CmdRemoveSingleRail (rail_cmd.cpp:606-...)

Plain rail only; track must exist; cost = RailClearCost(railtype) (negative = earn). Execute: bits &= ~trackbit; if none left → DoClearSquare (bare clear). Signals on track removed too (P5).

## CmdBuildTrainDepot (rail_cmd.cpp:961-1035)

Tile flat or (build_on_slopes && CanBuildDepotByTileh(dir, tileh) → non-steep slope where exit side ok) + PR_BUILD_FOUNDATION if sloped. Cost PR_BUILD_DEPOT_TRAIN (600→450 default) + clear cost. Rotation of existing depot free-ish. Depot exit = DiagDirection: NE=0, SE=1, SW=2, NW=3.

## Tunnels (tunnelbridge_cmd.cpp:647-800)

Start tile must have inclined slope matching direction (one-corner... upstream: DiagdirBetweenTiles via GetInclinedSlopeDirection(start_tileh)); dig along delta until end_z == start_z; per intermediate tile: cost += PR_BUILD_TUNNEL(450→337 default); cost += cost>>tiles_coef (coef starts 3, +1 at tiles_bump 25, bump×2 — superlinear!). End: +PR_BUILD_TUNNEL entrance, clear end tile, complement slope (terraform if needed), +PR_BUILD_TUNNEL again, + (tiles+2)×RailBuildCost. max_tunnel_length def 64.
Tunnel tile encoding (tunnel_map.h MakeRailTunnel): MP_TUNNELBRIDGE; m5 = dir | (transport<<... ) — bits 1..0 direction, bit 2 0=tunnel 1=bridgehead? — actual: m5 bits: 7..4 zero, bit3..2 transport type, bits 1..0 DiagDirection; m8=railtype.

## Bridges (tunnelbridge_cmd.cpp:...)

BridgeSpec table (bridge_land.h:785-...): 13 types; (avail_year, min_len, max_len, price_mult, max_speed): wooden(0,0,∞,80,32), concrete(0,0,2,112,48), girder(1930,0,5,144,64), suspension-concrete(0,2,10,168,80), suspension steel(1930,3,∞,185,96), susp yellow(1930,3,∞,192,112), cantilever(1930,3,7,224,160), cant brown(1930,3,8,232,208), cant red(1930,3,9,248,240), girder steel(1930,0,2,240,256), tubular(1995,2,∞,255,320), tubular yellow(2005,2,∞,380,512), (13th: tubular silver 2005+?) — port full table at implementation from MBR rows.
Cost: len = bridge_len(without heads); factor = CalcBridgeLenCostFactor(len+?) — upstream passes bridge_len (excluding heads? bridge_len = distance-1...): cost = factor × PR_BUILD_BRIDGE(275→206) × spec.price >> 8 + 2 heads' land clear + rail cost per deck tile ×2? — port exact from CmdBuildBridge at implementation.
CalcBridgeLenCostFactor(len): <2 → len; else sum=2, len-=2, add delta per delta-run (superlinear).
Bridge head encoding (bridge_map.h MakeBridgeRamp): MP_TUNNELBRIDGE; m5 bit 7 =1 (bridge), bits 3..2 transport, 1..0 direction; m6 bits 7..6 bridge type high?... port exact bits at implementation.
max_bridge_length def 64; max_bridge_height def 12.

## P3 scope note

Catenary = render-only detail (G1+). Drag-build = UI loop over single-rail commands. 90° turn ban setting deferred to P4 pathfinding.
