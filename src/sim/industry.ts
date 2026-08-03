/**
 * Industries + calendar/economy tick.
 *
 * Upstream: ref/openttd @ 15.3
 *   src/industry_cmd.cpp:1148-1190 (ProduceIndustryGoods),
 *   2872+ (ChangeIndustryProduction)
 *   src/timer/timer_game_tick.h:82 (INDUSTRY_PRODUCE_TICKS 256)
 *   src/economy.cpp:706-736 (AddInflation — exact monthly formula)
 *   src/timer/timer_game_common.h:149-151 (365 days/year, 12 months)
 *   src/table/build_industry.h (specs — data/industries.ts)
 *
 * P9 scope: temperate industries, production ticks, monthly production
 * changes (random walk per life type), worldgen placement, calendar
 * (day/month/year from tick counter), inflation, company value.
 */

import { GameMap, Slope, TileType } from './map';
import { Randomizer, chance16I } from './random';
import { ClearGround, getClearGround, makeClear } from './clear';
import {
  INDUSTRY_CUT_TREE_TICKS, IndustryBehaviour, LUMBER_MILL_CARGO_PER_TREE,
  LUMBER_MILL_SEARCH_RADIUS, farmFieldSize, farmFieldType, farmFieldViable,
  layoutOrder, multiplyInput,
  type IndustryLayout, type IndustryLayoutTile,
} from './newgrf_gameplay';
import {
  INDUSTRY_SPECS, IndustrySpec, CLIMATE_WEIGHT_INDEX, type IndustryLandscape,
} from './data/industries';
// N1 (spec 79 §1): `mixed:` cargo placeholders resolve against the climate.
import { resolveCargo, type Landscape } from './data/cargo';
import { StationManager } from './station';
import { DAY_TICKS } from './tick';

export const INDUSTRY_PRODUCE_TICKS = 256;
export const DAYS_IN_YEAR = 365;
export const DAYS_IN_MONTH = 30; // upstream varies; economy events use months — approximation documented

/**
 * Default input→output conversion multiplier (economy.cpp:1155-1166 uses a per-
 * industry 16×16 `input_cargo_multiplier` matrix; industrytype.h:118). We use a
 * 1:1 (256/256) conversion for every processing pair as a documented default —
 * exact per-pair matrix values from build_industry.h are a calibration refinement.
 */
export const DEFAULT_INPUT_MULTIPLIER = 256;
/** Both accepted + produced cargo buffers cap at uint16 (economy.cpp:1068,1156). */
export const CARGO_WAITING_MAX = 0xffff;

export class Industry {
  readonly id: number;
  readonly spec: IndustrySpec;
  /** North tile of footprint. */
  tile: number;
  counter = 0;
  /** Current production rates (mutated by economy changes). */
  rates: number[];
  /** Cargo waiting at the industry to be moved to stations. */
  waiting: number[];
  closed = false;

  /**
   * R7 (spec 106 §2): monthly production history, per produced cargo.
   *
   * Upstream's `Industry::ProducedCargo` carries a
   * `HistoryData<ProducedHistory>` — 25 records of `{production, transported}`,
   * this month plus 24 back (industry.h:63-77) — and the production graph is a
   * plot of it. We had no history at all: `waiting` is a *level*, not a rate,
   * so there was nothing for a graph to draw.
   *
   * `producedThisMonth` accumulates as production ticks; `transportedThisMonth`
   * as a station collects. On the month boundary both are pushed onto
   * `history` and reset, which is what makes the newest record "this month so
   * far" and every older one final.
   */
  producedThisMonth: number[];
  transportedThisMonth: number[];
  /** Newest first: `history[0]` is last month. Bounded at `HISTORY_RECORDS`. */
  history: { produced: number; transported: number }[][] = [];

