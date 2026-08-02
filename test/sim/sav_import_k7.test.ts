/**
 * K7 — `.sav` import completion: OTTX (lzma) decoding, the supported
 * savegame-version range, and VEHS/ORDL (vehicle + order) placement.
 * Spec: docs/spec/88-sav-import-lzma.md.
 *
 * The container/chunk fixture writer here is a superset of the one in
 * sav_import.test.ts (E4 slice 1): it adds nested struct-list fields and
 * sparse-table indices, needed to hand-encode VEHS (CH_SPARSE_TABLE) and
 * ORDL (CH_TABLE, with a nested "orders" struct-list field).
 */

import { describe, expect, it } from 'vitest';
import { deflateSync } from 'fflate';
import { xzDecode } from '../../src/sim/lzma';
import { parseSav, importSav } from '../../src/sim/sav_import';
import { TrainState } from '../../src/sim/train';

// --- Generic savegame writer (superset of sav_import.test.ts's `W`) --------
class W {
  bytes: number[] = [];
  u8(v: number) { this.bytes.push(v & 0xff); return this; }
  u16(v: number) { return this.u8(v >> 8).u8(v); }
  u32(v: number) { return this.u8(v >>> 24).u8(v >>> 16).u8(v >>> 8).u8(v); }
  str(s: string) { for (const ch of s) this.u8(ch.charCodeAt(0)); return this; }
  gamma(v: number) { // small values (<0x80) are a single byte — enough for these fixtures
    if (v < 0x80) return this.u8(v);
    return this.u8(0x80 | (v >> 8)).u8(v);
  }
  tag(s: string) {
    return this.u32((s.charCodeAt(0) << 24) | (s.charCodeAt(1) << 16) | (s.charCodeAt(2) << 8) | s.charCodeAt(3));
  }
  append(b: Uint8Array) { for (const x of b) this.u8(x); return this; }
  out() { return new Uint8Array(this.bytes); }
}

// Self-contained base64 → bytes (no Node `Buffer` typings dependency; this
// package's tsconfig deliberately excludes @types/node from src/sim's scope).
const B64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
function base64Decode(s: string): Uint8Array {
  const clean = s.replace(/[^A-Za-z0-9+/]/g, '');
  const out: number[] = [];
  for (let i = 0; i < clean.length; i += 4) {
    const c0 = B64_ALPHABET.indexOf(clean[i]!);
    const c1 = B64_ALPHABET.indexOf(clean[i + 1] ?? 'A');
    const c2 = clean[i + 2] !== undefined ? B64_ALPHABET.indexOf(clean[i + 2]!) : -1;
    const c3 = clean[i + 3] !== undefined ? B64_ALPHABET.indexOf(clean[i + 3]!) : -1;
    out.push(((c0 << 2) | (c1 >> 4)) & 0xff);
    if (c2 >= 0) out.push(((c1 << 4) | (c2 >> 2)) & 0xff);
    if (c3 >= 0) out.push(((c2 << 6) | c3) & 0xff);
  }
  return Uint8Array.from(out);
}

// SLE_FILE_* (saveload.h:640-655) — mirrors sav_import.ts's private copy.
const F_U8 = 2, F_U16 = 4, F_U32 = 6, F_STRUCT = 11;

interface FSpec { type: number; key: string; sub?: FSpec[] }
type Val = Record<string, unknown>;

function writeHeader(w: W, fields: FSpec[]): void {
  for (const f of fields) { w.u8(f.type); w.gamma(f.key.length); w.str(f.key); }
  w.u8(0);
  for (const f of fields) if ((f.type & 0xf) === F_STRUCT) writeHeader(w, f.sub ?? []);
}

function writeScalar(w: W, type: number, v: number): void {
  switch (type & 0xf) {
    case F_U8: w.u8(v); break;
    case F_U16: w.u16(v); break;
    case F_U32: w.u32(v); break;
    default: throw new Error(`fixture writer: unsupported scalar type ${type}`);
  }
}

function writeRecordBody(w: W, fields: FSpec[], val: Val): void {
  for (const f of fields) {
    if ((f.type & 0xf) === F_STRUCT) {
      const list = (val[f.key] ?? []) as Val[];
      w.gamma(list.length);
      for (const item of list) writeRecordBody(w, f.sub ?? [], item);
    } else {
      writeScalar(w, f.type, Number(val[f.key] ?? 0));
    }
  }
}

