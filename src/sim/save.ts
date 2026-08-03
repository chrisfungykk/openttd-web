/**
 * Save/load — versioned, compressed (deflate via fflate), JSON+typed-array
 * hybrid format. Round-trip must be hash-identical (gate requirement).
 *
 * Format: { version, header, json } where map arrays are base64 chunks
 * inside a binary section. Own format (not upstream .sav — the original
 * .sav importer is a separate later work item).
 */

import { deflateSync, inflateSync, strToU8, strFromU8 } from 'fflate';
import { GameState } from './state';
import { Simulation } from './simulation';
import { Train, TrainState, bumpTrainIds, type TrainManagerState } from './train';
import { Station, CA_TRAIN } from './station';
import { Town } from './town';
import { Industry } from './industry';
import { INDUSTRY_SPECS } from './data/industries';
import { applyGrfToState } from './newgrf_apply';
import type { VehicleBreakdown } from './breakdown';
import type { EconomyEntry } from './ledger';
import type { Subsidy } from './subsidy';
import type { EngineState } from './engine_preview';
import { RoadVehicle, bumpRvIds, type RoadVehManagerState } from './road';
import { Ship, Aircraft, bumpWaterAirIds, type WaterAirManagerState } from './watervehicles';
import { ROAD_ENGINES } from './data/road_engines';
import { SHIP_ENGINES, AIRCRAFT_ENGINES } from './data/water_air_engines';
import { DEFAULT_GROUP, type GroupManagerState } from './groups';
import { Company, defaultCompanySettings, type CompanySettings } from './companies';
import type { AutoreplaceSettings, EngineRenew } from './autoreplace';
import type { DisasterManagerSave } from './disasters';

// Version 4 (P13c) persists road vehicles / ships / aircraft, which were hashed
// but not saved (save→load previously lost every non-train vehicle).
// Version 3 (P13b) persists opt-in / observational subsystems that previously
// reset on load: the quarterly economy ledger, per-vehicle timetable + profit +
// breakdown state, the train-manager opt-in flags, and subsidy offers/awards.
// Version 2 added the loaded-NewGRF list (`grfs`) so roster overrides survive
// a round-trip (P14h; upstream persists the GRF list).
// v5 (T1): town vanilla-completeness — townMeta {vanillaTownsEnabled, growthSpeed,
// extRngState} + per-town isCity. v4 saves load with the flag off (?? defaults).
// v6 (E1): save-completeness sweep — signs, owned land, hqTile, airport layout
// types + FSM flag, town layout + townBuildsEnabled. Pre-v6 saves load with
// ?? defaults (empty signs/land, hqTile null, airportType {}, layout 0).
// v7 also carries (pY) the autoreplace renew list + company settings, written
// only once a rule exists or engine_renew was turned on.
// v7 (pV/pX): per-vehicle management state (custom name, service interval +
// flags, refit cargo, reverse/turn counters) and vehicle groups (the group table
// + each vehicle's groupId). Pre-v7 saves load with ?? defaults — empty name,
// interval 0/non-custom, no refit, no groups, every vehicle at DEFAULT_GROUP.
// v8 (V4 climate): the derived arctic snow line. Tropic zones and the snow
// overlay bit ride along inside the existing `type`/m3 map arrays, so only the
// scalar is new; pre-v8 saves fall back to DEF_SNOWLINE_HEIGHT.
// v11 (P3): the game-script host (goals, story pages, league tables), written
// only once a script posts something; pre-v11 saves load with it empty.
// v10 (S6): placed generic objects (transmitter/lighthouse/...), written only
// once one exists; pre-v10 saves load with an empty object pool.
// v9 (S4): the company registry (money/loan/face/livery/bankruptcy state per
// company), written only when `companiesEnabled`. Pre-v9 saves load with the
// registry empty and the flag off, i.e. the single implicit company.
// v12 (K1): per-station `airportClosed` (CmdOpenCloseAirport) + the top-level
// `fencesEnabled` opt-in flag (farmland UpdateFences / rail TileLoop_Track
// fences). Pre-v12 saves load with every airport open and fences off.
// K4 rides along inside v12 as optional fields (no version bump needed): the
// engine-preview manager state (`enginePreview`, absent = feature off), each
// company's `blockPreview` counter (absent = 0), and the subsidy manager's
// `variantsEnabled` flag + each `Subsidy`'s optional `srcIsTown`/`dstIsTown`
// (absent = the pre-K4 industry-only shape). A v12 save simply lacks them.
// v13 (Q1): airport type ids renumbered to upstream's `AirportTypes`
// (spec 93 §4). No new *field* — the meaning of an existing one changed, which
// is exactly what a version bump is for. `WaterAirManager.restoreState` takes
// the loaded version and remaps `airportType` through
// `LEGACY_AIRPORT_ID_REMAP` below v13; without it a saved Metropolitan (old 2)
// would load as a Heliport (new 2) and shrink from 6×6 to 1×1.
// v14 (Q4): shared order lists survive a round trip (spec 96 §1). K3 made
// sharing *array identity*, and the save wrote one copy per train — so two
// vehicles that shared before a save silently stopped sharing after it. Trains
// now carry `ordersRef` into a de-duplicated `orderLists` pool, which is
// upstream's REF_ORDERLIST and what our own .sav importer already did. Pre-v14
// saves keep their inline `orders` field and load with sharing lost — the
// state they were actually saved in.
// v15 (R3, spec 102): town house parity. The per-tile construction stage and
// the random-bits byte need no new field — they live in `m5` and `m1`, which
// were always saved and were simply always zero. What is new is per-town:
// `hasChurch` / `hasStadium`, upstream's one-of `TownFlags`. Losing them across
// a save let a town build a second church, which also diverged a continued run
// from the same save — the failure that found this. Pre-v15 saves load with
// both false, so an old town may build one more of each; the alternative is a
// tile scan per town on every load, and this is the harmless direction.
// v16 (R5, spec 103): the last sim command gaps. New persisted state: the nine
// per-company `CompanySettings` (§3), road waypoints as a third `kind` (§1), and
// a pending ship/aircraft depot order (§4). All additive — a v15 save loads with
// the global defaults, no road waypoints and no depot orders, which is exactly
// the state it was saved in.
// v17 (R7, spec 106): the two cargo histories the new graph windows draw — a
// town's per-cargo `{production, transported}` supply history (§1) and an
// industry's per-cargo production history (§2), 25 months of each. Additive: a
// v16 save loads with empty histories, and the graphs fill from that point on.
// A vehicle order may now carry `serviceOnly` (§8), which rides the existing
// opaque order lists and needs no schema of its own.
export const SAVE_VERSION = 17;
/** Oldest save version this build can load. */
const MIN_SAVE_VERSION = 4;

/**
 * The vehicle-management + group fields every vehicle kind shares (pV spec 35,
 * pX spec 37). Emitted for all four kinds so the load path is uniform.
 */
function manageFields(v: {
  name: string; serviceInterval: number; servintIsCustom: boolean;
  servintIsPercent: boolean; groupId: number;
}): Record<string, unknown> {
  return {
    name: v.name,
    serviceInterval: v.serviceInterval,
    servintIsCustom: v.servintIsCustom,
    servintIsPercent: v.servintIsPercent,
    groupId: v.groupId,
  };
}

/** Restore the shared management + group fields (the manageFields inverse). */
function loadManageFields(
  v: { name: string; serviceInterval: number; servintIsCustom: boolean;
       servintIsPercent: boolean; groupId: number },
  d: Record<string, unknown>,
): void {
  v.name = (d['name'] as string) ?? '';
  v.serviceInterval = (d['serviceInterval'] as number) ?? 0;
  v.servintIsCustom = (d['servintIsCustom'] as boolean) ?? false;
  v.servintIsPercent = (d['servintIsPercent'] as boolean) ?? false;
  v.groupId = (d['groupId'] as number) ?? DEFAULT_GROUP;
}

