/**
 * Trains — entities, consists, movement, depot handling, orders v0.
 *
 * Upstream: ref/openttd @ 15.3, src/train_cmd.cpp (movement model),
 * src/vehicle_base.h (advance units). Spec: docs/spec/06-trains.md.
 *
 * Movement model: trains advance along a path of (tile, trackdir) pieces.
 * Progress accumulates in advance units (axial step 192 ×16/tile,
 * corner-crossing step 256 ×8/piece — vehicle_base.h:412-415); each part
 * follows the same piece list offset by its length (8 units = 1/2 piece...
 * simplified: parts occupy successive pieces).
 *
 * P4 scope: buy/sell in depot, movement with exact speed physics,
 * pathfinding to depot targets, reversing at dead ends, orders v0
 * (loop over depot waypoints). Breakdowns flagged but inert until P6
 * (needs reliability/date model). Crashes on collision: basic stop.
 */

import { GameMap, Slope, TileType } from './map';
import { Prices } from './prices';
import { RailType, getRailTileType, RailTileType, getDepotDirection, getTrackBits } from './rail';
import { RailPathfinder } from './pathfind';
import {
  hasSignalOnTrackdir, hasSignalOnTrack, getSignalStateByTrackdir, getSignalType, isPbsSignal,
  reservePath, unreservePath, BlockSignalUpdater, hasSignals, presignalPathPenalty,
} from './signals';
import { trackdirToTrack as tdToTrack } from './trackdir';
import {
  Trackdir, TRACKDIR_TO_DIRECTION, pieceAdvanceCost, reverseTrackdir,
  trackdirToTrack, TRACKDIR_TO_EXITDIR, DIAGDIR_DELTAS, EXITDIR_REACHES_TRACKDIRS,
} from './trackdir';
import {
  AccelModel, AccelStatus, ConsistCache, ConsistPart, computeConsistCache,
  curveSpeedLimit, updateTrainSpeed, SpeedState, VEHICLE_LENGTH,
} from './train_physics';
import { slopeDirOfTrackdir } from './trackdir';
import {
  RAIL_ENGINES, RailEngineSpec, RailVehType, engineBuyCost,
  PR_BUILD_VEHICLE_TRAIN, PR_BUILD_VEHICLE_WAGON,
} from './data/rail_engines';
import { EngineClass } from './data/rail_engines';
import { Randomizer } from './random';
import { DAY_TICKS } from './tick';
import { insertOrder } from './orders_edit';
import { makeOrderBackup, restoreOrderBackup, type OrderBackupEntry } from './order_backup';
import {
  changeServiceInterval, isValidVehicleName, refitCost, refitCostFactor, refitMask,
  type ServiceIntervalState,
} from './vehicle_manage';
import { ALL_GROUP, DEFAULT_GROUP, type GroupFlag } from './groups';
import {
  RenewList, checkAutoreplaceValidity, defaultAutoreplaceSettings, engineInClimate,
  isEngineBuildable, newEngineType, type RenewEngine, type RenewVehicle,
} from './autoreplace';
import {
  checkVehicleBreakdown, engineReliability, handleBreakdown, newBreakdownState,
  serviceVehicle, startupEngineReliability, type EngineReliability, type VehicleBreakdown,
} from './breakdown';

/** Default engine decay_speed (EngineInfo.decay_speed is not in our spec — refinement). */
const DEFAULT_DECAY_SPEED = 20;
/** Dedicated breakdown RNG seed offset (keeps it off the main _random stream). */
const BREAKDOWN_SEED_SALT = 0x00b4eac0;
/** Dedicated crash RNG seed offset (P4d; off the main _random stream). */
const CRASH_SEED_SALT = 0x0c7a5400;
/** crash_anim_pos at which wagons start being removed (train_cmd.cpp:3771). */
const CRASH_ANIM_MAX = 4440;
/** Days per year for max_age (engine.cpp:445 uses DAYS_IN_LEAP_YEAR). */
const DAYS_IN_LEAP_YEAR = 366;
/** feeder_payment_share default % (economy_settings.ini:207). */
const FEEDER_PAYMENT_SHARE = 75;

export enum TrainState {
  InDepot = 0,
  Moving = 1,
  Stopped = 2,
  Crashed = 3,
  Loading = 4,
}

/** TrainForceProceeding (train.h:38-41) — CmdForceTrainProceed's "pass signal
 *  at danger" state machine. */
export enum ForceProceedState {
  None = 0,
  Stuck = 1,
  Signal = 2,
}

/** Conditional-order test variable (order_type.h OrderConditionVariable subset). */
export type OrderCondVariable = 'load_percentage' | 'reliability' | 'max_speed' | 'unconditionally';
/** Conditional-order comparator (order_type.h OrderConditionComparator). */
export type OrderCondOp = 'eq' | 'ne' | 'lt' | 'le' | 'gt' | 'ge' | 'is_true' | 'is_false';

export interface TrainOrder {
  type: 'goto_depot' | 'goto_station' | 'conditional';
  /** Depot tile, or station id for goto_station (unused for conditional). */
  tile: number;
  /**
   * R7 (spec 106 §8): `OrderDepotTypeFlag::Service` (order_type.h:107-111) —
   * this depot order exists to service the vehicle, not to stop it.
   *
   * Upstream reads it at arrival (vehicle.cpp:2567-2568): a service order
   * releases the vehicle back onto its route once serviced, a plain depot order
   * halts it there. That is the whole difference between the vehicle list's
   * "send for servicing" and "send to depot".
   *
   * **Optional and absent by default**, so every order in the pinned replay
   * corpus keeps halting exactly as before.
   */
  serviceOnly?: boolean;
  /** Wait at the station until every wagon is full (order_type.h OLFB_FULL_LOAD). */
  fullLoad?: boolean;
  /** Do not pick up cargo here (OLFB_NO_LOAD). */
  noLoad?: boolean;
  /** Do not drop cargo here (OUFB_NO_UNLOAD). */
  noUnload?: boolean;
  /** Transfer cargo here for onward carriage (OUFB_TRANSFER, P6c). */
  transfer?: boolean;
  /** Conditional order: variable to test. */
  condVariable?: OrderCondVariable;
  /** Conditional order: comparator. */
  condOp?: OrderCondOp;
  /** Conditional order: right-hand value. */
  condValue?: number;
  /** Conditional order: order index to jump to when the condition holds. */
  skipTo?: number;
  /** Timetabled travel ticks to this order (order_base.h:54). Present ⇒ travel-timetabled. */
  travelTime?: number;
  /** Timetabled wait ticks at this order (order_base.h:53). Present ⇒ wait-timetabled. */
  waitTime?: number;
  /**
   * S5 (spec 59 §1): per-leg speed cap (`MTF_TRAVEL_SPEED`, order_base.h:56).
   * `0xffff` / absent = no limit. Stored and validated; not yet enforced by the
   * physics (spec 59 §10).
   */
  maxSpeed?: number;
  /**
   * K3 (CmdOrderRefit, order_cmd.cpp:1634-1673): cargo to refit to while
   * loading at this order. Like `maxSpeed` above, stored and validated only —
   * no automatic refit-at-load runs in the tick yet (documented deferral).
   */
  refitCargo?: string | undefined;
}

/**
 * DetermineNextTrainForceProceeding (train_cmd.cpp:2140-2162) — exact port.
 * Crashed, or already granted a one-signal pass → clears back to None. Not
 * stuck yet → jump straight to Stuck (in depot) or Signal (elsewhere); this
 * looks odd for a command meant to unstick a stuck train, but that's what
 * upstream does — the "not stuck" branch never actually reads next_tile.
 * Stuck → look at the very next tile past the head: only plain rail carrying
 * a signal reachable from the head's exit direction earns Signal, else it
 * stays Stuck.
 */
export function determineNextForceProceeding(map: GameMap, train: Train): ForceProceedState {
  if (train.state === TrainState.Crashed || train.forceProceed === ForceProceedState.Signal) {
    return ForceProceedState.None;
  }
  if (!train.stuck) {
    return train.state === TrainState.InDepot ? ForceProceedState.Stuck : ForceProceedState.Signal;
  }
  const head = train.path[train.headPiece];
  if (!head) return ForceProceedState.Stuck;
  const exitdir = TRACKDIR_TO_EXITDIR[head.td]!;
  const [dx, dy] = DIAGDIR_DELTAS[exitdir]!;
  const x = map.tileX(head.tile) + dx;
  const y = map.tileY(head.tile) + dy;
  if (!map.isValidXY(x, y)) return ForceProceedState.Stuck;
  const nextTile = map.tileXY(x, y);
  if (map.getTileType(nextTile) !== TileType.Railway || !hasSignals(map, nextTile)) {
    return ForceProceedState.Stuck;
  }
  let newTracks = 0;
  for (const td of EXITDIR_REACHES_TRACKDIRS[exitdir]!) newTracks |= 1 << trackdirToTrack(td);
  newTracks &= getTrackBits(map, nextTile);
  if (newTracks === 0) return ForceProceedState.Stuck;
  let track = 0; // FindFirstTrack: lowest set bit
  while (((newTracks >> track) & 1) === 0) track++;
  return hasSignalOnTrack(map, nextTile, track) ? ForceProceedState.Signal : ForceProceedState.Stuck;
}

let nextTrainId = 1;

/** Reset ID allocator (tests / new game). */
export function resetTrainIds(): void {
  nextTrainId = 1;
}
/** Bump the id allocator past a loaded max so post-load buys don't reuse ids (P13c). */
export function bumpTrainIds(minNext: number): void {
  if (minNext > nextTrainId) nextTrainId = minNext;
}

export class Train {
  readonly id: number;
  state = TrainState.InDepot;
  parts: ConsistPart[] = [];
  cache!: ConsistCache;
  speed: SpeedState = { curSpeed: 0, subspeed: 0, progress: 0 };

  /** Piece path the head follows: history ring so parts trail the head. */
  path: Array<{ tile: number; td: Trackdir }> = [];
  /** Index of the piece the head is currently on. */
  headPiece = 0;
  /** Advance-units progressed into the current piece. */
  pieceProgress = 0;

  /** Depot tile while in depot. */
  depotTile: number;

  orders: TrainOrder[] = [];
  currentOrder = 0;

  breakdownFlag = false;
  /** Reliability + breakdown state (P4c). Null unless breakdowns are enabled. */
  breakdown: VehicleBreakdown | null = null;