  /**
   * N1 (spec 79 §1): the spec's cargo lists with `mixed:` placeholders resolved
   * against this game's climate.
   *
   * A spec may name a cargo by *role* (`MCT_GRAIN_WHEAT_MAIZE`) because which
   * one it is depends on the climate — so one `farm` row produces grain in
   * temperate, wheat in arctic and maize in tropic. Resolving once at
   * construction keeps every reader (production, delivery, the cargo-chain
   * window) looking at the same concrete cargo.
   *
   * A placeholder with no candidate in this climate resolves away entirely, so
   * these arrays can be *shorter* than the spec's — `rates` and `waiting` are
   * sized from them, not from `spec.produces`.
   */
  readonly produces: readonly { cargo: string; rate: number }[];
  readonly accepts: readonly string[];

  constructor(id: number, spec: IndustrySpec, tile: number, climate: Landscape = 'temperate') {
    this.id = id;
    this.spec = spec;
    this.tile = tile;
    this.produces = spec.produces.flatMap((p) => {
      const cargo = resolveCargo(p.cargo, climate);
      return cargo === null ? [] : [{ cargo, rate: p.rate }];
    });
    this.accepts = spec.accepts.flatMap((a) => {
      const cargo = resolveCargo(a, climate);
      return cargo === null ? [] : [cargo];
    });
    this.rates = this.produces.map((p) => p.rate);
    this.waiting = this.produces.map(() => 0);
    this.producedThisMonth = this.produces.map(() => 0);
    this.transportedThisMonth = this.produces.map(() => 0);
  }

  /**
   * `HISTORY_RECORDS` (misc/history_type.hpp:43) — this month plus 24 back.
   */
  static readonly HISTORY_RECORDS = 25;

  /**
   * Close the month: push this month's totals onto the history and reset.
   * Called from the sim's month boundary alongside the other monthly work.
   */
  closeMonth(): void {
    this.history.unshift(this.produces.map((_, i) => ({
      produced: this.producedThisMonth[i] ?? 0,
      transported: this.transportedThisMonth[i] ?? 0,
    })));
    while (this.history.length > Industry.HISTORY_RECORDS) this.history.pop();
    this.producedThisMonth = this.produces.map(() => 0);
    this.transportedThisMonth = this.produces.map(() => 0);
  }

  /**
   * Accept delivered input cargo (economy.cpp:1039-1080 + default conversion
   * 1155-1166). Processing industries immediately convert the input into their
   * produced-cargo buffer (`out += in × mult / 256`) and consume it; other
   * accepting industries (power station, bank) sink the cargo without output.
   * `cargoIdx` is the index into `spec.accepts`. Returns produced units added.
   */
  acceptCargo(cargoIdx: number, amount: number): number {
    const incoming = Math.min(amount, CARGO_WAITING_MAX);
    if (this.spec.life !== 'processing') return 0; // sink (e.g. power station burns coal)
    let produced = 0;
    for (let p = 0; p < this.waiting.length; p++) {
      // Q3 (spec 95 §5): `input_cargo_multiplier[input][output]`
      // (industrytype.h:118), applied as economy.cpp:1161 does. Absent, or
      // absent for this pair, falls back to the flat 256 — which is what every
      // temperate row actually carries, so this is a no-op until a GRF or a
      // non-temperate row says otherwise.
      const mult = this.spec.inputMultiplier?.[cargoIdx]?.[p] ?? DEFAULT_INPUT_MULTIPLIER;
      const add = multiplyInput(incoming, mult);
      const before = this.waiting[p]!;
      this.waiting[p] = Math.min(before + add, CARGO_WAITING_MAX);
      produced += this.waiting[p]! - before;
    }
    return produced;
  }
}

export function makeIndustryTile(map: GameMap, t: number, industryId: number): void {
  map.setTileType(t, TileType.Industry);
  map.m1[t] = 0;
  map.m2[t] = industryId;
  map.m3[t] = 0;
  map.m4[t] = 0;
  map.m5[t] = 0;
  map.m6[t] = 0;
  map.m7[t] = 0;
  map.m8[t] = 0;
}

