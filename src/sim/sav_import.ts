/**
 * Upstream OpenTTD `.sav` importer — slice 1 (E4): container + chunk framing +
 * map import + towns/industries/companies (scalar fields). Slice 2 (S6, spec
 * 60 §5) added stations + industries + companies. K7 (spec 88) closes the
 * remaining gaps: OTTX (lzma) decompression, a supported-version statement,
 * and best-effort vehicle/order placement.
 *
 * Faithful to ref/openttd @ 15.3 (14ec60f2) `src/saveload/*`:
 *  - container header + compression tags: saveload.cpp:2809-2811, 3095-3113
 *  - chunk framing (RIFF length / gamma arrays): saveload.cpp:2148-2196, 2311-2323
 *  - gamma (SlReadSimpleGamma): saveload.cpp:470-493
 *  - self-describing table header (type+key, struct sub-headers):
 *    saveload.cpp:1899-1976; SLE_FILE_* types saveload.h:640-655
 *  - map chunks (MAPS dims + MAPT/H/O/2/M3LO/M3HI/5/E/7/8): map_sl.cpp (whole)
 *  - CITY/INDY/PLYR chunk ids + fields: town_sl.cpp:332, industry_sl.cpp:152,
 *    company_sl.cpp:552
 *  - VEHS (front-engine trains only) + ORDL (order lists): vehicle_sl.cpp:
 *    645-810, 1095-1100; order_sl.cpp:161-294; order_type.h, order_base.h
 *    (bit-packed type/flags/dest fields)
 *
 * Pure + DOM-free: zlib (OTTZ) via fflate; lzma (OTTX) via the vendored
 * pure-TS decoder in ./lzma (not OpenTTD source — see its header).
 * Spec: docs/spec/34-sav-import.md (slice 1), docs/spec/88-sav-import-lzma.md (K7).
 */

import { inflateSync } from 'fflate';
import { Simulation } from './simulation';
import { Town } from './town';
import { Station } from './station';
import { Industry } from './industry';
import { INDUSTRY_SPECS } from './data/industries';
import { xzDecode } from './lzma';
import { Train, type TrainOrder, type OrderCondVariable, type OrderCondOp } from './train';
import { RAIL_ENGINES } from './data/rail_engines';
import { getRailTileType, RailTileType } from './rail';

/** SAVEGAME_VERSION range this importer accepts (spec 88 §1). */
const MIN_SAVEGAME_VERSION = 295; // SLV_TABLE_CHUNKS — self-describing table headers, which the parser above requires.
const MAX_SAVEGAME_VERSION = 362; // SAVEGAME_VERSION pinned at ref/openttd @ 15.3 (14ec60f2).

// SLE_FILE_* (saveload.h:640-655).
const F_END = 0, F_I8 = 1, F_U8 = 2, F_I16 = 3, F_U16 = 4, F_I32 = 5,
  F_U32 = 6, F_I64 = 7, F_U64 = 8, F_STRINGID = 9, F_STRING = 10, F_STRUCT = 11;
const F_TYPE_MASK = 0xf;
const F_HAS_LENGTH = 1 << 4;

// Chunk block modes (saveload.h:467-471).
const CH_RIFF = 0, CH_ARRAY = 1, CH_SPARSE_ARRAY = 2, CH_TABLE = 3, CH_SPARSE_TABLE = 4;

/** Big-endian byte reader over the decompressed savegame body. */
class Reader {
  pos = 0;
  constructor(readonly b: Uint8Array) {}
  eof(): boolean { return this.pos >= this.b.length; }
  u8(): number { return this.b[this.pos++]!; }
  u16(): number { return (this.u8() << 8) | this.u8(); }
  u32(): number { return ((this.u8() << 24) | (this.u8() << 16) | (this.u8() << 8) | this.u8()) >>> 0; }
  bytes(n: number): Uint8Array { const s = this.b.subarray(this.pos, this.pos + n); this.pos += n; return s; }
  /** SlReadSimpleGamma (saveload.cpp:470-493). */
  gamma(): number {
    let i = this.u8();
    if (i & 0x80) {
      i &= ~0x80;
      if (i & 0x40) {
        i &= ~0x40;
        if (i & 0x20) {
          i &= ~0x20;
          if (i & 0x10) { i &= ~0x10; i = this.u8(); }
          i = (i << 8) | this.u8();
        }
        i = (i << 8) | this.u8();
      }
      i = (i << 8) | this.u8();
    }
    return i >>> 0;
  }
}