  /** Crash animation counter (P4d): 0 = not crashed, else crash_anim_pos (train_cmd.cpp:3744). */
  crashCtr = 0;
  /** Passengers killed in the crash (train_cmd.cpp:3142 Vehicle::Crash). */
  victims = 0;

  /** PBS: path index up to which the train holds reservations. */
  reservedTo = 0;

  /** Cargo aboard. `feederShare` accumulates transfer credits (P6c; 0 for normal). */
  cargo: Array<{ type: string; amount: number; sourceStation: number; loadTick: number; feederShare?: number }> = [];
  /** Loading state at a station (ticks remaining in current load cycle). */
  loadingAtStation = 0;
  loadCycle = 0;

  /** Profit this year, raw money (P12c; vehicle_base.h:234, we drop the <<8 fract). */
  profitThisYear = 0;
  /** Profit last year, raw money (vehicle_base.h:235). Feeds the rating. */
  profitLastYear = 0;
  /** Tick the vehicle was built (economy_age source, vehicle_base.h). */
  buildTick = 0;

  /** Timetable (P11e): ticks elapsed in the current order (base_consist.h:37). */
  currentOrderTime = 0;
  /** Signed ticks late; negative = early (base_consist.h:38). */
  latenessCounter = 0;
  /** Global tick the timetable begins at; 0 = unset (base_consist.h:39). */
  timetableStart = 0;
  /** VehicleFlag::TimetableStarted (base_consist.h:22). */
  timetableStarted = false;
  /** S5: VehicleFlag::AutofillTimetable / AutofillPreserveWaitTime (base_consist.h:23-24). */
  autofill = false;
  autofillPreserveWait = false;

  /**
   * Custom name (pV; CmdRenameVehicle, vehicle_cmd.cpp:1078). Empty = the
   * default engine name, so the hash only picks it up once one is set.
   */
  name = '';
  /** Service interval + its custom/percent flags (CmdChangeServiceInt, :1116). */
  serviceInterval = 0;
  servintIsCustom = false;
  servintIsPercent = false;
  /**
   * VehicleRailFlag::Reversing (train_cmd.cpp:2129) — set when a moving train is
   * told to reverse under the realistic accel model: it brakes first, and the
   * direction flip happens once cur_speed reaches 0.
   */
  reversing = false;

  /**
   * Vehicle group (pX; group_cmd.cpp:524-551). DEFAULT_GROUP = ungrouped, which
   * is what every vehicle stays at until a group command moves it.
   */
  groupId: number = DEFAULT_GROUP;

  /**
   * VehicleRailFlag::Stuck (train_cmd.cpp) — the pathfinder couldn't route this
   * train this tick. Nothing in this sim's tick loop sets this yet (no
   * stuck-detection wiring exists — same "stored, not yet enforced" status as
   * TrainOrder.maxSpeed), but DetermineNextTrainForceProceeding reads it, so
   * it's modeled now rather than assumed.
   */
  stuck = false;
  /** TrainForceProceeding (train.h:38-41) — CmdForceTrainProceed. */
  forceProceed: ForceProceedState = ForceProceedState.None;

  constructor(depotTile: number) {
    this.id = nextTrainId++;
    this.depotTile = depotTile;
  }

  get frontTile(): number {
    return this.path.length > 0 ? this.path[this.headPiece]!.tile : this.depotTile;
  }

  addPart(spec: RailEngineSpec): void {
    this.parts.push({ spec, cargoWeight: 0, slopeDir: 0 });
    // MultiHead engines add a rear unit (upstream two-part engine)
    if (spec.vehType === RailVehType.MultiHead) {
      this.parts.push({ spec, cargoWeight: 0, slopeDir: 0 });
    }
    this.recache();
  }

  recache(): void {
    this.cache = computeConsistCache(this.parts);
  }

  get engClass(): EngineClass {
    return this.parts[0]?.spec.engClass ?? EngineClass.Steam;
  }

  get railType(): RailType {
    return (this.parts[0]?.spec.railType ?? 0) as RailType;
  }
}

/**
 * True when `parts[i]` is the rear half of a MultiHead pair (`Train::
 * IsRearDualheaded`). `addPart` always pushes a MultiHead front immediately
 * followed by its rear (same `spec` object reference), so adjacency +
 * reference equality is enough to tell them apart without a dedicated flag.
 */
export function isRearMultiheadPart(parts: readonly ConsistPart[], i: number): boolean {
  const p = parts[i];
  const prev = i > 0 ? parts[i - 1] : undefined;
  return !!p && p.spec.vehType === RailVehType.MultiHead && !!prev && prev.spec === p.spec;
}

/**
 * How many parts a *single* (non-chain) move at index `i` carries along:
 * 2 if `i` is an intact MultiHead front (its rear immediately follows),
 * else 1. Mirrors `GetLastEnginePart` — a lone engine's "last engine part"
 * is its own multiheaded rear, never split off.
 */
function multiheadPairLength(parts: readonly ConsistPart[], i: number): number {
  const p = parts[i]!;
  const next = parts[i + 1];
  return p.spec.vehType === RailVehType.MultiHead && !!next && next.spec === p.spec ? 2 : 1;
}

/** Would inserting right after `afterIndex` land inside an intact MultiHead
 *  pair? (`InsertInConsist`'s articulated-part assert, generalised to us
 *  having no assert-based programming model — this rejects instead.) */
function wouldSplitPair(parts: readonly ConsistPart[], afterIndex: number): boolean {
  return isRearMultiheadPart(parts, afterIndex + 1);
}

export interface MoveRailVehicleResult {
  ok: boolean;
  error?: 'no-such-train' | 'crashed' | 'bad-index' | 'rear-engine' | 'different-depot' |
    'not-in-depot' | 'would-split-pair' | 'invalid-destination';
  newTrainId?: number;
}

/** Manager-level opt-in flags persisted in save/load (P13b). */
export interface TrainManagerState {
  timetablesEnabled: boolean;
  breakdownsEnabled: boolean;
  breakdownSeed: number;
  bdTick: number;
  gameMonths: number;
  /** Live breakdown-RNG state (advances with daily rolls); null if never used. */
  bdRngState: [number, number] | null;
  /** Crashes (P4d): enabled flag, seed, and live crash-RNG state. */
  crashesEnabled: boolean;
  crashSeed: number;
  crashRngState: [number, number] | null;
  /** Autorenew (P11f): enabled flag + engine_renew_months. */
  autorenewEnabled: boolean;
  autorenewMonths: number;
  /** K3 (order_backup.cpp): the one pending order backup, or null/absent if none. */
  orderBackup?: OrderBackupEntry | null;
}

export interface TrainHooks {
  /** Station id at a tile, or undefined. */
  stationAt?: (tile: number) => number | undefined;
  /** Load cargo: returns loaded amount of `type`. `source`/`feederShare` are set
   *  when the batch came from the station's transfer queue (P6c). */
  takeCargo?: (stationId: number, type: string, maxAmount: number, tick: number) =>
    { amount: number; enqueueTick: number; source?: number; feederShare?: number };
  /** Deliver cargo (final): returns full-route income + runs industry/subsidy/ledger. */
  deliver?: (cargoType: string, amount: number, sourceStation: number, destStation: number, loadTick: number, tick: number) => number;
  /** Raw transported income for a leg, no side effects (P6c transfer payment). */
  transferValue?: (cargoType: string, amount: number, sourceStation: number, atStation: number, loadTick: number, tick: number) => number;
  /** Re-queue a transferred batch at a station, keeping its provenance (P6c). */
  transferCargo?: (atStation: number, cargoType: string, amount: number, source: number, feederShare: number, loadTick: number) => void;
  /** Report loading visit (rating inputs). */
  visited?: (stationId: number, speed: number) => void;
  onIncome?: (income: number) => void;
  currentTick?: () => number;
  /** A train crashed (P17e news) — reports the crashed train's id + victims. */
  onCrash?: (trainId: number, victims: number) => void;
}

export class TrainManager {
  trains = new Map<number, Train>();
  private pf: RailPathfinder;
  readonly blockUpdater: BlockSignalUpdater;
  /** Signals need re-evaluation (set by track/signal/train changes). */
  signalsDirty = true;
  hooks: TrainHooks = {};
  /** Active engine roster — swapped by NewGRF Action 0 overrides (P14h). */
  roster: readonly RailEngineSpec[] = RAIL_ENGINES;

  /**
   * Q1 (spec 93 §5): the climate whose engines are buildable, or null to offer
   * every engine regardless — which is what the sim did before Q1, and stays
   * the default so the determinism corpus is unmoved. `GameState` sets it from
   * `landscape` when `enableClimateEngines()` is called, mirroring the opt-in
   * `IndustryManager.enableClimateRosters` already uses.
   */
  climateFilter: string | null = null;

  /** Turn the per-climate roster on. Mirrors `enableClimateRosters` (N1). */
  enableClimateEngines(landscape: string): void {
    this.climateFilter = landscape;
  }

  /**
   * Breakdowns (P4c). Opt-in: default off so existing determinism fixtures are
   * untouched. When on, trains age + break down using a dedicated RNG (off the
   * main _random stream) and the breakdown state joins the hash + save.
   */
  breakdownsEnabled = false;
  private breakdownSeed = 0;
  private engineParams = new Map<number, EngineReliability>();
  /** Elapsed game months (set by Simulation) — drives engine-reliability aging. */
  gameMonths = 0;

  /**
   * Autoreplace rules (pY, spec 38): the per-company renew list, keyed by
   * (from-engine, group). Applied when a train visits a depot. Empty by default
   * → no replacement, behaviour unchanged.
   */
  readonly renewList = new RenewList();
  /** Company autoreplace settings (company_settings.ini:51-88). */
  autoreplaceSettings = defaultAutoreplaceSettings();
  /**
   * Group lookups the renew list needs (spec 38 §1). Defaulted to the
   * no-groups answers so TrainManager still works standalone in tests;
   * GameState points them at the real GroupManager.
   */
  groupDeps = {
    inGroup: (search: number, g: number): boolean => search === g,
    hasFlag: (_g: number, _f: GroupFlag): boolean => false,
    isRealGroup: (_g: number): boolean => false,
  };
  /** Days since 1920-01-01, for IsEngineBuildable. Set by Simulation. */
  dateDays = 0;

  /**
   * K3 (order_backup.cpp): the one pending order backup (this sim has a single
   * implicit "user", so a single slot suffices — see order_backup.ts header).
   * Opt-in: only `sellTrain(id, true)` ever sets it, so untouched sell/build
   * command streams (the pinned determinism corpus) never see one.
   */
  orderBackup: OrderBackupEntry | null = null;