const CH_TABLE = 3, CH_SPARSE_TABLE = 4;

/** A CH_TABLE or CH_SPARSE_TABLE chunk: header + gamma-framed records + gamma(0). */
function tableChunk(w: W, id: string, mode: number, fields: FSpec[], records: Val[]): void {
  w.tag(id).u8(mode);
  const hb = new W();
  writeHeader(hb, fields);
  const hbytes = hb.out();
  w.gamma(hbytes.length + 1);
  w.append(hbytes);
  records.forEach((rec, i) => {
    const rb = new W();
    writeRecordBody(rb, fields, rec);
    const rbytes = rb.out();
    if (mode === CH_SPARSE_TABLE) {
      const idx = new W(); idx.gamma(i);
      const idxBytes = idx.out();
      w.gamma(idxBytes.length + rbytes.length + 1);
      w.append(idxBytes);
    } else {
      w.gamma(rbytes.length + 1);
    }
    w.append(rbytes);
  });
  w.gamma(0);
}

function riffChunk(w: W, id: string, body: number[]): void {
  w.tag(id).u8(0); // CH_RIFF, len < 2^16 for these fixtures
  w.u8((body.length >> 16) & 0xff).u16(body.length & 0xffff);
  for (const b of body) w.u8(b);
}

const ORDER_FIELDS: FSpec[] = [
  { type: F_U8, key: 'type' },
  { type: F_U8, key: 'flags' },
  { type: F_U16, key: 'dest' },
  { type: F_U16, key: 'wait_time' },
  { type: F_U16, key: 'travel_time' },
  { type: F_U16, key: 'max_speed' },
];

const VEHICLE_COMMON_FIELDS: FSpec[] = [
  { type: F_U8, key: 'subtype' },
  { type: F_U32, key: 'tile' },
  { type: F_U16, key: 'engine_type' },
  { type: F_U16, key: 'cur_speed' },
  { type: F_U8, key: 'cur_real_order_index' },
  { type: F_U32, key: 'orders' },
];

const VEHICLE_FIELDS: FSpec[] = [
  { type: F_U8, key: 'type' },
  { type: F_STRUCT, key: 'train', sub: [{ type: F_STRUCT, key: 'common', sub: VEHICLE_COMMON_FIELDS }] },
];

const ORDER_LIST_FIELDS: FSpec[] = [
  { type: F_STRUCT, key: 'orders', sub: ORDER_FIELDS },
];

const DEPOT_TILE = 50;
const STATION_ID = 1;
const GVSF_FRONT = 1;

/**
 * Build a minimal OTTN savegame: a 16x16 map with one rail depot tile, one
 * OrderList (a goto_station leg with timetable+speed-cap fields, followed by
 * a conditional order jumping back to it), and two VEHS rows — a front
 * engine referencing that OrderList, and a non-front "wagon" row that must
 * NOT be placed as its own Train.
 */