export function isIndustryTile(map: GameMap, t: number): boolean {
  return map.getTileType(t) === TileType.Industry;
}

export class IndustryManager {
  industries = new Map<number, Industry>();
  private nextId = 1;
  /** P17f news hook — fires when an industry closes (observational, out of hash). */
  onClose?: (ind: Industry) => void;
  /** News hook — fires when a new industry opens dynamically (observational). */
  onOpen?: (ind: Industry) => void;

  /**
   * Dynamic industry opening (opt-in). Off by default so the corpus is
   * byte-identical; when on, a monthly roll on a dedicated RNG (off the shared
   * stream) occasionally founds a new industry + fires `onOpen`. Mirrors the V2
   * RV-crash opt-in pattern.
   */
  dynamicOpenEnabled = false;
  openSeed = 0;

  /**
   * N1 (spec 79): which climate's roster worldgen and dynamic opening draw
   * from. Off by default — `'temperate'` reproduces every pre-N1 map exactly,
   * since the temperate weights are unchanged and the non-temperate rows all
   * carry weight 0 there. `enableClimateRosters` is the opt-in.
   */
  climate: IndustryLandscape = 'temperate';
  climateRostersEnabled = false;

  /**
   * Draw worldgen and dynamic opening from `landscape`'s roster.
   *
   * Must be called before `generate()` — it changes which specs the weighted
   * list contains, and so the sequence of RNG draws that lands an industry.
   */
  enableClimateRosters(landscape: IndustryLandscape): void {
    this.climateRostersEnabled = true;
    this.climate = landscape;
  }

  /**
   * The weighted spec list for the active climate.
   *
   * One list builder for both callers (worldgen and the monthly open roll), so
   * they cannot drift — before N1 each inlined `appearCreation[0]`.
   */
  private weightedSpecs(): IndustrySpec[] {
    const idx = this.climateRostersEnabled ? CLIMATE_WEIGHT_INDEX[this.climate] : 0;
    const weighted: IndustrySpec[] = [];
    for (const spec of INDUSTRY_SPECS) {
      for (let i = 0; i < spec.appearCreation[idx]; i++) weighted.push(spec);
    }
    return weighted;
  }

  private _openRng: Randomizer | null = null;
  enableDynamicOpen(gameSeed: number): void {
    this.dynamicOpenEnabled = true;
    this.openSeed = (gameSeed ^ 0x1d0570e2) >>> 0;
    this.openRng();
  }
  private openRng(): Randomizer {
    if (!this._openRng) { this._openRng = new Randomizer(); this._openRng.setSeed(this.openSeed); }
    return this._openRng;
  }

  /** Save: dynamic-open flag + RNG state (null when off). */
  serializeDynamicOpen(): { seed: number; rng: [number, number] | null } | null {
    if (!this.dynamicOpenEnabled) return null;
    return { seed: this.openSeed, rng: this._openRng ? [this._openRng.state[0], this._openRng.state[1]] : null };
  }
  restoreDynamicOpen(data: { seed: number; rng: [number, number] | null }): void {
    this.dynamicOpenEnabled = true;
    this.openSeed = data.seed >>> 0;
    this._openRng = new Randomizer();
    if (data.rng) this._openRng.state = [data.rng[0] >>> 0, data.rng[1] >>> 0];
    else this._openRng.setSeed(this.openSeed);
  }

  /** Monthly dynamic-open roll (opt-in). ~1/16 chance to found a new industry. */
  monthlyOpen(): void {
    if (!this.dynamicOpenEnabled) return;
    const r = this.openRng();
    if ((r.next() & 0xf) !== 0) return; // ~1/16 months attempt an opening
    const weighted = this.weightedSpecs();
    if (weighted.length === 0) return;
    const spec = weighted[r.next() % weighted.length]!;
    let attempts = 30;
    while (attempts-- > 0) {
      const tile = r.next() & (this.map.size - 1);
      const ind = this.build(spec.id, this.map.tileX(tile), this.map.tileY(tile));
      if (ind) { this.onOpen?.(ind); return; }
    }
  }