  /**
   * P11d compatibility: a bare engine→engine swap is an ALL_GROUP rule with no
   * "when old" condition (spec 38 §8), so the old API and its tests keep working
   * over the one renew-list code path.
   */
  setAutoreplace(fromEngineId: number, toEngineId: number): void {
    this.renewList.add(fromEngineId, toEngineId, ALL_GROUP, false);
  }
  /** Breakdown tick counter (own; drives daily rolls + the delay countdown). */
  private bdTick = 0;

  /**
   * Timetables (P11e). Opt-in: default off so existing determinism fixtures are
   * untouched. When on, trains accumulate current-order time, track a signed
   * lateness counter, hold early arrivals at the platform, and the timetable
   * state joins the hash + save. Per-order travel/wait times ride the order list.
   */
  timetablesEnabled = false;
  /** Turn timetables on (spec docs/spec/22-timetables.md). */
  enableTimetables(): void {
    this.timetablesEnabled = true;
  }

  /**
   * Autorenew (P11f): renew an old vehicle to a fresh one of the same engine on a
   * depot visit (autoreplace_cmd.cpp:302, NeedsAutorenewing vehicle.cpp:156). Opt-in.
   * `autorenewMonths` is the upstream `engine_renew_months` (internal convention:
   * negative = renew that many months BEFORE max_age; 0 = at max_age). Default off.
   */
  autorenewEnabled = false;
  autorenewMonths = 0;
  enableAutorenew(months = 0): void {
    this.autorenewEnabled = true;
    this.autorenewMonths = months;
    // pY: the same two settings under their upstream names, so the renew list
    // and the P11f depot-visit path read one truth (spec 38 §3).
    this.autoreplaceSettings.engineRenew = true;
    this.autoreplaceSettings.engineRenewMonths = months;
  }

  /** Vehicle age in days from build tick (vehicle.cpp:1412 daily age++). */
  private ageDays(train: Train): number {
    const tick = this.hooks.currentTick?.() ?? 0;
    return Math.trunc((tick - train.buildTick) / DAY_TICKS);
  }
  /** max_age in days = lifelength × 366 (engine.cpp:445). */
  private maxAgeDays(train: Train): number {
    return (train.parts[0]?.spec.baseLife ?? 0) * DAYS_IN_LEAP_YEAR;
  }
  /** NeedsAutorenewing (vehicle.cpp:156-170): enabled && age past the renew window. */
  needsAutorenew(train: Train): boolean {
    if (!this.autorenewEnabled || train.parts.length === 0) return false;
    return this.ageDays(train) - this.maxAgeDays(train) >= this.autorenewMonths * 30;
  }

  /**
   * Roll per-vehicle profit at the year boundary (vehicle.cpp:3025-3026):
   * profit_last_year = profit_this_year; profit_this_year = 0.
   */
  rollProfitYear(): void {
    for (const train of this.trains.values()) {
      train.profitLastYear = train.profitThisYear;
      train.profitThisYear = 0;
    }
  }

  /** Manager-level opt-in flags for save/load (P13b). Per-train state rides the
   *  train serialization; the engineParams cache rebuilds lazily from the seed. */
  serializeState(): TrainManagerState {
    return {
      timetablesEnabled: this.timetablesEnabled,
      breakdownsEnabled: this.breakdownsEnabled,
      breakdownSeed: this.breakdownSeed,
      bdTick: this.bdTick,
      gameMonths: this.gameMonths,
      bdRngState: this._bdRng ? [this._bdRng.state[0], this._bdRng.state[1]] : null,
      crashesEnabled: this.crashesEnabled,
      crashSeed: this.crashSeed,
      crashRngState: this._crashRng ? [this._crashRng.state[0], this._crashRng.state[1]] : null,
      autorenewEnabled: this.autorenewEnabled,
      autorenewMonths: this.autorenewMonths,
      orderBackup: this.orderBackup,
    };
  }
  restoreState(st: TrainManagerState): void {
    this.timetablesEnabled = st.timetablesEnabled;
    this.breakdownsEnabled = st.breakdownsEnabled;
    this.breakdownSeed = st.breakdownSeed;
    this.bdTick = st.bdTick;
    this.gameMonths = st.gameMonths;
    if (st.bdRngState) {
      this._bdRng = new Randomizer();
      this._bdRng.state = [st.bdRngState[0] >>> 0, st.bdRngState[1] >>> 0];
    } else {
      this._bdRng = null;
    }
    this.crashesEnabled = st.crashesEnabled ?? false;
    this.crashSeed = st.crashSeed ?? 0;
    if (st.crashRngState) {
      this._crashRng = new Randomizer();
      this._crashRng.state = [st.crashRngState[0] >>> 0, st.crashRngState[1] >>> 0];
    } else {
      this._crashRng = null;
    }
    this.autorenewEnabled = st.autorenewEnabled ?? false;
    this.autorenewMonths = st.autorenewMonths ?? 0;
    this.orderBackup = st.orderBackup ?? null;
  }

  /** Timetabled travel/wait ticks for an order (0 when untimetabled). */
  private getTimetabledTravel(o: TrainOrder): number {
    return o.travelTime ?? 0;
  }
  private getTimetabledWait(o: TrainOrder): number {
    return o.waitTime ?? 0;
  }

  /**
   * Total timetable cycle duration in ticks, or null when the timetable is
   * incomplete (INVALID_TICKS) — every non-conditional order must have both
   * travel and wait times (order_cmd.cpp:486, order_base.h:421).
   */
  private timetableTotalDuration(orders: TrainOrder[]): number | null {
    let sum = 0;
    for (const o of orders) {
      if (o.type === 'conditional') continue;
      if (o.travelTime === undefined || o.waitTime === undefined) return null;
      sum += o.travelTime + o.waitTime;
    }
    return sum;
  }

  /**
   * UpdateVehicleTimetable (timetable_cmd.cpp:469-575). `travelling` = a travel
   * leg just finished (arrival); false = a wait leg just finished (departure).
   * No implicit/auto orders in our model → first_manual_order = 0. Autofill is
   * not ported (documented deferral).
   */
  private updateVehicleTimetable(train: Train, travelling: boolean): void {
    const timeTaken = train.currentOrderTime;
    train.currentOrderTime = 0;

    const order = train.orders[train.currentOrder];
    if (!order) return;

    let justStarted = false;
    if (train.currentOrder === 0 && travelling) {
      justStarted = !train.timetableStarted;
      if (train.timetableStart !== 0) {
        const ttCounter = this.hooks.currentTick?.() ?? 0;
        train.latenessCounter = ttCounter - train.timetableStart; // :498
        train.timetableStart = 0;
      }
      train.timetableStarted = true;
    }

    if (!train.timetableStarted) return; // :506
    if (justStarted) return; // :518

    const timetabled = travelling ? this.getTimetabledTravel(order) : this.getTimetabledWait(order); // :550

    // Early-but-untimetabled waits still bank lateness while early (:556).
    if (timetabled === 0 && (travelling || train.latenessCounter >= 0)) return;

    train.latenessCounter -= timetabled - timeTaken; // :558

    if (train.latenessCounter > timetabled) { // :565
      const cycle = this.timetableTotalDuration(train.orders);
      if (cycle !== null && train.latenessCounter > cycle) {
        train.latenessCounter %= cycle;
      }
    }
  }

  /**
   * Distribute timetable start ticks across a shared-order group for auto-
   * separation (CmdSetTimetableStart, timetable_cmd.cpp:377-405). `trainIds` is
   * the route group; each vehicle gets `startTick + idx*totalDuration/numVehs`.
   * Requires a complete timetable. Sorted by (currentOrder, id) — deterministic
   * (upstream VehicleTimetableSorter, minus the OT_LOADING adjustment we can't
   * reproduce). Returns false when the timetable is incomplete or the group empty.
   */
  setTimetableStart(trainIds: number[], startTick: number): boolean {
    const vehs = trainIds
      .map((id) => this.trains.get(id))
      .filter((t): t is Train => !!t);
    if (vehs.length === 0) return false;
    const totalDuration = this.timetableTotalDuration(vehs[0]!.orders);
    if (totalDuration === null) return false;
    vehs.sort((a, b) => (a.currentOrder - b.currentOrder) || (a.id - b.id));
    const numVehs = vehs.length;
    let idx = 0;
    for (const w of vehs) {
      w.latenessCounter = 0;
      w.timetableStarted = false;
      w.timetableStart = startTick + Math.trunc((idx * totalDuration) / numVehs); // :400
      idx++;
    }
    return true;
  }

  constructor(
    private map: GameMap,
    private prices: Prices,
    private accelModel: AccelModel = AccelModel.Realistic,
  ) {
    // Pre-signal path penalty (V4 follow-on): a red entry/combo signal costs
    // extra so the pathfinder routes around it. Returns 0 without pre-signals →
    // maps that use none (incl. the whole determinism corpus) are byte-identical.
    this.pf = new RailPathfinder(map, false, (tile, td) => presignalPathPenalty(map, tile, td));
    this.blockUpdater = new BlockSignalUpdater(map, (tile, track) => this.isOccupied(tile, track));
  }

  /**
   * Crashes (P4d). Opt-in: default off so determinism fixtures are untouched.
   * When on, two trains meeting on a tile crash; `crashCtr`/`victims` join the
   * hash + save; victims use a dedicated RNG off the main stream.
   */
  crashesEnabled = false;
  private crashSeed = 0;
  private _crashRng: Randomizer | null = null;
  enableCrashes(gameSeed: number): void {
    this.crashesEnabled = true;
    this.crashSeed = (gameSeed ^ CRASH_SEED_SALT) >>> 0;
  }
  private crashRng(): Randomizer {
    if (!this._crashRng) {
      this._crashRng = new Randomizer();
      this._crashRng.setSeed(this.crashSeed);
    }
    return this._crashRng;
  }

  /** Turn breakdowns on, seeding the dedicated RNG from the game seed. */
  enableBreakdowns(gameSeed: number): void {
    this.breakdownsEnabled = true;
    this.breakdownSeed = (gameSeed ^ BREAKDOWN_SEED_SALT) >>> 0;
    for (const train of this.trains.values()) this.initBreakdown(train);
  }

  /** Reliability params for an engine — pure fn of (seed, engine id), so it is
   *  reproducible after save/load without replaying RNG state. */
  private engParamsFor(spec: RailEngineSpec): EngineReliability {
    let p = this.engineParams.get(spec.id);
    if (!p) {
      const r = new Randomizer();
      r.setSeed((this.breakdownSeed ^ Math.imul(spec.id + 1, 0x9e3779b1)) >>> 0);
      p = startupEngineReliability(r, spec.baseLife, DEFAULT_DECAY_SPEED);
      this.engineParams.set(spec.id, p);
    }
    return p;
  }

