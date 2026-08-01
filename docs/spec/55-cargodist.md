# 55 — Cargodist: link graph, demand, MCF (S1)

Upstream pin: OpenTTD 15.3 (`14ec60f2`). Sources:
`src/linkgraph/linkgraph_type.h:21-30` (`DistributionType`),
`src/linkgraph/demands.cpp:20-155` (the two scalers), `:160-256`
(`DemandCalculator::CalcDemand`), `:258-292` (the constructor's distance
modifier), `src/linkgraph/mcf.cpp:248-330` (`Dijkstra`), `:344-352`
(`PushFlow`), `:360-400` (cycle detection), `:500-540` (`MCF1stPass::Run`),
`:550-575` (`MCF2ndPass::Run`), `src/linkgraph/flowmapper.cpp:19-60`
(`FlowMapper::Run`), `src/linkgraph/linkgraphschedule.cpp` (the job cadence).

GAP_CODE row 1. Our `src/sim/linkgraph.ts` has had a *placeholder* since P11: it
records edges from deliveries and splits supply proportionally to capacity. That
is not cargodist — there is no demand model, no shortest-path routing and no
capacity constraint. This phase replaces it.

---

## 1. Distribution types (`linkgraph_type.h:21-30`)

```
DT_MANUAL     0   no link-graph calculation at all
DT_ASYMMETRIC 1   cargo usually travels one way
DT_SYMMETRIC  2   the same amount travels each way between a pair
```

Set per cargo class upstream (passengers default symmetric, freight manual);
ours keeps a single mode plus per-cargo overrides, defaulting to `DT_MANUAL` so
**the default game is byte-identical** to the pre-S1 behaviour.

## 2. Demand (`demands.cpp:160-256`)

Nodes with `supply > 0` and nodes with `demand > 0` go into two queues. While
both are non-empty, the front supplier is matched against each demander in turn:

```
scaled_distance = base_distance                                  (mod_dist == 0)
                = max(0, base + ((dist - base) * mod_dist / 1024))

divisor = 16 + (accuracy * scaled_distance * 16) / (base_distance * 2)

demand_forw = (supply * 16) / divisor          when divisor <= supply * 16
            = 1                                after `accuracy*nd*ns` tries
            = 0                                otherwise
demand_forw = min(demand_forw, undelivered_supply)
```

`base_distance` is `IntSqrt(DistanceMaxPlusManhattan(0,0 → maxX,maxY))`
(`:262`), and `mod_dist > 100` is bent quadratically first
(`100 + (over100² / 12)`, `:272-280`).

**The two scalers** (`:20-155`) differ in three methods:

| | asymmetric | symmetric |
|---|---|---|
| `EffectiveSupply` | `from.supply` | `max(from.supply * max(1,to.supply) * mod_size / 100 / demand_per_node, 1)` |
| `HasDemandLeft` | `to.demand > 0` | `(to.supply == 0 \|\| to.undelivered > 0) && to.demand > 0` |
| `SetDemands` | forward only | also sets the *reverse* demand (`:131-143`) |
| `demand_per_node` | `1` | `max(supply_sum / num_demands, 1)` |

The symmetric rule that a node only accepts if it also supplies is what makes
passenger flows reciprocal.

## 3. MCF (`mcf.cpp`)

**Dijkstra** (`:257-330`) is annotated two ways: by *distance* in the first pass
and by *capacity* in the second. The edge cost is

```
distance = DistanceMaxPlusManhattan(from, to) + 1
time     = edge.TravelTime() ? TravelTime + DAY_TICKS : distance * DAY_TICKS
anno     = express ? time : distance
```

where `express` is any cargo in the Passengers, Mail or Express class
(`:286-289`) — passengers route by *time*, freight by *distance*. Capacity is
scaled by `max_saturation` percent, never below 1 (`:279-284`).

**PushFlow** (`:344-352`): `flow = clamp(demand/accuracy, 1, unsatisfied)`, added
to the path and subtracted from the demand.

**First pass** (`:500-540`) saturates shortest paths, allowing a path over
capacity *once* when no demand has been assigned yet, and loops while any flow
moved or a cycle was eliminated. **Second pass** (`:550-575`) assigns whatever is
left to existing paths by capacity annotation, ignoring saturation.

**Cycle elimination** (`:360-400`) finds the minimum flow around a cycle and
subtracts it — without it the first pass can loop forever on a graph where flow
circulates.

## 4. Flow mapping (`flowmapper.cpp:19-60`)

Paths become per-node `FlowStat`s: for each path with flow, the flow is credited
to the *via* node for local consumption and, when the previous node is not the
origin, passed on from the previous node's own share. Then invalid local shares
are dropped and the result scaled. That map is what a station consults when it
decides where a piece of cargo is going.

## 5. Determinism

Upstream runs each job on a **background thread** and joins it later
(`linkgraphschedule.cpp`); the result is applied at a known point, so the *game
state* stays deterministic even though the computation is not synchronous.

Ours runs the whole job **synchronously** at the same cadence, which is
deterministic by construction. Every container that affects the result is
iteration-ordered: node ids are assigned in station-id order, the Dijkstra
frontier is a sorted array keyed `(annotation, node id)`, and the demand queues
are FIFO over those same ids. No `Map` iteration order and no floating-point
comparison decides a branch — the annotations are integers.

The whole subsystem stays behind `DT_MANUAL` by default, so the determinism
corpus is untouched until a test opts in.

## 6. Deferred, documented

- **NewGRF cargo classes.** `express` needs the Passengers/Mail/Express class
  bits; our cargo table has `freight: boolean`, so express is `!freight` — the
  same partition for the default cargo set, but not NewGRF-general.
- **`TravelTime` from real vehicle timings.** Upstream records per-edge travel
  time from actual vehicle runs (`refresh.cpp`). Ours has no such record yet, so
  the edge time falls back to `distance * DAY_TICKS`, which is the branch
  upstream itself takes for an edge with no measured time.
- **The link refresher** (`refresh.cpp`) predicts links from a vehicle's *orders*
  before it has run them. We build edges from deliveries only, so a brand-new
  route takes one delivery to appear.
- **Job scheduling across components.** Upstream partitions the graph into
  connected components and schedules one job per component per recalc window.
  Ours recalculates every cargo's whole graph each interval — correct, and
  cheaper to reason about at our scale.