  constructor(
    private map: GameMap,
    private rng: Randomizer,
    private stations: StationManager | null = null,
  ) {}

  /** Place an industry if footprint is clear + flat. */
  build(specId: string, x: number, y: number): Industry | null {
    const spec = INDUSTRY_SPECS.find((s) => s.id === specId);
    if (!spec) return null;
    const map = this.map;

    // Q3 (spec 95 §5): an industry is a *tile list*, not a rectangle.
    // `_tile_table_coal_mine_0` is six tiles inside a 3×3 box, so a rectangle
    // both over-reserves and mis-shapes it. `tilesFor` returns the explicit
    // list — which is the full `w × h` grid when no layout is registered, i.e.
    // exactly the pre-Q3 behaviour.
    const offsets = this.tilesFor(spec);

    const tiles: number[] = [];
    for (const { dx, dy } of offsets) {
      if (!map.isValidXY(x + dx, y + dy)) return null;
      const t = map.tileXY(x + dx, y + dy);
      if (map.getTileType(t) !== TileType.Clear) return null;
      if (map.tileSlope(t).slope !== Slope.Flat) return null;
      tiles.push(t);
    }

    const ind = new Industry(this.nextId++, spec, map.tileXY(x, y), this.climate);
    this.industries.set(ind.id, ind);
    for (let i = 0; i < tiles.length; i++) {
      makeIndustryTile(map, tiles[i]!, ind.id);
      // The per-tile gfx index rides in m5, which industry tiles leave free.
      map.m5[tiles[i]!] = offsets[i]!.gfx & 0xff;
    }
    return ind;
  }

  /**
   * Registered per-tile layouts, by spec id (spec 95 §5). Empty by default, so
   * every industry keeps its `w × h` rectangle and nothing moves; a caller
   * that registers a layout gets upstream's real footprint for that industry.
   */
  readonly layouts = new Map<string, IndustryLayout[]>();

  registerLayouts(specId: string, layouts: IndustryLayout[]): void {
    this.layouts.set(specId, layouts);
  }

  /**
   * The tile offsets for one industry: a registered layout if there is one,
   * else the `w × h` grid.
   *
   * Layout *choice* follows `industry_cmd.cpp:2106-2114` — a random start, then
   * a walk over all of them, because a layout that does not fit is not a
   * failure. Note upstream increments before first use, so the initial random
   * value is the **last** candidate tried; `layoutOrder` reproduces that.
   */
  private tilesFor(spec: IndustrySpec): IndustryLayoutTile[] {
    const registered = this.layouts.get(spec.id);
    // The layout *choice* draws from the RNG, so a registry with more than one
    // layout would move the stream. With none registered — every game today —
    // this branch is never taken and the grid below is what runs.
    if (registered && registered.length > 0) {
      const order = layoutOrder(registered.length, this.rng.next());
      // The placement check happens in `build`; here we hand back the first
      // candidate. Trying the rest on failure needs `build` restructured
      // around the loop, which is spec 95's follow-up — with one layout
      // registered (the common case) the two are identical.
      return [...registered[order[0]!]!];
    }
    const [w, h] = spec.size;
    const out: IndustryLayoutTile[] = [];
    for (let dy = 0; dy < h; dy++) {
      for (let dx = 0; dx < w; dx++) out.push({ dx, dy, gfx: 0 });
    }
    return out;
  }