  /** Engine reliability at the current game age. */
  private engineReliabilityNow(spec: RailEngineSpec): number {
    return engineReliability(this.engParamsFor(spec), this.gameMonths);
  }

  /** Initialise a train's breakdown state from its lead engine. */
  private initBreakdown(train: Train): void {
    const spec = train.parts[0]?.spec;
    if (!spec) return;
    const params = this.engParamsFor(spec);
    train.breakdown = newBreakdownState(this.engineReliabilityNow(spec), params.spdDec);
  }

  /** True if any train part occupies (tile, track). */
  isOccupied(tile: number, track: number): boolean {
    for (const train of this.trains.values()) {
      if (train.state !== TrainState.Moving) continue;
      for (let p = 0; p < train.parts.length; p++) {
        const idx = train.headPiece - p;
        if (idx < 0) break;
        const piece = train.path[idx];
        if (piece && piece.tile === tile && tdToTrack(piece.td) === track) return true;
      }
    }
    return false;
  }

  /** Buy an engine/wagon into a train stationed at a depot. */
  buyVehicle(depotTile: number, engineId: number, trainId?: number): { ok: boolean; cost: number; trainId?: number } {
    if (getRailTileType(this.map, depotTile) !== RailTileType.Depot) {
      return { ok: false, cost: 0 };
    }
    const spec = this.roster[engineId];
    if (!spec) return { ok: false, cost: 0 };
    // Q1 (spec 93 §5): an engine outside the map's climate cannot be bought.
    //
    // Deliberately *not* `isEngineBuildable` here: that also gates on the
    // introduction date, and `buyVehicle` has never done so — the purchase UI
    // filters by date and the command trusts it. Adding the date check would
    // be a real behaviour change wearing a climate change's clothes, so this
    // tests the climate bit alone, and only when the filter is on.
    if (this.climateFilter !== null && !engineInClimate(spec.climates, this.climateFilter)) {
      return { ok: false, cost: 0 };
    }

    const cost = engineBuyCost(spec, (base) =>
      this.prices.computeBase(base === PR_BUILD_VEHICLE_WAGON ? PR_BUILD_VEHICLE_WAGON : PR_BUILD_VEHICLE_TRAIN),
    );

    let train: Train;
    if (trainId !== undefined && this.trains.has(trainId)) {
      train = this.trains.get(trainId)!;
      if (train.state !== TrainState.InDepot) return { ok: false, cost: 0 };
    } else {
      if (spec.vehType === RailVehType.Wagon) return { ok: false, cost: 0 }; // wagons need a train
      train = new Train(depotTile);
      train.buildTick = this.hooks.currentTick?.() ?? 0;
      this.trains.set(train.id, train);
      // K3 (order_backup.cpp:102-110 OrderBackup::Restore): a fresh primary
      // vehicle built at the same depot as a pending backup picks it back up.
      // Tile-only match (no per-command ownership exists here to also gate on
      // "user" — see order_backup.ts header).
      if (this.orderBackup && this.orderBackup.tile === depotTile) {
        restoreOrderBackup(this.trains.values(), train, this.orderBackup);
        this.orderBackup = null;
      }
    }
    train.addPart(spec);
    if (this.breakdownsEnabled && train.breakdown === null) this.initBreakdown(train);
    return { ok: true, cost, trainId: train.id };
  }

  /**
   * `backupOrders` mirrors upstream `CmdSellVehicle`'s `backup_order` param
   * (vehicle_cmd.cpp:232,256 — `if (front->IsPrimaryVehicle() && backup_order)
   * OrderBackup::Backup(front, client_id);`): opt-in, off by default, so a
   * plain `sellTrain(id)` call is unaffected (K3).
   */
  sellTrain(trainId: number, backupOrders = false): { ok: boolean; refund: number } {
    const train = this.trains.get(trainId);
    if (!train || train.state !== TrainState.InDepot) return { ok: false, refund: 0 };
    let refund = 0;
    for (const p of train.parts) {
      refund += engineBuyCost(p.spec, (base) => this.prices.computeBase(base));
    }
    if (backupOrders && train.parts.length > 0) {
      this.orderBackup = makeOrderBackup(this.trains.values(), train, train.depotTile);
    }
    this.trains.delete(trainId);
    return { ok: true, refund };
  }

  /**
   * R7 (spec 106 §4): sell **one part** of a consist, or that part and every
   * part behind it — `WID_D_SELL` vs `WID_D_SELL_CHAIN` (depot_gui.cpp:1099-1110).
   *
   * `sellTrain` above sells a whole consist, which is what the depot window's
   * "sell all" does. The per-vehicle sell buttons need this: upstream passes
   * one boolean to `CMD_SELL_VEHICLE` and it decides how much of the chain goes
   *
   * ```cpp
   * bool sell_cmd = (v->type == VEH_TRAIN && (widget == WID_D_SELL_CHAIN || _ctrl_pressed));
   * ```
   *
   * The same depot/crashed guards as `moveRailVehicle` apply, for the same
   * reason: a moving train is not a thing you can take a wagon out of. And a
   * rear multihead part is not sellable on its own — selling it would leave a
   * front half with no rear, which `isRearMultiheadPart` exists to prevent in
   * the move path too. Selling the *front* of an intact pair takes both.
   *
   * Emptying the consist deletes the train, matching the move path.
   */
  sellRailVehicle(
    trainId: number, index: number, sellChain: boolean,
  ): { ok: boolean; refund: number; error?: string } {
    const train = this.trains.get(trainId);
    if (!train) return { ok: false, refund: 0, error: 'no-such-train' };
    if (train.state === TrainState.Crashed) return { ok: false, refund: 0, error: 'crashed' };
    if (train.state !== TrainState.InDepot) return { ok: false, refund: 0, error: 'not-in-depot' };
    if (index < 0 || index >= train.parts.length) {
      return { ok: false, refund: 0, error: 'bad-index' };
    }
    if (isRearMultiheadPart(train.parts, index)) {
      return { ok: false, refund: 0, error: 'rear-engine' };
    }
    const count = sellChain
      ? train.parts.length - index
      : multiheadPairLength(train.parts, index);
    const sold = train.parts.splice(index, count);
    let refund = 0;
    for (const p of sold) {
      refund += engineBuyCost(p.spec, (base) => this.prices.computeBase(base));
    }
    if (train.parts.length === 0) this.trains.delete(trainId);
    else train.recache();
    return { ok: true, refund };
  }

  /**
   * UI-I5 start/stop toggle (CmdStartStopVehicle, vehicle_cmd.cpp): a moving
   * train halts (VS_STOPPED — the tick loop skips non-Moving trains); a stopped
   * train resumes; an in-depot train with orders is released (exitDepot).
   */
  startStop(trainId: number): boolean {
    const train = this.trains.get(trainId);
    if (!train || train.parts.length === 0) return false;
    if (train.state === TrainState.Moving) {
      train.state = TrainState.Stopped;
      train.speed.curSpeed = 0;
      train.speed.subspeed = 0;
      return true;
    }
    if (train.state === TrainState.Stopped) {
      train.state = TrainState.Moving;
      return true;
    }
    if (train.state === TrainState.InDepot && train.orders.length > 0) {
      return this.exitDepot(train);
    }
    return false;
  }

  /**
   * UI-I5 send-to-depot (CmdSendToDepot, vehicle_cmd.cpp — faithful subset): inject
   * a goto_depot order for the train's home depot as the current order so it heads
   * there. Conditional-target fix-up via the shared order editor.
   */
  sendToDepot(trainId: number, serviceOnly = false): boolean {
    const train = this.trains.get(trainId);
    if (!train || train.parts.length === 0) return false;
    const at = train.currentOrder;
    // R7 (spec 106 §8): `service` marks the order as a servicing visit, so
    // arrival releases the train instead of halting it (vehicle.cpp:2567-2568).
    // Only set when asked, so an untouched call inserts the identical order it
    // always did.
    const order: TrainOrder = { type: 'goto_depot', tile: train.depotTile };
    if (serviceOnly) order.serviceOnly = true;
    insertOrder(train, at, order);
    train.currentOrder = at;
    return true;
  }

  /**
   * UI-I5 clone (CmdCloneVehicle, vehicle_cmd.cpp — faithful subset): build a new
   * train in the source's home depot with the same consist (MultiHead pairs
   * collapsed to one buy) and a copy of the order list. Returns the total cost.
   */
  cloneTrain(trainId: number): { ok: boolean; cost: number; trainId?: number } {
    const src = this.trains.get(trainId);
    if (!src || src.parts.length === 0) return { ok: false, cost: 0 };
    const depot = src.depotTile;
    if (getRailTileType(this.map, depot) !== RailTileType.Depot) return { ok: false, cost: 0 };
    const buys: number[] = [];
    for (let i = 0; i < src.parts.length; i++) {
      const spec = src.parts[i]!.spec;
      buys.push(spec.id);
      if (spec.vehType === RailVehType.MultiHead) i++; // skip the auto-added rear unit
    }
    let cost = 0;
    let newId: number | undefined;
    for (const eng of buys) {
      const res = this.buyVehicle(depot, eng, newId);
      if (!res.ok) return { ok: false, cost };
      cost += res.cost;
      newId = res.trainId;
    }
    if (newId === undefined) return { ok: false, cost: 0 };
    const nt = this.trains.get(newId)!;
    nt.orders = src.orders.map((o) => ({ ...o }));
    nt.currentOrder = 0;
    return { ok: true, cost, trainId: newId };
  }

