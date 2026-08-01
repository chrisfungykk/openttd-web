/**
 * Upstream OpenTTD `.sav` importer — slice 1 (E4): container + chunk framing +
 * map import + towns/industries/companies (scalar fields). Vehicles, orders,
 * stations and full struct fidelity are slice 2.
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
 *
 * Pure + DOM-free: zlib (OTTZ) via fflate. lzma (OTTX) is deferred (slice 2).
 * Spec: docs/spec/34-sav-import.md.
 */

import { inflateSync } from 'fflate';
import { Simulation } from './simulation';
import { Town } from './town';
import { Station } from './station';
import { Industry } from './industry';
import { INDUSTRY_SPECS } from './data/industries';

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
 * Parse a `.sav` container into decoded chunks. Throws on OTTX (lzma) — that
 * decompressor is slice 2.
 */
export function parseSav(file: Uint8Array): SavContainer {
  // Header: 4-char tag + u32 (version<<16 | minor<<8). saveload.cpp:3095-3113.
  const hdr = new Reader(file);
  const tagStr = tag(hdr.u32());
  const raw = hdr.u32();
  const version = (raw >>> 16) & 0xffff;
  const minor = (raw >>> 8) & 0xff;
  let compression: SavContainer['compression'];
  let body: Uint8Array;
  const rest = file.subarray(8);
  if (tagStr === 'OTTN') { compression = 'none'; body = rest; }
  else if (tagStr === 'OTTZ') { compression = 'zlib'; body = inflateSync(rest); }
  else if (tagStr === 'OTTX') { throw new Error('OTTX (lzma) savegames are slice 2 — not yet supported'); }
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
   * Records present in the file but deliberately not placed \u2014 vehicles and
   * orders, whose upstream structs are keyed to a map layout and roster that
   * are not ours (spec 60 \u00a76).
   */
  seen: { vehicles: number; orders: number };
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

  // Vehicles + orders (VEHS / ORDR) are counted but not placed: our vehicle
  // classes are keyed to our own map layout and roster, and a half-placed train
  // is worse than none. Documented in spec 60 6.
  const vehCount = (c.chunks.get('VEHS')?.records ?? []).length;
  const ordCount = (c.chunks.get('ORDR')?.records ?? []).length;

  return {
    sim,
    version: c.version,
    townCount,
    industryCount,
    companyCount,
    imported: {
      stations: stationCount,
      vehicles: 0,
      orders: 0,
      industries: industryCount,
      companies: companyCount,
    },
    seen: { vehicles: vehCount, orders: ordCount },
  };
}
