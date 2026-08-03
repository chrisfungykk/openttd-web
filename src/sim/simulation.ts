/**
 * Simulation — ties GameState + CommandQueue into a tick loop.
 *
 * Tick order mirrors upstream GameLoop: commands → tile loop → (subsystem
 * ticks as they land in later phases).
 */

import { CommandQueue } from './command';
import { StateHasher } from './hash';
import { GameState, GameStateOptions } from './state';
import type { RefreshConsist, RefreshOrder } from './link_refresh';
import { TileType } from './map';
import { clearTileLoop, trackFenceTileLoop } from './tileloop';
import {
  calculateDesertLine,
  calculateSnowLine,
  createDesertOrRainForest,
  generateClearTile,
} from './climate';
import { registerLandscapeCommands } from './commands/landscape';
import { registerRailCommands } from './commands/rail';
import { registerTrainCommands } from './commands/train';
import { registerVehicleManageCommands } from './commands/vehicle_manage';
import { registerGroupCommands } from './commands/groups';
import { DEFAULT_GROUP, type GroupManager } from './groups';
import { registerAutoreplaceCommands } from './commands/autoreplace';
import type { RenewList, AutoreplaceSettings } from './autoreplace';
import { registerSignalCommands } from './commands/signal';
import { registerStationCommands } from './commands/station';
import { registerOrderCommands } from './commands/orders';
import { registerSettingsCommands } from './commands/settings';
import { registerRoadCommands } from './commands/road';
import { registerWaterAirCommands } from './commands/waterair';
import { registerCheatCommands } from './commands/cheats';
import { registerTownCommands } from './commands/town';
import { registerWaterCommands } from './commands/water';
import { registerDragCommands } from './commands/drag';
import { registerDemolishCommands } from './commands/demolish';
import { registerSignCommands } from './commands/signs';
import { registerEditorCommands } from './commands/editor';
import { registerCompanyCommands, dissolveCompany } from './commands/company';
import { registerTimetableCommands } from './commands/timetable';
import { registerObjectCommands } from './commands/objects';
import { registerGsCommands } from './commands/gs';
import { tickTutorial, tutorialWorld } from './scripts/tutorial_world';
import { NewsType } from './news';
import { DAY_TICKS } from './tick';
import { checkBankrupt, stepTakeover, takeOverTimeout, checkTakeoverVehicleLimit, MAX_COMPANIES } from './companies';
import { applyGrfToState } from './newgrf_apply';
import { TgpGenerator, DEFAULT_TGP, TgpSettings } from './tgp';
import { applyHeightmap, type HeightmapOptions } from './heightmap';

let commandsRegistered = false;