function buildSav(version = 296): Uint8Array {
  const w = new W();
  w.tag('OTTN').u32((version << 16) | 0);
  const dim = 64; // GameMap's minimum (map.ts: MIN_MAP_SIZE = 1 << 6).
  const size = dim * dim;
  tableChunk(w, 'MAPS', CH_TABLE, [{ type: F_U32, key: 'dim_x' }, { type: F_U32, key: 'dim_y' }], [{ dim_x: dim, dim_y: dim }]);
  const types = new Array(size).fill(0);
  types[DEPOT_TILE] = 1 << 4; // TileType.Railway (map.ts:24) in the high nibble (map.ts:121).
  riffChunk(w, 'MAPT', types);
  const m5 = new Array(size).fill(0);
  m5[DEPOT_TILE] = (3 << 6) | 0; // RailTileType.Depot (rail.ts:75) << 6 | DiagDirection NE.
  riffChunk(w, 'MAP5', m5);

  tableChunk(w, 'STNS', CH_TABLE, [{ type: F_U32, key: 'xy' }], [{ xy: 30 }]); // id becomes STATION_ID (1)

  tableChunk(w, 'ORDL', CH_TABLE, ORDER_LIST_FIELDS, [{
    orders: [
      // OT_GOTO_STATION to STATION_ID, timetabled, with a speed cap.
      { type: 1, flags: 0, dest: STATION_ID, wait_time: 50, travel_time: 100, max_speed: 120 },
      // OT_CONDITIONAL: load_percentage (var 0) > (cmp 4) 50, skip to order 0.
      { type: 7 | (4 << 5), flags: 0, dest: (0 << 11) | 50, wait_time: 0, travel_time: 0, max_speed: 0xffff },
    ],
  }]);

  tableChunk(w, 'VEHS', CH_SPARSE_TABLE, VEHICLE_FIELDS, [
    { // front engine — should be placed.
      type: 0, // VEH_TRAIN
      train: [{ common: [{
        subtype: GVSF_FRONT, tile: DEPOT_TILE, engine_type: 0, cur_speed: 30,
        cur_real_order_index: 0, orders: 1, // 1-based REF into ORDL[0]
      }] }],
    },
    { // a wagon/articulated part (GVSF_FRONT clear) — must NOT become its own Train.
      type: 0,
      train: [{ common: [{
        subtype: 0, tile: DEPOT_TILE, engine_type: 0, cur_speed: 30,
        cur_real_order_index: 0, orders: 0,
      }] }],
    },
  ]);

  w.u32(0); // chunk-stream terminator
  return w.out();
}

// --- lzma decoder: known vector ---------------------------------------------

// 20000 bytes from an LCG (x = x*1103515245+12345 mod 2^32, low byte), xz -6
// -C crc32 compressed. Chosen (not a literal-heavy fixture) because its short
// low-order-bit periodicity exercises LZMA1 rep0/rep1/rep2 distance rotation —
// the exact code path a prior bug (unconditional rep2=rep1 hoist) corrupted.
const LCG_FIXTURE_XZ_B64 =
  '/Td6WFoAAAFpIt42AgAhARYAAAB0L+Wj4E4fA7hdAD8AMkQKqgs7XuYLcHMq8hR4hX2wh5n3CHNM' +
  '6CW+yYiMIGTu6iqjqxfc3NXUHqmVcPZ5xSZhkqOakBQ/Oslxe1v7EsiouFcOMnm1XpHRS6WKGAav' +
  '8IgbwuuiMr2FsC7b7ECnHQPtsPOsnIm50LpKZCgTHolm+MzyUsrgo5dP8uqMakc4DBG9xTJ9GAqb' +
  'Weyu3x2Tu6B3DQJvGJL4ZBDw0pMy/v1NrJxLGgySGsxVsIgDKKfhttwCd0zpi6gw/L2Go38zoLJA' +
  '2yS/9sMXnonc/rSxpUrb0Qr0H7I8xW3b/embv9r0X5Y6fzKhIjYiA7SmKmLnuMP8tzDp9f0XDs7w' +
  'ndWO/CHha8tZMjypj+tzJvUfIkDb6RPwr6oze9iEEWeFy8+1ZRc9DD6U6AXFqG2BoOKECv+Am9rd' +
  'Mwimfbfm9hpptzOrBdSLR4/FyqE1g/oIn6NZGH6vFj2WAhTCl/L0ky5/4cqH2lWXujwVz5TkSlrS' +
  'N1Hs0aOEL9hCb1WfySmPLgeXwQ88mB5PnQruXsD5U9ByDQUqDkGW+1cYdbcwD2rGm+VT5PuyAAoj' +
  'wsqYGurBSN1wqhcNWu0i0v6Xj+lpFu4hLu1uX8LRfmHS7qakvjIY18WPT3qIRxqHnY2S6IWZf6ko' +
  'WZOLBPISY2bc3ZToVTPdCqBKEwhuxCMCmKCf8+W7/HliCLy46FGcU5pfYIUwG5SkTHlpbwDqijKu' +
  'otCC7OzTqI+AGscbs7mSEVhVpXL5K8AaP3guSHIUQCjktq0gJQCZXMYiXHig8itodyjRrAzM7mXw' +
  '5YdzSeFFr5tEjr8Y8GSX2oBXIJKHBIAGdVyrGn1CYY79EiExb+Yiyd6tCRAvsC8uRdG7zPy4lBZo' +
  'ZgD+mGd0LhImW+HuDHpnchj7NFkotTLSMCqDatItrx3dG/ULjPvQMPfQwvFWOHDGiYW5UQ8Yzqbu' +
  'pwAzVH0j3mGm+f/lAphXrdTwk7oRhV7igyA/ukIFINaNhKs5ikh/UHk9ervJwzswtOHZ76XFh53M' +
  'XRK2DFtIBozFHXBTp01wcRIgqb3tV7E+F9EhOeJouVnJoN9NL7h/m5Xx207hmjhSwzDMszV7aRgG' +
  '2v5SrumJdsjJg9UTTTqCRj6vV5rwbkz61BpN7eKIIn676sKEVUyFwRSve3Y4owjQshE4WhLV2KAC' +
  '3uGCJAonzLRf7U6Ol0Q1uYQ2xGvowMhf/UtoGrlksW9GFHh9rErxxtmkBA6iqfQ2micNp2xX/XAk' +
  'k6QsacZYKKKfcZHYoQAAGe747AAB0AegnAEAMn0ywz4wDYsCAAAAAAFZWg==';

