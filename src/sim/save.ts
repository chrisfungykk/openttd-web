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
import { Train, TrainState, type TrainManagerState } from './train';
import { Station } from './station';
import { Town } from './town';
import { Industry } from './industry';
import { INDUSTRY_SPECS } from './data/industries';
import { applyGrfToState } from './newgrf_apply';
import type { VehicleBreakdown } from './breakdown';
import type { EconomyEntry } from './ledger';
import type { Subsidy } from './subsidy';

// Version 3 (P13b) persists opt-in / observational subsystems that previously
// reset on load: the quarterly economy ledger, per-vehicle timetable + profit +
// breakdown state, the train-manager opt-in flags, and subsidy offers/awards.
// Version 2 added the loaded-NewGRF list (`grfs`) so roster overrides survive
// a round-trip (P14h; upstream persists the GRF list).
export const SAVE_VERSION = 3;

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
  rng: { random: [number, number]; interactive: [number, number] };
  economy: { inflationPrices: number; inflationPayment: number; day: number; month: number; year: number; dayTickAccum: number };
  map: Record<string, string>; // base64 deflated arrays
  grfs: string[]; // base64 deflated raw NewGRF buffers, in load order
  trains: Array<Record<string, unknown>>;
  stations: Array<Record<string, unknown>>;
  towns: Array<Record<string, unknown>>;
  industries: Array<Record<string, unknown>>;
  cargoGenerators: Array<{ stationId: number; cargo: string; amountPerDay: number }>;
  /** Train-manager opt-in flags (timetables/breakdowns + seed/tick/months) (P13b). */
  trainMeta: TrainManagerState;
  /** Quarterly company economy ledger (P12c) — observational, restored verbatim. */
  ledger: { cur: EconomyEntry; old: EconomyEntry[]; numValid: number };
  /** Subsidy offers/awards + dedicated RNG state (P9c); present only when enabled. */
  subsidies?: { subsidies: Subsidy[]; rngState: [number, number] } | undefined;
}

export function saveGame(sim: Simulation): Uint8Array {
  const s = sim.state;
  const m = s.map;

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
    trains: [...s.trainManager.trains.values()].map((t) => ({
      id: t.id,
      state: t.state,
      engineIds: t.parts.map((p) => p.spec.id),
      depotTile: t.depotTile,
      path: t.path,
      headPiece: t.headPiece,
      pieceProgress: t.pieceProgress,
      speed: t.speed,
      orders: t.orders,
      currentOrder: t.currentOrder,
      reservedTo: t.reservedTo,
      cargo: t.cargo,
      loadCycle: t.loadCycle,
      // Timetable (P11e) + profit (P12c) + breakdown (P4c) per-vehicle state.
      currentOrderTime: t.currentOrderTime,
      latenessCounter: t.latenessCounter,
      timetableStart: t.timetableStart,
      timetableStarted: t.timetableStarted,
      profitThisYear: t.profitThisYear,
      profitLastYear: t.profitLastYear,
      buildTick: t.buildTick,
      breakdown: t.breakdown,
      breakdownFlag: t.breakdownFlag,
      crashCtr: t.crashCtr,
      victims: t.victims,
    })),
    stations: [...s.stationManager.stations.values()].map((st) => ({
      id: st.id,
      signTile: st.signTile,
      platformTiles: st.platformTiles,
      ratingCounter: st.ratingCounter,
      goods: [...st.goods.entries()].map(([cargo, ge]) => ({ cargo, ...ge })),
    })),
    towns: [...s.townManager.towns.values()].map((t) => ({
      id: t.id,
      name: t.name,
      xy: t.xy,
      numHouses: t.numHouses,
      population: t.population,
      growCounter: t.growCounter,
      growthRate: t.growthRate,
      growing: t.growing,
    })),
    industries: [...s.industryManager.industries.values()].map((i) => ({
      id: i.id,
      specId: i.spec.id,
      tile: i.tile,
      counter: i.counter,
      rates: i.rates,
      waiting: i.waiting,
    })),
    cargoGenerators: s.cargoGenerators,
    trainMeta: s.trainManager.serializeState(),
    ledger: { cur: s.ledger.cur, old: s.ledger.old, numValid: s.ledger.numValid },
    subsidies: s.subsidyManager ? s.subsidyManager.serialize() : undefined,
  };

  return deflateSync(strToU8(JSON.stringify(data)));
}

export function loadGame(bytes: Uint8Array): Simulation {
  const data = JSON.parse(strFromU8(inflateSync(bytes))) as SaveData;
  if (data.version !== SAVE_VERSION) {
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
    train.orders = td['orders'] as Train['orders'];
    train.currentOrder = td['currentOrder'] as number;
    train.reservedTo = td['reservedTo'] as number;
    train.cargo = td['cargo'] as Train['cargo'];
    train.loadCycle = td['loadCycle'] as number;
    // Timetable (P11e) + profit (P12c) + breakdown (P4c) per-vehicle state.
    train.currentOrderTime = (td['currentOrderTime'] as number) ?? 0;
    train.latenessCounter = (td['latenessCounter'] as number) ?? 0;
    train.timetableStart = (td['timetableStart'] as number) ?? 0;
    train.timetableStarted = (td['timetableStarted'] as boolean) ?? false;
    train.profitThisYear = (td['profitThisYear'] as number) ?? 0;
    train.profitLastYear = (td['profitLastYear'] as number) ?? 0;
    train.buildTick = (td['buildTick'] as number) ?? 0;
    train.breakdown = (td['breakdown'] as VehicleBreakdown | null) ?? null;
    train.breakdownFlag = (td['breakdownFlag'] as boolean) ?? false;
    train.crashCtr = (td['crashCtr'] as number) ?? 0;
    train.victims = (td['victims'] as number) ?? 0;
    s.trainManager.trains.set(train.id, train);
  }

  // Stations
  for (const sd of data.stations) {
    const st = new Station(sd['id'] as number, sd['signTile'] as number);
    st.platformTiles = sd['platformTiles'] as number[];
    st.ratingCounter = sd['ratingCounter'] as number;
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

  // Towns
  for (const td of data.towns) {
    const town = new Town(td['id'] as number, td['xy'] as number, td['name'] as string);
    town.numHouses = td['numHouses'] as number;
    town.population = td['population'] as number;
    town.growCounter = td['growCounter'] as number;
    town.growthRate = td['growthRate'] as number;
    town.growing = td['growing'] as boolean;
    s.townManager.updateRadius(town);
    s.townManager.towns.set(town.id, town);
  }

  // Industries
  for (const idd of data.industries) {
    const spec = INDUSTRY_SPECS.find((sp) => sp.id === idd['specId']);
    if (!spec) continue;
    const ind = new Industry(idd['id'] as number, spec, idd['tile'] as number);
    ind.counter = idd['counter'] as number;
    ind.rates = idd['rates'] as number[];
    ind.waiting = idd['waiting'] as number[];
    s.industryManager.industries.set(ind.id, ind);
  }

  // Quarterly economy ledger (P12c) — restore verbatim.
  if (data.ledger) {
    s.ledger.cur = data.ledger.cur;
    s.ledger.old = data.ledger.old;
    s.ledger.numValid = data.ledger.numValid;
  }

  // Subsidies (P9c) — recreate the manager (own RNG) then restore offers + state.
  if (data.subsidies) {
    s.enableSubsidies();
    s.subsidyManager!.restore(data.subsidies);
  }

  s.trainManager.signalsDirty = true;
  return sim;
}
