/**
 * NewGRF container parsing (P14a).
 */

import { describe, expect, it } from 'vitest';
import { detectContainerVersion, parseGrf, readRecords } from '../../src/sim/newgrf';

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