  /**
   * Worldgen: place industries by their `appearCreation` weights.
   *
   * N1: the weights come from the active climate (`enableClimateRosters`);
   * without it this is the temperate column, exactly as before.
   */
  generate(count: number): number {
    let placed = 0;
    const weighted = this.weightedSpecs();
    if (weighted.length === 0) return 0;

    let attempts = count * 50;
    while (placed < count && attempts-- > 0) {
      const r = this.rng.next();
      const spec = weighted[r % weighted.length]!;
      const tile = this.rng.next() & (this.map.size - 1);
      const x = this.map.tileX(tile);
      const y = this.map.tileY(tile);
      if (this.build(spec.id, x, y)) placed++;
    }
    return placed;
  }

  /**
   * ProduceIndustryGoods — industry_cmd.cpp:1148-1190: every 256 ticks per
   * industry, add rate to waiting; move waiting to stations in catchment.
   */
  tick(tickCounter: number, currentTick: number): void {
    if (tickCounter % INDUSTRY_PRODUCE_TICKS !== 0) return;

    for (const ind of this.industries.values()) {
      if (ind.closed) continue;
      ind.counter++;

      for (let i = 0; i < ind.produces.length; i++) {
        if (ind.rates[i]! <= 0) continue;
        const before = ind.waiting[i]!;
        ind.waiting[i] = Math.min(before + ind.rates[i]!, 0xffff);
        // R7 (spec 106 §2): the *rate*, which is what a production graph plots.
        // `waiting` is a level and goes back to zero the moment a station
        // collects, so a graph of it would show collection, not production.
        ind.producedThisMonth[i] = (ind.producedThisMonth[i] ?? 0) + (ind.waiting[i]! - before);
      }

      // Q3 (spec 95 §4): the behaviour flags that change the world, dispatched
      // exactly where upstream dispatches them (industry_cmd.cpp:1205-1220).
      // Opt-in: `behaviourEnabled` is off by default, and both branches draw
      // RNG, so an unflagged replay is untouched.
      if (this.behaviourEnabled) this.runBehaviours(ind);

      // Move produced cargo to best station covering any footprint tile
      if (this.stations) {
        const [w, h] = ind.spec.size;
        const ix = this.map.tileX(ind.tile);
        const iy = this.map.tileY(ind.tile);
        const footprint: number[] = [];
        for (let dy = 0; dy < h; dy++) {
          for (let dx = 0; dx < w; dx++) {
            if (this.map.isValidXY(ix + dx, iy + dy)) footprint.push(this.map.tileXY(ix + dx, iy + dy));
          }
        }
        for (let i = 0; i < ind.produces.length; i++) {
          const amount = ind.waiting[i]!;
          if (amount === 0) continue;
          const cargo = ind.produces[i]!.cargo;
          let best = null;
          let bestRating = -1;
          for (const st of this.stations.stations.values()) {
            if (!footprint.some((ft) => this.stations!.catchmentContains(st, ft))) continue;
            const ge = st.goods.get(cargo);
            if (ge && ge.rating > bestRating) {
              bestRating = ge.rating;
              best = st;
            }
          }
          if (best) {
            this.stations.addCargo(best, cargo, amount, currentTick);
            // R7: what actually left the industry, for the graph's second
            // series — upstream's `ProducedHistory.transported`.
            ind.transportedThisMonth[i] = (ind.transportedThisMonth[i] ?? 0) + amount;
            ind.waiting[i] = 0;
          }
        }
      }
    }
  }

  /**
   * Q3 (spec 95 §4): `IndustryBehaviour` in the production tick.
   *
   * Opt-in — both branches draw from the RNG, so an unflagged replay is
   * byte-identical. `enableIndustryBehaviours` turns it on.
   */
  behaviourEnabled = false;
  enableIndustryBehaviours(): void {
    this.behaviourEnabled = true;
  }

