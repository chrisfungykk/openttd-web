/**
 * Link refresher — D2, spec 66. Pure, deterministic, integer-only.
 *
 * S1 built link-graph edges from *deliveries*, so a brand-new route did not
 * exist for cargodist until a vehicle had completed a run over it — and by then
 * the demand for that recalc had already been computed without it. Upstream
 * never has that window: `LinkRefresher` walks a vehicle's order list and
 * creates the edges before anything moves.
 *
 * Upstream: ref/openttd @ 15.3
 *   src/linkgraph/refresh.h:19-99          (LinkRefresher, RefreshFlag, Hop)
 *   src/linkgraph/refresh.cpp:25-38        (Run)
 *   src/linkgraph/refresh.cpp:140-173      (PredictNextOrder)
 *   src/linkgraph/refresh.cpp:179-234      (RefreshStats)
 *   src/linkgraph/refresh.cpp:247-315      (RefreshLinks)
 *   src/linkgraph/linkgraph_type.h:46-53   (EdgeUpdateMode)
 */

/** `EdgeUpdateMode` (linkgraph_type.h:46-53). A set, not an enum: an update is
 * always one of Increase/Refresh plus one of Restricted/Unrestricted. */
export interface EdgeUpdate {
  /** Add to what is there, rather than raising it to at least the new value. */
  increase: boolean;
  /** A vehicle cannot load at the source, so the link is restricted (:204). */
  restricted: boolean;
}

/** One order, reduced to what the refresher reads. */
export interface RefreshOrder {
  kind: 'station' | 'depot' | 'conditional';
  /** Station id for `station`; ignored otherwise. */
  station?: number;
  /** `OLFB_NO_LOAD` — a link whose source cannot be loaded at is restricted. */
  noLoad?: boolean;
  /** `OUFB_NO_UNLOAD`. With noLoad, a consist leaves this stop carrying nothing. */
  noUnload?: boolean;
  /** Conditional order: the order index it may jump to. */
  skipTo?: number;
}

/** The consist, reduced to what the refresher reads. */
export interface RefreshConsist {
  /** Carrying capacity per cargo type. A cargo absent here creates no edge. */
  capacities: ReadonlyMap<string, number>;
  /** `GetDisplayMaxSpeed`. Zero means the consist cannot move — no links (:195). */
  maxSpeed: number;
  /** Was the consist carrying cargo when the walk starts (`last_loading_station`)? */
  hasCargo?: boolean;
}

/** One predicted link, as the refresher emits it. */
export interface PredictedLink {
  cargo: string;
  from: number;
  to: number;
  /** Predicted capacity. Usage is always 0 — nothing has moved yet (§4). */
  capacity: number;
  /** Estimated travel time in ticks (:209). */
  time: number;
  mode: EdgeUpdate;
}

/** Where the refresher writes its links, and how it measures the map. */
export interface RefreshWorld {
  /** Manhattan tile distance between two stations, or null if either is gone. */
  distance(a: number, b: number): number | null;
  emit(link: PredictedLink): void;
}

/**
 * `RefreshFlag` (refresh.h:28-34). `WasRefit`/`ResetRefit`/`InAutorefit` are
 * absent: our order model has no refit flag, so the refit bookkeeping they
 * drive has nothing to track (spec 66 §7).
 */
interface Flags {
  /** A conditional jump happened; the given next order may be used as-is. */
  useNext: boolean;
  /** The consist could leave the last cargo stop carrying something. */
  hasCargo: boolean;
}

/**
 * `CanLeaveWithCargo` — a consist that arrives, cannot unload-and-reload, and
 * was carrying nothing, carries nothing onward. An "unload all + no load" order
 * therefore breaks the chain (refresh.cpp:304).
 */
function canLeaveWithCargo(order: RefreshOrder, hasCargo: boolean): boolean {
  if (!order.noLoad) return true; // it can pick something up here
  // No loading: it leaves with whatever it kept, which is nothing unless it was
  // told not to unload either.
  return hasCargo && order.noUnload === true;
}

/**
 * The travel-time estimate (:206-209): the time to cross the gap at *half* the
 * consist's max speed. `4096` is `2 × 2048`, the tiles/tick scale.
 */
export function travelTimeEstimate(distance: number, maxSpeed: number): number {
  if (maxSpeed <= 0) return 0;
  return Math.trunc((distance * 4096) / maxSpeed);
}

/** Upstream's `Hop` key (refresh.h:58-78): (from, to, cargo). */
const hopKey = (from: number, to: number): string => `${from}:${to}`;