  /**
   * CmdMoveRailVehicle (train_cmd.cpp:1211-1405) — reorder a wagon/engine
   * within a consist, or move it to/from another consist stopped in the same
   * depot. Faithful-but-simplified port: upstream's Train is a per-wagon
   * linked-list node (Next/Previous), so ArrangeTrains splices pointers and a
   * moved *front engine* physically becomes/stops being the object other
   * state (orders, name, unit number, group) is attached to — the 14-case
   * comment at train_cmd.cpp:1319-1332 enumerates exactly which vehicle
   * "keeps" that state after each kind of move.
   *
   * Here a `Train` IS the whole consist (`parts: ConsistPart[]`), so there is
   * no per-wagon object for orders/name/groupId to follow — they always stay
   * on whatever `Train` object remains after the move (i.e. on `src`, unless
   * every part was moved out, in which case `src` is deleted and the moved
   * segment carries nothing of it). This is a deliberate, documented
   * deviation from upstream's exact promotion/inheritance matrix, justified
   * by our `Train` modelling a whole consist rather than a single wagon.
   *
   * `dstTrainId`: an existing train id to splice into (after `dstIndex`), or
   * -1 to start a brand new train (upstream: `dest_veh == INVALID_VEHICLE`).
   * `dstIndex`: index of the dst part to insert *after* — "put after"
   * semantics exactly match upstream's `dest_veh` (there is no insert-at-
   * front position; a dst train must already have at least one part).
   * `moveChain`: move `srcIndex` and everything after it (upstream `move_chain`).
   *
   * Not ported: `FindGoodVehiclePos` auto-snap-to-free-wagon (UI convenience,
   * not a validation rule — pick an explicit dst instead), and
   * `CheckTrainAttachment`'s max_train_length / NewGRF wagon-attach callback
   * (no such setting or callback mechanism exists anywhere in this sim).
   */
  moveRailVehicle(
    srcTrainId: number, srcIndex: number, dstTrainId: number, dstIndex: number, moveChain: boolean,
  ): MoveRailVehicleResult {
    const src = this.trains.get(srcTrainId);
    if (!src) return { ok: false, error: 'no-such-train' };
    // :1219 — crashed vehicles may never be rearranged inside the depot.
    if (src.state === TrainState.Crashed) return { ok: false, error: 'crashed' };
    if (srcIndex < 0 || srcIndex >= src.parts.length) return { ok: false, error: 'bad-index' };
    // :1263 — a rear dual-headed part may never be a direct move target.
    if (isRearMultiheadPart(src.parts, srcIndex)) return { ok: false, error: 'rear-engine' };

    const newTrain = dstTrainId === -1;
    const dst = newTrain ? undefined : this.trains.get(dstTrainId);
    if (!newTrain && !dst) return { ok: false, error: 'no-such-train' };
    if (dst && dst.state === TrainState.Crashed) return { ok: false, error: 'crashed' };

    // :972 / :976 — both chains must be stopped in a depot before editing;
    // folds the "in depot" + "stopped" upstream checks into one, since this
    // sim's TrainState enum makes InDepot and Stopped mutually exclusive.
    if (src.state !== TrainState.InDepot) return { ok: false, error: 'not-in-depot' };
    if (dst && dst.state !== TrainState.InDepot) return { ok: false, error: 'not-in-depot' };
    // :969 — merging into another train requires the same depot tile.
    if (dst && dst.depotTile !== src.depotTile) return { ok: false, error: 'different-depot' };

    // Whole-chain-to-new-train, starting at the very front: ArrangeTrains sets
    // *dst_head = src and *src_head = nullptr — the "new" train is literally
    // the same VehicleID as before; nothing actually moves (train_cmd.cpp:
    // 1152-1160). A true no-op, not a destroy+recreate.
    if (newTrain && moveChain && srcIndex === 0) {
      return { ok: true, newTrainId: src.id };
    }

    const segLen = moveChain ? src.parts.length - srcIndex : multiheadPairLength(src.parts, srcIndex);
    const segment = src.parts.slice(srcIndex, srcIndex + segLen);

    if (newTrain) {
      src.parts.splice(srcIndex, segLen);
      const nt = new Train(src.depotTile);
      nt.parts = segment;
      nt.recache();
      this.trains.set(nt.id, nt);
      if (src.parts.length === 0) this.trains.delete(src.id);
      else src.recache();
      return { ok: true, newTrainId: nt.id };
    }

    const sameTrain = dst === src;
    if (sameTrain) {
      if (dstIndex < 0 || dstIndex >= src.parts.length) return { ok: false, error: 'bad-index' };
      // Putting the segment "after" a position inside itself is meaningless —
      // upstream's vehicle-pointer model can't even express this once the
      // segment is unlinked; our index-based one has to reject it explicitly.
      if (dstIndex >= srcIndex && dstIndex < srcIndex + segLen) {
        return { ok: false, error: 'invalid-destination' };
      }
      if (wouldSplitPair(src.parts, dstIndex)) return { ok: false, error: 'would-split-pair' };
      src.parts.splice(srcIndex, segLen);
      // dstIndex was expressed against the pre-removal array; shift it down
      // by the removed length if it sat after the removed segment.
      const insertAt = dstIndex > srcIndex ? dstIndex - segLen + 1 : dstIndex + 1;
      src.parts.splice(insertAt, 0, ...segment);
      src.recache();
      return { ok: true, newTrainId: src.id };
    }

    const dstTrain = dst!;
    if (dstIndex < 0 || dstIndex >= dstTrain.parts.length) return { ok: false, error: 'bad-index' };
    if (wouldSplitPair(dstTrain.parts, dstIndex)) return { ok: false, error: 'would-split-pair' };
    src.parts.splice(srcIndex, segLen);
    dstTrain.parts.splice(dstIndex + 1, 0, ...segment);
    dstTrain.recache();
    if (src.parts.length === 0) this.trains.delete(src.id);
    else src.recache();
    return { ok: true, newTrainId: dstTrain.id };
  }

  /* ------------------------------------------------ pV vehicle management */

  /**
   * CmdRenameVehicle (vehicle_cmd.cpp:1078-1101). Empty name resets to default;
   * otherwise the name must pass the length cap + be unique among our trains.
   * Spec docs/spec/35-vehicle-management.md §1.
   */
  renameTrain(trainId: number, name: string): boolean {
    const train = this.trains.get(trainId);
    if (!train || train.parts.length === 0) return false;
    const others: string[] = [];
    for (const t of this.trains.values()) if (t !== train && t.name !== '') others.push(t.name);
    if (!isValidVehicleName(name, others)) return false;
    train.name = name;
    return true;
  }

  /**
   * CmdForceTrainProceed (train_cmd.cpp:2168-2185) — "pass signal at danger".
   * Upstream gates this on IsPrimaryVehicle() + CheckOwnership(); the primary
   * check is `train.parts.length > 0` here (every Train in this sim is already
   * a whole consist, so there's no secondary-unit id to reject), and this
   * sim's commands carry no per-command ownership gate at all (see
   * commands/train.ts header — single-player-oriented).
   */
  forceProceed(trainId: number): boolean {
    const train = this.trains.get(trainId);
    if (!train || train.parts.length === 0) return false;
    train.forceProceed = determineNextForceProceeding(this.map, train);
    return true;
  }

  /**
   * CmdChangeServiceInt (vehicle_cmd.cpp:1116-1140) — spec §2. Non-custom calls
   * always succeed and install the company default; custom values outside the
   * clamp range are rejected (upstream rejects rather than clamps).
   */
  setServiceInterval(trainId: number, interval: number, isCustom: boolean, isPercent: boolean): boolean {
    const train = this.trains.get(trainId);
    if (!train || train.parts.length === 0) return false;
    const st: ServiceIntervalState | null = changeServiceInterval('train', interval, isCustom, isPercent);
    if (!st) return false;
    train.serviceInterval = st.interval;
    train.servintIsCustom = st.isCustom;
    train.servintIsPercent = st.isPercent;
    return true;
  }

  /**
   * CmdRefitVehicle (vehicle_cmd.cpp:493-560) — spec §7. The whole consist is
   * refitted (`only_this` false, the depot-refit case); each part that can carry
   * cargo and whose engine's refit mask contains the cargo is switched, and the
   * per-part refit cost is summed. Legal only stopped in a depot; a crashed
   * train is rejected. Cargo aboard is dumped (upstream empties on refit).
   */
  refitTrain(trainId: number, cargo: string): { ok: boolean; cost: number; capacity: number } {
    const train = this.trains.get(trainId);
    if (!train || train.parts.length === 0) return { ok: false, cost: 0, capacity: 0 };
    // :516-521 — refit only when stopped in a depot; :523 crashed is destroyed.
    if (train.state !== TrainState.InDepot) return { ok: false, cost: 0, capacity: 0 };
    if (train.crashCtr > 0) return { ok: false, cost: 0, capacity: 0 };

    let cost = 0;
    let capacity = 0;
    let anyRefit = false;
    for (const part of train.parts) {
      // :388 — engines that can't carry cargo are skipped entirely.
      if (part.spec.capacity === 0) continue;
      const isWagon = part.spec.vehType === RailVehType.Wagon;
      const mask = refitMask(
        isWagon
          ? { kind: 'wagonOrRoad', defaultCargo: part.spec.cargo ?? '' }
          : { kind: 'trainEngine' },
      );
      const current = part.refitCargo ?? part.spec.cargo;
      if (!mask.includes(cargo)) {
        // :393-397 — not refittable: its capacity still counts if the cargo matches.
        if (current === cargo) capacity += part.spec.capacity;
        continue;
      }
      // :429 GetRefitCost — refit_cost is 0 for every original engine (spec §7).
      const base = this.prices.computeBase(
        isWagon ? PR_BUILD_VEHICLE_WAGON : PR_BUILD_VEHICLE_TRAIN,
      );
      cost += refitCost(base, refitCostFactor(0, current, cargo), true);
      part.refitCargo = cargo;
      capacity += part.spec.capacity;
      anyRefit = true;
    }
    if (!anyRefit) return { ok: false, cost: 0, capacity: 0 };
    train.cargo = []; // refitting empties the vehicle
    train.recache();
    return { ok: true, cost, capacity };
  }

  /**
   * CmdReverseTrainDirection, whole-train branch (train_cmd.cpp:2076,2106-2138)
   * — spec §5. Rejects crashed / broken-down trains. Under the realistic accel
   * model a moving train sets the Reversing flag and flips once it has braked to
   * a stop (handled in the tick); otherwise it flips immediately.
   */
  reverseTrain(trainId: number): boolean {
    const train = this.trains.get(trainId);
    if (!train || train.parts.length === 0) return false;
    // :2108 — crashed or broken down cannot be reversed.
    if (train.state === TrainState.Crashed || train.crashCtr > 0) return false;
    if (train.breakdown && train.breakdown.breakdownCtr !== 0) return false;

    if (this.accelModel !== AccelModel.Original && train.speed.curSpeed !== 0) {
      train.reversing = true; // :2129 flip once stopped
      return true;
    }
    train.speed.curSpeed = 0;
    train.speed.subspeed = 0;
    this.reverse(train);
    return true;
  }