  /**
   * The behaviour dispatch (industry_cmd.cpp:1205-1220), inside the same
   * 256-tick block the production step runs in.
   *
   * The two cadences differ and that is upstream's: fields are a 1-in-8 roll
   * *every* production tick, while trees are chopped only when the counter
   * also divides `INDUSTRY_CUT_TREE_TICKS` — which is `PRODUCE_TICKS * 2`, so
   * half as often.
   */
  private runBehaviours(ind: Industry): void {
    const behaviour = ind.spec.behaviour ?? 0;
    if (behaviour === 0) return;

    if ((behaviour & IndustryBehaviour.PlantFields) !== 0) {
      // `Chance16(1, 8)` (industry_cmd.cpp:1209).
      if (chance16I(1, 8, this.rng.next())) this.plantRandomFarmField(ind);
    }

    if ((behaviour & IndustryBehaviour.CutTrees) !== 0) {
      // `(i->counter % INDUSTRY_CUT_TREE_TICKS) == 0` (:1215). Our counter
      // increments where upstream's decrements, but the modulo of a multiple
      // is the same either way — and the *ratio* is what the rule is about.
      const every = INDUSTRY_CUT_TREE_TICKS / INDUSTRY_PRODUCE_TICKS;
      if (ind.counter % every === 0) this.chopLumberMillTrees(ind);
    }
  }

