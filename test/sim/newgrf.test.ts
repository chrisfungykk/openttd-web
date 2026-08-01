/**
 * NewGRF container parsing (P14a).
 */

import { describe, expect, it } from 'vitest';
import { applyTrainOverrides, detectContainerVersion, parseGrf, readRecords } from '../../src/sim/newgrf';
import { EngineClass, RAIL_ENGINES, RailVehType } from '../../src/sim/data/rail_engines';

/** Build a minimal v1 GRF with an Action 08 pseudo-sprite. */
function buildV1Grf(): Uint8Array {
  const action08 = [
    0x08, 0x07, // action, grf-version
    0x41, 0x42, 0x43, 0x44, // GRF id "ABCD"
    ...[...'Test GRF'].map((c) => c.charCodeAt(0)), 0,
    ...[...'A test'].map((c) => c.charCodeAt(0)), 0,
  ];
  const rec = [action08.length & 0xff, action08.length >> 8, 0xff, ...action08];
  return new Uint8Array([...rec, 0, 0]); // terminator size=0
}

function buildV2Grf(): Uint8Array {
  const action08 = [0x08, 0x07, 0x58, 0x59, 0x5a, 0x57, ...[...'V2 GRF'].map((c) => c.charCodeAt(0)), 0, 0];
  const size = action08.length;
  return new Uint8Array([
    0, 0, // zero word
    0x47, 0x52, 0x46, 0x82, 0x0d, 0x0a, 0x1a, 0x0a, // signature
    0, 0, 0, 0, // sprite section offset
    0, // P2: compression byte (newgrf.cpp:1317-1323)
    // P2: the sentinel "first sprite" upstream skips outright (:1329-1335) —
    // size 4, type 0xff, then its four data bytes.
    4, 0, 0, 0, 0xff, 0, 0, 0, 0,
    size & 0xff, (size >> 8) & 0xff, 0, 0, 0xff, ...action08, // record
    0, 0, 0, 0, // terminator
  ]);
}

describe('GRF container', () => {
  it('detects v1 (headerless) and v2 (signature)', () => {
    expect(detectContainerVersion(buildV1Grf())).toBe(1);
    expect(detectContainerVersion(buildV2Grf())).toBe(2);
    expect(detectContainerVersion(new Uint8Array([0, 0, 1, 2, 3, 4, 5, 6, 7, 8]))).toBe(0);
  });

  it('reads v1 records until terminator', () => {
    const { version, records } = readRecords(buildV1Grf());
    expect(version).toBe(1);
    expect(records).toHaveLength(1);
    expect(records[0]!.isRealSprite).toBe(false);
    expect(records[0]!.data[0]).toBe(0x08);
  });

  it('parses Action 08 metadata from v1', () => {
    const info = parseGrf(buildV1Grf());
    expect(info.containerVersion).toBe(1);
    expect(info.grfId).toBe('41424344');
    expect(info.name).toBe('Test GRF');
    expect(info.description).toBe('A test');
    expect(info.actionCounts.get(0x08)).toBe(1);
  });

  it('parses v2 records', () => {
    const info = parseGrf(buildV2Grf());
    expect(info.containerVersion).toBe(2);
    expect(info.grfId).toBe('58595a57');
    expect(info.name).toBe('V2 GRF');
  });
});

// --- P14b: Action 0 property decode + apply ---

const w = (v: number): number[] => [v & 0xff, (v >> 8) & 0xff];

/** Wrap raw pseudo-sprite payloads into a v1 GRF (size-prefixed, 0xff info). */
function grf(...payloads: number[][]): Uint8Array {
  const recs = payloads.flatMap((p) => [p.length & 0xff, (p.length >> 8) & 0xff, 0xff, ...p]);
  return new Uint8Array([...recs, 0, 0]);
}

/** Action 0 header + property blocks. `props` values already repeated per item. */
function act0(feature: number, numInfo: number, firstId: number, props: number[][]): number[] {
  const head = [0x00, feature, props.length, numInfo, firstId & 0xff];
  return [...head, ...props.flat()];
}