  /**
   * CmdMassStartStopVehicle (vehicle_cmd.cpp:666-690) — spec §3. `depotTile`
   * undefined = list-window mode (every train); otherwise only trains whose
   * chain sits in that depot. Trains already in the target state are skipped.
   * Returns how many were toggled.
   */
  massStartStop(start: boolean, depotTile?: number): number {
    let n = 0;
    for (const train of this.trains.values()) {
      if (train.parts.length === 0) continue;
      // :681 — `Stopped != do_start` ⇒ only act on trains not already there.
      const stopped = train.state === TrainState.Stopped || train.state === TrainState.InDepot;
      if (stopped !== start) continue;
      // :683 — depot mode requires the whole chain to be in this depot.
      if (depotTile !== undefined &&
          !(train.state === TrainState.InDepot && train.depotTile === depotTile)) continue;
      if (this.startStop(train.id)) n++;
    }
    return n;
  }

  /**
   * CmdDepotSellAllVehicles (vehicle_cmd.cpp:700-730) — spec §4. Sells every
   * train sitting in `depotTile`; returns the summed refund and the count.
   */
  depotSellAll(depotTile: number): { refund: number; sold: number } {
    if (getRailTileType(this.map, depotTile) !== RailTileType.Depot) return { refund: 0, sold: 0 };
    let refund = 0;
    let sold = 0;
    for (const train of [...this.trains.values()]) {
      if (train.state !== TrainState.InDepot || train.depotTile !== depotTile) continue;
      const res = this.sellTrain(train.id);
      if (res.ok) { refund += res.refund; sold++; }
    }
    return { refund, sold };
  }

  /** Order train to a depot tile and start it. */
  startTrain(trainId: number, destDepot: number): boolean {
    const train = this.trains.get(trainId);
    if (!train || train.parts.length === 0) return false;
    if (train.parts[0]!.spec.vehType === RailVehType.Wagon) return false;

    train.orders = [{ type: 'goto_depot', tile: destDepot }];
    train.currentOrder = 0;

    if (train.state === TrainState.InDepot) {
      return this.exitDepot(train);
    }
    return true;
  }

  /** Set an order list (station ids / depot tiles) and start. */
  setOrders(trainId: number, orders: TrainOrder[]): boolean {
    const train = this.trains.get(trainId);
    if (!train || train.parts.length === 0 || orders.length === 0) return false;
    train.orders = orders;
    train.currentOrder = 0;
    this.advancePastConditionals(train);
    if (train.state === TrainState.InDepot) return this.exitDepot(train);
    return true;
  }

  /** Destination test for the current order. */
  private destTestFor(train: Train): ((tile: number, td: Trackdir) => boolean) | null {
    const order = train.orders[train.currentOrder];
    if (!order) return null;
    if (order.type === 'goto_depot') {
      return (tile) => tile === order.tile && getRailTileType(this.map, tile) === RailTileType.Depot;
    }
    // goto_station: any platform tile of the station
    return (tile) => this.hooks.stationAt?.(tile) === order.tile;
  }

  /** Estimate target tile for the current order. */
  private destTileFor(train: Train): number | null {
    const order = train.orders[train.currentOrder];
    if (!order) return null;
    if (order.type === 'goto_depot') return order.tile;
    // station: estimate to sign tile — hooks provide station lookup by scanning
    // (P6: we pathfind by predicate; estimate needs any tile of the station)
    return this.stationEstimateTile?.(order.tile) ?? null;
  }

  /** Injected: station id → representative tile (sign). */
  stationEstimateTile: ((stationId: number) => number | undefined) | null = null;

  /** Leave depot onto the track in front of the door. */
  private exitDepot(train: Train): boolean {
    const depot = train.depotTile;
    const door = getDepotDirection(this.map, depot);
    const [dx, dy] = DIAGDIR_DELTAS[door]!;
    const ox = this.map.tileX(depot) + dx;
    const oy = this.map.tileY(depot) + dy;
    if (!this.map.isValidXY(ox, oy)) return false;

    const destTest = this.destTestFor(train);
    if (!destTest) return false;
    const estTile = this.destTileFor(train);
    if (estTile === null) return false;

    // Depot exit trackdir: diag td matching door direction
    const depotTd: Trackdir = door === 0 ? 0 : door === 1 ? 1 : door === 2 ? 8 : 9;

    const path = this.pf.find(depot, depotTd, destTest, this.pf.makeEstimateTo(estTile), train.railType);
    if (!path.found) return false;

    train.path = path.path;
    train.headPiece = 0;
    train.pieceProgress = 0;
    train.state = TrainState.Moving;
    train.speed = { curSpeed: 0, subspeed: 0, progress: 0 };
    return true;
  }

  /** Re-path from the current position (e.g. after loading at a station). */
  private repath(train: Train): boolean {
    const destTest = this.destTestFor(train);
    if (!destTest) return false;
    const estTile = this.destTileFor(train);
    if (estTile === null) return false;
    const cur = train.path[train.headPiece];
    if (!cur) return false;

    const path = this.pf.find(cur.tile, cur.td, destTest, this.pf.makeEstimateTo(estTile), train.railType);
    if (!path.found) return false;
    train.path = path.path;
    train.headPiece = 0;
    train.pieceProgress = 0;
    train.reservedTo = 0;
    train.state = TrainState.Moving;
    return true;
  }

  /** Current max speed factoring consist cap + curve limit. */
  private currentMaxSpeed(train: Train): number {
    let max = train.cache.maxSpeed;
    if (this.accelModel === AccelModel.Realistic) {
      // Curve limit from the directions of pieces the parts occupy
      const dirs: number[] = [];
      const lens: number[] = [];
      for (let i = 0; i < train.parts.length; i++) {
        const pieceIdx = Math.max(0, train.headPiece - i);
        const piece = train.path[pieceIdx];
        dirs.push(piece ? TRACKDIR_TO_DIRECTION[piece.td]! : 0);
        lens.push(VEHICLE_LENGTH);
      }
      const curveMax = curveSpeedLimit(dirs, lens, 0);
      max = Math.min(max, curveMax);
    }
    // D5 (spec 69 §1): the order's own speed limit, applied last
    // (train_cmd.cpp:425) so it can only ever slow the train, never lift it
    // past a physical limit. `NO_SPEED_LIMIT` is UINT16_MAX, so the clamp is a
    // no-op for an unlimited order and needs no branch.
    const order = train.orders[train.currentOrder];
    if (order?.maxSpeed !== undefined) max = Math.min(max, order.maxSpeed);
    return Math.min(max, train.cache.maxSpeed);
  }

  /** Update slope dir per part from occupied tiles. */
  private updateSlopes(train: Train): void {
    for (let i = 0; i < train.parts.length; i++) {
      const pieceIdx = Math.max(0, train.headPiece - i);
      const piece = train.path[pieceIdx];
      if (!piece) {
        train.parts[i]!.slopeDir = 0;
        continue;
      }
      const { slope } = this.map.tileSlope(piece.tile);
      train.parts[i]!.slopeDir = slopeDirOfTrackdir(slope as Slope, piece.td);
    }
  }

  /** Per-tick update of all trains. */
  tick(): void {
    if (this.signalsDirty) {
      this.blockUpdater.updateAll();
      this.signalsDirty = false;
    }
    // Collisions first (P4d): crash before anyone moves off the shared tile.
    if (this.crashesEnabled) this.detectCollisions();

    const newDay = this.breakdownsEnabled && this.bdTick % DAY_TICKS === 0;
    let toDelete: number[] | null = null;
    for (const train of this.trains.values()) {
      if (train.state === TrainState.Crashed) {
        if (this.handleCrashedTrain(train)) (toDelete ??= []).push(train.id);
        continue;
      }
      // Timetable: current-order time advances every tick on an active order
      // (train_cmd.cpp:4124), regardless of the 40-tick load cadence.
      if (this.timetablesEnabled &&
          (train.state === TrainState.Moving || train.state === TrainState.Loading)) {
        train.currentOrderTime++;
      }
      if (train.state === TrainState.Loading) {
        this.loadTick(train);
      } else if (train.state === TrainState.Moving) {
        if (this.breakdownsEnabled && train.breakdown && this.stepBreakdown(train, newDay)) {
          continue; // broken down this tick — stopped, no movement
        }
        this.moveTrain(train);
      }
    }
    if (toDelete) for (const id of toDelete) this.trains.delete(id);
    if (this.breakdownsEnabled) this.bdTick++;
  }

  /**
   * Run the reliability/breakdown machine for a moving train. Returns true if the
   * train is stopped for a breakdown this tick (caller skips its movement).
   */
  private stepBreakdown(train: Train, newDay: boolean): boolean {
    const bd = train.breakdown!;
    // Daily failure roll (upstream OnNewDay → CheckVehicleBreakdown).
    if (newDay) checkVehicleBreakdown(bd, this.breakdownRng(), train.speed.curSpeed, false);
    const step = handleBreakdown(bd, this.bdTick, true);
    if (step.stopped) {
      train.speed.curSpeed = 0;
      train.speed.subspeed = 0;
      train.breakdownFlag = true;
      return true;
    }
    train.breakdownFlag = false;
    return false;
  }

  /** Lazily-constructed dedicated breakdown RNG (seeded from the game seed). */
  private _bdRng: Randomizer | null = null;
  private breakdownRng(): Randomizer {
    if (!this._bdRng) {
      this._bdRng = new Randomizer();
      this._bdRng.setSeed((this.breakdownSeed ^ 0x5eed) >>> 0);
    }
    return this._bdRng;
  }

  /**
   * Detect train-train collisions (P4d): distinct non-crashed trains sharing a
   * tile collide (tile-granularity approximation of CheckTrainCollision,
   * train_cmd.cpp:3219). Both parties crash.
   */
  private detectCollisions(): void {
    const occupant = new Map<number, Train>();
    const collided = new Set<Train>();
    for (const train of this.trains.values()) {
      if (train.crashCtr !== 0) continue;
      if (train.state !== TrainState.Moving && train.state !== TrainState.Loading) continue;
      for (let p = 0; p < train.parts.length; p++) {
        const idx = train.headPiece - p;
        if (idx < 0) break;
        const piece = train.path[idx];
        if (!piece) continue;
        const other = occupant.get(piece.tile);
        if (other && other !== train) {
          collided.add(train);
          collided.add(other);
        } else {
          occupant.set(piece.tile, train);
        }
      }
    }
    for (const train of collided) this.crashTrain(train);
  }