function lcgFixtureExpected(): Uint8Array {
  let x = 12345;
  const out = new Uint8Array(20000);
  for (let i = 0; i < 20000; i++) { x = (x * 1103515245 + 12345) >>> 0; out[i] = x & 0xff; }
  return out;
}

describe('K7 lzma decoder — known vector', () => {
  it('decodes a real `xz -6 -C crc32` stream byte-for-byte', () => {
    const xz = base64Decode(LCG_FIXTURE_XZ_B64);
    const actual = xzDecode(xz);
    const expected = lcgFixtureExpected();
    expect(actual.length).toBe(expected.length);
    let mismatch = -1;
    for (let i = 0; i < expected.length; i++) if (actual[i] !== expected[i]) { mismatch = i; break; }
    expect(mismatch).toBe(-1);
  });
});

describe('K7 container detection', () => {
  it('OTTN (uncompressed)', () => {
    const c = parseSav(buildSav());
    expect(c.compression).toBe('none');
  });

  it('OTTZ (zlib, via fflate raw deflate)', () => {
    const raw = buildSav();
    const w = new W();
    w.tag('OTTZ').u32((296 << 16) | 0);
    w.append(deflateSync(raw.subarray(8)));
    const c = parseSav(w.out());
    expect(c.compression).toBe('zlib');
    expect(c.chunks.has('MAPS')).toBe(true);
  });

  it('OTTX (lzma, via the vendored xz decoder) parses the same chunks as OTTN', () => {
    // The OTTN body from buildSav(), `xz -6 -C crc32` compressed offline (the
    // same shape OpenTTD's LZMASaveFilter emits: one block, one LZMA2 filter,
    // no multithreaded splitting) and embedded as the OTTX payload — proves
    // the container tag routes through xzDecode into the same chunk reader.
    const OTTX_BODY_XZ_B64 =
      '/Td6WFoAAAFpIt42AgAhARYAAAB0L+Wj4AMqAOBdACaQRkbSmmkOLE3abmKoKSeK7ek6CvwR' +
      'RADRazN2648ThsF4bRHAfQ+aHVA1xZHfTVPKenTWwRHJF4wfL87xIyCvGCceXW2CI0558+Bf' +
      'lveIpP7FxjI/zLbQieYsU9Qc8e0Jv4VvmF0AvYfPLvoxHr5POVCbt+e3v2GWewiieJwuzt2U' +
      'ogLKfK2SyolcSZUGYzILEGusbisX9wKICZqbrZkVDM0lLwQBAQZkxDeqwbSsbcNgrZ02rpNa' +
      'by8v6bulFvLay6ZMerGgD+0BwZwRzZNyGPFTEixJ/vEcnlPDCN9AADpFM6sAAfgBqwYAAK+E' +
      'E5k+MA2LAgAAAAABWVo=';
    const w = new W();
    w.tag('OTTX').u32((296 << 16) | 0);
    w.append(base64Decode(OTTX_BODY_XZ_B64));
    const c = parseSav(w.out());
    expect(c.compression).toBe('lzma');
    expect(c.version).toBe(296);
    expect(c.chunks.has('MAPS')).toBe(true);
    expect(c.chunks.has('VEHS')).toBe(true);
    expect(c.chunks.has('ORDL')).toBe(true);
  });
});