interface Field { type: number; key: string; sub?: Field[] }

function readScalar(r: Reader, type: number): number {
  switch (type & F_TYPE_MASK) {
    case F_I8: { const v = r.u8(); return v >= 0x80 ? v - 0x100 : v; }
    case F_U8: return r.u8();
    case F_I16: { const v = r.u16(); return v >= 0x8000 ? v - 0x10000 : v; }
    case F_U16: case F_STRINGID: return r.u16();
    case F_I32: { const v = r.u32(); return v >= 0x80000000 ? v - 0x100000000 : v; }
    case F_U32: return r.u32();
    case F_I64: case F_U64: { const hi = r.u32(); const lo = r.u32(); return hi * 0x100000000 + lo; }
    default: return 0;
  }
}

/**
 * Read a self-describing table header (saveload.cpp:1899-1976): the field list
 * (u8 type + gamma-length-prefixed key) terminated by SLE_FILE_END, then a
 * nested header for each struct field in order.
 */
function readHeader(r: Reader): Field[] {
  const fields: Field[] = [];
  for (;;) {
    const type = r.u8();
    if (type === F_END) break;
    const klen = r.gamma();
    const key = new TextDecoder().decode(r.bytes(klen));
    fields.push({ type, key });
  }
  for (const f of fields) {
    if ((f.type & F_TYPE_MASK) === F_STRUCT) f.sub = readHeader(r);
  }
  return fields;
}

/**
 * Read one table record per `fields`. Scalars → number; strings → string;
 * arrays → number[]; struct-lists → recursed record[]. Fields carry
 * SLE_FILE_HAS_LENGTH_FIELD when they are arrays/strings/struct-lists.
 */
function readRecord(r: Reader, fields: Field[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const f of fields) {
    const t = f.type & F_TYPE_MASK;
    if (t === F_STRUCT) {
      const n = r.gamma();
      const list: Record<string, unknown>[] = [];
      for (let i = 0; i < n; i++) list.push(readRecord(r, f.sub ?? []));
      out[f.key] = list;
    } else if (t === F_STRING) {
      const n = r.gamma();
      out[f.key] = new TextDecoder().decode(r.bytes(n));
    } else if (f.type & F_HAS_LENGTH) {
      const n = r.gamma();
      const arr: number[] = [];
      for (let i = 0; i < n; i++) arr.push(readScalar(r, f.type));
      out[f.key] = arr;
    } else {
      out[f.key] = readScalar(r, f.type);
    }
  }
  return out;
}

export interface SavChunk {
  mode: number;
  /** RIFF body bytes (mode CH_RIFF). */
  riff?: Uint8Array;
  /** Table/array records (mode CH_TABLE/CH_ARRAY). */
  records?: Record<string, unknown>[];
}

export interface SavContainer {
  version: number;
  minor: number;
  compression: 'none' | 'zlib' | 'lzma';
  chunks: Map<string, SavChunk>;
}

