/**
 * GameState — the single container for all deterministic simulation state.
 *
 * Everything here must be integer-only and serializable; the determinism
 * hash walks all of it.
 */

import { SimRandom, Randomizer } from './random';
import { GameMap, TileType } from './map';
import { ClearGround, makeClear } from './clear';
import { DisasterManager, type DisasterHooks } from './disasters';
import { Prices } from './prices';
import { Terraformer } from './terraform';
import { TreeManager } from './trees';
import { TileLoop } from './tileloop';
import { TileAnimationManager, type AnimateTileSpec } from './animation';
import { DEF_SNOWLINE_HEIGHT } from './climate';
import { RailBuilder } from './rail';
import { TunnelBridgeBuilder } from './tunnelbridge';
import { TrainManager } from './train';
import { SignalManager } from './signals';
import { StationManager, CA_TRAIN } from './station';
import { RoadBuilder, RoadVehicleManager } from './road';
import { TownManager, isHouseTile, getHouseType } from './town';
import { HOUSE_BY_ID } from './data/houses';
import { Economy, IndustryManager } from './industry';
import { WaterAirManager } from './watervehicles';
import { WaterBuilder } from './water';
import { LinkGraph, FleetManager } from './linkgraph';
import { SignManager, LandManager } from './signs';
import { ObjectManager } from './objects';
import { GameScriptHost } from './gs_host';
import { emptyTutorial, type TutorialState } from './scripts/tutorial';
import { SubsidyManager, type SubsidyTown } from './subsidy';
import { EnginePreviewManager, type PreviewEngineInput, type PreviewCompanyInput } from './engine_preview';
import { NewsManager, NewsType } from './news';
import { CompanyLedger } from './ledger';
import {
  CompanyManager, MAX_COMPANIES, assetValue, companyValueOf, hostileTakeoverValue, decayBlockPreview,
  type Company, type CompanyAssets,
} from './companies';
import {
  performanceRating, companyAssetValue, companyValue,
  type ScoreStats, type RatingResult,
} from './rating';
import { CARGO_SPECS, CARGO_AGING_TICKS, transportedGoodsIncome } from './data/cargo';
import { GroupManager, type GroupVehicle } from './groups';
import { engineBuyCost, RailVehType, RAIL_ENGINES } from './data/rail_engines';
import { ROAD_ENGINES } from './data/road_engines';
import { SHIP_ENGINES, AIRCRAFT_ENGINES } from './data/water_air_engines';
import { DAY_TICKS } from './tick';
import type { LandscapeType } from './tgp';

/** MAX_LENGTH_DEPOT_NAME_CHARS (depot_type.h:18) / MAX_LENGTH_ENGINE_NAME_CHARS
 *  (engine_type.h:244) — both 32. */
export const MAX_LENGTH_DEPOT_NAME_CHARS = 32;
export const MAX_LENGTH_ENGINE_NAME_CHARS = 32;

export type RenameResult = { ok: true } | { ok: false; error: 'too-long' | 'not-unique' | 'not-found' };

/** Engine roster for a `kind` payload value (K2 rename_engine), matching the
 *  train/road/ship/air convention used by the existing vehicle-* commands. */
function engineRosterFor(kind: string): readonly { id: number }[] {
  switch (kind) {
    case 'road': return ROAD_ENGINES;
    case 'ship': return SHIP_ENGINES;
    case 'air': return AIRCRAFT_ENGINES;
    default: return RAIL_ENGINES;
  }
}

export interface GameStateOptions {
  mapSizeX?: number;
  mapSizeY?: number;
  landscape?: LandscapeType;
}

