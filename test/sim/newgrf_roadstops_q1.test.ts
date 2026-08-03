/**
 * Q1 (spec 93 §2) — NewGRF road stops, feature 0x14.
 *
 * Expected values are `newgrf_act0_roadstops.cpp:26-182` and
 * `newgrf_roadstop.h:33-161`.
 */

import { describe, expect, it } from 'vitest';
import {
  GSF_ROADSTOPS, NUM_BRIDGEABLE_TILES, RoadStopAvailability, RoadStopDrawMode,
  RoadStopSpecFlag, RoadStopSpecRegistry, scanRoadStopSpecs,
  type RoadStopScanRecord,
} from '../../src/sim/newgrf_roadstops';

const act0 = (...bytes: number[]): RoadStopScanRecord =>
  ({ data: new Uint8Array([0x00, GSF_ROADSTOPS, ...bytes]), isRealSprite: false });

/** `<numProps> <numIds> <firstId>` then the property stream. */
const one = (...props: number[]): RoadStopScanRecord[] => [act0(...props)];

/** A record defining a single id 0 with `n` properties. */
const defineOne = (n: number, ...props: number[]): RoadStopScanRecord[] =>
  one(n, 1, 0, ...props);

/** Prop 0x08 allocates: class id 'WAYP' as four bytes. */
const ALLOC = [0x08, 0x57, 0x41, 0x59, 0x50];

describe('road-stop spec defaults (newgrf_roadstop.h:133-143)', () => {
  it('a freshly allocated spec carries the struct initialisers, not zeros', () => {
    const reg = scanRoadStopSpecs(defineOne(1, ...ALLOC));
    const spec = reg.get(0)!;
    expect(spec.classId).toBe('WAYP');
    // These are field initialisers on RoadStopSpec, not properties: a GRF that
    // sets nothing else still gets them.
    expect(spec.stopType).toBe(RoadStopAvailability.All);
    expect(spec.drawMode).toBe(RoadStopDrawMode.Road | RoadStopDrawMode.Overlay);
    expect(spec.buildCostMultiplier).toBe(16);
    expect(spec.clearCostMultiplier).toBe(16);
    expect(spec.bridgeableInfo).toHaveLength(NUM_BRIDGEABLE_TILES);
  });
});

describe('property widths (act0_roadstops.cpp:90-178)', () => {
  it('reads every defined property at its documented width', () => {
    const reg = scanRoadStopSpecs(defineOne(
      11,
      ...ALLOC,
      0x09, RoadStopAvailability.Freight,
      0x0a, 0x34, 0x12, // name, word LE
      0x0b, 0x78, 0x56, // class name, word LE
      0x0c, RoadStopDrawMode.WaypGround,
      0x0d, 0x01, 0x02, 0x03, 0x04, // cargo triggers, dword LE
      0x0e, 7, 2, // animation: frames then status — two bytes, one property
      0x0f, 9, // animation speed
      0x10, 0x03, 0x00, // animation triggers, word
      0x11, 0x05, // callback mask, byte
      0x15, 20, 30, // build then clear cost multiplier
    ));
    const s = reg.get(0)!;
    expect(s.stopType).toBe(RoadStopAvailability.Freight);
    expect(s.nameStringId).toBe(0x1234);
    expect(s.classNameStringId).toBe(0x5678);
    expect(s.drawMode).toBe(RoadStopDrawMode.WaypGround);
    expect(s.cargoTriggers).toBe(0x04030201);
    expect(s.animation.frames).toBe(7);
    expect(s.animation.status).toBe(2);
    expect(s.animation.speed).toBe(9);
    expect(s.animation.triggers).toBe(3);
    expect(s.callbackMask).toBe(5);
    expect(s.buildCostMultiplier).toBe(20);
    expect(s.clearCostMultiplier).toBe(30);
    expect(reg.grfDisabled).toBe(false);
  });

  it('prop 0x12 is a dword even though only two bytes are used (:139)', () => {
    const reg = scanRoadStopSpecs(defineOne(
      2, ...ALLOC,
      0x12, 0x28, 0x00, 0x00, 0x00, // DriveThroughOnly (1<<3) | RoadOnly (1<<5)
    ));
    const s = reg.get(0)!;
    expect(s.flags).toBe(RoadStopSpecFlag.DriveThroughOnly | RoadStopSpecFlag.RoadOnly);
    // The trailing two bytes must have been consumed: a following property
    // still lands correctly.
    const reg2 = scanRoadStopSpecs(defineOne(
      3, ...ALLOC,
      0x12, 0x00, 0x00, 0x00, 0x00,
      0x0f, 42,
    ));
    expect(reg2.get(0)!.animation.speed).toBe(42);
    expect(reg2.grfDisabled).toBe(false);
  });
});

