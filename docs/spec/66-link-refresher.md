# Spec 66 — Link refresher: predicted links + per-edge travel time (D2)

Upstream pin: OpenTTD 15.3 (`14ec60f2`). Sources:
- `src/linkgraph/refresh.h:19-99` — `LinkRefresher`, `RefreshFlag`, `Hop`,
  `RefitDesc`
- `src/linkgraph/refresh.cpp:25-38` — `LinkRefresher::Run`
- `src/linkgraph/refresh.cpp:140-173` — `PredictNextOrder`
- `src/linkgraph/refresh.cpp:179-234` — `RefreshStats`
- `src/linkgraph/refresh.cpp:247-315` — `RefreshLinks`
- `src/station_cmd.cpp:4253-4328` — `IncreaseStats` (both overloads)
- `src/linkgraph/linkgraph_type.h:46-53` — `EdgeUpdateMode`
- `src/linkgraph/linkgraph.h:40-79` — `BaseEdge`, `TravelTime()`
- `src/linkgraph/linkgraph.cpp:160-195` — `AddEdge` / `UpdateEdge`
- `src/linkgraph/linkgraph.cpp:217-244` — `BaseEdge::Update`

Two of S1's four deferrals, and they are the same deferral seen from two ends.
Spec 55 §6 recorded: *"the link refresher predicts links from a vehicle's orders
before it has run them. We build edges from deliveries only, so a brand-new
route takes one delivery to appear"* and *"upstream records per-edge travel time
from actual vehicle runs. Ours has no such record, so the edge time falls back to
`distance × DAY_TICKS`."*

The consequence a player sees: set up a new route with cargodist on, and the
cargo will not route over it until a vehicle has completed a delivery — at which
point the *demand* was already computed without it. Upstream never has that
window, because the refresher walks the order list and creates the edges up
front.

---

## 1. `EdgeUpdateMode` (linkgraph_type.h:46-53)

```
Increase      add capacity/usage to what is there
Refresh       raise capacity/usage to at least the given values
Restricted    stamp the restricted-update timestamp
Unrestricted  stamp the unrestricted-update timestamp
```

A flag *set*, not an enum: an update is always one of Increase/Refresh **plus**
one of Restricted/Unrestricted. The two axes are independent — the first says
how the numbers combine, the second records which kind of link last touched it.

A link is *restricted* when a vehicle cannot load at its source
(refresh.cpp:204): an order with `OrderLoadType::NoLoad` creates the edge for
routing purposes but marks it as one cargo cannot actually enter at.

## 2. Edge update arithmetic (linkgraph.cpp:217-244)

```
Increase:
  if travel_time_sum == 0:  travel_time_sum = (this.capacity + capacity) * travel_time
  elif travel_time == 0:    travel_time_sum += travel_time_sum / this.capacity * capacity
  else:                     travel_time_sum += travel_time * capacity
  capacity += capacity ; usage += usage

Refresh:
  if travel_time_sum == 0:
    capacity = max(capacity, new_capacity)
    travel_time_sum = travel_time * capacity
  elif new_capacity > capacity:
    travel_time_sum = travel_time_sum / capacity * new_capacity
    capacity = new_capacity
  usage = max(usage, new_usage)
```

`travel_time_sum` is a **capacity-weighted sum**, and `TravelTime()` is
`travel_time_sum / capacity` (linkgraph.h:60) — the average time per unit of
capacity, not per update. That is why every branch above scales by capacity: an
update that raises capacity without a new time measurement must scale the sum to
match, or the average silently drops.

The two zero-guards matter and are not symmetric:
- **`travel_time_sum == 0`** means no time has ever been recorded, so the new
  time applies to the *whole* resulting capacity, not just the added part.
- **`travel_time == 0`** (Increase only) means this update has no measurement, so
  the existing average is extended over the added capacity.

On creation (`AddEdge`, :176) `travel_time_sum = travel_time * capacity`, which
is the same rule.

Integer division throughout, and `travel_time_sum` is a `uint64_t` upstream —
ours stays under 2^53 by ADR-0003, which holds because capacity and time are
both bounded by the fleet and the map.

## 3. Travel-time estimate (refresh.cpp:206-209)

```
time_estimate = DistanceManhattan(st.xy, st_to.xy) * 4096 / v->GetDisplayMaxSpeed()
```

Half the consist's max speed, expressed so the result is in ticks (the `4096`
is `2 × 2048`, the tiles/tick scale). A consist whose display max speed is 0 is
skipped entirely (:195) — dividing by it is the reason, but the effect is right:
a vehicle that cannot move should not create links.

## 4. What gets refreshed (refresh.cpp:179-234)

For the order pair (cur, next), with `st = station(cur)` and
`next_station = destination(next)`:

- both must be valid stations and **different** (:187) — a self-link is not a
  link;
- for each cargo, `capacities[cargo]` is the consist's carrying capacity for it,
  and a zero means this consist does not carry that cargo, so no edge (:192);