describe('K7 savegame version range', () => {
  it('accepts versions inside [295, 362]', () => {
    expect(() => parseSav(buildSav(295))).not.toThrow();
    expect(() => parseSav(buildSav(362))).not.toThrow();
  });

  it('rejects versions below 295', () => {
    expect(() => parseSav(buildSav(294))).toThrow(/unsupported savegame version/i);
  });

  it('rejects versions above 362', () => {
    expect(() => parseSav(buildSav(363))).toThrow(/unsupported savegame version/i);
  });
});

describe('K7 payload placement — vehicles + orders', () => {
  it('places exactly one Train for the front-engine VEHS row, not the wagon row', () => {
    const res = importSav(buildSav());
    expect(res.seen.vehicles).toBe(2);
    expect(res.imported.vehicles).toBe(1);
    expect(res.sim.state.trainManager.trains.size).toBe(1);
    const train = [...res.sim.state.trainManager.trains.values()][0]!;
    expect(train.depotTile).toBe(DEPOT_TILE);
    expect(train.parts.length).toBeGreaterThan(0);
    expect(train.parts[0]!.spec.id).toBe(0);
    expect(train.speed.curSpeed).toBe(30);
    expect(train.state).toBe(TrainState.InDepot);
  });

  it('places the joined OrderList as the Train\'s orders (goto_station + conditional)', () => {
    const res = importSav(buildSav());
    const train = [...res.sim.state.trainManager.trains.values()][0]!;
    expect(train.orders.length).toBe(2);
    expect(train.currentOrder).toBe(0);

    const leg = train.orders[0]!;
    expect(leg.type).toBe('goto_station');
    expect(leg.tile).toBe(STATION_ID);
    expect(leg.waitTime).toBe(50);
    expect(leg.travelTime).toBe(100);
    expect(leg.maxSpeed).toBe(120);

    const cond = train.orders[1]!;
    expect(cond.type).toBe('conditional');
    expect(cond.condVariable).toBe('load_percentage');
    expect(cond.condOp).toBe('gt');
    expect(cond.condValue).toBe(50);
    expect(cond.skipTo).toBe(0);

    expect(res.imported.orders).toBe(2);
    expect(res.sim.state.trainManager.timetablesEnabled).toBe(true);
  });

  it('does not place a train resting outside a rail depot tile', () => {
    // Same fixture but the depot tile's MAP5 byte is left as plain rail
    // (RailTileType.Normal), so the VEHS row's `tile` no longer resolves to a
    // depot and the front engine must be skipped (seen, not placed).
    const w = new W();
    w.tag('OTTN').u32((296 << 16) | 0);
    const dim = 64; const size = dim * dim; // GameMap's minimum (map.ts: MIN_MAP_SIZE = 1 << 6).
    tableChunk(w, 'MAPS', CH_TABLE, [{ type: F_U32, key: 'dim_x' }, { type: F_U32, key: 'dim_y' }], [{ dim_x: dim, dim_y: dim }]);
    riffChunk(w, 'MAPT', new Array(size).fill(0));
    riffChunk(w, 'MAP5', new Array(size).fill(0)); // RailTileType.Normal, not Depot
    tableChunk(w, 'VEHS', CH_SPARSE_TABLE, VEHICLE_FIELDS, [{
      type: 0,
      train: [{ common: [{ subtype: GVSF_FRONT, tile: DEPOT_TILE, engine_type: 0, cur_speed: 0, cur_real_order_index: 0, orders: 0 }] }],
    }]);
    w.u32(0);
    const res = importSav(w.out());
    expect(res.seen.vehicles).toBe(1);
    expect(res.imported.vehicles).toBe(0);
  });

  it('an imported game ticks without throwing', () => {
    const res = importSav(buildSav());
    expect(() => res.sim.run(50)).not.toThrow();
  });
});