function b64(arr: Uint8Array): string {
  let s = '';
  for (let i = 0; i < arr.length; i += 8192) {
    s += String.fromCharCode(...arr.subarray(i, i + 8192));
  }
  return btoa(s);
}

function unb64(s: string): Uint8Array {
  const bin = atob(s);
  const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
  return arr;
}

interface SaveData {
  version: number;
  seed: number;
  tick: number;
  landscape: string;
  mapSizeX: number;
  mapSizeY: number;
  money: number;
  loan: number;
  nextDepotId: number;
  tileLoopCur: number;
  /**
   * Q2 (spec 94): the animated-tile vector. Optional inside v13 — absent means
   * the feature was off, which is every pre-Q2 save. The per-tile *states* live
   * in m6 bits 0-1 and ride the map arrays, so only the order needs saving, and
   * order is the part that matters: swap-removal makes it meaningful.
   */
  animatedTiles?: number[];
  /**
   * Q4 (spec 96 §1): the de-duplicated order-list pool, v14+. Trains name an
   * index via `ordersRef`; a pre-v14 save has no pool and carries `orders`
   * inline on each train instead.
   */
  orderLists?: unknown[][];
  /** V4: derived arctic snow line; absent in saves < 8 (falls back to the default). */
  snowLineHeight?: number;
  rng: { random: [number, number]; interactive: [number, number] };
  economy: { inflationPrices: number; inflationPayment: number; day: number; month: number; year: number; dayTickAccum: number };
  map: Record<string, string>; // base64 deflated arrays
  grfs: string[]; // base64 deflated raw NewGRF buffers, in load order
  trains: Array<Record<string, unknown>>;
  roadVehicles: Array<Record<string, unknown>>;
  ships: Array<Record<string, unknown>>;
  aircraft: Array<Record<string, unknown>>;
  stations: Array<Record<string, unknown>>;
  /** K2: orderable waypoints/buoys (id/tile/kind/name); absent in pre-K2 saves. */
  waypoints?: Array<Record<string, unknown>> | undefined;
  towns: Array<Record<string, unknown>>;
  industries: Array<Record<string, unknown>>;
  cargoGenerators: Array<{ stationId: number; cargo: string; amountPerDay: number }>;
  /** Train-manager opt-in flags (timetables/breakdowns + seed/tick/months) (P13b). */
  trainMeta: TrainManagerState;
  /** Road-vehicle-manager breakdown flags (P4e). */
  roadVehMeta?: RoadVehManagerState;
  /** Water/air-manager breakdown flags (P4f). */
  waterAirMeta?: WaterAirManagerState;
  /** Quarterly company economy ledger (P12c) — observational, restored verbatim. */
  ledger: { cur: EconomyEntry; old: EconomyEntry[]; numValid: number; valueHistory?: number[]; perfHistory?: number[] };
  /**
   * Subsidy offers/awards + dedicated RNG state (P9c); present only when enabled.
   * K4: `variantsEnabled` + each `Subsidy`'s optional `srcIsTown`/`dstIsTown` are
   * absent in a pre-K4 save, which restores with the town/passenger variants off.
   */
  subsidies?: { subsidies: Subsidy[]; rngState: [number, number]; variantsEnabled?: boolean | undefined } | undefined;
  /**
   * K4: engine-preview manager state; present only once `enableEnginePreviews()`
   * has been called. No dedicated RNG (the manager is deterministic — see
   * engine_preview.ts), so only the per-engine offer state needs persisting.
   */
  enginePreview?: { enabled: boolean; engines: [string, EngineState][] } | undefined;
  /** Vanilla-towns manager state (T1); present only when the flag is on. */
  townMeta?: { growthSpeed: number; extRngState: [number, number] } | undefined;
  /** New Towns (T2) opt-in flag; present only when the flag is on. */
  newTownsEnabled?: boolean | undefined;
  /** E1: signs (list + id allocator). */
  signs?: { signs: import('./signs').Sign[]; nextId: number };
  /** S6: placed generic objects; present only once one exists. */
  objects?: { objects: import('./objects').PlacedObject[]; nextId: number } | undefined;
  /** P3: goals / story pages / league tables; present only once posted. */
  gs?: import('./gs_host').GsHostState | undefined;
  /** P4: the tutorial cursor; present only while the tutorial is running. */
  tutorial?: import('./scripts/tutorial').TutorialState | undefined;
  /** E1: owned-land claims as [tile, company] pairs. */
  land?: [number, number][];
  /** E1: company HQ tile (B6/W4). */
  hqTile?: number | null;
  /** E1: town-builds opt-in flag (T5-T7); present only when on. */
  townBuildsEnabled?: boolean | undefined;
  /** E3: scenario-editor mode flag; present only when on. */
  editorMode?: boolean | undefined;
  /**
   * Q8 (spec 99): this save is a *scenario* — a designed starting position
   * rather than a game in progress.
   *
   * Distinct from `editorMode`, which says the editor is currently open: a
   * scenario is still a scenario after the editor is closed, and a player
   * loading one gets a fresh game at its start year rather than resuming
   * someone's editing session.
   */
  isScenario?: boolean | undefined;
  /** The year play begins, for a scenario. */
  startYear?: number | undefined;
  /** V6b: per-type catchment opt-in flag; present only when on. */
  perTypeCatchmentEnabled?: boolean | undefined;
  /** K1: farmland/rail fences opt-in flag; present only when on. */
  fencesEnabled?: boolean | undefined;
  /** Dynamic industry-open opt-in state; present only when on. */
  industryDynamicOpen?: { seed: number; rng: [number, number] | null } | undefined;
  /**
   * N1 (spec 79): the climate-roster opt-in; present only when on. The climate
   * itself comes from `landscape`, so only the flag is stored.
   */
  climateRosters?: boolean | undefined;
  /** pX: the vehicle-group table; omitted while no group exists (spec 37 §7). */
  groups?: GroupManagerState | undefined;
  /** pY: the renew list + company autoreplace settings; omitted while inert. */
  autoreplace?: { rules: EngineRenew[]; settings: AutoreplaceSettings } | undefined;
  /** K2: depot custom names, keyed by depot id (CmdRenameDepot); absent = none set. */
  depotNames?: [number, string][] | undefined;
  /** K2: engine custom names, keyed by `${kind}:${id}` (CmdRenameEngine); absent = none set. */
  engineNames?: [string, string][] | undefined;
  /**
   * v9 (S4): the company registry, written only when `companiesEnabled` — a
   * single-company save keeps the v8 shape exactly.
   */
  companies?: {
    list: {
      id: number; money: number; loan: number; maxLoan: number; isAi: boolean;
      name: string; presidentName?: string; face: { style: number; bits: number }; colour: number;
      livery: import('./companies').Livery[];
      monthsOfBankruptcy: number; bankruptAsked: number;
      bankruptValue: number; bankruptTimeout: number;
      /** K4: quarters left before another exclusive engine preview (absent = 0). */
      blockPreview?: number | undefined;
      /** R5 (v16): the nine per-company settings; absent in pre-v16 saves. */
      settings?: Partial<CompanySettings> | undefined;
      ledger: { cur: EconomyEntry; old: EconomyEntry[]; numValid: number; valueHistory: number[]; perfHistory: number[] };
    }[];
  } | undefined;
  /**
   * K6 (spec 84): disaster-manager state (schedule delay, dedicated RNG, live
   * vehicles); present only once `enableDisasters()` has been called. A v12
   * save simply lacks it, which restores to "off, no disasters in flight".
   */
  disasters?: DisasterManagerSave | undefined;
}