  /** Crash a train (Train::Crash + Vehicle::Crash, train_cmd.cpp:3142, vehicle.cpp:291). */
  private crashTrain(train: Train): void {
    if (train.crashCtr !== 0) return;
    let pass = 0;
    for (const c of train.cargo) if (c.type === 'passengers') pass += c.amount;
    train.victims = 2 + (this.crashRng().next() % (pass + 1)); // +2 crew (train_cmd.cpp:3170)
    train.crashCtr = 1; // non-flooded start
    train.state = TrainState.Crashed;
    train.speed = { curSpeed: 0, subspeed: 0, progress: 0 };
    train.cargo = [];
    unreservePath(this.map, train.path);
    train.reservedTo = 0;
    this.signalsDirty = true;
    this.hooks.onCrash?.(train.id, train.victims);
  }

  /**
   * Advance a crashed train's animation; past CRASH_ANIM_MAX remove one wagon
   * every 32 ticks (train_cmd.cpp:3771). Returns true when the train is gone.
   */
  private handleCrashedTrain(train: Train): boolean {
    train.crashCtr++;
    if (train.crashCtr >= CRASH_ANIM_MAX && train.crashCtr % 32 === 0) {
      train.parts.pop();
      if (train.parts.length === 0) return true;
      train.recache();
    }
    return false;
  }

  /**
   * Signal check ahead: returns true if the train may advance onto the next
   * piece. Red block signal or unreservable PBS path → hold.
   */
  private mayAdvance(train: Train): boolean {
    const nextIdx = train.headPiece + 1;
    const next = train.path[nextIdx];
    if (!next) return true; // arrival handled by caller
    const map = this.map;
    if (!hasSignals(map, next.tile)) return true;
    if (!hasSignalOnTrackdir(map, next.tile, next.td)) return true;

    const type = getSignalType(map, next.tile, tdToTrack(next.td));
    if (isPbsSignal(type)) {
      if (train.reservedTo > nextIdx) return true;
      // Try to reserve from the signal to the next signal/end of path
      let end = nextIdx + 1;
      while (end < train.path.length) {
        const p = train.path[end]!;
        if (hasSignals(map, p.tile) && hasSignalOnTrackdir(map, p.tile, p.td)) break;
        end++;
      }
      const segment = train.path.slice(nextIdx, end);
      if (reservePath(map, segment)) {
        train.reservedTo = end;
        this.signalsDirty = true;
        return true;
      }
      return false;
    }

    // Block-style signal: obey its current state
    return getSignalStateByTrackdir(map, next.tile, next.td);
  }

  private moveTrain(train: Train): void {
    this.updateSlopes(train);

    // pV: a train told to reverse under realistic accel brakes first, then flips
    // once stopped (VehicleRailFlag::Reversing, train_cmd.cpp:2129 + :4059).
    if (train.reversing) {
      if (train.speed.curSpeed !== 0) {
        updateTrainSpeed(
          train.speed, train.cache, train.parts, this.accelModel,
          AccelStatus.Brake, train.engClass, 0,
        );
        return;
      }
      train.reversing = false;
      train.speed.subspeed = 0;
      this.reverse(train);
      return;
    }

    const canGo = this.mayAdvance(train);
    const maxSpeed = this.currentMaxSpeed(train);
    const advance = updateTrainSpeed(
      train.speed,
      train.cache,
      train.parts,
      this.accelModel,
      canGo ? AccelStatus.Accel : AccelStatus.Brake,
      train.engClass,
      canGo ? maxSpeed : 0,
    );

    let remaining = advance;
    while (remaining > 0) {
      const piece = train.path[train.headPiece];
      if (!piece) break;
      const cost = pieceAdvanceCost(piece.td);
      const left = cost - train.pieceProgress;
      if (remaining < left) {
        train.pieceProgress += remaining;
        remaining = 0;
      } else {
        // Piece boundary: re-check signal before crossing
        if (!this.mayAdvance(train)) {
          // Halt at the end of the current piece
          train.pieceProgress = cost - 1;
          train.speed.curSpeed = 0;
          train.speed.progress = 0;
          return;
        }
        remaining -= left;
        train.pieceProgress = 0;
        // Release reservation + occupancy of the piece the tail leaves
        const tailIdx = train.headPiece - train.parts.length;
        if (tailIdx >= 0) {
          const tail = train.path[tailIdx];
          if (tail && this.mapHasReservableTile(tail.tile)) {
            unreservePath(this.map, [tail]);
          }
          this.signalsDirty = true;
        }
        train.headPiece++;
        if (train.headPiece >= train.path.length) {
          this.arrive(train);
          return;
        }
      }
    }
    train.speed.progress = remaining;
  }

  private mapHasReservableTile(tile: number): boolean {
    return this.map.getTileType(tile) === 1; // TileType.Railway
  }

  private arrive(train: Train): void {
    // Release all remaining reservations
    unreservePath(this.map, train.path);
    this.signalsDirty = true;

    const dest = train.orders[train.currentOrder];
    if (!dest) {
      train.state = TrainState.Stopped;
      return;
    }

    // Timetable: the travel leg to this order has finished (vehicle.cpp:2194).
    if (this.timetablesEnabled) this.updateVehicleTimetable(train, true);

    if (dest.type === 'goto_depot' && getRailTileType(this.map, dest.tile) === RailTileType.Depot) {
      // Servicing resets reliability + clears the breakdown accumulators.
      if (this.breakdownsEnabled && train.breakdown && train.parts[0]) {
        serviceVehicle(train.breakdown, this.engineReliabilityNow(train.parts[0].spec));
      }
      // Autoreplace old engines with their configured replacements, then autorenew
      // an old (but un-replaced) consist to a fresh one of the same engine.
      this.applyAutoreplaceInDepot(train);
      this.applyAutorenewInDepot(train);
      train.state = TrainState.InDepot;
      train.depotTile = dest.tile;
      train.path = [];
      train.headPiece = 0;
      train.pieceProgress = 0;
      train.reservedTo = 0;
      train.speed = { curSpeed: 0, subspeed: 0, progress: 0 };
      // R7 (spec 106 §8): a *servicing* visit is over once the servicing above
      // has run — the order is consumed and the train resumes its route
      // (vehicle.cpp:2567-2568). A plain depot order leaves it stopped here,
      // which is what every order without the flag keeps doing.
      //
      // The order is *removed*, not merely stepped past: upstream's servicing
      // visit rides `current_order` and never joins the order list at all, so
      // leaving ours in would send the train back to the depot on every lap.
      if (dest.serviceOnly === true) {
        const at = train.currentOrder;
        train.orders.splice(at, 1);
        train.currentOrder = train.orders.length === 0 ? 0 : at % train.orders.length;
        if (train.orders.length > 0) this.exitDepot(train);
      } else {
        train.currentOrder = (train.currentOrder + 1) % Math.max(1, train.orders.length);
      }
      this.advancePastConditionals(train);
      return;
    }

    if (dest.type === 'goto_station') {
      // Begin loading: stay on last piece (platform)
      train.state = TrainState.Loading;
      train.headPiece = Math.max(0, train.path.length - 1);
      train.speed = { curSpeed: 0, subspeed: 0, progress: 0 };
      train.loadCycle = 0;
      this.hooks.visited?.(dest.tile, train.cache.maxSpeed);
      return;
    }

    train.state = TrainState.Stopped;
  }

  /** LOAD_CYCLE_TICKS: upstream load/unload runs in 40-tick cycles. */
  private static readonly LOAD_CYCLE_TICKS = 40;

  /** Loading at a station: unload+pay, then load per cycle; depart when done. */
  /** A roster spec as the autoreplace validity check sees it (spec 38 §2). */
  private renewEngine(spec: RailEngineSpec): RenewEngine {
    return {
      id: spec.id, type: 'train', introDate: spec.introDate,
      railType: spec.railType, isWagon: spec.vehType === RailVehType.Wagon,
      refitMask: spec.cargo === null ? [] : [spec.cargo],
      defaultCargo: spec.cargo,
      climates: spec.climates, // Q1: read only when `climateFilter` is set
    };
  }

  /**
   * GetNewEngineType for one consist part (autoreplace_cmd.cpp:281-317).
   * `alwaysReplace` is the CmdAutoreplaceVehicle execute pass (spec 38 §3).
   */
  private replacementEngineFor(train: Train, spec: RailEngineSpec, alwaysReplace: boolean): number | null {
    const v: RenewVehicle = {
      engineId: spec.id, type: 'train', groupId: train.groupId,
      ageDays: this.ageDays(train), maxAgeDays: this.maxAgeDays(train),
      cargoes: train.cargo.map((c) => c.type),
      isEngine: spec.vehType !== RailVehType.Wagon,
    };
    return newEngineType(v, this.renewList, this.autoreplaceSettings, alwaysReplace, {
      ...this.groupDeps,
      available: (id) => {
        const s = this.roster[id];
        return s !== undefined && isEngineBuildable(
          this.renewEngine(s), 'train', this.dateDays, this.climateFilter ?? undefined,
        );
      },
    });
  }

  /**
   * CmdAutoreplaceVehicle (autoreplace_cmd.cpp:739-822) — the manual "replace
   * now" from the depot window. The chain must be stopped in a depot and not
   * crashed; the replacement itself is the same in-depot path the automatic
   * trigger uses, run with `alwaysReplace` so a "when old" rule fires too.
   * Returns false for upstream's NOTHING_TO_DO / precondition errors.
   */
  autoreplaceVehicle(trainId: number): boolean {
    const train = this.trains.get(trainId);
    if (!train || train.parts.length === 0) return false;
    if (train.crashCtr > 0) return false; // :747 crashed
    if (train.state !== TrainState.InDepot) return false; // :759 IsChainInDepot
    if (this.renewList.size === 0) return false;

    // :770 — the group's ReplaceWagonRemoval overrides the company setting. We
    // replace parts in place (spec 38 §9), so this is reported, not applied.
    let changed = false;
    let cost = 0;
    for (const part of train.parts) {
      const toId = this.replacementEngineFor(train, part.spec, true);
      if (toId === null) continue;
      const newSpec = this.roster[toId];
      if (!newSpec || newSpec.id === part.spec.id) continue;
      if (!checkAutoreplaceValidity(this.renewEngine(part.spec), this.renewEngine(newSpec), this.dateDays)) continue;
      cost += engineBuyCost(newSpec, (base) => this.prices.computeBase(base))
        - engineBuyCost(part.spec, (base) => this.prices.computeBase(base));
      part.spec = newSpec;
      changed = true;
    }
    if (!changed) return false; // :821 STR_ERROR_AUTOREPLACE_NOTHING_TO_DO
    train.recache();
    train.buildTick = this.hooks.currentTick?.() ?? train.buildTick;
    if (cost !== 0) this.hooks.onIncome?.(-cost);
    if (this.breakdownsEnabled) this.initBreakdown(train);
    return true;
  }