  /**
   * `PlantRandomFarmField` + `PlantFarmField` (industry_cmd.cpp:1048-1107).
   *
   * The field is offset `Random() % 31 - 16` from the industry, sized 4..7 per
   * axis (8..11 in arctic), and **abandoned entirely** unless over half its
   * area is suitable — upstream does not plant a sparse field. Tiles become
   * `ClearGround.Fields` with the rolled field type in the counter slot.
   */
  private plantRandomFarmField(ind: Industry): void {
    const map = this.map;
    const r0 = this.rng.next();
    // :1101-1103 — the offset roll, one draw per axis.
    const ox = (r0 % 31) - 16;
    const oy = (this.rng.next() % 31) - 16;
    const cx = map.tileX(ind.tile) + ox;
    const cy = map.tileY(ind.tile) + oy;

    const { sizeX, sizeY } = farmFieldSize(this.rng.next(), this.climate);
    // :1058-1060 — the area is centred on the tile and clamped to the map.
    const x0 = Math.max(0, cx - (sizeX >> 1));
    const y0 = Math.max(0, cy - (sizeY >> 1));
    const x1 = Math.min(map.sizeX, x0 + sizeX);
    const y1 = Math.min(map.sizeY, y0 + sizeY);
    const w = x1 - x0;
    const h = y1 - y0;
    if (w <= 0 || h <= 0) return;

    // :1061-1063 — count first, then decide. A sparse field is not planted.
    let suitable = 0;
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        if (this.suitableForFarmField(map.tileXY(x, y))) suitable++;
      }
    }
    if (!farmFieldViable(suitable, w, h)) return;

    const r = this.rng.next();
    const fieldType = farmFieldType(r);
    const counter = (r >>> 5) & 0x7; // :1066 GB(r, 5, 3)
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        const t = map.tileXY(x, y);
        if (!this.suitableForFarmField(t)) continue;
        makeClear(map, t, ClearGround.Fields, counter);
        // The field type rides in m3's low nibble, as the ground data does.
        map.m3[t] = fieldType & 0xf;
      }
    }
  }

  /**
   * `IsSuitableForFarmField(tile, false, false)` — bare clear ground that is
   * not already a field. Upstream also excludes tiles under construction and
   * checks slope; ours has no partially-built clear, so the ground test is the
   * whole of it.
   */
  private suitableForFarmField(tile: number): boolean {
    if (this.map.getTileType(tile) !== TileType.Clear) return false;
    const g = getClearGround(this.map, tile);
    return g !== ClearGround.Fields;
  }

  /**
   * `ChopLumberMillTrees` (industry_cmd.cpp:1113-1141) — a spiral search out to
   * 40 tiles for **one** grown tree, cleared for 45 units of the mill's first
   * produced cargo.
   *
   * One tree per call, not one per tick's worth of search: the `break` after
   * the first hit is why a lumber mill's output is slow and steady rather than
   * proportional to the forest around it.
   */
  private chopLumberMillTrees(ind: Industry): void {
    if (ind.produces.length === 0) return;
    const map = this.map;
    const cx = map.tileX(ind.tile);
    const cy = map.tileY(ind.tile);

    // A square-ring walk outward — the same tiles a spiral visits, in the same
    // increasing-distance order, which is what "nearest grown tree" needs.
    for (let radius = 1; radius <= LUMBER_MILL_SEARCH_RADIUS; radius++) {
      for (let dy = -radius; dy <= radius; dy++) {
        for (let dx = -radius; dx <= radius; dx++) {
          // Only the ring, not the filled square: inner tiles were visited.
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== radius) continue;
          const x = cx + dx;
          const y = cy + dy;
          if (!map.isValidXY(x, y)) continue;
          const t = map.tileXY(x, y);
          if (map.getTileType(t) !== TileType.Trees) continue;
          if (!this.treeIsGrown(t)) continue;
          makeClear(map, t, ClearGround.Grass, 0);
          ind.waiting[0] = Math.min(
            ind.waiting[0]! + LUMBER_MILL_CARGO_PER_TREE, CARGO_WAITING_MAX,
          );
          return; // :1139 — one tree per call
        }
      }
    }
  }

  /**
   * `GetTreeGrowth(tile) < TreeGrowthStage::Grown` (:1125) — a sapling is not
   * chopped. The growth stage is the tree tile's m5 bits 0-2 (tree_map.h).
   */
  private treeIsGrown(tile: number): boolean {
    return (this.map.m5[tile]! & 0x7) >= 3;
  }

  /** Footprint tiles of an industry (valid tiles only). */
  private footprintTiles(ind: Industry): number[] {
    const [w, h] = ind.spec.size;
    const ix = this.map.tileX(ind.tile);
    const iy = this.map.tileY(ind.tile);
    const tiles: number[] = [];
    for (let dy = 0; dy < h; dy++) {
      for (let dx = 0; dx < w; dx++) {
        if (this.map.isValidXY(ix + dx, iy + dy)) tiles.push(this.map.tileXY(ix + dx, iy + dy));
      }
    }
    return tiles;
  }

  /** True if industry `industryId`'s footprint lies in station `stationId`'s catchment. */
  industryInStationCatchment(industryId: number, stationId: number): boolean {
    if (!this.stations) return false;
    const ind = this.industries.get(industryId);
    const st = this.stations.stations.get(stationId);
    if (!ind || st === undefined) return false;
    return this.footprintTiles(ind).some((ft) => this.stations!.catchmentContains(st, ft));
  }

  /**
   * Route delivered cargo into any accepting industry whose footprint lies in the
   * destination station's catchment (upstream: DeliverGoodsToIndustry over
   * `station->industries_near`, economy.cpp:1039). Feeds processing industries so
   * they output goods. Deterministic (industries iterated in insertion order).
   */
  deliverCargo(stationId: number, cargo: string, amount: number): void {
    if (!this.stations) return;
    const st = this.stations.stations.get(stationId);
    if (!st) return;
    for (const ind of this.industries.values()) {
      if (ind.closed) continue;
      const cargoIdx = ind.accepts.indexOf(cargo);
      if (cargoIdx < 0) continue;
      if (!this.footprintTiles(ind).some((ft) => this.stations!.catchmentContains(st, ft))) continue;
      ind.acceptCargo(cargoIdx, amount);
    }
  }

  /**
   * ChangeIndustryProduction (monthly random walk, simplified exact-shape):
   * extractive/organic industries randomly ±: Chance 1/3 each direction,
   * rate = clamp(rate ± rate/4ish per upstream multiplier steps, 4..255).
   * Processing industries close after prolonged no-input (P11 cargo flow
   * tracking refines); random closure chance for extractive at low rate.
   */
  monthlyUpdate(): void {
    // R7 (spec 106 §2): close the production month for *every* industry,
    // including closed and blackhole ones — a closed industry's last months are
    // still the history its graph shows, and skipping them would leave a stale
    // record at the head of the list looking like current production.
    for (const ind of this.industries.values()) ind.closeMonth();

    for (const ind of this.industries.values()) {
      if (ind.closed) continue;
      if (ind.spec.life === 'blackhole') continue;

      const r = this.rng.next();
      const roll = r % 3;
      for (let i = 0; i < ind.rates.length; i++) {
        if (ind.produces[i]!.rate === 0) continue;
        let rate = ind.rates[i]!;
        if (roll === 0) {
          rate = Math.min(255, rate + Math.max(1, rate >> 2));
        } else if (roll === 1) {
          rate = Math.max(4, rate - Math.max(1, rate >> 2));
        }
        ind.rates[i] = rate;
      }

      // Closure: extractive with all rates at floor has 1/16 monthly chance
      if (ind.spec.life === 'extractive' && ind.rates.every((rt, i) => ind.produces[i]!.rate === 0 || rt <= 4)) {
        if (((r >>> 8) & 0xf) === 0) this.close(ind);
      }
    }
  }

  private close(ind: Industry): void {
    ind.closed = true;
    this.onClose?.(ind);
    const [w, h] = ind.spec.size;
    const x = this.map.tileX(ind.tile);
    const y = this.map.tileY(ind.tile);
    for (let dy = 0; dy < h; dy++) {
      for (let dx = 0; dx < w; dx++) {
        if (!this.map.isValidXY(x + dx, y + dy)) continue;
        const t = this.map.tileXY(x + dx, y + dy);
        if (isIndustryTile(this.map, t) && this.map.m2[t] === ind.id) {
          // Revert to bare clear
          this.map.setTileType(t, TileType.Clear);
          this.map.m2[t] = 0;
          this.map.m5[t] = 0;
        }
      }
    }
    this.industries.delete(ind.id);
  }
}

