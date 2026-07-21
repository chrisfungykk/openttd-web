/**
 * GameState — the single container for all deterministic simulation state.
 *
 * Everything here must be integer-only and serializable; the determinism
 * hash walks all of it.
 */

import { SimRandom } from './random';
import { GameMap } from './map';
import { Prices } from './prices';
import { Terraformer } from './terraform';
import { TreeManager } from './trees';
import { TileLoop } from './tileloop';
import { RailBuilder } from './rail';
import { TunnelBridgeBuilder } from './tunnelbridge';
import { TrainManager } from './train';
import { SignalManager } from './signals';
import { StationManager } from './station';
import { RoadBuilder, RoadVehicleManager } from './road';
import { TownManager } from './town';
import { Economy, IndustryManager } from './industry';
import { WaterAirManager } from './watervehicles';
import { LinkGraph, FleetManager } from './linkgraph';
import { SubsidyManager } from './subsidy';
import { CARGO_SPECS, CARGO_AGING_TICKS, transportedGoodsIncome } from './data/cargo';
import type { LandscapeType } from './tgp';

export interface GameStateOptions {
  mapSizeX?: number;
  mapSizeY?: number;
  landscape?: LandscapeType;
}

export class GameState {
  /** Monotonic game tick (upstream TimerGameTick::counter). */
  tick = 0;

  /** Seed the state was created from (recorded for replay). */
  readonly seed: number;

  readonly rng = new SimRandom();
  readonly map: GameMap;
  readonly prices = new Prices();
  readonly landscape: LandscapeType;

  readonly terraformer: Terraformer;
  readonly trees: TreeManager;
  readonly tileLoop: TileLoop;
  readonly rail: RailBuilder;
  readonly tunnelBridge: TunnelBridgeBuilder;
  readonly trainManager: TrainManager;
  readonly signals: SignalManager;
  readonly stationManager: StationManager;
  readonly roadBuilder: RoadBuilder;
  readonly roadVehicles: RoadVehicleManager;
  readonly townManager: TownManager;
  readonly industryManager: IndustryManager;
  readonly economy = new Economy();
  readonly waterAir: WaterAirManager;
  readonly linkGraph: LinkGraph;
  readonly fleet = new FleetManager();

  /**
   * Finances (company_cmd.cpp:617-619): start money = loan = INITIAL_LOAN
   * (100000, economy_type.h:213), max loan 300000 (difficulty def).
   */
  money = 100000;
  loan = 100000;
  maxLoan = 300000;
  static readonly LOAN_INTERVAL = 10000;

  /** Depot ID allocator (upstream Depot pool). */
  nextDepotId = 1;

  /** Subsidies (P9c). Opt-in — null unless enabled (own RNG, doesn't perturb fixtures). */
  subsidyManager: SubsidyManager | null = null;

  /** Turn subsidies on (offers appear monthly; awarded routes pay ×3). */
  enableSubsidies(): void {
    this.subsidyManager = new SubsidyManager(this.seed);
  }

  /**
   * Raw NewGRF buffers applied to this game, in load order (P14h wiring).
   * Recorded so save/load can rebuild the roster overrides on restore
   * (upstream persists the GRF list in the `NGRF`/`_grfconfig` save chunk,
   * saveload.cpp; we embed the bytes so saves stay self-contained).
   */
  loadedGrfs: Uint8Array[] = [];

  /**
   * P6 cargo source stubs: feed `amountPerDay` of `cargo` to a station
   * daily. Replaced by real houses (P8) and industries (P9).
   */
  cargoGenerators: Array<{ stationId: number; cargo: string; amountPerDay: number }> = [];