const tag = (n: number): string =>
  String.fromCharCode((n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff);

/**
 * Parse a `.sav` container into decoded chunks. Decodes all three container
 * tags (OTTN/OTTZ/OTTX — none/zlib/lzma). Rejects versions outside
 * [MIN_SAVEGAME_VERSION, MAX_SAVEGAME_VERSION]: below that, the save predates
 * the self-describing table-header format the chunk reader above requires;
 * above it, it postdates the upstream commit this importer (and every
 * field-offset citation in this file) is pinned to (spec 88 §1).
 */
export function parseSav(file: Uint8Array): SavContainer {
  // Header: 4-char tag + u32 (version<<16 | minor<<8). saveload.cpp:3095-3113.
  const hdr = new Reader(file);
  const tagStr = tag(hdr.u32());
  const raw = hdr.u32();
  const version = (raw >>> 16) & 0xffff;
  const minor = (raw >>> 8) & 0xff;
  if (version < MIN_SAVEGAME_VERSION || version > MAX_SAVEGAME_VERSION) {
    throw new Error(
      `unsupported savegame version ${version} (this importer supports ` +
      `${MIN_SAVEGAME_VERSION}-${MAX_SAVEGAME_VERSION}, i.e. SLV_TABLE_CHUNKS ` +
      'through the SAVEGAME_VERSION pinned at ref/openttd 15.3 14ec60f2)',
    );
  }
  let compression: SavContainer['compression'];
  let body: Uint8Array;
  const rest = file.subarray(8);
  if (tagStr === 'OTTN') { compression = 'none'; body = rest; }
  else if (tagStr === 'OTTZ') { compression = 'zlib'; body = inflateSync(rest); }
  else if (tagStr === 'OTTX') { compression = 'lzma'; body = xzDecode(rest); }
  else throw new Error(`not an OpenTTD savegame (tag ${JSON.stringify(tagStr)})`);

  const r = new Reader(body);
  const chunks = new Map<string, SavChunk>();
  for (;;) {
    if (r.eof()) break;
    const id = r.u32();
    if (id === 0) break;
    const idStr = tag(id);
    const m = r.u8();
    const mode = m & F_TYPE_MASK;
    if (mode === CH_RIFF) {
      let len = ((m >> 4) << 24) | (r.u8() << 16);
      len = (len >>> 0) + r.u16();
      chunks.set(idStr, { mode, riff: r.bytes(len) });
    } else if (mode === CH_TABLE || mode === CH_ARRAY || mode === CH_SPARSE_TABLE || mode === CH_SPARSE_ARRAY) {
      // First array element = table header (obj_len = gamma-1 bytes). We seek by
      // each element's declared length after parsing, so an unexpected field in a
      // real save can't desync the following chunks (robustness > per-field fidelity).
      const headerLen = r.gamma();
      if (headerLen === 0) { chunks.set(idStr, { mode, records: [] }); continue; }
      const hStart = r.pos;
      const header = readHeader(r);
      r.pos = hStart + (headerLen - 1);
      const records: Record<string, unknown>[] = [];
      for (;;) {
        const l = r.gamma();
        if (l === 0) break;
        const rStart = r.pos;
        if (mode === CH_SPARSE_TABLE || mode === CH_SPARSE_ARRAY) r.gamma(); // sparse index
        try { records.push(readRecord(r, header)); } catch { /* keep alignment via seek */ }
        r.pos = rStart + (l - 1);
      }
      chunks.set(idStr, { mode, records });
    } else {
      throw new Error(`unknown chunk mode ${mode} for ${idStr}`);
    }
  }
  return { version, minor, compression, chunks };
}

/** RIFF map chunk → a typed array (u8 or u16 per tag). */
function riffToArray(chunk: SavChunk | undefined, size: number, u16: boolean): Uint8Array | Uint16Array | null {
  if (!chunk?.riff) return null;
  if (!u16) return chunk.riff.subarray(0, size);
  const out = new Uint16Array(size);
  const b = chunk.riff;
  for (let i = 0; i < size; i++) out[i] = (b[i * 2]! << 8) | b[i * 2 + 1]!;
  return out;
}

export interface SavImportResult {
  sim: Simulation;
  version: number;
  townCount: number;
  industryCount: number;
  companyCount: number;
  /** S6 slice 2: how many records of each payload were actually imported. */
  imported: {
    stations: number;
    vehicles: number;
    orders: number;
    industries: number;
    companies: number;
  };
  /**
   * Records present in the file but not placed \u2014 wagons/articulated parts
   * (only front engines become a `Train`), trains whose engine id doesn't
   * join a roster entry, trains not resting on a rail depot tile, and orders
   * of a type this importer doesn't model (spec 88 \u00a74).
   */
  seen: { vehicles: number; orders: number };
}

/** GB(x, offset, bits) \u2014 bitfield extraction (order_base.h accessor macro). */
function gb(x: number, offset: number, bits: number): number {
  return (x >>> offset) & ((1 << bits) - 1);
}

/**
 * Decode one upstream Order record (order_sl.cpp:220-228 field list) into our
 * `TrainOrder` shape, or null if this importer doesn't model that order type.
 * Bit layouts: order_type.h (OrderType/OrderLoadType/OrderUnloadType/
 * OrderConditionVariable/OrderConditionComparator), order_base.h:85-190
 * (GetType/GetLoadType/GetUnloadType/GetConditionVariable/GetConditionValue/
 * GetConditionComparator/GetConditionSkipToOrder accessors).
 */
function decodeOrder(o: Record<string, unknown>): TrainOrder | null {
  const type = Number(o['type'] ?? 0);
  const flags = Number(o['flags'] ?? 0);
  const dest = Number(o['dest'] ?? 0);
  const otype = gb(type, 0, 4);

  if (otype === 1) { // OT_GOTO_STATION
    const loadType = gb(flags, 4, 3);
    const unloadType = gb(flags, 0, 3);
    const order: TrainOrder = { type: 'goto_station', tile: dest };
    if (loadType === 2 || loadType === 3) order.fullLoad = true; // FullLoad / FullLoadAny
    if (loadType === 4) order.noLoad = true; // NoLoad
    if (unloadType === 4) order.noUnload = true; // NoUnload
    if (unloadType === 2) order.transfer = true; // Transfer
    const waitTime = Number(o['wait_time'] ?? 0);
    const travelTime = Number(o['travel_time'] ?? 0);
    if (waitTime > 0) order.waitTime = waitTime;
    if (travelTime > 0) order.travelTime = travelTime;
    const maxSpeed = Number(o['max_speed'] ?? 0xffff);
    if (maxSpeed !== 0xffff) order.maxSpeed = maxSpeed;
    // refit_cargo (a raw upstream CargoID byte) has no join to our string cargo
    // ids \u2014 dropped, matching K3's own "no central cargo-id registry" note
    // in orders_edit.ts.
    return order;
  }

  if (otype === 7) { // OT_CONDITIONAL
    const condVarRaw = gb(dest, 11, 5);
    const condValue = gb(dest, 0, 11);
    const comparator = gb(type, 5, 3);
    const condVars: OrderCondVariable[] = ['load_percentage', 'reliability', 'max_speed'];
    const condVariable: OrderCondVariable = condVars[condVarRaw] ?? 'unconditionally';
    const condOps: OrderCondOp[] = ['eq', 'ne', 'lt', 'le', 'gt', 'ge', 'is_true', 'is_false'];
    const condOp: OrderCondOp = condOps[comparator] ?? 'is_true';
    return {
      type: 'conditional',
      tile: 0,
      condVariable,
      condOp,
      condValue,
      skipTo: flags, // GetConditionSkipToOrder(): the whole flags byte.
    };
  }

  // OT_GOTO_DEPOT / OT_LOADING / OT_LEAVESTATION / OT_DUMMY / OT_GOTO_WAYPOINT /
  // OT_IMPLICIT / OT_NOTHING: not modelled by TrainOrder. Dropping an order
  // here does not renumber any conditional order's skipTo elsewhere in the
  // same list \u2014 a documented gap (spec 88 \u00a74).
  return null;
}

/**
 * Import a parsed savegame into a runnable Simulation.
 *
 * Slice 1 (E4) read the container, the chunk framing, all ten map arrays and
 * the towns. Slice 2 (S6, spec 60 §5) adds the payloads that make an imported
 * map *playable* rather than merely visible: stations, vehicles, orders,
 * industries and companies.
 *
 * Every one of those is **lossy by design**: we import what our model has a
 * place for and drop the rest, because the alternative — a struct-for-struct
 * port of thirty years of savegame versions — is a project, not a phase. The
 * `imported` counts say what actually landed.
 */
export function importSav(file: Uint8Array): SavImportResult {
  const c = parseSav(file);

  // MAPS record → dimensions (map_sl.cpp:24-52).
  const maps = c.chunks.get('MAPS')?.records?.[0];
  const dimX = Number(maps?.['dim_x'] ?? 256);
  const dimY = Number(maps?.['dim_y'] ?? 256);
  const sim = new Simulation(0, { mapSizeX: dimX, mapSizeY: dimY });
  const m = sim.state.map;
  const size = dimX * dimY;

  // Map arrays (map_sl.cpp). type/height/m1/m3/m4/m5/m6/m7 = u8; m2/m8 = u16.
  const setU8 = (dst: Uint8Array, src: Uint8Array | Uint16Array | null) => { if (src) dst.set(src as Uint8Array); };
  setU8(m.type, riffToArray(c.chunks.get('MAPT'), size, false));
  setU8(m.height, riffToArray(c.chunks.get('MAPH'), size, false));
  setU8(m.m1, riffToArray(c.chunks.get('MAPO'), size, false));
  const m2 = riffToArray(c.chunks.get('MAP2'), size, true); if (m2) m.m2.set(m2 as Uint16Array);
  setU8(m.m3, riffToArray(c.chunks.get('M3LO'), size, false));
  setU8(m.m4, riffToArray(c.chunks.get('M3HI'), size, false));
  setU8(m.m5, riffToArray(c.chunks.get('MAP5'), size, false));
  setU8(m.m6, riffToArray(c.chunks.get('MAPE'), size, false));
  setU8(m.m7, riffToArray(c.chunks.get('MAP7'), size, false));
  const m8 = riffToArray(c.chunks.get('MAP8'), size, true); if (m8) m.m8.set(m8 as Uint16Array);

  // Towns (CITY, town_sl.cpp:332) — id/xy/name; enough to place + render.
  const cityRecs = c.chunks.get('CITY')?.records ?? [];
  let townCount = 0;
  cityRecs.forEach((rec, i) => {
    const xy = Number(rec['xy'] ?? 0);
    if (xy <= 0 || xy >= size) return;
    const name = typeof rec['name'] === 'string' && rec['name'] ? (rec['name'] as string) : `Town ${i + 1}`;
    const town = new Town(i + 1, xy, name);
    town.population = Number(rec['population'] ?? 0);
    sim.state.townManager.updateRadius(town);
    sim.state.townManager.towns.set(town.id, town);
    townCount++;
  });

  // ---- Slice 2 (S6, spec 60 5) ----

  // Stations (STNS, station_sl.cpp). We take the sign tile and the waiting
  // cargo; the platform tiles are already in the imported map arrays, so the
  // station exists as a place before it exists as a record.
  const stnRecs = c.chunks.get('STNS')?.records ?? [];
  let stationCount = 0;
  stnRecs.forEach((rec, i) => {
    const xy = Number(rec['xy'] ?? 0);
    if (xy <= 0 || xy >= size) return;
    const st = new Station(i + 1, xy);
    // Upstream keeps per-cargo GoodsEntry structs in a sub-chunk we do not
    // read; a scalar `waiting` is imported where the record carries one.
    const waiting = Number(rec['waiting'] ?? 0);
    if (waiting > 0) {
      const ge = st.goods.get('passengers');
      if (ge) ge.waiting = waiting;
    }
    sim.state.stationManager.stations.set(st.id, st);
    stationCount++;
  });

  // Industries (INDY, industry_sl.cpp:152) — type + position + production.
  // The upstream industry type ids are ours in the same order, so a type we do
  // not have is skipped rather than guessed at.
  const indRecs = c.chunks.get('INDY')?.records ?? [];
  let industryCount = 0;
  indRecs.forEach((rec, i) => {
    const xy = Number(rec['xy'] ?? rec['location'] ?? 0);
    if (xy <= 0 || xy >= size) return;
    // Upstream industry types are numeric indices into its own table; ours are
    // string ids in the same table order, so the index is the join.
    const typeId = Number(rec['type'] ?? -1);
    const spec = INDUSTRY_SPECS[typeId];
    if (!spec) return;
    const ind = new Industry(i + 1, spec, xy);
    sim.state.industryManager.industries.set(ind.id, ind);
    industryCount++;
  });

  // Companies (PLYR, company_sl.cpp:552). S4 gave us a registry to put these
  // in; without it there is nowhere for a second company to live.
  const plyrRecs = c.chunks.get('PLYR')?.records ?? [];
  let companyCount = 0;
  if (plyrRecs.length > 0) {
    sim.state.companiesEnabled = true;
    plyrRecs.forEach((rec) => {
      const co = sim.state.companies.create(Boolean(rec['is_ai']));
      if (!co) return;
      co.money = Number(rec['money'] ?? 100000);
      co.loan = Number(rec['current_loan'] ?? 100000);
      const name = rec['name'];
      if (typeof name === 'string' && name !== '') co.name = name;
      const colour = Number(rec['colour'] ?? NaN);
      if (Number.isFinite(colour) && colour >= 0 && colour < 16) co.colour = colour;
      companyCount++;
    });
    // Company 0 is the one the rest of the sim spends from.
    const c0 = sim.state.companies.get(0);
    if (c0) { sim.state.money = c0.money; sim.state.loan = c0.loan; }
  }

  // Order lists (ORDL, order_sl.cpp:251-294). Modern (SLV_105+) saves own
  // orders on the OrderList, not the vehicle, so this — not the deprecated
  // CH_READONLY ORDR chunk our version range never writes — is the source.
  // ORDL is a plain (non-sparse) CH_TABLE, so record position === OrderListID,
  // exactly like STNS/INDY's index-is-the-join convention above.
  const ordlRecs = c.chunks.get('ORDL')?.records ?? [];
  let ordSeenCount = 0;
  const orderLists: TrainOrder[][] = ordlRecs.map((rec) => {
    const raw = (rec['orders'] as Record<string, unknown>[] | undefined) ?? [];
    ordSeenCount += raw.length;

    // Q4 (spec 96 §3): two passes, because a conditional order's `skipTo` is
    // an *index into this list* and we drop the order types our model has no
    // place for. K7 recorded the consequence and left it: drop order 3 of 8
    // and every skipTo above 3 points one place too far, so an imported train
    // jumps to the wrong order — worse than not importing the conditional.
    //
    // Pass 1 decodes and records where each source index landed.
    const out: TrainOrder[] = [];
    const newIndexOf: number[] = [];
    for (const o of raw) {
      const decoded = decodeOrder(o);
      if (decoded) {
        newIndexOf.push(out.length);
        out.push(decoded);
      } else {
        // Dropped. Mark it as resolving to whatever lands next — see below.
        newIndexOf.push(-1);
      }
    }

    // Pass 2 rewrites every surviving conditional's target. A `skipTo` that
    // pointed *at* a dropped order resolves forward to the next survivor,
    // which is what `deleteOrder` (orders_edit.ts:57-58) already does when a
    // targeted order is deleted in play. Past the end wraps to 0, as upstream's
    // order cursor does.
    const resolve = (oldIdx: number): number => {
      for (let i = oldIdx; i < newIndexOf.length; i++) {
        const mapped = newIndexOf[i]!;
        if (mapped >= 0) return mapped;
      }
      return 0;
    };
    for (const o of out) {
      if (o.type === 'conditional' && o.skipTo !== undefined) {
        o.skipTo = o.skipTo < newIndexOf.length ? resolve(o.skipTo) : 0;
      }
    }
    return out;
  });

  // Vehicles (VEHS, vehicle_sl.cpp:645-810,1095-1100). Upstream stores a train
  // as a chain of per-unit Vehicle records linked by `next`; our Train is a
  // whole consist, so only the chain's front engine (subtype bit GVSF_FRONT =
  // vehicle_base.h:82-83,913-915) becomes a `Train`, with a single roster part
  // for its `engine_type` — the wagon chain itself is not reconstructed
  // (documented gap, spec 88 §4).
  const vehRecs = c.chunks.get('VEHS')?.records ?? [];
  let vehiclesPlaced = 0;
  let ordersPlaced = 0;
  const GVSF_FRONT = 1; // HasBit(subtype, 0)
  const VEH_TRAIN = 0;
  vehRecs.forEach((rec) => {
    if (Number(rec['type'] ?? -1) !== VEH_TRAIN) return;
    const trainList = rec['train'] as Record<string, unknown>[] | undefined;
    const common = trainList?.[0]?.['common'] as Record<string, unknown>[] | undefined;
    const cv = common?.[0];
    if (!cv) return;
    if ((Number(cv['subtype'] ?? 0) & GVSF_FRONT) === 0) return; // wagon/articulated part, not a front engine

    const tile = Number(cv['tile'] ?? 0);
    if (tile <= 0 || tile >= size || getRailTileType(m, tile) !== RailTileType.Depot) return;

    const engineType = Number(cv['engine_type'] ?? -1);
    const spec = RAIL_ENGINES.find((e) => e.id === engineType);
    if (!spec) return;

    const train = new Train(tile);
    train.addPart(spec);
    train.speed.curSpeed = Number(cv['cur_speed'] ?? 0);

    const ordersRef = Number(cv['orders'] ?? 0); // REF_ORDERLIST: 1-based, 0 = null.
    if (ordersRef > 0) {
      const list = orderLists[ordersRef - 1];
      if (list && list.length > 0) {
        train.orders = list;
        const cur = Number(cv['cur_real_order_index'] ?? 0);
        train.currentOrder = Math.min(Math.max(cur, 0), list.length - 1);
        ordersPlaced += list.length;
      }
    }

    sim.state.trainManager.trains.set(train.id, train);
    vehiclesPlaced++;
  });
  if (orderLists.some((l) => l.some((o) => o.waitTime !== undefined || o.travelTime !== undefined))) {
    sim.state.trainManager.enableTimetables();
  }

  const vehCount = vehRecs.length;

  return {
    sim,
    version: c.version,
    townCount,
    industryCount,
    companyCount,
    imported: {
      stations: stationCount,
      vehicles: vehiclesPlaced,
      orders: ordersPlaced,
      industries: industryCount,
      companies: companyCount,
    },
    seen: { vehicles: vehCount, orders: ordSeenCount },
  };
}