// --- Calendar + inflation --------------------------------------------------

export class Economy {
  /** 16.16 fixed inflation factors (economy.cpp). */
  inflationPrices = 1 << 16;
  inflationPayment = 1 << 16;
  /** difficulty: initial_interest def 2 (%), infl amounts follow interest. */
  inflAmount = 2;
  inflAmountPr = 1; // payment inflation is slower (upstream: infl_amount_pr = max(1, infl/2))
  static readonly MAX_INFLATION = 2 ** 31 - 1;

  day = 0;
  month = 0;
  year = 1970;
  /** Ticks into the current day; persisted in saves. */
  dayTickAccum = 0;

  /** AddInflation — economy.cpp:725-736, monthly. */
  addInflation(): void {
    this.inflationPrices += Math.floor((this.inflationPrices * this.inflAmount * 54) / 65536);
    this.inflationPayment += Math.floor((this.inflationPayment * this.inflAmountPr * 54) / 65536);
    if (this.inflationPrices > Economy.MAX_INFLATION) this.inflationPrices = Economy.MAX_INFLATION;
    if (this.inflationPayment > Economy.MAX_INFLATION) this.inflationPayment = Economy.MAX_INFLATION;
  }

  /** Advance calendar; returns events that fired. */
  tick(): { newDay: boolean; newMonth: boolean; newYear: boolean } {
    this.dayTickAccum++;
    if (this.dayTickAccum < DAY_TICKS) return { newDay: false, newMonth: false, newYear: false };
    this.dayTickAccum = 0;
    this.day++;
    let newMonth = false;
    let newYear = false;
    if (this.day >= DAYS_IN_MONTH) {
      this.day = 0;
      this.month++;
      newMonth = true;
      if (this.month >= 12) {
        this.month = 0;
        this.year++;
        newYear = true;
      }
    }
    return { newDay: true, newMonth, newYear };
  }
}