  /**
   * Apply autoreplace rules to a train sitting in a depot (autoreplace.cpp): swap
   * each part whose engine is in the replace map to the new engine, charging the
   * price difference (new build cost − old build cost) via the income hook.
   */
  private applyAutoreplaceInDepot(train: Train): void {
    if (this.renewList.size === 0) return;
    let changed = false;
    let cost = 0;
    for (const part of train.parts) {
      const toId = this.replacementEngineFor(train, part.spec, false);
      if (toId === null) continue;
      const newSpec = this.roster[toId];
      if (!newSpec || newSpec.id === part.spec.id) continue;
      // CheckAutoreplaceValidity (autoreplace_cmd.cpp:60-101) — spec 38 §2.
      if (!checkAutoreplaceValidity(this.renewEngine(part.spec), this.renewEngine(newSpec), this.dateDays)) continue;
      cost += engineBuyCost(newSpec, (base) => this.prices.computeBase(base))
        - engineBuyCost(part.spec, (base) => this.prices.computeBase(base));
      part.spec = newSpec;
      changed = true;
    }
    if (changed) {
      train.recache();
      train.buildTick = this.hooks.currentTick?.() ?? train.buildTick; // swapped engine is new
      if (cost !== 0) this.hooks.onIncome?.(-cost);
    }
  }

  /**
   * Autorenew an old train on a depot visit (autoreplace_cmd.cpp:302): reset its
   * age to new and refresh reliability. Renewal cost = new − depreciated-old;
   * with no per-vehicle depreciation model that nets ~0, so no money change here
   * (documented). Runs after autoreplace, which already resets a swapped engine.
   */
  private applyAutorenewInDepot(train: Train): void {
    if (!this.needsAutorenew(train)) return;
    train.buildTick = this.hooks.currentTick?.() ?? 0; // age → 0
    if (this.breakdownsEnabled) this.initBreakdown(train); // fresh reliability
  }

  /** Load percentage of a train (total cargo / total loadable capacity × 100). */
  private loadPercentage(train: Train): number {
    let capacity = 0;
    for (const p of train.parts) if (p.spec.cargo) capacity += p.spec.capacity;
    if (capacity === 0) return 0;
    const aboard = train.cargo.reduce((s, c) => s + c.amount, 0);
    return Math.trunc((aboard * 100) / capacity);
  }

  /** Evaluate a conditional order's comparator (order_cmd.cpp OrderConditionCompare). */
  private evalCondition(train: Train, order: TrainOrder): boolean {
    if (order.condVariable === 'unconditionally') return true;
    let cur: number;
    switch (order.condVariable) {
      case 'load_percentage': cur = this.loadPercentage(train); break;
      case 'reliability': cur = train.breakdown ? Math.trunc((train.breakdown.reliability * 100) / 0xffff) : 100; break;
      case 'max_speed': cur = train.cache.maxSpeed; break;
      default: return false;
    }
    const v = order.condValue ?? 0;
    switch (order.condOp) {
      case 'eq': return cur === v;
      case 'ne': return cur !== v;
      case 'lt': return cur < v;
      case 'le': return cur <= v;
      case 'gt': return cur > v;
      case 'ge': return cur >= v;
      case 'is_true': return cur !== 0;
      case 'is_false': return cur === 0;
      default: return false;
    }
  }

  /**
   * Resolve conditional orders at the current index: while the current order is
   * conditional, jump to `skipTo` when it holds, else advance one order. A guard
   * bounds cycles of all-conditional orders (order_cmd.cpp ProcessOrders).
   */
  private advancePastConditionals(train: Train): void {
    const n = train.orders.length;
    let guard = 0;
    while (train.orders[train.currentOrder]?.type === 'conditional' && guard++ <= n) {
      const order = train.orders[train.currentOrder]!;
      if (this.evalCondition(train, order)) {
        train.currentOrder = (order.skipTo ?? 0) % Math.max(1, n);
      } else {
        train.currentOrder = (train.currentOrder + 1) % Math.max(1, n);
      }
    }
  }

  /** True if any loadable wagon still has free capacity (for full-load orders). */
  private hasFreeCapacity(train: Train): boolean {
    for (const part of train.parts) {
      const cargoType = part.spec.cargo;
      if (!cargoType || part.spec.capacity === 0) continue;
      const capacity = train.parts
        .filter((p) => p.spec.cargo === cargoType)
        .reduce((s, p) => s + p.spec.capacity, 0);
      const aboard = train.cargo
        .filter((c) => c.type === cargoType)
        .reduce((s, c) => s + c.amount, 0);
      if (capacity - aboard > 0) return true;
    }
    return false;
  }

  private loadTick(train: Train): void {
    const order = train.orders[train.currentOrder];
    if (!order || order.type !== 'goto_station') {
      train.state = TrainState.Stopped;
      return;
    }
    const stationId = order.tile;
    const tick = this.hooks.currentTick?.() ?? 0;

    train.loadCycle++;
    if (train.loadCycle < TrainManager.LOAD_CYCLE_TICKS) return;
    train.loadCycle = 0;

    // 1) Unload + payment: cargo not sourced here pays out (unless no-unload set)
    let unloaded = false;
    if (!order.noUnload) {
      for (let i = train.cargo.length - 1; i >= 0; i--) {
        const c = train.cargo[i]!;
        if (c.sourceStation === stationId) continue;
        const feeder = c.feederShare ?? 0;
        if (order.transfer) {
          // Transfer (economy.cpp:1235): credit the feeder share to the vehicle's
          // profit (no company money) and re-queue the batch for onward carriage.
          const legIncome = this.hooks.transferValue?.(c.type, c.amount, c.sourceStation, stationId, c.loadTick, tick) ?? 0;
          const tp = Math.trunc(((legIncome - feeder) * FEEDER_PAYMENT_SHARE) / 100);
          train.profitThisYear += tp; // visual_transfer
          this.hooks.transferCargo?.(stationId, c.type, c.amount, c.sourceStation, feeder + tp, c.loadTick);
        } else {
          // Final delivery (economy.cpp:1217): full route income to the company;
          // shown profit is the remainder after the feeder shares already paid.
          const income = this.hooks.deliver?.(c.type, c.amount, c.sourceStation, stationId, c.loadTick, tick) ?? 0;
          this.hooks.onIncome?.(income);
          train.profitThisYear += income - feeder; // visual_profit
        }
        train.cargo.splice(i, 1);
        unloaded = true;
        break; // one batch per cycle (load_amount pacing simplified per-batch)
      }
    }
    if (unloaded) return;

    // 2) Load: fill wagon capacity with station cargo matching wagon types (unless no-load)
    let loadedAny = false;
    if (!order.noLoad) {
      for (const part of train.parts) {
        const cargoType = part.spec.cargo;
        if (!cargoType || part.spec.capacity === 0) continue;
        const aboard = train.cargo
          .filter((c) => c.type === cargoType)
          .reduce((s, c) => s + c.amount, 0);
        const capacity = train.parts
          .filter((p) => p.spec.cargo === cargoType)
          .reduce((s, p) => s + p.spec.capacity, 0);
        const space = capacity - aboard;
        if (space <= 0) continue;
        const res = this.hooks.takeCargo?.(stationId, cargoType, space, tick);
        if (res && res.amount > 0) {
          // Transferred cargo keeps its original source + feeder share (P6c);
          // normal cargo is sourced here with no feeder share.
          train.cargo.push({
            type: cargoType,
            amount: res.amount,
            sourceStation: res.source ?? stationId,
            loadTick: res.enqueueTick,
            feederShare: res.feederShare ?? 0,
          });
          loadedAny = true;
          break;
        }
      }
    }
    if (loadedAny) return;

    // Full-load: wait at the platform until every loadable wagon is full.
    if (order.fullLoad && this.hasFreeCapacity(train)) return;

    // Timetable: hold at the platform while the vehicle is early
    // (vehicle.cpp:2411, economy.cpp:1858). wait = max(timetabledWait − lateness, 0).
    // Once satisfied, close the wait leg (travelling=false) before departing.
    if (this.timetablesEnabled) {
      const wait = Math.max(this.getTimetabledWait(order) - train.latenessCounter, 0);
      if (train.currentOrderTime < wait) return;
      this.updateVehicleTimetable(train, false);
    }

    // 3) Done: next order, depart
    train.currentOrder = (train.currentOrder + 1) % Math.max(1, train.orders.length);
    this.advancePastConditionals(train);
    if (!this.repath(train)) {
      // Can't route onward: hold (retry next cycle)
      train.state = TrainState.Loading;
    }
  }

  /**
   * Reverse a train mid-track (dead end handling): flip path remainder.
   * Upstream ReverseTrainDirection.
   */
  reverse(train: Train): void {
    if (train.state !== TrainState.Moving) return;
    const remaining = train.path.slice(train.headPiece).reverse();
    train.path = remaining.map((p) => ({ tile: p.tile, td: reverseTrackdir(p.td) }));
    train.headPiece = 0;
    train.pieceProgress = 0;
    train.speed.curSpeed = 0;
  }

  /**
   * Check the head can continue onto the next piece (track still there);
   * returns false when the path is broken (e.g. rail removed) → re-path.
   */
  validatePath(train: Train): boolean {
    for (let i = train.headPiece; i < train.path.length; i++) {
      const p = train.path[i]!;
      const type = getRailTileType(this.map, p.tile);
      if (type === RailTileType.Depot) continue;
      const bits = getTrackBits(this.map, p.tile);
      if (!(bits & (1 << trackdirToTrack(p.td)))) return false;
    }
    return true;
  }

  /** Followable next trackdirs from the head's current piece (junction info). */
  nextChoices(train: Train): Trackdir[] {
    const piece = train.path[train.headPiece];
    if (!piece) return [];
    const exitDir = TRACKDIR_TO_EXITDIR[piece.td]!;
    const [dx, dy] = DIAGDIR_DELTAS[exitDir]!;
    const nx = this.map.tileX(piece.tile) + dx;
    const ny = this.map.tileY(piece.tile) + dy;
    if (!this.map.isValidXY(nx, ny)) return [];
    const nt = this.map.tileXY(nx, ny);
    const bits = getTrackBits(this.map, nt);
    return EXITDIR_REACHES_TRACKDIRS[exitDir]!.filter((td) => bits & (1 << trackdirToTrack(td)));
  }
}