describe('props 0x13/0x14 overflow the 6-entry array (act0_roadstops.cpp:142-164)', () => {
  it('stores the first six heights and discards the rest without desyncing', () => {
    // Nine tiles declared; only six slots exist. Upstream reads all nine bytes
    // and stores six — reading fewer would misalign the next property.
    const reg = scanRoadStopSpecs(defineOne(
      3, ...ALLOC,
      0x13, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18,
      0x0f, 77, // must still land: proof the overflow bytes were consumed
    ));
    const s = reg.get(0)!;
    expect(s.bridgeableInfo.map((b) => b.height)).toEqual([10, 11, 12, 13, 14, 15]);
    expect(s.animation.speed).toBe(77);
    expect(reg.grfDisabled).toBe(false);
  });

  it('prop 0x14 fills disallowedPillars under the same rule', () => {
    const reg = scanRoadStopSpecs(defineOne(
      2, ...ALLOC,
      0x14, 8, 1, 2, 3, 4, 5, 6, 7, 8,
    ));
    expect(reg.get(0)!.bridgeableInfo.map((b) => b.disallowedPillars))
      .toEqual([1, 2, 3, 4, 5, 6]);
  });

  it('the tile count is an extended byte', () => {
    // 0xFF introduces a word count. Two tiles, spelled the long way.
    const reg = scanRoadStopSpecs(defineOne(
      2, ...ALLOC,
      0x13, 0xff, 0x02, 0x00, 21, 22,
    ));
    const heights = reg.get(0)!.bridgeableInfo.map((b) => b.height);
    expect(heights.slice(0, 2)).toEqual([21, 22]);
  });
});

describe('the badge list, property 0x16', () => {
  it('is read and skipped, leaving the stream aligned', () => {
    const reg = scanRoadStopSpecs(defineOne(
      3, ...ALLOC,
      0x16, 0x02, 0x00, 0xaa, 0xaa, 0xbb, 0xbb, // count 2, then 2 words
      0x0f, 55,
    ));
    expect(reg.get(0)!.animation.speed).toBe(55);
    expect(reg.grfDisabled).toBe(false);
  });

  it('is also covered by the ignore table, unlike houses and industry tiles', () => {
    // Property 0x16 on an *unallocated* id. Z1 pinned that houses and industry
    // tiles omit their badge case here while objects, industries and road
    // stops handle it — road stops must not disable.
    const reg = scanRoadStopSpecs(one(
      2, 1, 0,
      0x16, 0x01, 0x00, 0xcc, 0xcc, // ignored: id 0 is not allocated yet
      ...ALLOC, // and now it is
    ));
    expect(reg.grfDisabled).toBe(false);
    expect(reg.get(0)!.classId).toBe('WAYP');
  });
});

describe('unknown properties disable the GRF (act0.cpp:112-139)', () => {
  it('0x17 does not exist for road stops — the family stops at 0x16', () => {
    const reg = scanRoadStopSpecs(defineOne(2, ...ALLOC, 0x17, 0x00));
    expect(reg.grfDisabled).toBe(true);
  });

  it('0x1A does not exist either (the range is 0x08-0x16, not 0x08-0x1A)', () => {
    const reg = scanRoadStopSpecs(defineOne(2, ...ALLOC, 0x1a, 0x00));
    expect(reg.grfDisabled).toBe(true);
  });

  it('an unknown property on an unallocated id disables too, via the ignore table', () => {
    const reg = scanRoadStopSpecs(one(1, 1, 0, 0x40, 0x00));
    expect(reg.grfDisabled).toBe(true);
  });

  it('a fresh registry does not inherit a previous scan\'s verdict', () => {
    const bad = scanRoadStopSpecs(defineOne(2, ...ALLOC, 0x17, 0x00));
    expect(bad.grfDisabled).toBe(true);
    const good = scanRoadStopSpecs(defineOne(1, ...ALLOC));
    expect(good.grfDisabled).toBe(false);
  });
});

describe('the allocator gate (only prop 0x08 allocates)', () => {
  it('a non-0x08 property on an unknown id is consumed, not applied', () => {
    const reg = scanRoadStopSpecs(one(
      2, 1, 0,
      0x0f, 99, // ignored — nothing allocated yet
      ...ALLOC,
    ));
    // The spec exists now, but with the *default* speed, not 99.
    expect(reg.get(0)!.animation.speed).toBe(0);
  });

  it('an id range past NUM_ROADSTOPS_PER_GRF skips the record (CIR_INVALID_ID)', () => {
    const reg = scanRoadStopSpecs(one(1, 2, 0xff, 0x00, 0x01, ...ALLOC));
    expect(reg.specs.size).toBe(0);
    expect(reg.grfDisabled).toBe(false); // skipped, not disabled
  });

  it('ignores records for other features and real sprites', () => {
    const foreign: RoadStopScanRecord = {
      data: new Uint8Array([0x00, 0x0f, 1, 1, 0, ...ALLOC]), isRealSprite: false,
    };
    const sprite: RoadStopScanRecord = {
      data: new Uint8Array([0x00, GSF_ROADSTOPS, 1, 1, 0, ...ALLOC]), isRealSprite: true,
    };
    expect(scanRoadStopSpecs([foreign, sprite]).specs.size).toBe(0);
  });
});

describe('registry shape', () => {
  it('specFor allocates once and returns the same object', () => {
    const reg = new RoadStopSpecRegistry();
    const a = reg.specFor(3);
    const b = reg.specFor(3);
    expect(a).toBe(b);
    expect(reg.get(3)).toBe(a);
    expect(reg.get(4)).toBeNull();
  });
});
