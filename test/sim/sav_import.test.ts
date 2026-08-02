/**
 * E4 — upstream `.sav` importer, slice 1. We hand-encode a minimal OTTN
 * (uncompressed) savegame byte-for-byte per the documented wire format
 * (container header, RIFF map chunks, self-describing CH_TABLE chunks with
 * gamma framing) and assert `importSav` reconstructs a runnable map + towns.
 * The encoder here follows the spec independently of the decoder under test.
 */

import { describe, expect, it } from 'vitest';
import { parseSav, importSav } from '../../src/sim/sav_import';
import { TileType } from '../../src/sim/map';

// --- Minimal savegame writer (mirrors saveload.cpp wire format) -------------
class W {
  bytes: number[] = [];
  u8(v: number) { this.bytes.push(v & 0xff); return this; }
  u16(v: number) { return this.u8(v >> 8).u8(v); }
  u32(v: number) { return this.u8(v >>> 24).u8(v >>> 16).u8(v >>> 8).u8(v); }
  str(s: string) { for (const ch of s) this.u8(ch.charCodeAt(0)); return this; }
  gamma(v: number) { // small values (<128) are a single byte — enough for the fixture
    if (v < 0x80) return this.u8(v);
    return this.u8(0x80 | (v >> 8)).u8(v);
  }
  tag(s: string) { return this.u32((s.charCodeAt(0) << 24) | (s.charCodeAt(1) << 16) | (s.charCodeAt(2) << 8) | s.charCodeAt(3)); }
  out() { return new Uint8Array(this.bytes); }
}

// A CH_TABLE chunk: header (fields) + records + gamma(0) terminator.
function tableChunk(w: W, id: string, fields: Array<[number, string]>, records: number[][]) {
  w.tag(id).u8(3); // CH_TABLE
  // header body: (type,u8 + gamma(keylen)+key)* + END(0)
  const hb = new W();
  for (const [type, key] of fields) hb.u8(type).gamma(key.length).str(key);
  hb.u8(0);
  const hbytes = hb.out();
  w.gamma(hbytes.length + 1); // header element length
  for (const b of hbytes) w.u8(b);
  // records: each field encoded per its type (fixture uses only U32=6 + STRING=10)
  for (const rec of records) {
    const rb = new W();
    fields.forEach(([type], i) => {
      const v = rec[i]!;
      if ((type & 0xf) === 6) rb.u32(v);
      else if ((type & 0xf) === 10) { rb.gamma(v); } // (unused: string len path)
    });
    const rbytes = rb.out();
    w.gamma(rbytes.length + 1);
    for (const b of rbytes) w.u8(b);
  }
  w.gamma(0);
}

function riffChunk(w: W, id: string, body: number[]) {
  w.tag(id).u8(0); // CH_RIFF, high nibble of len = 0 for small chunks
  w.u8((body.length >> 16) & 0xff).u16(body.length & 0xffff);
  for (const b of body) w.u8(b);
}

function buildSav(dim = 64): Uint8Array {
  const w = new W();
  w.tag('OTTN').u32((296 << 16) | (0 << 8)); // version 296
  const size = dim * dim;
  // MAPS: dim_x, dim_y (U32=6)
  tableChunk(w, 'MAPS', [[6, 'dim_x'], [6, 'dim_y']], [[dim, dim]]);
  // MAPT (types): OTTD stores TileType in the high nibble (tile_map.h:99).
  // tile 0 = Clear(0<<4), tile 10 = Water(6<<4).
  const types = new Array(size).fill(0); types[10] = 6 << 4;
  riffChunk(w, 'MAPT', types);
  // MAPH (heights): a ramp.
  const heights = Array.from({ length: size }, (_, i) => i % 16);
  riffChunk(w, 'MAPH', heights);
  // CITY: one town at xy=20, name "Testburg" via U32 xy + (we keep name simple → skip)
  tableChunk(w, 'CITY', [[6, 'xy'], [6, 'population']], [[20, 1234]]);
  w.u32(0); // chunk-stream terminator
  return w.out();
}

describe('E4 sav importer — container + framing', () => {
  it('parses the OTTN container header + version', () => {
    const c = parseSav(buildSav(64));
    expect(c.compression).toBe('none');
    expect(c.version).toBe(296);
    expect(c.chunks.has('MAPS')).toBe(true);
    expect(c.chunks.has('MAPT')).toBe(true);
    expect(c.chunks.has('CITY')).toBe(true);
  });

  it('reads MAPS dimensions from the self-describing table header', () => {
    const c = parseSav(buildSav(64));
    const maps = c.chunks.get('MAPS')!.records![0]!;
    expect(maps['dim_x']).toBe(64);
    expect(maps['dim_y']).toBe(64);
  });

  it('rejects a savegame version outside the supported range (K7, spec 88 §1)', () => {
    const tooOld = new W(); tooOld.tag('OTTN').u32(294 << 16);
    expect(() => parseSav(tooOld.out())).toThrow(/unsupported savegame version/i);
    const tooNew = new W(); tooNew.tag('OTTN').u32(363 << 16);
    expect(() => parseSav(tooNew.out())).toThrow(/unsupported savegame version/i);
  });
});

describe('E4 sav importer — map + towns', () => {
  it('imports a runnable map of the right size with tile types/heights', () => {
    const res = importSav(buildSav(64));
    const m = res.sim.state.map;
    expect(m.sizeX).toBe(64);
    expect(m.sizeY).toBe(64);
    expect(res.version).toBe(296);
    // MAPT tile 10 was Water; tile 0 Clear.
    expect(m.getTileType(10)).toBe(TileType.Water);
    expect(m.getTileType(0)).toBe(TileType.Clear);
    // MAPH ramp.
    expect(m.tileHeight(15)).toBe(15);
  });

  it('imports towns (xy + population) from the CITY chunk', () => {
    const res = importSav(buildSav(64));
    expect(res.townCount).toBe(1);
    const town = [...res.sim.state.townManager.towns.values()][0]!;
    expect(town.xy).toBe(20);
    expect(town.population).toBe(1234);
  });

  it('the imported sim runs deterministically', () => {
    const a = importSav(buildSav(64)).sim; a.run(200);
    const b = importSav(buildSav(64)).sim; b.run(200);
    expect(a.hash()).toBe(b.hash());
  });
});