describe('Action 0 property decode', () => {
  it('applies a single word property (speed 0x09) to one engine', () => {
    const info = parseGrf(grf(act0(0x00, 1, 0, [[0x09, ...w(222)]])));
    expect(info.disabled).toBe(false);
    expect(info.trainOverrides.get(0)!.maxSpeed).toBe(222);
    const roster = applyTrainOverrides(RAIL_ENGINES, info.trainOverrides);
    expect(roster[0]!.maxSpeed).toBe(222);
    expect(roster[1]).toBe(RAIL_ENGINES[1]); // untouched entries shared by ref
  });

  it('applies many properties incl. composed weight low/high bytes', () => {
    const info = parseGrf(
      grf(
        act0(0x00, 1, 3, [
          [0x09, ...w(160)], // speed
          [0x0b, ...w(1500)], // power
          [0x0d, 88], // running cost factor
          [0x14, 90], // capacity
          [0x16, 0x10], // weight low  = 0x10
          [0x24, 0x02], // weight high = 0x02 -> 0x0210 = 528
          [0x17, 33], // cost factor
          [0x13, 1], // dual-headed -> MultiHead
        ]),
      ),
    );
    const e = info.trainOverrides.get(3)!;
    expect(e.maxSpeed).toBe(160);
    expect(e.power).toBe(1500);
    expect(e.runningCostFactor).toBe(88);
    expect(e.capacity).toBe(90);
    expect(e.weight).toBe(528);
    expect(e.costFactor).toBe(33);
    expect(e.vehType).toBe(RailVehType.MultiHead);
  });

  it('applies num-info consecutive items (one property, N values)', () => {
    const info = parseGrf(grf(act0(0x00, 3, 0, [[0x09, ...w(100), ...w(150), ...w(200)]])));
    expect(info.trainOverrides.get(0)!.maxSpeed).toBe(100);
    expect(info.trainOverrides.get(1)!.maxSpeed).toBe(150);
    expect(info.trainOverrides.get(2)!.maxSpeed).toBe(200);
  });

  it('reads an extended-byte first id (0xFF word form)', () => {
    // Hand-encode first-id 5 via the 0xFF word escape.
    const info = parseGrf(grf([0x00, 0x00, 1, 1, 0xff, 5, 0, 0x09, ...w(133)]));
    expect(info.disabled).toBe(false);
    expect(info.trainOverrides.get(5)!.maxSpeed).toBe(133);
  });

  it('maps traction type (0x19) to engine class by range', () => {
    const info = parseGrf(grf(act0(0x00, 1, 0, [[0x19, 0x30]]))); // 0x30 -> Monorail
    expect(info.trainOverrides.get(0)!.engClass).toBe(EngineClass.Monorail);
  });

  it('applies common vehicle properties (intro/life/climates)', () => {
    const info = parseGrf(grf(act0(0x00, 1, 0, [[0x00, ...w(5000)], [0x03, 40], [0x06, 0x0f]])));
    const e = info.trainOverrides.get(0)!;
    expect(e.introDate).toBe(5000);
    expect(e.lifeLength).toBe(40);
    expect(e.climates).toBe(0x0f);
  });

  it('consumes variable-length props exactly (0x2C) keeping later props aligned', () => {
    // 0x2C: count=2 then 2 bytes; a following speed prop must still land.
    const info = parseGrf(grf(act0(0x00, 1, 0, [[0x2c, 2, 0xaa, 0xbb], [0x09, ...w(177)]])));
    expect(info.disabled).toBe(false);
    expect(info.trainOverrides.get(0)!.maxSpeed).toBe(177);
  });

  it('disables the GRF on an unknown property (CIR_UNKNOWN)', () => {
    const info = parseGrf(grf(act0(0x00, 1, 0, [[0x99, 0x00]])));
    expect(info.disabled).toBe(true);
    expect(info.trainOverrides.size).toBe(0);
  });

  it('leaves non-train features as inventory only', () => {
    const info = parseGrf(grf(act0(0x01, 1, 0, [[0x09, ...w(80)]]))); // feature 1 = road veh
    expect(info.disabled).toBe(false);
    expect(info.properties.has(0x01)).toBe(true);
    expect(info.trainOverrides.size).toBe(0);
  });

  it('does not instantiate engine ids past the base roster (consumes only)', () => {
    const info = parseGrf(grf([0x00, 0x00, 1, 1, 0xff, 0x2c, 0x01, 0x09, ...w(90)])); // id 0x012C = 300
    expect(info.disabled).toBe(false);
    expect(info.trainOverrides.size).toBe(0);
  });
});