/**
 * Q4 (spec 96 §1): the order-list pool.
 *
 * De-duplicates by **array identity**, not by contents — because identity is
 * exactly what sharing means here (orders_edit.ts:124-163). Two trains with
 * equal-looking but separate order lists are genuinely not shared and must
 * round-trip as two lists; a contents hash would merge them and invent a link
 * the game never had.
 */
/**
 * R7 (spec 106 §1): a town's per-cargo supply map as JSON.
 *
 * `[cargo, production, transported]` triples rather than an object keyed by
 * cargo: cargo ids are data, and a JSON object would make key order part of the
 * file format.
 */
function supplyRows(m: Map<string, { production: number; transported: number }>):
  [string, number, number][] {
  return [...m.entries()].map(([c, v]) => [c, v.production, v.transported]);
}

/** Inverse of `supplyRows`. Tolerates a missing/!array field (pre-v17 saves). */
function supplyMap(rows: unknown): Map<string, { production: number; transported: number }> {
  const out = new Map<string, { production: number; transported: number }>();
  if (!Array.isArray(rows)) return out;
  for (const r of rows as [string, number, number][]) {
    if (Array.isArray(r) && typeof r[0] === 'string') {
      out.set(r[0], { production: r[1] ?? 0, transported: r[2] ?? 0 });
    }
  }
  return out;
}

function buildOrderPool(trains: Iterable<{ orders: unknown[] }>): {
  lists: unknown[][];
  refOf: (orders: unknown[]) => number;
} {
  const index = new Map<unknown[], number>();
  const lists: unknown[][] = [];
  for (const t of trains) {
    if (index.has(t.orders)) continue;
    index.set(t.orders, lists.length);
    lists.push(t.orders);
  }
  return { lists, refOf: (orders) => index.get(orders) ?? -1 };
}