/** FNV-1a over a string's code units — for hashing the few string-valued fields. */
function hashString(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h = (h ^ (s.charCodeAt(i) & 0xff)) >>> 0;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/**
 * Vehicle-management state (pV) common to every vehicle kind. Each field is
 * hashed only when it differs from its default, so a game that never issues a
 * management command hashes exactly as it did before pV — the pinned corpus
 * snapshots are untouched (spec docs/spec/35-vehicle-management.md §9).
 */
function hashVehicleManage(
  h: StateHasher,
  v: { name: string; serviceInterval: number; servintIsCustom: boolean; servintIsPercent: boolean;
       refitCargo?: string | null; groupId?: number },
): void {
  if (v.name !== '') h.u32(hashString(v.name));
  if (v.servintIsCustom) {
    h.u32(v.serviceInterval >>> 0);
    h.u32(v.servintIsPercent ? 1 : 0);
  }
  if (v.refitCargo !== null && v.refitCargo !== undefined) h.u32(hashString(v.refitCargo));
  // Group membership (pX) — every vehicle starts at DEFAULT_GROUP, so this only
  // contributes once a group command has moved one (spec 37 §7).
  if (v.groupId !== undefined && v.groupId !== DEFAULT_GROUP) h.u32(v.groupId >>> 0);
}

/**
 * Group table (pX, spec 37 §7). Skipped entirely while no group exists, so a
 * run that never issues a group command hashes exactly as it did before pX.
 * Groups are walked in ascending id (= insertion) order.
 */
function hashGroups(h: StateHasher, groups: GroupManager): void {
  if (groups.groups.size === 0) return;
  for (const g of groups.groups.values()) {
    h.u32(g.id);
    h.u32(g.number >>> 0);
    h.u32(g.parent >>> 0);
    h.u32(g.flags >>> 0);
    h.u32(g.livery.colour1 >>> 0);
    h.u32(g.livery.colour2 >>> 0);
    h.u32((g.livery.primaryInUse ? 1 : 0) | (g.livery.secondaryInUse ? 2 : 0));
    if (g.name !== '') h.u32(hashString(g.name));
  }
}

/**
 * Autoreplace state (pY, spec 38 §8). The rule list is walked in its own order
 * (newest-first, as upstream's head insertion produces) and skipped entirely
 * while empty; the settings contribute only when they differ from the defaults.
 * So a run that never sets a rule hashes exactly as it did before pY.
 */
function hashAutoreplace(h: StateHasher, list: RenewList, s: AutoreplaceSettings): void {
  if (list.size > 0) {
    for (const r of list.all()) {
      h.u32(r.from >>> 0);
      h.u32(r.to >>> 0);
      h.u32(r.groupId >>> 0);
      h.u32(r.replaceWhenOld ? 1 : 0);
    }
  }
  if (s.engineRenew) {
    h.u32(1);
    h.u32(s.engineRenewMonths | 0);
    h.u32(s.engineRenewMoney >>> 0);
  }
  if (s.renewKeepLength) h.u32(1);
}

/**
 * Timetable-editing state (S5, spec 59 §2). Hashed only where it *differs* from
 * what the pre-S5 model implied — the timetabled flags default to "flagged iff
 * non-zero", autofill defaults off, and speed caps default to none — so a run
 * that never edits a timetable hashes exactly as it did before S5.
 */
function hashTimetableEdit(
  h: StateHasher,
  v: { travelTimes?: number[]; waitTimes?: number[];
       travelTimetabled?: boolean[]; waitTimetabled?: boolean[];
       maxSpeeds?: number[]; autofill?: boolean; autofillPreserveWait?: boolean },
): void {
  const flags = (times: number[] | undefined, flagged: boolean[] | undefined): void => {
    if (!flagged) return;
    flagged.forEach((f, i) => {
      if (f === ((times?.[i] ?? 0) > 0)) return; // the implied default
      h.u32(i >>> 0).u32(f ? 1 : 0);
    });
  };
  flags(v.travelTimes, v.travelTimetabled);
  flags(v.waitTimes, v.waitTimetabled);
  if (v.maxSpeeds) {
    v.maxSpeeds.forEach((sp, i) => {
      if (sp === 0xffff) return; // NO_SPEED_LIMIT
      h.u32(i >>> 0).u32(sp >>> 0);
    });
  }
  if (v.autofill) h.u32(1).u32(v.autofillPreserveWait ? 1 : 0);
}

/**
 * Days since 1920-01-01, the epoch the engine roster's `introDate` uses
 * (rail_engines.ts:12). Our calendar is 12 × 30-day months over a 365-day year,
 * which is the same approximation the roster tables were built against.
 */
function gameDateDays(e: { year: number; month: number; day: number }): number {
  return (e.year - 1920) * 365 + e.month * 30 + e.day;
}

/**
 * D2 (spec 66 §6): project the train fleet into the link refresher's inputs.
 *
 * A consist's capacities are summed per cargo over its parts — our trains never
 * refit mid-order, so the vector is constant over the walk, which is exactly the
 * case upstream's comment at refresh.cpp:159-162 calls out as not needing a
 * copy. `maxSpeed` is the cached consist speed; a zero means the consist cannot
 * move, and the refresher creates no links for it (:195).
 */
export function trainRefreshInputs(s: GameState): {
  orders: RefreshOrder[]; consist: RefreshConsist; currentOrder: number;
}[] {
  const out: { orders: RefreshOrder[]; consist: RefreshConsist; currentOrder: number }[] = [];
  for (const train of s.trainManager.trains.values()) {
    if (train.orders.length === 0) continue;
    const capacities = new Map<string, number>();
    for (const part of train.parts) {
      const cargo = part.spec.cargo;
      if (!cargo || part.spec.capacity <= 0) continue;
      capacities.set(cargo, (capacities.get(cargo) ?? 0) + part.spec.capacity);
    }
    if (capacities.size === 0) continue;
    const orders: RefreshOrder[] = train.orders.map((o) => {
      if (o.type === 'goto_station') {
        const r: RefreshOrder = { kind: 'station', station: o.tile };
        if (o.noLoad) r.noLoad = true;
        if (o.noUnload) r.noUnload = true;
        return r;
      }
      if (o.type === 'conditional') {
        return o.skipTo === undefined
          ? { kind: 'conditional' }
          : { kind: 'conditional', skipTo: o.skipTo };
      }
      return { kind: 'depot' };
    });
    out.push({
      orders,
      consist: { capacities, maxSpeed: train.cache.maxSpeed, hasCargo: train.cargo.length > 0 },
      currentOrder: train.currentOrder,
    });
  }
  return out;
}

export interface SimulationOptions extends GameStateOptions {
  /** NewGRFs to apply at boot, in load order (P14h wiring — GRF-selection config). */
  grfs?: Uint8Array[];
}

export class Simulation {
  readonly state: GameState;
  readonly commands = new CommandQueue();
  /** Optional AI driver (P15). Runs each tick before commands execute. Null = none. */
  ai: { run(state: GameState, tick: number, commands: CommandQueue): void } | null = null;

  constructor(seed: number, opts: SimulationOptions = {}) {
    if (!commandsRegistered) {
      registerLandscapeCommands();
      registerRailCommands();
      registerTrainCommands();
      registerSignalCommands();
      registerStationCommands();
      registerRoadCommands();
      registerWaterAirCommands();
      registerCheatCommands();
      registerTownCommands();
      registerWaterCommands();
      registerDragCommands();
      registerDemolishCommands();
      registerSignCommands();
      registerEditorCommands();
      registerOrderCommands();
      registerSettingsCommands();
      registerVehicleManageCommands();
      registerGroupCommands();
      registerAutoreplaceCommands();
      registerCompanyCommands();
      registerTimetableCommands();
      registerObjectCommands();
      registerGsCommands();
      commandsRegistered = true;
    }
    this.state = new GameState(seed, opts);
    // pY: seed the engine-availability date so tick 0 already knows the year.
    this.state.trainManager.dateDays = gameDateDays(this.state.economy);
    // Apply boot-selected NewGRFs before any gameplay so the roster is overridden
    // from tick 0 (deterministic; recorded in state.loadedGrfs for save/load).
    if (opts.grfs) {
      for (const grf of opts.grfs) applyGrfToState(this.state, grf);
    }
  }

  /** Run TGP worldgen on the state's map (consumes the game RNG stream). */
  generateWorld(settings?: Partial<TgpSettings>, numTowns = 0, numIndustries = 0): void {
    const s = this.state;
    const gen = new TgpGenerator(
      s.map,
      { ...DEFAULT_TGP, landscape: s.landscape, ...settings, seed: s.seed },
      s.rng.random,
    );
    gen.generate();
    this.generateClimate({ ...DEFAULT_TGP, ...settings });
    generateClearTile(s.map, () => s.rng.random.next());
    s.trees.generateTrees();
    if (numTowns > 0) s.townManager.generateTowns(numTowns);
    if (numIndustries > 0) s.industryManager.generate(numIndustries);
  }

  /**
   * The per-climate worldgen step — landscape.cpp:1689-1703, run after the
   * height field is final and before rivers/rough-rocky/trees. Arctic derives
   * the snow line from coverage; tropic zones desert/rainforest and paints the
   * desert ground through 256 tile-loop iterations. Consumes no RNG.
   */
  private generateClimate(settings: Omit<TgpSettings, 'seed'>): void {
    const s = this.state;
    if (s.landscape === 'arctic') {
      s.snowLineHeight = calculateSnowLine(s.map, settings.snowCoverage);
      s.trees.snowLine = s.snowLineHeight;
      // R3 (spec 102 §1.2): town house availability splits above/below the snow
      // line per tile, so the town manager needs the computed value rather than
      // the default it was constructed with.
      s.townManager.snowLine = s.snowLineHeight;
    } else if (s.landscape === 'tropic') {
      const desertLine = calculateDesertLine(s.map, settings.desertCoverage);
      createDesertOrRainForest(s.map, desertLine, (tick) => this.runTileLoop(tick));
    }
  }

  /** One upstream `RunTileLoop()` — the tile-loop pass shared by tick + worldgen. */
  private runTileLoop(tick: number): void {
    const s = this.state;
    const climate = { landscape: s.landscape, snowLine: s.snowLineHeight, fencesEnabled: s.fencesEnabled };
    s.tileLoop.run(tick, {
      [TileType.Clear]: (t) => clearTileLoop(s.map, t, climate),
      [TileType.Trees]: (t, tk) => s.trees.tileLoop(t, tk),
      [TileType.House]: (t, tk) => s.townManager.houseTileLoop(t, tk),
      [TileType.Railway]: (t) => { if (s.fencesEnabled) trackFenceTileLoop(s.map, t); },
    });
  }

  /**
   * E2: build the world from an imported greyscale heightmap (decoded in the
   * app layer) instead of TGP noise. `grey` is row-major imgHeight×imgWidth,
   * 0..255. Then trees/towns/industries as for a generated world.
   */
  generateFromHeightmap(
    grey: Uint8Array | number[],
    imgWidth: number,
    imgHeight: number,
    opts: HeightmapOptions,
    numTowns = 0,
    numIndustries = 0,
  ): void {
    const s = this.state;
    applyHeightmap(s.map, grey, imgWidth, imgHeight, opts);
    this.generateClimate(DEFAULT_TGP);
    generateClearTile(s.map, () => s.rng.random.next());
    s.trees.generateTrees();
    if (numTowns > 0) s.townManager.generateTowns(numTowns);
    if (numIndustries > 0) s.industryManager.generate(numIndustries);
  }

  /** Advance the simulation by one tick. */
  tick(): void {
    const s = this.state;
    if (this.ai) this.ai.run(s, s.tick, this.commands);
    this.commands.runTick(s, s.tick);

    this.runTileLoop(s.tick);

    // Q2 (spec 94): one `AnimateAnimatedTiles()` pass. No-op unless
    // `enableTileAnimation()` was called *and* something registered a spec —
    // Q3 is what attaches specs to live house/industry/station tiles, so today
    // this drives whatever a caller registered explicitly.
    s.tileAnimation.tick(s.tick, (tile) => s.animatedTileSpec(tile));

    s.townManager.tick();
    s.industryManager.tick(s.tick, s.tick);

    // Calendar + monthly economy events
    const cal = s.economy.tick();
    // pY: days since 1920-01-01 — the roster's introDate epoch, driving the
    // IsEngineBuildable date test (engine.cpp:1246-1280, spec 38 §2). Daily so
    // an engine becomes replaceable the day it enters service.
    if (cal.newDay) s.trainManager.dateDays = gameDateDays(s.economy);
    // K6 (spec 84): daily schedule roll + spawn. No-op (no RNG draws) unless
    // `enableDisasters()` was called — see DisasterManager.advanceDay.
    if (cal.newDay) s.disasterManager?.advanceDay(s.economy.year, s.map, s.disasterHooks);
    // J1 carried debt: K4's engine-preview daily rotation was built (state.ts
    // `enginePreviewDailyTick`) but never called from the live loop. No-op
    // unless `enableEnginePreviews()` was called (guarded on `enginePreviewManager`).
    if (cal.newDay) s.enginePreviewDailyTick();
    // Q4 (spec 96 §5): ship/aircraft service intervals, which have existed as
    // a saved field since pV with nothing reading them. No-op unless
    // `enableServiceIntervals()` was called.
    if (cal.newDay) s.waterAir.advanceServiceDay();
    if (cal.newMonth) {
      s.economy.addInflation();
      s.prices.inflationPrices = s.economy.inflationPrices;
      s.prices.recompute();
      s.industryManager.monthlyUpdate();
      s.townManager.currentYear = s.economy.year;
      // D2 (spec 66): predict this fleet's links from its orders before the
      // recalc reads the edge map, so a route set up since the last recalc
      // routes cargo immediately rather than after its first delivery.
      s.linkGraph.refreshFleet(trainRefreshInputs(s));
      // Cargodist recalc: monthly deterministic join (upstream async interval)
      s.linkGraph.recalc();
      // Engine reliability ages by game month (P4c/P4e).
      s.trainManager.gameMonths = (s.economy.year - 1970) * 12 + s.economy.month;
      s.roadVehicles.gameMonths = s.trainManager.gameMonths;
      s.waterAir.gameMonths = s.trainManager.gameMonths;
      // Group statistics track the renew rules (GroupStatistics::UpdateAutoreplace).
      if (s.trainManager.renewList.size > 0) s.groups.updateAutoreplace();
      // J1 carried debt: K4's engine-preview schedule/general-release tick
      // (state.ts `enginePreviewMonthlyTick`), same never-called gap as the
      // daily one above. `dateDays` was just refreshed for this same day above.
      s.enginePreviewMonthlyTick(s.trainManager.dateDays);
      // Subsidy offers/awards tick monthly (P9c).
      if (s.subsidyManager) {
        const inds = [...s.industryManager.industries.values()].map((i) => ({
          id: i.id,
          tile: i.tile,
          // N1: the climate-resolved lists, not the spec's — a subsidy must
          // name the cargo this map actually carries (wheat, not `mixed:grain`).
          produces: i.produces.map((p) => p.cargo),
          accepts: [...i.accepts],
        }));
        // J1 carried debt: K4 built the town/passenger variant (subsidy.ts
        // `monthlyLoop`'s 3rd/4th args) but the live tick only ever called the
        // 2-arg legacy shape, leaving `subsidyVariantsEnabled` inert. The extra
        // args are themselves a no-op unless that flag is set (subsidy.ts:136),
        // so passing them unconditionally does not touch the flag-off cadence.
        s.subsidyManager.monthlyLoop(inds, (a, b) =>
          Math.abs(s.map.tileX(a) - s.map.tileX(b)) + Math.abs(s.map.tileY(a) - s.map.tileY(b)),
          s.previewSubsidyTowns(), ['passengers'],
        );
      }
      // Company economy ledger: rotate on the 1st of each quarter — months
      // 0/3/6/9 (P12c; CompaniesGenStatistics, economy.cpp:677). Year-end rolls
      // per-vehicle profit to profit_last_year (vehicle.cpp:3025).
      if (s.economy.month % 3 === 0) {
        s.ledger.newQuarter(s.companyValue(), s.performanceRating().total);
        // J1 carried debt: K4's `block_preview` quarterly decay (state.ts
        // `enginePreviewQuarterlyDecay`, CompaniesGenStatistics — economy.cpp:688),
        // same never-called gap. A no-op company-by-company loop when no
        // company ever held (and lapsed on) a preview.
        s.enginePreviewQuarterlyDecay();
      }
      // S4: the monthly bankruptcy clock (CompanyCheckBankrupt, economy.cpp:641-646).
      if (s.companiesEnabled) this.companiesMonthly();
      // P4: the built-in tutorial advances on the same monthly boundary.
      if (s.tutorialEnabled) tickTutorial(s.gs, s.tutorial, tutorialWorld(s));
      if (cal.newYear) s.trainManager.rollProfitYear();
      // Town authority counters (P10b) decay monthly.
      s.townManager.authorityMonthly();
      // Dynamic industry openings (opt-in; dedicated RNG, guarded).
      s.industryManager.monthlyOpen();
    }

    s.trainManager.tick();
    s.roadVehicles.tick();
    s.waterAir.tick();
    s.stationManager.tick(s.tick);
    // K6 (spec 84): step every live disaster vehicle's FSM one tile-move.
    s.disasterManager?.advanceTick(s.map, s.disasterHooks);

    // P6 cargo generation stub (replaced by houses P8 / industries P9):
    // attached generators feed stations daily.
    if (s.tick % 74 === 0) {
      for (const gen of s.cargoGenerators) {
        const st = s.stationManager.stations.get(gen.stationId);
        if (st) s.stationManager.addCargo(st, gen.cargo, gen.amountPerDay, s.tick);
      }
    }

    // S4: the takeover-offer rotation (`OnTick_Companies`, company_cmd.cpp:768).
    if (s.companiesEnabled) this.companiesTick();

    s.tick++;
  }

  /**
   * `CompaniesGenStatistics`' bankruptcy pass (economy.cpp:641-646), once per
   * company per month. Company 0's balance mirrors the implicit single-company
   * money/loan, so a solvent player never enters the clock.
   */
  private companiesMonthly(): void {
    const s = this.state;
    const c0 = s.companies.get(0);
    if (c0) { c0.money = s.money; c0.loan = s.loan; }
    for (const c of s.companies.all()) {
      const ev = checkBankrupt(c, (x) => s.companyValueFor(x, false));
      if (ev.kind === 'warned') {
        s.news.add(NewsType.CompanyInfo, s.tick, c.id, 'company_in_trouble');
      } else if (ev.kind === 'forSale') {
        s.news.add(NewsType.CompanyInfo, s.tick, c.id, 'company_for_sale');
      } else if (ev.kind === 'dissolve') {
        s.news.add(NewsType.CompanyInfo, s.tick, c.id, 'company_bankrupt');
        dissolveCompany(s, c);
      }
    }
  }

  /**
   * `OnTick_Companies` (company_cmd.cpp:768-781): one company per tick,
   * round-robin, and only those with an open bankruptcy offer do any work.
   * The round-robin is what makes `bankruptTimeout -= MAX_COMPANIES` line up
   * with a wall-clock quarter.
   */
  private companiesTick(): void {
    const s = this.state;
    const c = s.companies.get(s.tick % MAX_COMPANIES);
    if (!c || c.bankruptAsked === 0) return;
    const limits = { trains: 5000, road: 5000, ships: 5000, aircraft: 200 };
    const mine = s.companyAssets(c.id).vehicleCounts;
    const candidates = s.companies.all()
      .filter((o) => o.id !== c.id)
      .map((o) => ({
        id: o.id,
        // `old_economy[1].performance_history` — the last *completed* quarter.
        performance: o.ledger.perfHistory[1] ?? 0,
        withinVehicleLimit: checkTakeoverVehicleLimit(s.companyAssets(o.id).vehicleCounts, mine, limits),
        goingBankrupt: o.bankruptAsked !== 0,
      }));
    stepTakeover(c, candidates, takeOverTimeout(DAY_TICKS));
  }

  /** Advance by n ticks. */
  run(ticks: number): void {
    for (let i = 0; i < ticks; i++) this.tick();
  }

  /** Hash all deterministic state. */
  hash(): string {
    const h = new StateHasher();
    const s = this.state;
    h.u32(s.tick);
    h.u32(s.seed);
    h.u32(s.rng.random.state[0]).u32(s.rng.random.state[1]);
    h.u32(s.rng.interactiveRandom.state[0]).u32(s.rng.interactiveRandom.state[1]);
    h.u32(s.money >>> 0);
    h.u32(s.loan >>> 0);
    // S4: the company registry is hashed only when it exists, so single-company
    // runs (and every pinned fixture) are byte-identical.
    if (s.companiesEnabled) {
      for (const c of s.companies.all()) {
        h.u32(c.id).u32(c.money >>> 0).u32(c.loan >>> 0);
        h.u32(c.colour | 0).u32(c.face.style | 0).u32(c.face.bits >>> 0);
        h.u32(c.monthsOfBankruptcy | 0).u32(c.bankruptAsked >>> 0);
        h.u32(c.bankruptValue >>> 0).u32(c.bankruptTimeout | 0);
      }
    }
    for (const rv of s.roadVehicles.vehicles.values()) {
      h.u32(rv.id);
      h.u32(rv.state);
      h.u32(rv.pathIdx);
      h.u32(rv.progress);
      h.u32(rv.curSpeed);
      h.u32(rv.cargoAmount);
      // RV breakdown state (P4e) — only hashed when enabled (guarded).
      if (s.roadVehicles.breakdownsEnabled && rv.breakdown) {
        h.u32(rv.breakdown.reliability);
        h.u32(rv.breakdown.breakdownCtr);
        h.u32(rv.breakdown.breakdownDelay);
        h.u32(rv.breakdown.breakdownChance);
        h.u32(rv.breakdown.breakdownsSinceService);
      }
      // RV timetable state (V1) — only hashed when enabled (guarded).
      if (s.roadVehicles.timetablesEnabled) {
        h.u32(rv.currentOrderTime >>> 0);
        h.u32(rv.latenessCounter | 0);
        h.u32(rv.timetableStart >>> 0);
        h.u32(rv.timetableStarted ? 1 : 0);
      }
      if (s.roadVehicles.timetablesEnabled) hashTimetableEdit(h, rv);
      // RV crash state (V2) — guarded on the flag.
      if (s.roadVehicles.crashesEnabled) {
        h.u32(rv.crashed ? 1 : 0);
        h.u32(rv.crashCtr >>> 0);
        h.u32(rv.victims >>> 0);
      }
      // RV management state (pV) — hashed only once a management command has
      // actually set something, so default runs stay byte-identical.
      hashVehicleManage(h, rv);
      if (rv.reverseCtr > 0) h.u32(rv.reverseCtr >>> 0);
    }
    h.u32(s.economy.inflationPrices >>> 0);
    h.u32(s.economy.year);
    for (const ind of s.industryManager.industries.values()) {
      h.u32(ind.id);
      h.u32(ind.tile);
      for (const rt of ind.rates) h.u32(rt);
      for (const w of ind.waiting) h.u32(w);
    }
    for (const ship of s.waterAir.ships.values()) {
      h.u32(ship.id);
      h.u32(ship.state);
      h.u32(ship.pathIdx);
      h.u32(ship.cargoAmount);
      // Ship breakdown state (P4f) — only hashed when enabled (guarded).
      if (s.waterAir.breakdownsEnabled && ship.breakdown) {
        h.u32(ship.breakdown.reliability);
        h.u32(ship.breakdown.breakdownCtr);
        h.u32(ship.breakdown.breakdownDelay);
        h.u32(ship.breakdown.breakdownChance);
        h.u32(ship.breakdown.breakdownsSinceService);
      }
      // Ship timetable state (V1) — guarded on the flag.
      if (s.waterAir.timetablesEnabled) {
        h.u32(ship.currentOrderTime >>> 0);
        h.u32(ship.latenessCounter | 0);
        h.u32(ship.timetableStart >>> 0);
        h.u32(ship.timetableStarted ? 1 : 0);
      }
      // Ship management state (pV) — guarded on "differs from default".
      hashVehicleManage(h, ship);
    }
    for (const plane of s.waterAir.aircraft.values()) {
      h.u32(plane.id);
      h.u32(plane.state);
      h.u32(plane.cruiseProgress);
      h.u32(plane.paxAboard);
      h.u32(plane.atStation);
      // Aircraft breakdown state (P4f) — guarded on the flag.
      if (s.waterAir.breakdownsEnabled && plane.breakdown) {
        h.u32(plane.breakdown.reliability);
        h.u32(plane.breakdown.breakdownCtr);
        h.u32(plane.breakdown.breakdownDelay);
        h.u32(plane.breakdown.breakdownChance);
        h.u32(plane.breakdown.breakdownsSinceService);
      }
      // Aircraft crash state (P4g) — guarded on the flag.
      if (s.waterAir.crashesEnabled) {
        h.u32(plane.crashed ? 1 : 0);
        h.u32(plane.crashCtr);
        h.u32(plane.victims);
      }
      // Aircraft timetable state (V1) — guarded on the flag.
      if (s.waterAir.timetablesEnabled) {
        h.u32(plane.currentOrderTime >>> 0);
        h.u32(plane.latenessCounter | 0);
        h.u32(plane.timetableStart >>> 0);
        h.u32(plane.timetableStarted ? 1 : 0);
      }
      // Aircraft FTA runway-block state (V6a) — guarded on the flag, so default
      // runs (and all pinned-hash fixtures) stay byte-identical.
      if (s.waterAir.airportFtaEnabled) {
        h.u32(plane.ftaHeld | 0);
        // S3: the FTA cursor is hashed state under the same flag.
        h.u32(plane.ftaPos | 0).u32(plane.ftaHeading | 0);
      }
      // Aircraft management state (pV) — guarded on "differs from default".
      hashVehicleManage(h, plane);
    }
    // S6: placed objects. Skipped while the pool is empty, so a run that never
    // places one hashes exactly as it did before S6.
    for (const o of s.objects.all()) {
      h.u32(o.id).u32(o.type).u32(o.tile >>> 0).u32(o.view).u32(o.owner);
    }
    // P3: game-script state. Skipped while nothing has been posted, so a
    // scriptless run hashes exactly as it did before P3.
    if (!s.gs.isEmpty) {
      for (const g of s.gs.allGoals()) {
        h.u32(g.id).u32(g.company | 0).u32(g.type).u32(g.dst >>> 0);
        h.u32(g.completed ? 1 : 0).u32(hashString(g.text)).u32(hashString(g.progress));
      }
      for (const pg of s.gs.pagesFor(-1)) {
        h.u32(pg.id).u32(pg.sortValue).u32(pg.date | 0).u32(pg.company | 0).u32(hashString(pg.title));
      }
      for (const t of s.gs.allTables()) {
        h.u32(t.id).u32(hashString(t.title));
        for (const e of s.gs.leagueRows(t.id)) {
          h.u32(e.id).u32(e.rating | 0).u32(e.company | 0).u32(hashString(e.text));
        }
      }
    }
    for (const t of s.townManager.towns.values()) {
      h.u32(t.id);
      h.u32(t.xy);
      h.u32(t.numHouses);
      h.u32(t.population);
      h.u32(t.growCounter);
      // Local-authority state (P10b) — hashed only once any is set, so default
      // play stays byte-identical.
      if (t.ratings.size > 0 || t.exclusiveCounter > 0 || t.roadBuildMonths > 0 ||
          t.fundBuildingsMonths > 0 || t.statues.size > 0) {
        for (const [c, r] of t.ratings) h.u32(c).u32(r | 0);
        h.u32(t.exclusiveCounter).u32(t.exclusivity >>> 0);
        h.u32(t.roadBuildMonths).u32(t.fundBuildingsMonths);
        for (const c of t.statues) h.u32(c);
      }
      // Vanilla-towns per-town state (T1) — hashed only when enabled, so default
      // play stays byte-identical.
      if (s.townManager.vanillaTownsEnabled) {
        h.u32(t.isCity ? 1 : 0);
        h.u32(t.timeUntilRebuild >>> 0);
      }
      // New Towns (T2) per-town service counters — guarded on that flag.
      if (s.townManager.newTownsEnabled) {
        h.u32(t.cargoServedThisMonth >>> 0);
        h.u32(t.cargoServedLastMonth >>> 0);
      }
    }
    // Vanilla-towns manager state (T1): growth-speed + the dedicated RNG state.
    if (s.townManager.vanillaTownsEnabled) {
      h.u32(s.townManager.growthSpeed);
      const rs = s.townManager.townExtRngState();
      h.u32(rs[0] >>> 0).u32(rs[1] >>> 0);
    }
    for (const st of s.stationManager.stations.values()) {
      h.u32(st.id);
      h.u32(st.signTile);
      for (const ge of st.goods.values()) {
        h.u32(ge.waiting);
        h.u32(ge.rating);
        // Transfer queue (P6c) — hashed only when non-empty, so normal play is
        // byte-identical to pre-P6c.
        if (ge.transferQueue.length > 0) {
          h.u32(ge.transferQueue.length);
          for (const p of ge.transferQueue) {
            h.u32(p.amount).u32(p.source >>> 0).u32(p.feederShare | 0).u32(p.loadTick >>> 0);
          }
        }
      }
    }
    for (const train of s.trainManager.trains.values()) {
      h.u32(train.id);
      h.u32(train.state);
      h.u32(train.parts.length);
      h.u32(train.speed.curSpeed);
      h.u32(train.speed.subspeed);
      h.u32(train.headPiece);
      h.u32(train.pieceProgress);
      h.u32(train.frontTile);
      // Breakdown state (P4c) — only hashed when enabled, so default runs (and all
      // existing pinned-hash fixtures) are byte-identical.
      if (s.trainManager.breakdownsEnabled && train.breakdown) {
        h.u32(train.breakdown.reliability);
        h.u32(train.breakdown.breakdownCtr);
        h.u32(train.breakdown.breakdownDelay);
        h.u32(train.breakdown.breakdownChance);
        h.u32(train.breakdown.breakdownsSinceService);
      }
      // Timetable state (P11e) — only hashed when enabled, so default runs and
      // all existing pinned-hash fixtures are byte-identical.
      if (s.trainManager.timetablesEnabled) {
        h.u32(train.currentOrderTime >>> 0);
        h.u32(train.latenessCounter | 0); // signed
        h.u32(train.timetableStart >>> 0);
        h.u32(train.timetableStarted ? 1 : 0);
      }
      if (s.trainManager.timetablesEnabled) {
        // S5: per-order speed caps and the autofill flags. Both are hashed only
        // when set, so a run that never edits a timetable is byte-identical.
        train.orders.forEach((o, i) => {
          if (o.maxSpeed !== undefined && o.maxSpeed !== 0xffff) h.u32(i >>> 0).u32(o.maxSpeed >>> 0);
        });
        if (train.autofill) h.u32(1).u32(train.autofillPreserveWait ? 1 : 0);
      }
      // Crash state (P4d) — guarded, so default runs stay byte-identical.
      if (s.trainManager.crashesEnabled) {
        h.u32(train.crashCtr >>> 0);
        h.u32(train.victims >>> 0);
      }
      // Train management state (pV) — guarded on "differs from default".
      hashVehicleManage(h, train);
      if (train.reversing) h.u32(1);
      for (const p of train.parts) {
        if (p.refitCargo !== null && p.refitCargo !== undefined) h.u32(hashString(p.refitCargo));
      }
    }
    hashGroups(h, s.groups);
    hashAutoreplace(h, s.trainManager.renewList, s.trainManager.autoreplaceSettings);
    // K6 (spec 84): disaster state — guarded on the manager existing at all,
    // so a run that never calls `enableDisasters()` hashes exactly as it did
    // before K6.
    if (s.disasterManager) {
      const dm = s.disasterManager;
      h.u32(dm.enabled ? 1 : 0);
      h.u32(dm.delay >>> 0);
      for (const v of dm.vehicles.values()) {
        h.u32(v.id).u32(hashString(v.kind)).u32(v.tile >>> 0).u32(v.dir >>> 0);
        h.u32(v.state >>> 0).u32(v.age >>> 0).u32(v.destTile >>> 0);
        h.u32(v.targetId ?? 0xffffffff).u32(v.targetIndustryId ?? 0xffffffff);
      }
    }
    h.array(s.map.type);
    h.array(s.map.height);
    h.array(s.map.m1);
    h.array(s.map.m2);
    h.array(s.map.m3);
    h.array(s.map.m4);
    h.array(s.map.m5);
    h.array(s.map.m6);
    h.array(s.map.m7);
    h.array(s.map.m8);
    return h.digestHex();
  }
}