  constructor(seed: number, opts: GameStateOptions = {}) {
    this.seed = seed >>> 0;
    this.rng.setSeed(this.seed);
    this.landscape = opts.landscape ?? 'temperate';
    this.map = new GameMap(opts.mapSizeX ?? 64, opts.mapSizeY ?? 64);
    this.terraformer = new Terraformer(this.map, this.prices);
    this.trees = new TreeManager(this.map, this.rng.random, this.landscape);
    this.tileLoop = new TileLoop(this.map);
    this.rail = new RailBuilder(this.map, this.prices);
    this.tunnelBridge = new TunnelBridgeBuilder(this.map, this.prices, this.terraformer);
    this.trainManager = new TrainManager(this.map, this.prices);
    this.signals = new SignalManager(this.map, this.prices);
    this.stationManager = new StationManager(this.map, this.prices, this.rng.random);
    this.roadBuilder = new RoadBuilder(this.map, this.prices);
    this.roadVehicles = new RoadVehicleManager(this.map, this.prices);
    this.townManager = new TownManager(this.map, this.rng.random, this.prices, this.stationManager);
    this.industryManager = new IndustryManager(this.map, this.rng.random, this.stationManager);
    this.waterAir = new WaterAirManager(this.map, this.prices, this.stationManager);
    this.linkGraph = new LinkGraph(this.stationManager);
    this.wireTrainHooks();
  }

  private wireTrainHooks(): void {
    const sm = this.stationManager;
    const tm = this.trainManager;

    tm.stationEstimateTile = (sid) => sm.stations.get(sid)?.signTile;

    tm.hooks = {
      currentTick: () => this.tick,
      stationAt: (tile) => sm.stationAt(tile)?.id,
      takeCargo: (stationId, type, maxAmount, tick) => {
        const st = sm.stations.get(stationId);
        const ge = st?.goods.get(type);
        if (!st || !ge || ge.waiting === 0) return { amount: 0, enqueueTick: 0 };
        const amount = Math.min(ge.waiting, maxAmount);
        ge.waiting -= amount;
        ge.timeSincePickup = 0;
        ge.hasRating = true;
        const enqueueTick = ge.enqueueTick;
        // Remaining cargo ages from now (oldest batch just left)
        ge.enqueueTick = tick;
        return { amount, enqueueTick };
      },
      deliver: (cargoType, amount, sourceStation, destStation, loadTick, tick) => {
        const src = sm.stations.get(sourceStation);
        const dst = sm.stations.get(destStation);
        const spec = CARGO_SPECS[cargoType];
        if (!src || !dst || !spec) return 0;
        // Record the link for cargodist
        this.linkGraph.recordLink(cargoType, sourceStation, destStation, amount);
        // Feed any accepting industry in the destination catchment (processing
        // industries convert the input into output goods).
        this.industryManager.deliverCargo(destStation, cargoType, amount);
        const dist = sm.distance(src, dst);
        const transit = Math.trunc((tick - loadTick) / CARGO_AGING_TICKS);
        // Payment inflation applies (economy.cpp:798)
        const payment = Math.floor((spec.initialPayment * this.economy.inflationPayment) / 65536);
        let income = transportedGoodsIncome(amount, dist, transit, spec, payment);
        // Subsidised routes pay a multiplier and get awarded on first delivery (P9c).
        if (this.subsidyManager) {
          income *= this.subsidyManager.onDelivery(
            cargoType,
            (indId) => this.industryManager.industryInStationCatchment(indId, sourceStation),
            (indId) => this.industryManager.industryInStationCatchment(indId, destStation),
          );
        }
        return income;
      },
      visited: (stationId, speed) => {
        const st = sm.stations.get(stationId);
        if (!st) return;
        for (const ge of st.goods.values()) {
          ge.lastSpeed = Math.min(speed, 255);
          ge.lastAge = 0;
        }
      },
      onIncome: (income) => {
        this.money += income;
      },
    };

    // RVs share the same station cargo hooks
    this.roadVehicles.hooks = {
      currentTick: () => this.tick,
      stationIdAt: (tile) => sm.stationAt(tile)?.id,
      takeCargo: tm.hooks.takeCargo!,
      deliver: tm.hooks.deliver!,
      onIncome: (income) => {
        this.money += income;
      },
    };

    // Ships + aircraft too
    this.waterAir.hooks = {
      currentTick: () => this.tick,
      stationIdAt: (tile) => sm.stationAt(tile)?.id,
      stationSign: (sid) => sm.stations.get(sid)?.signTile,
      takeCargo: tm.hooks.takeCargo!,
      deliver: tm.hooks.deliver!,
      onIncome: (income) => {
        this.money += income;
      },
    };
  }
}
