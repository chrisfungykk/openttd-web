# Spec 24 — Transfer orders + feeder-share payment

Upstream: ref/openttd @ 15.3. Canonical after write.

Port of the Transfer unload flag + the feeder-share payment split. Cargo unloaded
with the Transfer flag is credited a partial "feeder" payment to the transferring
vehicle and re-queued at the station (keeping its original source + accumulated
feeder share) for another vehicle to complete; the final delivery pays the full
route income and the delivering vehicle's shown profit is the remainder after the
feeder shares already credited.

Sources:
- `src/order_type.h:67` — `OrderUnloadType::Transfer = 2` (also Unload/NoUnload).
- `src/cargopacket.h:52,54,149-171` — packet `feeder_share`, `source_xy`,
  `AddFeederShare`, `GetFeederShare(count)`, `GetDistance(tile)` = Manhattan
  from `source_xy`.
- `src/economy.cpp:1235-1249` — `CargoPayment::PayTransfer`.
- `src/economy.cpp:1217-1225` — `CargoPayment::PayFinalDelivery`.
- `src/economy.cpp:1193` — `profit_this_year += (visual_profit + visual_transfer) << 8`.
- `src/table/settings/economy_settings.ini:204-207` — `feeder_payment_share`
  default **75** (%).

## PayTransfer — economy.cpp:1235

```
income = GetTransportedGoodsIncome(count, GetDistance(source→here), periodsInTransit, cargo)
profit = (-feederShareSoFar + income) × feeder_payment_share / 100      // integer
visual_transfer += profit          // credited to the transferring vehicle's profit
return profit                      // added to the packet's feeder_share
```
No company **money** is paid at a transfer — only the vehicle's shown/rating profit
(`visual_transfer`) moves, and the packet's `feeder_share` accumulates by `profit`.

## PayFinalDelivery — economy.cpp:1217

```
income = income for GetDistance(source→finalDest), periodsInTransit   // full route
route_profit  += income            // company money gained (the whole route income)
visual_profit += income − feederShareSoFar   // this vehicle's shown/rating profit
```
All company money for the route lands here (full income). The delivering vehicle
shows `income − feeder_share`; the feeder legs already showed their shares. Sum of
vehicle-shown profit across the chain = full route income.

## Our model

Cargo aboard: `{ type, amount, sourceStation, loadTick, feederShare }`. Station
`GoodsEntry` gains a `transferQueue` of packets `{ amount, source, feederShare,
loadTick }` (the re-queued transferred cargo, provenance preserved).

TrainOrder gains `transfer?: boolean` (OUFB_TRANSFER).

**Load** (loadTick): draw from the station's `transferQueue` first (FIFO,
preserving `source`/`feederShare`/`loadTick`), then from normal generated waiting
(`source = station`, `feederShare = 0`). Loaded cargo carries its provenance.

**Unload of a batch `c` not sourced here:**
- Transfer order: `tp = trunc((legIncome(c.source→here) − c.feederShare) × 75/100)`;
  `train.profitThisYear += tp` (visual_transfer — no company money); re-queue the
  batch into this station's `transferQueue` with `feederShare += tp`, `source` and
  `loadTick` preserved.
- Otherwise (final delivery): `income = deliver(c.source→here)` (full route income,
  runs industry acceptance + subsidy + ledger); `money += income`;
  `train.profitThisYear += income − c.feederShare` (visual_profit).

`legIncome` (transferValue hook) computes the raw transported income for a leg with
**no** side effects (no industry/subsidy/ledger), matching GetTransportedGoodsIncome.
`FEEDER_PAYMENT_SHARE = 75`.

## Determinism / save

Transfers are inert unless an order sets `transfer` — the `transferQueue` stays
empty, so it is hashed only when non-empty (guarded) and existing fixtures + pinned
hashes are byte-identical. `transferQueue` + the cargo `feederShare` round-trip in
save (empty/0 defaults are backward compatible). No new RNG.

**Deferred**: multi-hop distance via true `source_xy` tiles (we use station-id
Manhattan distance, as the rest of the economy does), packet merging/aging nuances,
per-company feeder credit in multiplayer, transfer on the "Unload" (forced) flag,
transfers on RVs/ships/aircraft order lists (the hook is shared, so RVs already
work; explicit tests are train-only).