export function saveGame(sim: Simulation): Uint8Array {
  const s = sim.state;
  const m = s.map;
  const orderPool = buildOrderPool(s.trainManager.trains.values());

  const mapArrays: Record<string, string> = {};
  const arrays: Record<string, Uint8Array> = {
    type: m.type,
    height: m.height,
    m1: m.m1,
    m2: new Uint8Array(m.m2.buffer, m.m2.byteOffset, m.m2.byteLength),
    m3: m.m3,
    m4: m.m4,
    m5: m.m5,
    m6: m.m6,
    m7: m.m7,
    m8: new Uint8Array(m.m8.buffer, m.m8.byteOffset, m.m8.byteLength),
  };
  for (const [k, arr] of Object.entries(arrays)) {
    mapArrays[k] = b64(deflateSync(arr));
  }

  const data: SaveData = {
    version: SAVE_VERSION,
    seed: s.seed,
    tick: s.tick,
    landscape: s.landscape,
    mapSizeX: m.sizeX,
    mapSizeY: m.sizeY,
    money: s.money,
    loan: s.loan,
    nextDepotId: s.nextDepotId,
    tileLoopCur: s.tileLoop.cur,
    // Written only when the feature is on, so a default game gains no field.
    ...(s.tileAnimation.enabled ? { animatedTiles: s.tileAnimation.set.serialize() } : {}),
    snowLineHeight: s.snowLineHeight,
    rng: s.rng.saveSeeds(),
    economy: {
      inflationPrices: s.economy.inflationPrices,
      inflationPayment: s.economy.inflationPayment,
      day: s.economy.day,
      month: s.economy.month,
      year: s.economy.year,
      dayTickAccum: s.economy.dayTickAccum,
    },
    map: mapArrays,
    grfs: s.loadedGrfs.map((g) => b64(deflateSync(g))),
    // Q4 (spec 96 §1): the de-duplicated order-list pool. K3 made sharing
    // *array identity*, which is right in memory and was silently lost across
    // a save — each train wrote and re-read its own copy, so two vehicles that
    // shared before no longer shared after. This is upstream's `REF_ORDERLIST`
    // indirection, which our own .sav importer already reproduces.
    orderLists: orderPool.lists,
    trains: [...s.trainManager.trains.values()].map((t) => ({
      id: t.id,
      state: t.state,
      engineIds: t.parts.map((p) => p.spec.id),
      depotTile: t.depotTile,
      path: t.path,
      headPiece: t.headPiece,
      pieceProgress: t.pieceProgress,
      speed: t.speed,
      // Q4: the pool index, not the list. `orders` is no longer written —
      // pre-v14 saves still carry it and the loader still reads it.
      ordersRef: orderPool.refOf(t.orders),
      currentOrder: t.currentOrder,
      reservedTo: t.reservedTo,
      cargo: t.cargo,
      loadCycle: t.loadCycle,
      // Timetable (P11e) + profit (P12c) + breakdown (P4c) per-vehicle state.
      currentOrderTime: t.currentOrderTime,
      latenessCounter: t.latenessCounter,
      timetableStart: t.timetableStart,
      timetableStarted: t.timetableStarted,
      // S5: the autofill flags. Written only when on, so an untouched
      // timetable keeps the older save shape. Per-order times and speed caps
      // ride along inside the serialised order list.
      autofill: t.autofill || undefined,
      autofillPreserveWait: t.autofillPreserveWait || undefined,
      profitThisYear: t.profitThisYear,
      profitLastYear: t.profitLastYear,
      buildTick: t.buildTick,
      breakdown: t.breakdown,
      breakdownFlag: t.breakdownFlag,
      crashCtr: t.crashCtr,
      victims: t.victims,
      // Vehicle-management state (pV) + group membership (pX).
      ...manageFields(t),
      reversing: t.reversing,
      refitCargoes: t.parts.map((p) => p.refitCargo),
    })),
    roadVehicles: [...s.roadVehicles.vehicles.values()].map((rv) => ({
      id: rv.id,
      engineId: rv.spec.id,
      state: rv.state,
      depotTile: rv.depotTile,
      path: rv.path,
      pathIdx: rv.pathIdx,
      progress: rv.progress,
      curSpeed: rv.curSpeed,
      subspeed: rv.subspeed,
      cargoAmount: rv.cargoAmount,
      cargoSource: rv.cargoSource,
      cargoLoadTick: rv.cargoLoadTick,
      stops: rv.stops,
      currentStop: rv.currentStop,
      loadCycle: rv.loadCycle,
      breakdown: rv.breakdown,
      breakdownFlag: rv.breakdownFlag,
      // Timetable (V1) — inert unless timetables are enabled.
      travelTimes: rv.travelTimes,
      // S5 (v9): the timetabled/measured flags, per-leg speed caps and the
      // autofill flags. Written only once they differ from the pre-S5 defaults,
      // so an untouched timetable keeps the older shape.
      travelTimetabled: rv.travelTimetabled.length > 0 ? rv.travelTimetabled : undefined,
      waitTimetabled: rv.waitTimetabled.length > 0 ? rv.waitTimetabled : undefined,
      maxSpeeds: rv.maxSpeeds.length > 0 ? rv.maxSpeeds : undefined,
      autofill: rv.autofill || undefined,
      autofillPreserveWait: rv.autofillPreserveWait || undefined,
      waitTimes: rv.waitTimes,
      currentOrderTime: rv.currentOrderTime,
      latenessCounter: rv.latenessCounter,
      timetableStart: rv.timetableStart,
      timetableStarted: rv.timetableStarted,
      crashed: rv.crashed,
      crashCtr: rv.crashCtr,
      victims: rv.victims,
      stopped: rv.stopped,
      ...manageFields(rv),
      reverseCtr: rv.reverseCtr,
      refitCargo: rv.refitCargo,
    })),
    ships: [...s.waterAir.ships.values()].map((sh) => ({
      id: sh.id,
      engineId: sh.spec.id,
      state: sh.state,
      path: sh.path,
      pathIdx: sh.pathIdx,
      progress: sh.progress,
      curSpeed: sh.curSpeed,
      subspeed: sh.subspeed,
      cargoAmount: sh.cargoAmount,
      cargoSource: sh.cargoSource,
      cargoLoadTick: sh.cargoLoadTick,
      stops: sh.stops,
      currentStop: sh.currentStop,
      loadCycle: sh.loadCycle,
      breakdown: sh.breakdown,
      breakdownFlag: sh.breakdownFlag,
      travelTimes: sh.travelTimes,
      // S5 (v9): the timetabled/measured flags, per-leg speed caps and the
      // autofill flags. Written only once they differ from the pre-S5 defaults,
      // so an untouched timetable keeps the older shape.
      travelTimetabled: sh.travelTimetabled.length > 0 ? sh.travelTimetabled : undefined,
      waitTimetabled: sh.waitTimetabled.length > 0 ? sh.waitTimetabled : undefined,
      maxSpeeds: sh.maxSpeeds.length > 0 ? sh.maxSpeeds : undefined,
      autofill: sh.autofill || undefined,
      autofillPreserveWait: sh.autofillPreserveWait || undefined,
      waitTimes: sh.waitTimes,
      currentOrderTime: sh.currentOrderTime,
      latenessCounter: sh.latenessCounter,
      timetableStart: sh.timetableStart,
      timetableStarted: sh.timetableStarted,
      stopped: sh.stopped,
      ...manageFields(sh),
      refitCargo: sh.refitCargo,
      // R5 (v16, spec 103 §4): a pending goto-depot order. Written only when
      // one exists, so an untouched ship keeps the older shape.
      depotOrderTile: sh.depotOrderTile ?? undefined,
    })),
    aircraft: [...s.waterAir.aircraft.values()].map((ac) => ({
      id: ac.id,
      engineId: ac.spec.id,
      state: ac.state,
      atStation: ac.atStation,
      destStation: ac.destStation,
      cruiseProgress: ac.cruiseProgress,
      cruiseLength: ac.cruiseLength,
      stops: ac.stops,
      currentStop: ac.currentStop,
      loadCycle: ac.loadCycle,
      paxAboard: ac.paxAboard,
      mailAboard: ac.mailAboard,
      cargoSource: ac.cargoSource,
      cargoLoadTick: ac.cargoLoadTick,
      breakdown: ac.breakdown,
      breakdownFlag: ac.breakdownFlag,
      crashed: ac.crashed,
      crashCtr: ac.crashCtr,
      victims: ac.victims,
      ftaHeld: ac.ftaHeld,
      // S3 (spec 57): the FTA cursor, so a taxiing plane resumes mid-graph.
      ftaPos: ac.ftaPos,
      ftaHeading: ac.ftaHeading,
      stopped: ac.stopped,
      travelTimes: ac.travelTimes,
      // S5 (v9): the timetabled/measured flags, per-leg speed caps and the
      // autofill flags. Written only once they differ from the pre-S5 defaults,
      // so an untouched timetable keeps the older shape.
      travelTimetabled: ac.travelTimetabled.length > 0 ? ac.travelTimetabled : undefined,
      waitTimetabled: ac.waitTimetabled.length > 0 ? ac.waitTimetabled : undefined,
      maxSpeeds: ac.maxSpeeds.length > 0 ? ac.maxSpeeds : undefined,
      autofill: ac.autofill || undefined,
      autofillPreserveWait: ac.autofillPreserveWait || undefined,
      waitTimes: ac.waitTimes,
      currentOrderTime: ac.currentOrderTime,
      latenessCounter: ac.latenessCounter,
      timetableStart: ac.timetableStart,
      timetableStarted: ac.timetableStarted,
      ...manageFields(ac),
      // R5 (v16, spec 103 §4): a pending hangar order.
      depotOrderStation: ac.depotOrderStation ?? undefined,
    })),
    stations: [...s.stationManager.stations.values()].map((st) => ({
      id: st.id,
      name: st.name,
      signTile: st.signTile,
      platformTiles: st.platformTiles,
      catchmentRadius: st.catchmentRadius,
      ratingCounter: st.ratingCounter,
      // K1: CmdOpenCloseAirport toggle; absent/false for saves < v12.
      airportClosed: st.airportClosed || undefined,
      goods: [...st.goods.entries()].map(([cargo, ge]) => ({ cargo, ...ge })),
    })),
    waypoints: [...s.stationManager.waypoints.values()].map((w) => ({
      id: w.id, tile: w.tile, kind: w.kind, name: w.name,
    })),
    towns: [...s.townManager.towns.values()].map((t) => ({
      id: t.id,
      name: t.name,
      generatedName: t.generatedName,
      xy: t.xy,
      numHouses: t.numHouses,
      population: t.population,
      growCounter: t.growCounter,
      growthRate: t.growthRate,
      growing: t.growing,
      // Local authority (P10b)
      fundBuildingsMonths: t.fundBuildingsMonths,
      roadBuildMonths: t.roadBuildMonths,
      exclusiveCounter: t.exclusiveCounter,
      exclusivity: t.exclusivity,
      ratings: [...t.ratings.entries()],
      unwanted: [...t.unwanted.entries()],
      statues: [...t.statues],
      // Vanilla towns (T1) — only meaningful when the flag is on.
      isCity: t.isCity,
      timeUntilRebuild: t.timeUntilRebuild,
      // R3 (spec 102 §2): the one-of flags. A town gets one church and one
      // stadium, and a candidate carrying either is skipped once it has one —
      // so losing these across a save/load lets a town build a second, and
      // diverges a continued run from the same save.
      hasChurch: t.hasChurch,
      hasStadium: t.hasStadium,
      // Town builds (T5) road layout — only meaningful when townBuildsEnabled.
      layout: t.layout,
      // New Towns (T2) service counters — only meaningful when that flag is on.
      cargoServedThisMonth: t.cargoServedThisMonth,
      cargoServedLastMonth: t.cargoServedLastMonth,
      // R7 (spec 106 §1): the per-cargo supply history the town cargo graph
      // draws. Two years of it, and it is accumulated a unit at a time — a load
      // that dropped it would blank a graph the player had been watching fill.
      // Maps become arrays of triples: JSON has no Map.
      suppliedThisMonth: supplyRows(t.suppliedThisMonth),
      suppliedHistory: t.suppliedHistory.map(supplyRows),
    })),
    industries: [...s.industryManager.industries.values()].map((i) => ({
      id: i.id,
      specId: i.spec.id,
      tile: i.tile,
      counter: i.counter,
      rates: i.rates,
      waiting: i.waiting,
      // R7 (spec 106 §2): the production history, for the same reason.
      producedThisMonth: i.producedThisMonth,
      transportedThisMonth: i.transportedThisMonth,
      history: i.history,
    })),
    cargoGenerators: s.cargoGenerators,
    // Vanilla-towns manager state (T1) — flag + growth-speed + dedicated RNG
    // state (the RNG advances on city/replacement rolls, so the state, not just
    // the seed, must round-trip). Omitted when off so v4-shaped saves are natural.
    townMeta: s.townManager.vanillaTownsEnabled
      ? { growthSpeed: s.townManager.growthSpeed, extRngState: s.townManager.townExtRngState() }
      : undefined,
    newTownsEnabled: s.townManager.newTownsEnabled || undefined,
    townBuildsEnabled: s.townManager.townBuildsEnabled || undefined,
    signs: s.signs.serialize(),
    // S6 (v10): placed objects. Written only once one exists, so an untouched
    // game keeps the v9 shape.
    objects: s.objects.objects.size > 0 ? s.objects.serialize() : undefined,
    // P3 (v11): the game-script host, written only once something is posted.
    gs: s.gs.isEmpty ? undefined : s.gs.serialize(),
    // P4: the tutorial's own cursor, written only while it is running.
    tutorial: s.tutorialEnabled ? { ...s.tutorial } : undefined,
    land: s.land.serialize(),
    hqTile: s.hqTile,
    editorMode: s.editorMode || undefined,
    isScenario: s.isScenario || undefined,
    ...(s.isScenario ? { startYear: s.economy.year } : {}),
    perTypeCatchmentEnabled: s.stationManager.perTypeCatchmentEnabled || undefined,
    // K1: farmland/rail fences opt-in flag; present only when on.
    fencesEnabled: s.fencesEnabled || undefined,
    industryDynamicOpen: s.industryManager.serializeDynamicOpen() ?? undefined,
    // N1 (spec 79): the climate roster flag. Without it a reloaded arctic game
    // would resolve its `mixed:` cargoes as temperate and its farms would start
    // producing grain instead of wheat.
    climateRosters: s.industryManager.climateRostersEnabled || undefined,
    trainMeta: s.trainManager.serializeState(),
    roadVehMeta: s.roadVehicles.serializeState(),
    waterAirMeta: s.waterAir.serializeState(),
    ledger: { cur: s.ledger.cur, old: s.ledger.old, numValid: s.ledger.numValid, valueHistory: s.ledger.valueHistory, perfHistory: s.ledger.perfHistory },
    subsidies: s.subsidyManager ? s.subsidyManager.serialize() : undefined,
    // pX: only written once a group exists, so untouched games keep the v6 shape.
    groups: s.groups.groups.size > 0 ? s.groups.toJSON() : undefined,
    // pY: only written once a rule exists or a setting was changed from default.
    autoreplace: (s.trainManager.renewList.size > 0 || s.trainManager.autoreplaceSettings.engineRenew)
      ? { rules: s.trainManager.renewList.toJSON(), settings: { ...s.trainManager.autoreplaceSettings } }
      : undefined,
    // K2: only written once a depot/engine has been renamed, so untouched games
    // keep the pre-K2 shape.
    depotNames: s.depotNames.size > 0 ? [...s.depotNames.entries()] : undefined,
    engineNames: s.engineNames.size > 0 ? [...s.engineNames.entries()] : undefined,
    // S4: only written when the registry is on, so a single-company save is
    // byte-identical to a v8 one.
    companies: s.companiesEnabled
      ? {
        list: s.companies.all().map((c) => ({
          id: c.id, money: c.money, loan: c.loan, maxLoan: c.maxLoan, isAi: c.isAi,
          name: c.name, presidentName: c.presidentName, face: { ...c.face }, colour: c.colour,
          livery: c.livery.map((l) => ({ ...l })),
          monthsOfBankruptcy: c.monthsOfBankruptcy, bankruptAsked: c.bankruptAsked,
          bankruptValue: c.bankruptValue, bankruptTimeout: c.bankruptTimeout,
          blockPreview: c.blockPreview || undefined,
          // R5 (v16, spec 103 §3): the nine per-company settings
          // `CmdChangeCompanySetting` writes. Pre-v16 saves load the defaults,
          // which are the same constants the globals hold — so an old save
          // behaves exactly as it did.
          settings: { ...c.settings },
          ledger: {
            cur: c.ledger.cur, old: c.ledger.old, numValid: c.ledger.numValid,
            valueHistory: c.ledger.valueHistory, perfHistory: c.ledger.perfHistory,
          },
        })),
      }
      : undefined,
    // K4: only written once `enableEnginePreviews()` has run.
    enginePreview: s.enginePreviewManager ? s.enginePreviewManager.serialize() : undefined,
    // K6: only written once `enableDisasters()` has run (or a disaster is
    // mid-flight from before it was disabled again — serialize() itself
    // decides, see disasters.ts).
    disasters: s.disasterManager ? s.disasterManager.serialize() : undefined,
  };

  return deflateSync(strToU8(JSON.stringify(data)));
}