- the update is `IncreaseStats(st, cargo, next_station, capacity, 0, time, {Refresh, restricted_mode})`.

**Usage is 0.** The refresher predicts *capacity*, never usage — usage is what
actually moved, and nothing has moved yet. That is the whole distinction between
the refresher and the delivery path.

The full-load branch (:216-228) estimates what a vehicle *would* have carried
while it sits loading, and is guarded on the order list's total duration being
longer than the vehicle has waited — past that the estimate is meaningless. One
of its three arms uses `RandomRange`, which is why it is **deferred** here: our
recalc must stay a pure function of recorded state (spec 55 §5), and threading
`SimRandom` through the refresher would make link creation depend on RNG
sequencing. We take the unconditional `Refresh` arm, which is the branch
upstream itself takes whenever the vehicle is not full-loading.

## 5. Walking the orders (refresh.cpp:247-315)

The loop, with the parts we implement:

```
while next < num_orders:
  if order[next] is a refit order:            -> HandleRefit (deferred, §7)
  if was_refit and order[next] is a station:  reset_refit = true
  next = PredictNextOrder(cur, next, flags, num_hops)
  hop = (cur, next, cargo)
  if hop in seen_hops: break
  seen_hops.insert(hop)
  clear UseNext
  if order[next] is not a station: continue
  if reset_refit: ResetRefit
  if order[cur] is a station:
    if order[cur].CanLeaveWithCargo(has_cargo):
      set HasCargo; RefreshStats(cur, next)
    else:
      clear HasCargo
  cur = next
```

Three things carry the whole algorithm:

**The `Hop` set** (refresh.h:58-78) is the termination proof. A hop is
`(from, to, cargo)`, and seeing one twice stops that branch. Upstream is explicit
that this is a heuristic — the order language is Turing-complete, so there is no
exact answer — and the comment says so directly (:51-56). Without it a circular
order list never terminates.

**`PredictNextOrder`** (:140-173) resolves conditional orders by *recursion*:
each conditional forks a copy of the refresher down its skip-to branch
(:163-164) while the main walk continues past it. Both branches' links are
created, because either could be taken. `num_hops` bounds the recursion at the
order count (:158).

**`cur` only advances on stations** (:314, and the comment at :312-313): the
refresher must always have two stations to draw an edge between, so depot and
conditional orders are stepped over without moving `cur`. A route
`station A → depot → station B` produces the edge A→B, which is correct — cargo
does travel from A to B, the depot visit notwithstanding.

`CanLeaveWithCargo` (:304) is what makes an "unload all + no load" order break
the chain: a consist that arrives, empties, and cannot reload carries nothing
onward, so there is no link to the next stop.

## 6. Our binding

Upstream runs `LinkRefresher::Run` when a vehicle leaves a station and on order
changes. Ours runs it at the same two points, plus once per recalc interval for
every vehicle with orders — the last is not upstream, but it is idempotent
(every update is `Refresh`, which is max-based) and it makes a save loaded
mid-route converge without waiting for a departure.

`capacities[cargo]` comes from the consist's parts: each part contributes its
capacity under its own cargo type. Our vehicles do not refit mid-order, so the
capacity vector is constant over the walk, which is exactly the case upstream's
comment at :159-162 calls out as not needing the copy.

The recorded edge grows two fields — `travelTimeSum` and the restricted/
unrestricted flags — and `LinkGraph.recordLink` becomes the `Increase` path
(a real delivery: capacity and usage both real, time measured) while the
refresher uses the `Refresh` path (capacity predicted, usage 0).

A predicted edge feeds `job.edges[from][to].travelTime`, which spec 55 §4's
Dijkstra already consumes: `edge.travelTime !== 0 ? travelTime + DAY_TICKS :
distance * DAY_TICKS`. The fallback branch stays for edges nothing has measured.

**Determinism:** the refresher is a pure function of the order list, the consist
and the station positions. No RNG (§4), no wall clock. Its output is folded into
the same edge map the recalc reads, and the recalc is already order-stable
(ascending station id).

## 7. Deferred (documented)

- **Refit orders** (`HandleRefit` / `ResetRefit`, refresh.cpp:67-129). Our order
  model has no refit flag, so a consist's cargo assignment never changes over the
  walk. The `RefitDesc` bookkeeping exists upstream purely to track that.
- **The full-load capacity estimate** (:216-228), because one of its three arms
  is `RandomRange`-driven and our recalc must stay RNG-free (§4).
- **Autorefit's per-cargo fork** (:258-267), which follows from the refit
  deferral.
- **Link-graph merging** (`IncreaseStats`, station_cmd.cpp:4278-4296). Upstream
  keeps one graph per connected component and merges them when an edge joins two;
  ours is one graph per cargo, so there is nothing to merge — spec 55 §6 already
  recorded that choice.
- **`last_unrestricted_update` / `last_restricted_update` as dates.** We store
  the two as booleans ("has this edge ever been updated unrestricted?"), because
  the dates exist upstream to *expire* stale links, and our edges are rebuilt
  from live orders every recalc rather than aged.