/**
 * `LinkRefresher::RefreshStats` (:179-234) for one order pair.
 *
 * Every cargo the consist can carry gets an edge, with usage 0: the refresher
 * predicts *capacity*, and usage is what actually moved. That is the whole
 * distinction between this and the delivery path.
 */
function refreshStats(
  fromOrder: RefreshOrder, toOrder: RefreshOrder,
  consist: RefreshConsist, world: RefreshWorld,
): void {
  const from = fromOrder.station;
  const to = toOrder.station;
  // Both must be valid, and different — a self-link is not a link (:187).
  if (from === undefined || to === undefined || from === to) return;
  // A consist that cannot move should not create links (:195).
  if (consist.maxSpeed <= 0) return;
  const dist = world.distance(from, to);
  if (dist === null) return;

  const time = travelTimeEstimate(dist, consist.maxSpeed);
  // A link is at least partly restricted if a vehicle can't load at its source.
  const restricted = fromOrder.noLoad === true;

  for (const [cargo, capacity] of consist.capacities) {
    if (capacity <= 0) continue;
    world.emit({
      cargo, from, to, capacity, time,
      // The full-load branch (:216-228) is deferred: one of its three arms is
      // RandomRange-driven, and the recalc must stay RNG-free (spec 66 §4).
      // This is the arm upstream takes whenever the vehicle is not full-loading.
      mode: { increase: false, restricted },
    });
  }
}

/**
 * `LinkRefresher::Run` (:25-38) plus `RefreshLinks` (:247-315) and
 * `PredictNextOrder` (:140-173), flattened into one walk with an explicit
 * branch queue rather than C++'s recursive copies of the refresher.
 *
 * The `Hop` set is the termination proof: a hop is (from, to), and seeing one
 * twice stops that branch. Upstream is explicit that this is a heuristic — the
 * order language is Turing-complete, so there is no exact answer (refresh.h:51).
 */
export function refreshLinks(
  orders: readonly RefreshOrder[], consist: RefreshConsist, world: RefreshWorld,
  startOrder = 0,
): void {
  const n = orders.length;
  if (n === 0) return;

  const seen = new Set<string>();
  /** Branches still to walk: conditional jumps fork one each (:163-164). */
  const queue: { cur: number; next: number; flags: Flags; hops: number }[] = [{
    cur: startOrder, next: startOrder,
    flags: { useNext: false, hasCargo: consist.hasCargo === true },
    hops: 0,
  }];

  while (queue.length > 0) {
    const branch = queue.shift()!;
    let { cur, next, hops } = branch;
    const flags = { ...branch.flags };

    while (next >= 0 && next < n) {
      // PredictNextOrder (:149-171): step past conditionals, forking a branch
      // down each one's skip-to target, until a usable non-conditional order.
      let guard = 0;
      while (next >= 0 && next < n && (!flags.useNext || orders[next]!.kind === 'conditional')) {
        flags.useNext = true;
        const order = orders[next]!;
        if (order.kind === 'conditional') {
          const skipTo = order.skipTo;
          // num_hops is bounded by the order count (:158).
          if (skipTo !== undefined && skipTo >= 0 && skipTo < n && hops < n) {
            queue.push({ cur, next: skipTo, flags: { ...flags }, hops: hops + 1 });
          }
        }
        next = (next + 1) % n;
        hops++;
        // The modulo makes the order list circular, as upstream's GetNext does;
        // this guard is the walk's own bound, independent of the hop set.
        if (++guard > n) { next = -1; break; }
      }
      if (next < 0 || next >= n) break;

      const key = hopKey(cur, next);
      if (seen.has(key)) break;
      seen.add(key);

      // Don't use the same order again; choose a new one next round (:291).
      flags.useNext = false;

      const nextOrder = orders[next]!;
      // Skip link refreshing if the next order won't do anything with cargo
      // (:294) — but keep walking, so a depot between two stations is stepped
      // over rather than ending the route.
      if (nextOrder.kind !== 'station') continue;

      const curOrder = orders[cur]!;
      if (curOrder.kind === 'station') {
        if (canLeaveWithCargo(curOrder, flags.hasCargo)) {
          flags.hasCargo = true;
          refreshStats(curOrder, nextOrder, consist, world);
        } else {
          flags.hasCargo = false;
        }
      }

      // `cur` only advances on stations, so the refresher always has two
      // stations to draw an edge between (:312-314).
      cur = next;
    }
  }
}