export function loadGame(bytes: Uint8Array): Simulation {
  const data = JSON.parse(strFromU8(inflateSync(bytes))) as SaveData;
  if (data.version < MIN_SAVE_VERSION || data.version > SAVE_VERSION) {
    throw new Error(`unsupported save version ${data.version}`);
  }

  const sim = new Simulation(data.seed, {
    mapSizeX: data.mapSizeX,
    mapSizeY: data.mapSizeY,
    landscape: data.landscape as GameState['landscape'],
  });
  const s = sim.state;
  s.tick = data.tick;
  s.money = data.money;
  s.loan = data.loan;
  s.nextDepotId = data.nextDepotId;
  s.tileLoop.cur = data.tileLoopCur;
  if (data.animatedTiles) {
    s.enableTileAnimation();
    s.tileAnimation.set.restore(data.animatedTiles);
  }
  if (data.snowLineHeight !== undefined) {
    s.snowLineHeight = data.snowLineHeight;
    s.trees.snowLine = data.snowLineHeight;
  }
  s.rng.restoreSeeds(data.rng);
  Object.assign(s.economy, data.economy);
  s.prices.inflationPrices = s.economy.inflationPrices;
  s.prices.recompute();
  s.cargoGenerators.push(...data.cargoGenerators);

  // Map arrays
  const m = s.map;
  const targets: Record<string, Uint8Array> = {
    type: m.type,
    height: m.height,
    m1: m.m1,
    m2: new Uint8Array(m.m2.buffer, m.m2.byteOffset, m.m2.byteLength),
    m3: m.m3,
    m4: m.m4,
    m5: m.m5,
    m6: m.m6,
    m7: m.m7,
    m8: new Uint8Array(m.m8.buffer, m.m8.byteOffset, m.m8.byteLength),
  };
  for (const [k, target] of Object.entries(targets)) {
    const src = inflateSync(unb64(data.map[k]!));
    target.set(src);
  }

  // NewGRFs — re-apply in load order to rebuild the roster overrides BEFORE
  // trains are restored, so restored consists use the overridden engine specs.
  for (const g of data.grfs ?? []) {
    applyGrfToState(s, inflateSync(unb64(g)));
  }

  // Train-manager opt-in flags (before trains so the breakdown seed is set).
  if (data.trainMeta) s.trainManager.restoreState(data.trainMeta);

  // Q4 (spec 96 §1): one array object per pool entry, created here so every
  // train naming the same index ends up holding the same reference.
  const orderPool: unknown[][] = (data.orderLists ?? []).map((l) => [...l]);

  // Trains
  for (const td of data.trains) {
    const train = new Train(td['depotTile'] as number);
    // Restore id continuity by pushing allocator (Train ids are constructor-assigned;
    // saved ids preserved by insertion into the map keyed by saved id)
    (train as unknown as { id: number }).id = td['id'] as number;
    for (const engineId of td['engineIds'] as number[]) {
      // Restore from the active (possibly GRF-overridden) roster, not the module const.
      const spec = s.trainManager.roster[engineId];
      if (spec) train.parts.push({ spec, cargoWeight: 0, slopeDir: 0 });
    }
    train.recache();
    train.state = td['state'] as TrainState;
    train.path = td['path'] as Train['path'];
    train.headPiece = td['headPiece'] as number;
    train.pieceProgress = td['pieceProgress'] as number;
    train.speed = td['speed'] as Train['speed'];
    // Q4 (spec 96 §1): resolve through the pool so trains that shared a list
    // still hold the *same array object* afterwards. A pre-v14 save has no
    // pool and carries its list inline — it loads with sharing lost, which is
    // the state it was saved in; inventing a link on load would be worse.
    const ordersRef = td['ordersRef'] as number | undefined;
    train.orders = ordersRef !== undefined && ordersRef >= 0
      ? (orderPool[ordersRef] ?? []) as Train['orders']
      : td['orders'] as Train['orders'];
    train.currentOrder = td['currentOrder'] as number;
    train.reservedTo = td['reservedTo'] as number;
    train.cargo = td['cargo'] as Train['cargo'];
    train.loadCycle = td['loadCycle'] as number;
    // Timetable (P11e) + profit (P12c) + breakdown (P4c) per-vehicle state.
    train.currentOrderTime = (td['currentOrderTime'] as number) ?? 0;
    train.latenessCounter = (td['latenessCounter'] as number) ?? 0;
    train.timetableStart = (td['timetableStart'] as number) ?? 0;
    train.timetableStarted = (td['timetableStarted'] as boolean) ?? false;
    train.autofill = (td['autofill'] as boolean) ?? false;
    train.autofillPreserveWait = (td['autofillPreserveWait'] as boolean) ?? false;
    train.profitThisYear = (td['profitThisYear'] as number) ?? 0;
    train.profitLastYear = (td['profitLastYear'] as number) ?? 0;
    train.buildTick = (td['buildTick'] as number) ?? 0;
    train.breakdown = (td['breakdown'] as VehicleBreakdown | null) ?? null;
    train.breakdownFlag = (td['breakdownFlag'] as boolean) ?? false;
    train.crashCtr = (td['crashCtr'] as number) ?? 0;
    train.victims = (td['victims'] as number) ?? 0;
    // Management (pV) + group (pX) state; pre-v7 saves fall back to defaults.
    loadManageFields(train, td);
    train.reversing = (td['reversing'] as boolean) ?? false;
    const refits = (td['refitCargoes'] as Array<string | null>) ?? [];
    for (let i = 0; i < train.parts.length; i++) train.parts[i]!.refitCargo = refits[i] ?? null;
    if (refits.some((c) => c !== null)) train.recache();
    s.trainManager.trains.set(train.id, train);
  }

  // Road vehicles (P13c) + breakdown flags (P4e)
  if (data.roadVehMeta) s.roadVehicles.restoreState(data.roadVehMeta);
  for (const rd of data.roadVehicles ?? []) {
    const spec = ROAD_ENGINES.find((e) => e.id === rd['engineId']);
    if (!spec) continue;
    const rv = new RoadVehicle(spec, rd['depotTile'] as number);
    (rv as unknown as { id: number }).id = rd['id'] as number;
    rv.state = rd['state'] as RoadVehicle['state'];
    rv.path = rd['path'] as number[];
    rv.pathIdx = rd['pathIdx'] as number;
    rv.progress = rd['progress'] as number;
    rv.curSpeed = rd['curSpeed'] as number;
    rv.subspeed = rd['subspeed'] as number;
    rv.cargoAmount = rd['cargoAmount'] as number;
    rv.cargoSource = rd['cargoSource'] as number;
    rv.cargoLoadTick = rd['cargoLoadTick'] as number;
    rv.stops = rd['stops'] as number[];
    rv.currentStop = rd['currentStop'] as number;
    rv.loadCycle = rd['loadCycle'] as number;
    rv.breakdown = (rd['breakdown'] as VehicleBreakdown | null) ?? null;
    rv.breakdownFlag = (rd['breakdownFlag'] as boolean) ?? false;
    rv.travelTimes = (rd['travelTimes'] as number[]) ?? [];
    rv.travelTimetabled = (rd['travelTimetabled'] as boolean[]) ?? [];
    rv.waitTimetabled = (rd['waitTimetabled'] as boolean[]) ?? [];
    rv.maxSpeeds = (rd['maxSpeeds'] as number[]) ?? [];
    rv.autofill = (rd['autofill'] as boolean) ?? false;
    rv.autofillPreserveWait = (rd['autofillPreserveWait'] as boolean) ?? false;
    rv.waitTimes = (rd['waitTimes'] as number[]) ?? [];
    rv.currentOrderTime = (rd['currentOrderTime'] as number) ?? 0;
    rv.latenessCounter = (rd['latenessCounter'] as number) ?? 0;
    rv.timetableStart = (rd['timetableStart'] as number) ?? 0;
    rv.timetableStarted = (rd['timetableStarted'] as boolean) ?? false;
    rv.crashed = (rd['crashed'] as boolean) ?? false;
    rv.stopped = (rd['stopped'] as boolean) ?? false;
    rv.crashCtr = (rd['crashCtr'] as number) ?? 0;
    rv.victims = (rd['victims'] as number) ?? 0;
    loadManageFields(rv, rd);
    rv.reverseCtr = (rd['reverseCtr'] as number) ?? 0;
    rv.refitCargo = (rd['refitCargo'] as string | null) ?? null;
    s.roadVehicles.vehicles.set(rv.id, rv);
  }

  // Ships + aircraft (P13c) + water/air breakdown flags (P4f)
  // The version is passed so pre-v13 airport type ids get remapped (spec 93 §4).
  if (data.waterAirMeta) s.waterAir.restoreState(data.waterAirMeta, data.version);
  for (const shd of data.ships ?? []) {
    const spec = SHIP_ENGINES.find((e) => e.id === shd['engineId']);
    if (!spec) continue;
    const sh = new Ship(spec, (shd['path'] as number[])[0] ?? 0);
    (sh as unknown as { id: number }).id = shd['id'] as number;
    sh.state = shd['state'] as Ship['state'];
    sh.path = shd['path'] as number[];
    sh.pathIdx = shd['pathIdx'] as number;
    sh.progress = shd['progress'] as number;
    sh.curSpeed = shd['curSpeed'] as number;
    sh.subspeed = shd['subspeed'] as number;
    sh.cargoAmount = shd['cargoAmount'] as number;
    sh.cargoSource = shd['cargoSource'] as number;
    sh.cargoLoadTick = shd['cargoLoadTick'] as number;
    sh.stops = shd['stops'] as number[];
    sh.currentStop = shd['currentStop'] as number;
    sh.loadCycle = shd['loadCycle'] as number;
    sh.breakdown = (shd['breakdown'] as VehicleBreakdown | null) ?? null;
    sh.breakdownFlag = (shd['breakdownFlag'] as boolean) ?? false;
    sh.travelTimes = (shd['travelTimes'] as number[]) ?? [];
    sh.travelTimetabled = (shd['travelTimetabled'] as boolean[]) ?? [];
    sh.waitTimetabled = (shd['waitTimetabled'] as boolean[]) ?? [];
    sh.maxSpeeds = (shd['maxSpeeds'] as number[]) ?? [];
    sh.autofill = (shd['autofill'] as boolean) ?? false;
    sh.autofillPreserveWait = (shd['autofillPreserveWait'] as boolean) ?? false;
    sh.waitTimes = (shd['waitTimes'] as number[]) ?? [];
    sh.currentOrderTime = (shd['currentOrderTime'] as number) ?? 0;
    sh.latenessCounter = (shd['latenessCounter'] as number) ?? 0;
    sh.timetableStart = (shd['timetableStart'] as number) ?? 0;
    sh.timetableStarted = (shd['timetableStarted'] as boolean) ?? false;
    sh.stopped = (shd['stopped'] as boolean) ?? false;
    loadManageFields(sh, shd);
    sh.refitCargo = (shd['refitCargo'] as string | null) ?? null;
    // R5 (v16): a pre-v16 save has no depot order, which is the state it was
    // saved in — the service interval simply restarts its countdown.
    sh.depotOrderTile = (shd['depotOrderTile'] as number | undefined) ?? null;
    s.waterAir.ships.set(sh.id, sh);
  }

  // Aircraft (P13c)
  for (const acd of data.aircraft ?? []) {
    const spec = AIRCRAFT_ENGINES.find((e) => e.id === acd['engineId']);
    if (!spec) continue;
    const ac = new Aircraft(spec, acd['atStation'] as number);
    (ac as unknown as { id: number }).id = acd['id'] as number;
    ac.state = acd['state'] as Aircraft['state'];
    ac.destStation = acd['destStation'] as number;
    ac.cruiseProgress = acd['cruiseProgress'] as number;
    ac.cruiseLength = acd['cruiseLength'] as number;
    ac.stops = acd['stops'] as number[];
    ac.currentStop = acd['currentStop'] as number;
    ac.loadCycle = acd['loadCycle'] as number;
    ac.paxAboard = acd['paxAboard'] as number;
    ac.mailAboard = acd['mailAboard'] as number;
    ac.cargoSource = acd['cargoSource'] as number;
    ac.cargoLoadTick = acd['cargoLoadTick'] as number;
    ac.breakdown = (acd['breakdown'] as VehicleBreakdown | null) ?? null;
    ac.breakdownFlag = (acd['breakdownFlag'] as boolean) ?? false;
    ac.crashed = (acd['crashed'] as boolean) ?? false;
    ac.crashCtr = (acd['crashCtr'] as number) ?? 0;
    ac.victims = (acd['victims'] as number) ?? 0;
    ac.travelTimes = (acd['travelTimes'] as number[]) ?? [];
    ac.travelTimetabled = (acd['travelTimetabled'] as boolean[]) ?? [];
    ac.waitTimetabled = (acd['waitTimetabled'] as boolean[]) ?? [];
    ac.maxSpeeds = (acd['maxSpeeds'] as number[]) ?? [];
    ac.autofill = (acd['autofill'] as boolean) ?? false;
    ac.autofillPreserveWait = (acd['autofillPreserveWait'] as boolean) ?? false;
    ac.waitTimes = (acd['waitTimes'] as number[]) ?? [];
    ac.currentOrderTime = (acd['currentOrderTime'] as number) ?? 0;
    ac.latenessCounter = (acd['latenessCounter'] as number) ?? 0;
    ac.timetableStart = (acd['timetableStart'] as number) ?? 0;
    ac.timetableStarted = (acd['timetableStarted'] as boolean) ?? false;
    ac.ftaHeld = (acd['ftaHeld'] as number) ?? -1; // V6a (BLOCK_NONE default pre-save)
    ac.ftaPos = (acd['ftaPos'] as number) ?? 0; // S3
    ac.ftaHeading = (acd['ftaHeading'] as number) ?? 1; // AHeading.HANGAR
    ac.stopped = (acd['stopped'] as boolean) ?? false;
    loadManageFields(ac, acd);
    ac.depotOrderStation = (acd['depotOrderStation'] as number | undefined) ?? null;
    s.waterAir.aircraft.set(ac.id, ac);
  }

  // pX: the group table, then a full statistics recount from the loaded fleet
  // (GroupStatistics::UpdateAfterLoad, group_cmd.cpp:112-145). Absent in pre-v7
  // saves ⇒ no groups and every vehicle already at DEFAULT_GROUP.
  if (data.groups) {
    s.groups.load(data.groups);
    s.groups.recountAfterLoad(s.groupFleet());
  }

  // pY: the renew list + settings. Absent in pre-v7 saves ⇒ no rules, defaults.
  if (data.autoreplace) {
    s.trainManager.renewList.load(data.autoreplace.rules);
    s.trainManager.autoreplaceSettings = { ...data.autoreplace.settings };
    s.groups.renewKeepLength = s.trainManager.autoreplaceSettings.renewKeepLength;
    s.groups.updateAutoreplace();
  }
  // K2: depot/engine custom names. Absent in pre-K2 saves ⇒ empty maps.
  if (data.depotNames) s.depotNames = new Map(data.depotNames);
  if (data.engineNames) s.engineNames = new Map(data.engineNames);

  // V6a: rebuild the airport runway reservations from the loaded planes.
  s.waterAir.rebuildAirportReservations();

  // P13c: bump the global id allocators past the loaded max so vehicles bought
  // after a mid-session load can't reuse an existing id.
  const maxId = (ids: Iterable<number>): number => {
    let m = 0;
    for (const id of ids) if (id > m) m = id;
    return m;
  };
  bumpTrainIds(maxId(s.trainManager.trains.keys()) + 1);
  bumpRvIds(maxId(s.roadVehicles.vehicles.keys()) + 1);
  bumpWaterAirIds(maxId(s.waterAir.ships.keys()) + 1, maxId(s.waterAir.aircraft.keys()) + 1);

  // N1 (spec 79): the climate-roster flag, restored *before* the stations and
  // industries below — both bake their climate in at construction (a station's
  // goods entries, an industry's resolved cargo), so restoring it later would
  // rebuild an arctic game's entities as temperate ones.
  if (data.climateRosters) s.enableClimateRosters();

  // Stations
  for (const sd of data.stations) {
    const st = new Station(
      sd['id'] as number, sd['signTile'] as number, s.stationManager.climate,
    );
    st.platformTiles = sd['platformTiles'] as number[];
    st.name = (sd['name'] as string) ?? ''; // K2 (default pre-save: unnamed)
    st.catchmentRadius = (sd['catchmentRadius'] as number) ?? CA_TRAIN; // V6b (default pre-save)
    st.ratingCounter = sd['ratingCounter'] as number;
    st.airportClosed = (sd['airportClosed'] as boolean) ?? false; // K1 (default pre-save)
    for (const g of sd['goods'] as Array<Record<string, unknown>>) {
      const ge = st.goods.get(g['cargo'] as string);
      if (ge) {
        ge.waiting = g['waiting'] as number;
        ge.rating = g['rating'] as number;
        ge.timeSincePickup = g['timeSincePickup'] as number;
        ge.lastSpeed = g['lastSpeed'] as number;
        ge.lastAge = g['lastAge'] as number;
        ge.maxWaitingCargo = g['maxWaitingCargo'] as number;
        ge.hasRating = g['hasRating'] as boolean;
        ge.enqueueTick = g['enqueueTick'] as number;
        ge.transferQueue = (g['transferQueue'] as typeof ge.transferQueue) ?? [];
      }
    }
    s.stationManager.stations.set(st.id, st);
    // Keep the id allocator ahead of loaded ids
    (s.stationManager as unknown as { nextId: number }).nextId = Math.max(
      (s.stationManager as unknown as { nextId: number }).nextId,
      st.id + 1,
    );
  }

  // Waypoints (K2) — absent in pre-K2 saves. Share the station id pool
  // (buildRailWaypoint/buildBuoy consume the same `nextId` counter), so the
  // allocator must be advanced here too.
  for (const wd of data.waypoints ?? []) {
    const w = {
      id: wd['id'] as number, tile: wd['tile'] as number,
      kind: wd['kind'] as 'rail' | 'buoy', name: (wd['name'] as string) ?? '',
    };
    s.stationManager.waypoints.set(w.id, w);
    (s.stationManager as unknown as { nextId: number }).nextId = Math.max(
      (s.stationManager as unknown as { nextId: number }).nextId,
      w.id + 1,
    );
  }

  // Towns
  for (const td of data.towns) {
    const town = new Town(
      td['id'] as number, td['xy'] as number, td['name'] as string,
      (td['generatedName'] as string) ?? (td['name'] as string), // K2 (pre-K2 saves: best-effort fallback)
    );
    town.numHouses = td['numHouses'] as number;
    town.population = td['population'] as number;
    town.growCounter = td['growCounter'] as number;
    town.growthRate = td['growthRate'] as number;
    town.growing = td['growing'] as boolean;
    town.fundBuildingsMonths = (td['fundBuildingsMonths'] as number) ?? 0;
    town.roadBuildMonths = (td['roadBuildMonths'] as number) ?? 0;
    town.exclusiveCounter = (td['exclusiveCounter'] as number) ?? 0;
    town.exclusivity = (td['exclusivity'] as number) ?? 0;
    town.ratings = new Map((td['ratings'] as [number, number][]) ?? []);
    town.unwanted = new Map((td['unwanted'] as [number, number][]) ?? []);
    town.statues = new Set((td['statues'] as number[]) ?? []);
    // Vanilla towns (T1) — v4 saves lack these → flag-off defaults.
    town.isCity = (td['isCity'] as boolean) ?? false;
    town.timeUntilRebuild = (td['timeUntilRebuild'] as number) ?? 0;
    // R3: v≤14 saves predate the one-of flags. Defaulting them false lets an
    // old town build one more church than it should; the alternative is a
    // per-town tile scan on every load, and this is the harmless direction.
    town.hasChurch = (td['hasChurch'] as boolean) ?? false;
    town.hasStadium = (td['hasStadium'] as boolean) ?? false;
    town.layout = (td['layout'] as number) ?? 0;
    // New Towns (T2) service counters.
    town.cargoServedThisMonth = (td['cargoServedThisMonth'] as number) ?? 0;
    town.cargoServedLastMonth = (td['cargoServedLastMonth'] as number) ?? 0;
    // R7 (spec 106 §1): pre-v17 saves have no supply history — an empty one is
    // correct rather than merely tolerable. The graph then fills from the load
    // point forward, which is exactly what a town that has never been observed
    // should show.
    town.suppliedThisMonth = supplyMap(td['suppliedThisMonth']);
    town.suppliedHistory = Array.isArray(td['suppliedHistory'])
      ? (td['suppliedHistory'] as unknown[]).map(supplyMap)
      : [];
    s.townManager.updateRadius(town);
    s.townManager.towns.set(town.id, town);
  }
  // Vanilla-towns manager state (T1): restore the flag + growth-speed + the
  // dedicated RNG state (the RNG advances, so its state — not just a seed — must
  // round-trip). Absent in v4 saves → the flag stays off.
  if (data.townMeta) {
    s.townManager.vanillaTownsEnabled = true;
    s.townManager.restoreTownExtRng(data.townMeta.growthSpeed, data.townMeta.extRngState);
  }
  if (data.newTownsEnabled) s.townManager.newTownsEnabled = true;
  if (data.townBuildsEnabled) s.townManager.townBuildsEnabled = true;
  if (data.perTypeCatchmentEnabled) s.stationManager.perTypeCatchmentEnabled = true;
  if (data.fencesEnabled) s.fencesEnabled = true;
  if (data.industryDynamicOpen) s.industryManager.restoreDynamicOpen(data.industryDynamicOpen);

  // E1: signs + owned land + HQ tile (pre-v6 saves omit → empty/null defaults).
  if (data.signs) s.signs.restore(data.signs);
  if (data.objects) s.objects.restore(data.objects, s.map);
  if (data.gs) s.gs.restore(data.gs);
  if (data.tutorial) { s.tutorialEnabled = true; s.tutorial = { ...data.tutorial }; }
  if (data.land) s.land.restore(data.land);
  s.hqTile = data.hqTile ?? null;
  if (data.editorMode) s.editorMode = true;
  if (data.isScenario) {
    s.isScenario = true;
    // The start year rides the economy's own year field, so a scenario loaded
    // for play begins where its designer left the calendar.
    if (data.startYear !== undefined) {
      s.economy.year = data.startYear;
      s.townManager.currentYear = data.startYear;
    }
  }

  // S4: the company registry (v9). Absent in older saves → the flag stays off
  // and the sim runs as a single implicit company, exactly as before.
  if (data.companies) {
    s.companiesEnabled = true;
    for (const cd of data.companies.list) {
      const c = new Company(cd.id);
      c.money = cd.money; c.loan = cd.loan; c.maxLoan = cd.maxLoan; c.isAi = cd.isAi;
      c.name = cd.name; c.presidentName = cd.presidentName ?? ''; c.face = { ...cd.face }; c.colour = cd.colour;
      c.livery = cd.livery.map((l) => ({ ...l }));
      c.monthsOfBankruptcy = cd.monthsOfBankruptcy;
      c.bankruptAsked = cd.bankruptAsked;
      c.bankruptValue = cd.bankruptValue;
      c.bankruptTimeout = cd.bankruptTimeout;
      c.blockPreview = cd.blockPreview ?? 0;
      // R5 (v16): pre-v16 saves keep the defaults, which match the globals
      // these settings were before they were per-company.
      c.settings = { ...defaultCompanySettings(), ...(cd.settings ?? {}) };
      c.ledger.cur = cd.ledger.cur;
      c.ledger.old = cd.ledger.old;
      c.ledger.numValid = cd.ledger.numValid;
      c.ledger.valueHistory = cd.ledger.valueHistory;
      c.ledger.perfHistory = cd.ledger.perfHistory;
      s.companies.companies.set(c.id, c);
    }
  }

  // Industries
  for (const idd of data.industries) {
    const spec = INDUSTRY_SPECS.find((sp) => sp.id === idd['specId']);
    if (!spec) continue;
    const ind = new Industry(
      idd['id'] as number, spec, idd['tile'] as number, s.industryManager.climate,
    );
    ind.counter = idd['counter'] as number;
    ind.rates = idd['rates'] as number[];
    ind.waiting = idd['waiting'] as number[];
    // R7 (spec 106 §2): production history. The constructor already sized the
    // two accumulators from `produces`, so a pre-v17 save keeps those zeros.
    if (Array.isArray(idd['producedThisMonth'])) {
      ind.producedThisMonth = idd['producedThisMonth'] as number[];
    }
    if (Array.isArray(idd['transportedThisMonth'])) {
      ind.transportedThisMonth = idd['transportedThisMonth'] as number[];
    }
    if (Array.isArray(idd['history'])) {
      ind.history = idd['history'] as { produced: number; transported: number }[][];
    }
    s.industryManager.industries.set(ind.id, ind);
  }

  // Quarterly economy ledger (P12c) — restore verbatim.
  if (data.ledger) {
    s.ledger.cur = data.ledger.cur;
    s.ledger.old = data.ledger.old;
    s.ledger.numValid = data.ledger.numValid;
    s.ledger.valueHistory = data.ledger.valueHistory ?? [];
    s.ledger.perfHistory = data.ledger.perfHistory ?? [];
  }

  // Subsidies (P9c) — recreate the manager (own RNG) then restore offers + state.
  if (data.subsidies) {
    s.enableSubsidies();
    s.subsidyManager!.restore(data.subsidies);
  }

  // K4: engine previews — deterministic, no RNG to seed, just the offer state.
  if (data.enginePreview) {
    s.enableEnginePreviews();
    s.enginePreviewManager!.restore(data.enginePreview);
  }

  // K6 (spec 84): disasters — recreate the manager (own RNG) then restore
  // schedule + live vehicles.
  if (data.disasters) {
    s.enableDisasters();
    s.disasterManager!.restore(data.disasters);
  }

  s.trainManager.signalsDirty = true;
  return sim;
}


/**
 * Q8 (spec 99): start a fresh game from a scenario.
 *
 * A scenario is a designed *starting position*, so playing one is not the same
 * as resuming it: the editor closes, the scenario flag clears (the result is a
 * game, not a scenario), and the player gets the standard opening finances
 * rather than whatever the designer's session happened to hold.
 *
 * The map, towns, industries and decorations are exactly as saved — that is
 * the whole point of a scenario — and so is the start year.
 */
export function playScenario(bytes: Uint8Array): Simulation {
  const sim = loadGame(bytes);
  const s = sim.state;
  s.editorMode = false;
  s.isScenario = false;
  // company_cmd.cpp:617-619 — a new company's opening position.
  s.money = 100000;
  s.loan = 100000;
  return sim;
}

/** Whether a save is a scenario, without loading the whole thing. */
export function isScenarioSave(bytes: Uint8Array): boolean {
  try {
    const data = JSON.parse(strFromU8(inflateSync(bytes))) as SaveData;
    return data.isScenario === true;
  } catch {
    return false;
  }
}