/** Town-accepted cargoes gated by house acceptance (pax/mail/goods). */
function isTownCargo(cargo: string): boolean {
  return cargo === 'passengers' || cargo === 'mail' || cargo === 'goods';
}
/** Per-house accept value for a town cargo (HouseSpec.cargo_acceptance). */
function houseAccept(spec: { acceptPassengers: number; acceptMail: number; acceptGoods: number }, cargo: string): number {
  return cargo === 'passengers' ? spec.acceptPassengers : cargo === 'mail' ? spec.acceptMail : cargo === 'goods' ? spec.acceptGoods : 0;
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
  /**
   * V4: snow line height — upstream `_settings_game.game_creation.snow_line_height`
   * (landscape.cpp:602-609). Set by worldgen on arctic maps via
   * `calculateSnowLine`; DEF_SNOWLINE_HEIGHT until then. Saved state.
   */
  snowLineHeight: number = DEF_SNOWLINE_HEIGHT;

  /**
   * K1: opt-in gate for farmland UpdateFences + rail TileLoop_Track fences
   * (see tileloop.ts). Off by default — new mechanic, must not alter existing
   * replays/determinism fixtures. Toggled via `set_setting {key:'fences'}`.
   */
  fencesEnabled = false;

  readonly terraformer: Terraformer;
  readonly trees: TreeManager;
  readonly tileLoop: TileLoop;
  /** Q2 (spec 94): per-tile NewGRF animation. Opt-in — see enableTileAnimation. */
  readonly tileAnimation: TileAnimationManager;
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
  readonly water: WaterBuilder;
  readonly linkGraph: LinkGraph;
  /** B6: signs + owned land (command-created; inert in the replay corpus). */
  readonly signs = new SignManager();
  /**
   * S6 (spec 60 §1): placed generic objects (transmitter, lighthouse, …).
   * Empty until a command places one, so the hash is untouched.
   */
  readonly objects = new ObjectManager();
  /**
   * P3 (spec 63): game-script host state — goals, story pages, league tables.
   * Empty until a script (or the console) posts something, so the hash and the
   * save skip it and a scriptless game is byte-identical to one before P3.
   */
  readonly gs = new GameScriptHost();
  /**
   * P4 (spec 64): the built-in tutorial's state. Opt-in — off by default, so
   * the determinism corpus and every existing save are untouched.
   */
  tutorialEnabled = false;
  tutorial: TutorialState = emptyTutorial();
  readonly land = new LandManager();
  /** W4: company HQ tile (null until built). */
  hqTile: number | null = null;
  readonly fleet = new FleetManager();
  /**
   * pX: vehicle groups (spec 37). Empty until a group command creates one, and
   * every vehicle sits at DEFAULT_GROUP until then, so the hash is untouched.
   */
  readonly groups = new GroupManager();

  /**
   * Company economy ledger (P12c): quarterly income/expense/delivery history that
   * feeds performanceRating + companyValue. Observational (not in sim.hash()).
   */
  readonly ledger = new CompanyLedger();

  /**
   * S4 (spec 58): the multi-company registry. Empty and inert until
   * `enableCompanies()`, so the single-company sim and the determinism corpus
   * are untouched.
   */
  readonly companies = new CompanyManager();
  companiesEnabled = false;

  /** News event log (P17e) — observational, wired to crashes/subsidies/etc. */
  readonly news = new NewsManager();

  /**
   * Finances (company_cmd.cpp:617-619): start money = loan = INITIAL_LOAN
   * (100000, economy_type.h:213), max loan 300000 (difficulty def).
   */
  money = 100000;
  loan = 100000;
  maxLoan = 300000;
  static readonly LOAN_INTERVAL = 10000;

  /**
   * E3: scenario-editor mode. Runs as no company (OWNER_NONE) — construction is
   * free and towns/industries are placed by hand. Off by default → normal play
   * and the determinism corpus are untouched.
   */
  editorMode = false;

  /**
   * Q8 (spec 99): this game *is* a scenario — a designed starting position.
   *
   * Separate from `editorMode` because they answer different questions: the
   * editor can be closed while the scenario remains one, and a player loading
   * a scenario starts a fresh game from it rather than resuming an editing
   * session. Saving from the editor sets this; playing from a scenario clears
   * it, because the result is a game, not a scenario.
   */
  isScenario = false;

  /** Deduct `cost` unless in editor mode (free construction, editor.cpp / OWNER_NONE). */
  spend(cost: number): void {
    if (!this.editorMode) this.money -= cost;
  }

  /** Depot ID allocator (upstream Depot pool). */
  nextDepotId = 1;

  /**
   * K2: depot custom names, keyed by depot id. No dedicated Depot registry
   * exists in this sim — rail/road/water depots all draw from the single
   * `nextDepotId` counter and embed their id directly into map tiles — so a
   * bare map keyed by that shared id space is the whole "registry" needed.
   */
  depotNames = new Map<number, string>();

  /**
   * K2: engine custom names, keyed by `${kind}:${id}`. Each vehicle kind's
   * roster (rail/road/ship/air) has its own independent 0-based id space in
   * this sim (unlike upstream's single global EngineID), so renames must be
   * kind-qualified to avoid colliding rail-engine-0 with road-engine-0.
   */
  engineNames = new Map<string, string>();

  /** `CmdRenameDepot` (depot_cmd.cpp — see `IsUniqueDepotName`/`CmdRenameDepot`).
   *  Upstream checks `CheckTileOwnership`; this sim's commands have no
   *  per-command ownership gate (single-player-oriented, spec: commands/train.ts),
   *  so that check is a no-op here. Empty text resets to the auto-generated name. */
  renameDepot(depotId: number, text: string): RenameResult {
    if (depotId < 1 || depotId >= this.nextDepotId) return { ok: false, error: 'not-found' };
    if (text === '') { this.depotNames.delete(depotId); return { ok: true }; }
    if ([...text].length >= MAX_LENGTH_DEPOT_NAME_CHARS) return { ok: false, error: 'too-long' };
    for (const [id, name] of this.depotNames) {
      if (id !== depotId && name === text) return { ok: false, error: 'not-unique' };
    }
    this.depotNames.set(depotId, text);
    return { ok: true };
  }

  /** `CmdRenameEngine` (engine.cpp:1180-1225) — global, no ownership check at
   *  all upstream (engines aren't owned). Empty text resets to the generated name. */
  renameEngine(kind: string, engineId: number, text: string): RenameResult {
    const roster = engineRosterFor(kind);
    if (engineId < 0 || engineId >= roster.length) return { ok: false, error: 'not-found' };
    const key = `${kind}:${engineId}`;
    if (text === '') { this.engineNames.delete(key); return { ok: true }; }
    if ([...text].length >= MAX_LENGTH_ENGINE_NAME_CHARS) return { ok: false, error: 'too-long' };
    for (const [k, name] of this.engineNames) {
      if (k !== key && name === text) return { ok: false, error: 'not-unique' };
    }
    this.engineNames.set(key, text);
    return { ok: true };
  }

  /** Subsidies (P9c). Opt-in — null unless enabled (own RNG, doesn't perturb fixtures). */
  subsidyManager: SubsidyManager | null = null;

  /**
   * Disasters (K6, spec 84). Opt-in — null until `enableDisasters()`, so a
   * default run never constructs the manager at all (own dedicated, salted
   * RNG; mirrors `IndustryManager.enableDynamicOpen`/`RoadVehicleManager.
   * enableCrashes` — see disasters.ts's module doc).
   */
  disasterManager: DisasterManager | null = null;
  /** Delegate object wired in `wireTrainHooks` — see disasters.ts's `DisasterHooks`. */
  disasterHooks!: DisasterHooks;
  /** Salt XORed into the game seed for the disaster RNG (K6, own stream). */
  private static readonly DISASTER_SALT = 0x00d15a57;

  /** Turn disasters on (K6) — dedicated RNG, guarded hash/save. */
  enableDisasters(): void {
    const rng = new Randomizer();
    rng.setSeed((this.seed ^ GameState.DISASTER_SALT) >>> 0);
    this.disasterManager = new DisasterManager(rng);
    this.disasterManager.enabled = true;
  }

  /**
   * Turn on vanilla-town completeness (T1): cities, growth-speed setting, house
   * modernization. Must be called before generateTowns so cities exist at
   * worldgen. Off by default → determinism fixtures byte-identical.
   */
  enableVanillaTowns(growthSpeed = 2): void {
    this.townManager.enableVanillaTowns(this.seed, growthSpeed);
  }

  /**
   * T4 item 4: does the destination station's catchment accept this town cargo?
   * Sums each catchment house tile's `cargo_acceptance` for the cargo and checks
   * `≥ 8` (UpdateStationAcceptance, station_cmd.cpp:634 + AddAcceptedCargoOfHouse,
   * town_cmd.cpp:843). Catchment radius simplified to CA_TRAIN (bus/truck 3,
   * dock 5 are a documented refinement). Early-outs at the threshold.
   */
  stationAcceptsTownCargo(stationId: number, cargo: string): boolean {
    const st = this.stationManager.stations.get(stationId);
    if (!st) return false;
    const map = this.map;
    const seen = new Set<number>();
    let sum = 0;
    for (const pt of st.platformTiles) {
      const px = map.tileX(pt);
      const py = map.tileY(pt);
      for (let dy = -CA_TRAIN; dy <= CA_TRAIN; dy++) {
        for (let dx = -CA_TRAIN; dx <= CA_TRAIN; dx++) {
          const x = px + dx;
          const y = py + dy;
          if (!map.isValidXY(x, y)) continue;
          const t = map.tileXY(x, y);
          if (seen.has(t)) continue;
          seen.add(t);
          if (!isHouseTile(map, t)) continue;
          const spec = HOUSE_BY_ID.get(getHouseType(map, t));
          if (spec) sum += houseAccept(spec, cargo);
          if (sum >= 8) return true;
        }
      }
    }
    return sum >= 8;
  }

  /**
   * Turn on the experimental "New Towns" layer (T2, non-upstream fan design):
   * population tiers + growth tied to cargo service. Zero RNG; composes with T1.
   */
  enableNewTowns(): void {
    this.townManager.enableNewTowns();
  }

  /** Turn subsidies on (offers appear monthly; awarded routes pay ×3). */
  /**
   * S4 (spec 58): turn on the multi-company registry. Opt-in — off, the sim
   * keeps its single implicit company and the determinism corpus is untouched.
   * `count` companies are seeded, and company 0 mirrors the implicit one's
   * money/loan so the existing finance UI keeps reading the same numbers.
   */
  enableCompanies(count = 2): void {
    this.companiesEnabled = true;
    for (let i = 0; i < Math.min(count, MAX_COMPANIES); i++) {
      const c = this.companies.create(i > 0);
      if (!c) break;
      if (i === 0) { c.money = this.money; c.loan = this.loan; c.maxLoan = this.maxLoan; }
    }
  }

  /** The company acting on commands — company 0 until multi-company UI lands. */
  get localCompany(): Company | null {
    return this.companiesEnabled ? this.companies.get(0) : null;
  }

  /** `CalculateCompanyAssetValue`'s inputs for one company (spec 58 §2). */
  companyAssets(id: number): CompanyAssets {
    // Until per-object ownership lands, only company 0 owns the world; every
    // other company starts empty and grows only through a buyout.
    const mine = id === 0;
    const vehicleValues: number[] = [];
    if (mine) {
      for (const t of this.trainManager.trains.values()) {
        if (t.parts.length === 0) continue;
        let v = 0;
        for (const p of t.parts) v += engineBuyCost(p.spec, (base) => this.prices.computeBase(base));
        vehicleValues.push(v);
      }
    }
    return {
      stationFacilities: mine ? this.stationManager.stations.size : 0,
      vehicleValues,
      vehicleCounts: {
        trains: mine ? this.trainManager.trains.size : 0,
        road: mine ? this.roadVehicles.vehicles.size : 0,
        ships: mine ? this.waterAir.ships.size : 0,
        aircraft: mine ? this.waterAir.aircraft.size : 0,
      },
    };
  }

  /** The station-value price base shared by both valuations (pricebase.h:11). */
  stationValuePrice(): number {
    return Math.max(1, Math.floor((100 * this.prices.inflationPrices) / (1 << 19)));
  }

  /** `CalculateCompanyValue(c, includingLoan)` for a registry company. */
  companyValueFor(c: Company, includingLoan = true): number {
    const assets = assetValue(this.companyAssets(c.id), this.stationValuePrice());
    return companyValueOf(assets, c.money, c.loan, includingLoan);
  }

  /** `CalculateHostileTakeoverValue(c)` (economy.cpp:161-192). */
  hostileTakeoverValueFor(c: Company): number {
    const assets = assetValue(this.companyAssets(c.id), this.stationValuePrice());
    return hostileTakeoverValue(assets, c.money, c.loan, c.ledger.old);
  }

  enableSubsidies(): void {
    this.subsidyManager = new SubsidyManager(this.seed);
    // Route subsidy offers/awards/expiries to the news log (P17e).
    this.subsidyManager.onEvent = (kind, s) => {
      this.news.add(NewsType.Subsidies, this.tick, s.srcIndustry, `subsidy_${kind}`);
    };
  }

  /**
   * K4: turn on the town/passenger subsidy variants. Requires `enableSubsidies()`
   * first (same manager, extra offer shapes) — a no-op otherwise, matching the
   * defensive style of `enableNewTowns()` composing with `enableVanillaTowns()`.
   */
  enableSubsidyVariants(): void {
    this.subsidyManager?.enableSubsidyVariants();
  }

  /**
   * K4: town roster for the passenger/town-cargo subsidy variants. Population
   * and tile are real town.ts state; `produces`/`accepts` are empty because
   * this sim has no per-house cargo production/acceptance scan (subsidy.cpp:
   * 279-290/379-389, the `SUBSIDY_TOWN_CARGO_RADIUS` house walk) — so passenger
   * routes (population + distance only) work fully, town-cargo routes are a
   * documented no-op until that scan exists.
   */
  previewSubsidyTowns(): SubsidyTown[] {
    return [...this.townManager.towns.values()].map((t) => ({
      id: t.id, tile: t.xy, population: t.population, produces: [], accepts: [],
    }));
  }

  /** Subsidies (K4): opt-in engine previews (own manager, no RNG — see engine_preview.ts). */
  enginePreviewManager: EnginePreviewManager | null = null;

  enableEnginePreviews(): void {
    this.enginePreviewManager = new EnginePreviewManager();
    this.enginePreviewManager.enable();
    this.enginePreviewManager.onEvent = (o) => {
      this.news.add(NewsType.NewVehicles, this.tick, 0, `engine_preview_${o.kind}`);
    };
  }

  /** Every roster's engines as `EnginePreviewManager` inputs, kind-qualified like `engineNames`. */
  private previewEngineRoster(): PreviewEngineInput[] {
    const out: PreviewEngineInput[] = [];
    for (const e of RAIL_ENGINES) {
      out.push({ id: `rail:${e.id}`, introDate: e.introDate, isWagon: e.vehType === RailVehType.Wagon });
    }
    for (const e of ROAD_ENGINES) out.push({ id: `road:${e.id}`, introDate: e.introDate });
    for (const e of SHIP_ENGINES) out.push({ id: `ship:${e.id}`, introDate: e.introDate });
    for (const e of AIRCRAFT_ENGINES) out.push({ id: `air:${e.id}`, introDate: e.introDate });
    return out;
  }

  /**
   * Registry companies as `GetPreviewCompany` candidates (engine.cpp:909-939).
   * `usesType` has no per-company vehicle-type ledger to consult yet, so every
   * company qualifies — a documented simplification (see engine_preview.ts).
   */
  private previewCompanyRoster(): PreviewCompanyInput[] {
    return this.companies.all().map((c) => ({
      id: c.id, performanceHistory: c.ledger.perfHistory[0] ?? 0,
      usesType: true, blocked: c.blockPreview !== 0,
    }));
  }

  /** `EnginesDailyLoop` (engine.cpp:960-998) — advance any open preview offers. */
  enginePreviewDailyTick(): void {
    if (!this.enginePreviewManager) return;
    this.enginePreviewManager.dailyLoop(this.previewEngineRoster(), this.previewCompanyRoster());
  }

  /** `CalendarEnginesMonthlyLoop` (engine.cpp:1138-1184) — schedule + general release. */
  enginePreviewMonthlyTick(dateDays: number): void {
    if (!this.enginePreviewManager) return;
    this.enginePreviewManager.monthlyLoop(dateDays, this.previewEngineRoster());
  }

  /** `CompaniesGenStatistics`'s quarterly `block_preview` decay (economy.cpp:688). */
  enginePreviewQuarterlyDecay(): void {
    for (const c of this.companies.all()) decayBlockPreview(c);
  }

  /**
   * Raw NewGRF buffers applied to this game, in load order (P14h wiring).
   * Recorded so save/load can rebuild the roster overrides on restore
   * (upstream persists the GRF list in the `NGRF`/`_grfconfig` save chunk,
   * saveload.cpp; we embed the bytes so saves stay self-contained).
   */
  loadedGrfs: Uint8Array[] = [];

  /**
   * pX: the company fleet as the group manager sees it (spec 37 §3). Trains
   * contribute every engine-countable part (`IsEngineCountable` — wagons carry
   * no engine, so only non-wagon parts count); RVs/ships/aircraft are single
   * units. `assign` writes a new group id back onto the concrete vehicle.
   *
   * Age is in days from the build tick, matching `economy_age`'s use in
   * `GroupStatistics::CountVehicle` (group_cmd.cpp:164).
   */
  groupFleet(): GroupVehicle[] {
    const out: GroupVehicle[] = [];
    const days = (buildTick: number): number => Math.trunc((this.tick - buildTick) / DAY_TICKS);
    for (const t of this.trainManager.trains.values()) {
      out.push({
        id: t.id, type: 'train', groupId: t.groupId,
        profitLastYear: t.profitLastYear, ageDays: days(t.buildTick),
        engineIds: t.parts.filter((p) => p.spec.vehType !== RailVehType.Wagon).map((p) => p.spec.id),
        sharedOrderId: 0,
      });
    }
    for (const rv of this.roadVehicles.vehicles.values()) {
      out.push({
        id: rv.id, type: 'road', groupId: rv.groupId,
        profitLastYear: 0, ageDays: 0, engineIds: [rv.spec.id], sharedOrderId: 0,
      });
    }
    for (const sh of this.waterAir.ships.values()) {
      out.push({
        id: sh.id, type: 'ship', groupId: sh.groupId,
        profitLastYear: 0, ageDays: 0, engineIds: [sh.spec.id], sharedOrderId: 0,
      });
    }
    for (const ac of this.waterAir.aircraft.values()) {
      out.push({
        id: ac.id, type: 'air', groupId: ac.groupId,
        profitLastYear: 0, ageDays: 0, engineIds: [ac.spec.id], sharedOrderId: 0,
      });
    }
    return out;
  }

  /** Write a group id back onto the concrete vehicle a `GroupVehicle` names. */
  assignGroup = (v: GroupVehicle, groupId: number): void => {
    switch (v.type) {
      case 'train': { const t = this.trainManager.trains.get(v.id); if (t) t.groupId = groupId; break; }
      case 'road': { const rv = this.roadVehicles.vehicles.get(v.id); if (rv) rv.groupId = groupId; break; }
      case 'ship': { const sh = this.waterAir.ships.get(v.id); if (sh) sh.groupId = groupId; break; }
      case 'air': { const ac = this.waterAir.aircraft.get(v.id); if (ac) ac.groupId = groupId; break; }
    }
  };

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
    this.tileAnimation = new TileAnimationManager(this.map);
    this.rail = new RailBuilder(this.map, this.prices);
    this.tunnelBridge = new TunnelBridgeBuilder(this.map, this.prices, this.terraformer);
    this.trainManager = new TrainManager(this.map, this.prices);
    this.signals = new SignalManager(this.map, this.prices);
    this.stationManager = new StationManager(this.map, this.prices, this.rng.random);
    this.roadBuilder = new RoadBuilder(this.map, this.prices);
    this.roadVehicles = new RoadVehicleManager(this.map, this.prices);
    // R3 (spec 102 §1.2): the town manager needs the climate, because a house's
    // availability mask carries the climate bit alongside the town-radius zone
    // and both are tested at once. The snow line follows separately — arctic
    // splits above/below it per tile, and worldgen recomputes it.
    this.townManager = new TownManager(
      this.map, this.rng.random, this.prices, this.stationManager,
      undefined, this.landscape, this.snowLineHeight,
    );
    this.industryManager = new IndustryManager(this.map, this.rng.random, this.stationManager);
    this.waterAir = new WaterAirManager(this.map, this.prices, this.stationManager);
    this.water = new WaterBuilder(this.map, this.prices);
    this.linkGraph = new LinkGraph(this.stationManager, this.map);
    this.linkGraph.mapMaxX = this.map.sizeX - 1;
    this.linkGraph.mapMaxY = this.map.sizeY - 1;
    this.wireTrainHooks();
    // pY: the renew list resolves rules through the real group tree (spec 38 §1),
    // and deleting a group drops its rules (group_cmd.cpp:414-416).
    this.trainManager.groupDeps = {
      inGroup: (search, g) => this.groups.isInGroup(search, g),
      hasFlag: (g, flag) => this.groups.hasFlag(g, flag),
      isRealGroup: (g) => this.groups.groups.has(g),
    };
    this.groups.onGroupDeleted = (groupId) => this.trainManager.renewList.removeGroup(groupId);
    // The statistics probe that drives GroupStatistics::UpdateAutoreplace.
    this.groups.renewRules = () => this.trainManager.renewList.all()
      .map((r) => ({ groupId: r.groupId, fromEngine: r.from, type: 'train' as const }));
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
        if (!st || !ge) return { amount: 0, enqueueTick: 0 };
        // Transferred cargo takes priority (FIFO), preserving provenance (P6c).
        if (ge.transferQueue.length > 0) {
          const pkt = ge.transferQueue[0]!;
          const amount = Math.min(pkt.amount, maxAmount);
          const feederShare = pkt.amount > 0 ? Math.trunc((pkt.feederShare * amount) / pkt.amount) : 0;
          pkt.amount -= amount;
          pkt.feederShare -= feederShare;
          if (pkt.amount <= 0) ge.transferQueue.shift();
          ge.timeSincePickup = 0;
          ge.hasRating = true;
          return { amount, enqueueTick: pkt.loadTick, source: pkt.source, feederShare };
        }
        if (ge.waiting === 0) return { amount: 0, enqueueTick: 0 };
        const amount = Math.min(ge.waiting, maxAmount);
        ge.waiting -= amount;
        ge.timeSincePickup = 0;
        ge.hasRating = true;
        const enqueueTick = ge.enqueueTick;
        // Remaining cargo ages from now (oldest batch just left)
        ge.enqueueTick = tick;
        return { amount, enqueueTick };
      },
      transferValue: (cargoType, amount, sourceStation, atStation, loadTick, tick) => {
        const src = sm.stations.get(sourceStation);
        const at = sm.stations.get(atStation);
        const spec = CARGO_SPECS[cargoType];
        if (!src || !at || !spec) return 0;
        const dist = sm.distance(src, at);
        const transit = Math.trunc((tick - loadTick) / CARGO_AGING_TICKS);
        const payment = Math.floor((spec.initialPayment * this.economy.inflationPayment) / 65536);
        return transportedGoodsIncome(amount, dist, transit, spec, payment);
      },
      transferCargo: (atStation, cargoType, amount, source, feederShare, loadTick) => {
        const ge = sm.stations.get(atStation)?.goods.get(cargoType);
        if (!ge) return;
        ge.transferQueue.push({ amount, source, feederShare, loadTick });
      },
      deliver: (cargoType, amount, sourceStation, destStation, loadTick, tick) => {
        const src = sm.stations.get(sourceStation);
        const dst = sm.stations.get(destStation);
        const spec = CARGO_SPECS[cargoType];
        if (!src || !dst || !spec) return 0;
        // Record the link for cargodist. D2 (spec 66 §2): the run's own
        // duration is the measured travel time, which is what upstream's
        // capacity-weighted average is built from — a real measurement beats
        // the refresher's half-max-speed estimate.
        this.linkGraph.recordLink(cargoType, sourceStation, destStation, amount,
          Math.max(0, tick - loadTick));
        // Feed any accepting industry in the destination catchment (processing
        // industries convert the input into output goods).
        this.industryManager.deliverCargo(destStation, cargoType, amount);
        // Quarterly ledger: record the delivered cargo units (economy.cpp:1112).
        this.ledger.addDelivered(cargoType, amount);
        const dist = sm.distance(src, dst);
        const transit = Math.trunc((tick - loadTick) / CARGO_AGING_TICKS);
        // Payment inflation applies (economy.cpp:798)
        const payment = Math.floor((spec.initialPayment * this.economy.inflationPayment) / 65536);
        let income = transportedGoodsIncome(amount, dist, transit, spec, payment);
        // T4 item 4: town cargo (pax/mail/goods) only pays if the destination
        // station's catchment accepts it (Σ house cargo_acceptance ≥ 8 —
        // station_cmd.cpp:634, town_cmd.cpp:843). Opt-in behind vanilla towns so
        // default fixtures stay byte-identical.
        if (this.townManager.vanillaTownsEnabled && isTownCargo(cargoType) &&
            !this.stationAcceptsTownCargo(destStation, cargoType)) {
          income = 0;
        }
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
        this.ledger.addMoney(income);
        this.money += income;
      },
      onCrash: (trainId, victims) => {
        this.news.add(NewsType.Accident, this.tick, trainId, `train_crash:${victims}`);
      },
    };

    // RVs share the same station cargo hooks
    this.roadVehicles.hooks = {
      currentTick: () => this.tick,
      stationIdAt: (tile) => sm.stationAt(tile)?.id,
      takeCargo: tm.hooks.takeCargo!,
      deliver: tm.hooks.deliver!,
      onIncome: (income) => {
        this.ledger.addMoney(income);
        this.money += income;
      },
      onCrash: (rvId, victims) => {
        this.news.add(NewsType.Accident, this.tick, rvId, `rv_crash:${victims}`);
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
        this.ledger.addMoney(income);
        this.money += income;
      },
      onAircraftCrash: (planeId, victims) => {
        this.news.add(NewsType.Accident, this.tick, planeId, `aircraft_crash:${victims}`);
      },
    };

    // P17f: an industry closure raises an IndustryClose news item (observational).
    this.industryManager.onClose = (ind) => {
      this.news.add(NewsType.IndustryClose, this.tick, ind.id, `industry_close:${ind.spec.id}`);
    };
    // A dynamic industry opening raises an IndustryOpen news item (observational).
    this.industryManager.onOpen = (ind) => {
      this.news.add(NewsType.IndustryOpen, this.tick, ind.id, `industry_open:${ind.spec.id}`);
    };

    // K6 (spec 84): the delegate object disasters.ts calls into so it never
    // needs to import industry/road/train/town/watervehicles itself. Built
    // unconditionally (cheap closures) — only ever *called* by simulation.ts
    // when `disasterManager` exists, so a disaster-less run pays nothing.
    this.disasterHooks = {
      findAirportTile: () => {
        for (const stationId of this.waterAir.airportType.keys()) {
          const st = sm.stations.get(stationId);
          if (st) return st.signTile;
        }
        return undefined;
      },
      isWaterTile: (tile) => this.map.getTileType(tile) === TileType.Water,
      isClearOrTreesTile: (tile) => {
        const tt = this.map.getTileType(tile);
        return tt === TileType.Clear || tt === TileType.Trees;
      },
      clearTile: (tile) => makeClear(this.map, tile, ClearGround.Grass, 0),
      listRoadVehicles: () => [...this.roadVehicles.vehicles.values()]
        .filter((rv) => !rv.crashed)
        .map((rv) => ({ id: rv.id, tile: rv.path[rv.pathIdx] ?? rv.depotTile })),
      roadVehicleTile: (id) => {
        const rv = this.roadVehicles.vehicles.get(id);
        if (!rv || rv.crashed) return undefined;
        return rv.path[rv.pathIdx] ?? rv.depotTile;
      },
      crashRoadVehicle: (id, randomDraw) => this.roadVehicles.crashByDisaster(id, randomDraw),
      breakdownRoadVehiclesNear: (tile, radiusTiles) =>
        this.roadVehicles.breakdownRoadVehiclesNear(this.map, tile, radiusTiles),
      pickBehaviourIndustry: (behaviour, chanceHalf) => {
        // industrytype.h:59-79 / build_industry.h:1130-1265 — only these two
        // temperate specs carry AirplaneAttacks/ChopperAttacks (spec 84 top).
        const specId = behaviour === 'airplane' ? 'oil_refinery' : 'factory';
        let found: { id: number; tile: number } | undefined;
        for (const ind of this.industryManager.industries.values()) {
          if (ind.closed || ind.spec.id !== specId) continue;
          if (found === undefined || chanceHalf()) found = { id: ind.id, tile: ind.tile };
        }
        return found;
      },
      industryAtTile: (tile, behaviour) => {
        if (this.map.getTileType(tile) !== TileType.Industry) return undefined;
        const ind = this.industryManager.industries.get(this.map.m2[tile]!);
        if (!ind || ind.closed) return undefined;
        const specId = behaviour === 'airplane' ? 'oil_refinery' : 'factory';
        return ind.spec.id === specId ? ind.id : undefined;
      },
      industryTownId: (industryId) => {
        const ind = this.industryManager.industries.get(industryId);
        if (!ind || ind.closed) return undefined;
        return this.closestTownIdFor(ind.tile);
      },
      // Big-UFO target filter (spec 84 §6, is_valid_target :591-596): front
      // engine, on a plain rail tile, not crashed. This sim has no distinct
      // "human-owned-equivalent" ownership tier to exclude (single-company-
      // oriented commands, same simplification train.ts itself documents) —
      // a documented scope cut, not an oversight.
      listBigUfoTargets: () => [...this.trainManager.trains.values()]
        .filter((t) => t.parts.length > 0 && t.crashCtr === 0 &&
          this.map.getTileType(t.frontTile) === TileType.Railway)
        .map((t) => t.frontTile),
      closestTownId: (tile) => this.closestTownIdFor(tile),
      listSubsidenceCandidates: () => [...this.industryManager.industries.values()]
        .filter((ind) => !ind.closed && ind.spec.id === 'coal_mine')
        .map((ind) => ({ industryId: ind.id, tile: ind.tile })),
      raiseNews: (ref, text) => this.news.add(NewsType.Accident, this.tick, ref, text),
    };
  }

  /** Turn dynamic industry openings on (opt-in) — dedicated RNG, guarded hash. */
  enableDynamicIndustries(): void {
    this.industryManager.enableDynamicOpen(this.seed);
  }

  /** `ClosestTownFromTile` (Manhattan, no radius cap — the same distance shape
   *  town.ts itself uses internally). Used by disasters (K6, spec 84 §6/§8)
   *  for landing/subsidence news and as the industry existence probe. */
  private closestTownIdFor(tile: number): number | undefined {
    let best: number | undefined;
    let bestDist = Infinity;
    for (const t of this.townManager.towns.values()) {
      const d = Math.abs(this.map.tileX(tile) - this.map.tileX(t.xy)) +
        Math.abs(this.map.tileY(tile) - this.map.tileY(t.xy));
      if (d < bestDist) { bestDist = d; best = t.id; }
    }
    return best;
  }

  /**
   * N1 (spec 79): draw worldgen and dynamic openings from this map's *climate*
   * roster rather than the temperate one.
   *
   * Must be called before `industryManager.generate()` — it changes which specs
   * the weighted list holds, and so the RNG sequence that lands an industry.
   * Off by default: a temperate game is unaffected either way (the
   * non-temperate rows all carry weight 0 there), but the flag is what keeps a
   * *non*-temperate replay's hash accounted for.
   */
  enableClimateRosters(): void {
    this.industryManager.enableClimateRosters(this.landscape);
    // Stations carry their climate's cargo roster too — otherwise an arctic
    // station would have a `grain` entry and no `wheat` one, and its farms
    // could never deliver (spec 79 §1).
    this.stationManager.climate = this.landscape;
    // Q1 (spec 93 §5): the *vehicle* rosters are climate-gated by the same
    // flag. `EngineInfo::climates` has been carried by all three tables since
    // they were ported and read by nothing — a toyland map offered steam
    // engines that upstream never lists there.
    this.trainManager.enableClimateEngines(this.landscape);
  }

  /**
   * Q2 (spec 94 §7): turn per-tile NewGRF animation on.
   *
   * Opt-in for the usual reason and one extra: the animated set writes `m6`
   * bits 0-1 and `m7`, and **both arrays are already in the determinism hash**
   * — so an unflagged replay is byte-identical only because the pass never
   * writes. There is no separate guard to forget.
   */
  enableTileAnimation(): void {
    this.tileAnimation.enable();
  }

  /**
   * Q3 (spec 95): let the parsed NewGRF specs affect play — the weighted house
   * pick and the industry behaviour flags.
   *
   * One flag for both because both change the RNG draw sequence, and a game
   * that wants one almost certainly wants the other. Off, the town growth loop
   * and the industry tick run exactly as before, which is what keeps every
   * pinned worldgen hash valid (spec 95 §6).
   */
  enableGrfGameplay(): void {
    this.townManager.enableGrfHouses();
    this.industryManager.enableIndustryBehaviours();
  }

  /**
   * Per-tile animation spec providers, in the order the tick consults them.
   *
   * Upstream dispatches by tile type in `AnimateTile` (animated_tile.cpp:98
   * → `AnimateNewHouseTile` / `AnimateNewIndustryTile` / `AnimateStationTile`),
   * one function per feature. We hold a list instead, because **Q2 has no
   * feature attached yet**: the GRF specs are parsed and registered but not
   * bound to live tiles until Q3 (spec 93 §7). A registry lets Q3 add each
   * feature's provider without reopening the tick, and lets a test drive the
   * counter today without inventing a fake house.
   */
  readonly animatedTileSpecProviders: ((tile: number) => AnimateTileSpec | null)[] = [];

  /** The first provider that claims this tile, else null (no spec ⇒ stop). */
  animatedTileSpec(tile: number): AnimateTileSpec | null {
    for (const p of this.animatedTileSpecProviders) {
      const spec = p(tile);
      if (spec) return spec;
    }
    return null;
  }

  /** Turn aircraft crashes on (P4g) — opt-in, dedicated crash RNG. */
  enableAircraftCrashes(): void {
    this.waterAir.enableAircraftCrashes(this.seed);
  }

  /** Turn RV level-crossing + flooded crashes on (V2) — opt-in, dedicated RNG. */
  enableRvCrashes(): void {
    this.roadVehicles.enableCrashes(this.seed);
  }

  /**
   * Assemble the live score inputs (UpdateCompanyRatingAndValue, economy.cpp:202-285).
   * Vehicle-based components (count, min-profit) currently cover trains — RV/ship/
   * aircraft per-vehicle profit is a documented deferral. Station count approximates
   * "facilities serviced in the last 20 days" (economy.cpp:243) with the live count.
   */
  gatherScoreStats(): ScoreStats {
    const { min, max } = this.ledger.incomeMinMax();
    let vehicles = 0;
    let minProfit = 0;
    let minFirst = true;
    // VEHICLE_PROFIT_MIN_AGE = 730 days (economy.cpp:219).
    const twoYears = DAY_TICKS * 365 * 2;
    for (const t of this.trainManager.trains.values()) {
      if (t.parts.length === 0) continue;
      if (t.profitLastYear > 0) vehicles++; // count only profitable vehicles (:218)
      if (this.tick - t.buildTick > twoYears) {
        if (minFirst || minProfit > t.profitLastYear) {
          minProfit = t.profitLastYear;
          minFirst = false;
        }
      }
    }
    return {
      vehicles,
      stations: this.stationManager.stations.size,
      minProfit: minProfit > 0 ? minProfit : 0, // don't show negative (:233)
      minIncome: min,
      maxIncome: max,
      delivered: this.ledger.deliveredSum(),
      cargoTypes: this.ledger.cargoVariety(),
      money: this.money,
      loan: this.loan,
    };
  }

  /** Company performance rating 0..1000 (economy.cpp:202-305). */
  performanceRating(): RatingResult {
    return performanceRating(this.gatherScoreStats());
  }

  /**
   * Company value (CalculateCompanyValue, economy.cpp:115-159). Station value
   * price = base 100, PCAT_NONE → no difficulty modifier (pricebase.h:11).
   * Per-vehicle value uses the current consist build cost (depreciation deferred).
   */
  companyValue(): number {
    const stationValuePrice = Math.max(1, Math.floor((100 * this.prices.inflationPrices) / (1 << 19)));
    const vehicleValues: number[] = [];
    for (const t of this.trainManager.trains.values()) {
      if (t.parts.length === 0) continue;
      let v = 0;
      for (const p of t.parts) v += engineBuyCost(p.spec, (base) => this.prices.computeBase(base));
      vehicleValues.push(v);
    }
    const assets = companyAssetValue(this.stationManager.stations.size, stationValuePrice, vehicleValues);
    return companyValue(assets, this.money, this.loan);
  }
}
