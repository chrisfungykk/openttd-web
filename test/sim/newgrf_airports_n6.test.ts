/**
 * N6 (spec 85) — NewGRF airports (feature 0x0D) + airport tiles (feature
 * 0x11): Action 0 property tables, the two independently-verdicted prop
 * 0x08 allocator policies, the missing-ignore-table bail behaviour, the
 * airport layout parser (rotation, both terminator forms, both gfx
 * sentinels, cross-layout footprint accumulation), and both variable
 * scopes.
 *
 * Expected values are `newgrf_act0_airports.cpp` (both ChangeInfo
 * functions), `airport.h`, `newgrf_airport.cpp`
 * (AirportScopeResolver::GetVariable), `newgrf_airporttiles.cpp`
 * (AirportTileScopeResolver::GetVariable), `newgrf_callbacks.h`
 * (AirportTileCallbackMask), `station_type.h` (AirportAnimationTrigger).
 */

import { describe, expect, it } from 'vitest';
import {
  GSF_AIRPORTS, NEW_AIRPORT_OFFSET, NUM_AIRPORTS_PER_GRF,
  scanAirportSpecs, airportVariable,
  type AirportScanRecord, type AirportSubstituteBase, type AirportQuery,
} from '../../src/sim/newgrf_airports';
import {
  GSF_AIRPORTTILES, NEW_AIRPORTTILE_OFFSET, NUM_AIRPORTTILES_PER_GRF,
  AirportTileCallbackMask, AirportAnimationTrigger, AnimationStatus,
  scanAirportTileSpecs, decodeOffsetSigned,
  packRelativePosition, airportTileVariable,
  type AirportTileScanRecord, type AirportTileSubstituteBase, type AirportTileQuery,
} from '../../src/sim/newgrf_airport_tiles';

/* ------------------------------------------------------------------ helpers */

const act0Air = (...bytes: number[]): AirportScanRecord =>
  ({ data: new Uint8Array([0x00, GSF_AIRPORTS, ...bytes]), isRealSprite: false });

const act0Tile = (...bytes: number[]): AirportTileScanRecord =>
  ({ data: new Uint8Array([0x00, GSF_AIRPORTTILES, ...bytes]), isRealSprite: false });

const baseAirportSubstitute = (): AirportSubstituteBase => ({
  layouts: [],
  sizeX: 4,
  sizeY: 3,
  minYear: 1930,
  maxYear: 0xffff,
  ttdAirportType: 0,
  catchment: 4,
  noiseLevel: 5,
  name: 0x900,
  maintenanceCost: 100,
});

const getAirSub = (map: Record<number, AirportSubstituteBase>) => (id: number): AirportSubstituteBase | null =>
  map[id] ?? null;

const baseAirportTileSubstitute = (): AirportTileSubstituteBase => ({
  callbackMask: 0,
  animationSpecialFlags: 0,
});

const getTileSub = (map: Record<number, AirportTileSubstituteBase>) => (id: number): AirportTileSubstituteBase | null =>
  map[id] ?? null;

/* ============================================================= allocator */

describe('N6 airports allocator (feature 0x0D)', () => {
  it('copies from the substitute on first allocation', () => {
    const registry = scanAirportSpecs(
      [act0Air(1, 1, 5, 0x08, 2)],
      getAirSub({ 2: baseAirportSubstitute() }),
    );
    const spec = registry.get(5);
    expect(spec).not.toBeNull();
    expect(spec!.substituteId).toBe(2);
    expect(spec!.enabled).toBe(true);
    expect(spec!.sizeX).toBe(4);
    expect(spec!.sizeY).toBe(3);
    expect(spec!.minYear).toBe(1930);
    expect(spec!.catchment).toBe(4);
    expect(spec!.name).toBe(0x900);
    expect(spec!.maintenanceCost).toBe(100);
  });

  it('subs_id === 0xff aliases a single shared disabled dummy (verdict: WITH 0xFF-disable)', () => {
    const registry = scanAirportSpecs(
      [act0Air(1, 2, 5, 0x08, 0xff, 0xff)],
      getAirSub({}),
    );
    const a = registry.get(5);
    const b = registry.get(6);
    expect(a).not.toBeNull();
    expect(a!.enabled).toBe(false);
    expect(a).toBe(b); // same shared dummy object, not two separate allocations
  });

  it('subs_id >= NEW_AIRPORT_OFFSET is a silent ignore — no allocation at all', () => {
    const registry = scanAirportSpecs(
      [act0Air(1, 1, 5, 0x08, NEW_AIRPORT_OFFSET + 3)],
      getAirSub({}),
    );
    expect(registry.get(5)).toBeNull();
  });

  it('is copy-once: a second prop 0x08 for an already-allocated id is a no-op', () => {
    const registry = scanAirportSpecs(
      [act0Air(1, 1, 5, 0x08, 2), act0Air(1, 1, 5, 0x08, 3)],
      getAirSub({ 2: baseAirportSubstitute(), 3: { ...baseAirportSubstitute(), catchment: 9 } }),
    );
    expect(registry.get(5)!.substituteId).toBe(2);
    expect(registry.get(5)!.catchment).toBe(4); // still substitute 2's value, not 3's
  });

  it('id-range bound: last > NUM_AIRPORTS_PER_GRF skips the whole record', () => {
    const firstId = NUM_AIRPORTS_PER_GRF - 1; // last = firstId + 5 > NUM_AIRPORTS_PER_GRF
    const registry = scanAirportSpecs(
      [act0Air(1, 5, firstId, 0x08, 2, 2, 2, 2, 2)],
      getAirSub({ 2: baseAirportSubstitute() }),
    );
    expect(registry.get(firstId)).toBeNull();
  });
});

describe('N6 airport tiles allocator (feature 0x11)', () => {
  it('copies callbackMask/animationSpecialFlags from the substitute, forces animation blank', () => {
    const registry = scanAirportTileSpecs(
      [act0Tile(1, 1, 10, 0x08, 5)],
      getTileSub({ 5: { callbackMask: AirportTileCallbackMask.ShapeCheck, animationSpecialFlags: 3 } }),
    );
    const spec = registry.get(10);
    expect(spec).not.toBeNull();
    expect(spec!.substituteId).toBe(5);
    expect(spec!.callbackMask).toBe(AirportTileCallbackMask.ShapeCheck);
    expect(spec!.animationSpecialFlags).toBe(3);
    expect(spec!.animationFrames).toBe(0);
    expect(spec!.animationStatus).toBe(AnimationStatus.NonLooping);
    expect(spec!.animationSpeed).toBe(0);
    expect(spec!.animationTriggers).toBe(0);
  });

  it('has NO 0xff-disable branch (verdict: WITHOUT 0xFF-disable) — 0xff is just out-of-range and silently ignored', () => {
    const registry = scanAirportTileSpecs(
      [act0Tile(1, 1, 10, 0x08, 0xff)],
      getTileSub({}),
    );
    expect(registry.get(10)).toBeNull();
  });

  it('subs_id >= NEW_AIRPORTTILE_OFFSET is a silent ignore', () => {
    const registry = scanAirportTileSpecs(
      [act0Tile(1, 1, 10, 0x08, NEW_AIRPORTTILE_OFFSET + 1)],
      getTileSub({}),
    );
    expect(registry.get(10)).toBeNull();
  });

  it('is copy-once: a second prop 0x08 for an already-allocated id is a no-op', () => {
    const registry = scanAirportTileSpecs(
      [act0Tile(1, 1, 10, 0x08, 5), act0Tile(1, 1, 10, 0x08, 6)],
      getTileSub({ 5: { callbackMask: 1, animationSpecialFlags: 0 }, 6: { callbackMask: 9, animationSpecialFlags: 9 } }),
    );
    expect(registry.get(10)!.substituteId).toBe(5);
    expect(registry.get(10)!.callbackMask).toBe(1);
  });

  it('id-range bound: last > NUM_AIRPORTTILES_PER_GRF skips the whole record', () => {
    const firstId = NUM_AIRPORTTILES_PER_GRF - 2; // last = firstId + 5 > NUM_AIRPORTTILES_PER_GRF
    const registry = scanAirportTileSpecs(
      [act0Tile(1, 5, firstId, 0x08, 5, 5, 5, 5, 5)],
      getTileSub({ 5: { callbackMask: 0, animationSpecialFlags: 0 } }),
    );
    expect(registry.get(firstId)).toBeNull();
  });
});

/* ============================================================ ignore-table gap */

describe('N6 — no ignore table exists for either feature (spec 85 §2)', () => {
  it('airports: a non-allocator property targeting an unallocated id bails the whole scan', () => {
    const registry = scanAirportSpecs(
      [
        act0Air(1, 1, 5, 0x0d, 3), // id 5 never allocated -> bails immediately
        act0Air(1, 1, 6, 0x08, 2), // never reached
      ],
      getAirSub({ 2: baseAirportSubstitute() }),
    );
    expect(registry.get(5)).toBeNull();
    expect(registry.get(6)).toBeNull(); // proves the SECOND record was never processed
  });

  it('airport tiles: a non-allocator property targeting an unallocated id bails the whole scan', () => {
    const registry = scanAirportTileSpecs(
      [
        act0Tile(1, 1, 10, 0x0e, 1), // id 10 never allocated -> bails immediately
        act0Tile(1, 1, 11, 0x08, 5), // never reached
      ],
      getTileSub({ 5: { callbackMask: 0, animationSpecialFlags: 0 } }),
    );
    expect(registry.get(10)).toBeNull();
    expect(registry.get(11)).toBeNull();
  });

  it('an unknown property on an ALREADY-allocated id also bails (ordinary unknown-property handling)', () => {
    const registry = scanAirportSpecs(
      [act0Air(2, 1, 5, 0x08, 2, 0x99, 1)], // prop 0x99 unknown, id already allocated
      getAirSub({ 2: baseAirportSubstitute() }),
    );
    // allocation itself succeeded before the unknown prop was hit
    expect(registry.get(5)).not.toBeNull();
    expect(registry.get(5)!.substituteId).toBe(2);
  });
});

describe('N6 — the vestigial airports prop 0x09 (spec 85 §2.1)', () => {
  it('bails when the id is unallocated (same outcome as any other non-0x08 property, despite upstream\'s dead carve-out)', () => {
    const registry = scanAirportSpecs(
      [act0Air(1, 1, 5, 0x09, 1)],
      getAirSub({}),
    );
    expect(registry.get(5)).toBeNull();
  });

  it('bails when the id IS allocated too — there is no case 0x09 in the property switch either way', () => {
    const registry = scanAirportSpecs(
      [act0Air(2, 1, 5, 0x08, 2, 0x09, 1)],
      getAirSub({ 2: baseAirportSubstitute() }),
    );
    // allocation succeeded; the subsequent prop 0x09 is unknown -> bail, but
    // does not undo the prior allocation.
    expect(registry.get(5)).not.toBeNull();
  });
});

/* ==================================================================== properties */

describe('N6 airports — every implemented property (feature 0x0D)', () => {
  it('prop 0x0C reads TWO full words: min_year then max_year', () => {
    const registry = scanAirportSpecs(
      [act0Air(2, 1, 5, 0x08, 2, 0x0c, 0x00, 0x08, 0xff, 0xff)], // minYear=0x0800, maxYear=0xffff
      getAirSub({ 2: baseAirportSubstitute() }),
    );
    const spec = registry.get(5)!;
    expect(spec.minYear).toBe(0x0800);
    expect(spec.maxYear).toBe(0xffff);
  });

  it('prop 0x0D — ttd_airport_type, raw byte', () => {
    const registry = scanAirportSpecs(
      [act0Air(2, 1, 5, 0x08, 2, 0x0d, 7)],
      getAirSub({ 2: baseAirportSubstitute() }),
    );
    expect(registry.get(5)!.ttdAirportType).toBe(7);
  });

  it('prop 0x0E — catchment clamped to [1, 10]', () => {
    const low = scanAirportSpecs([act0Air(2, 1, 5, 0x08, 2, 0x0e, 0)], getAirSub({ 2: baseAirportSubstitute() }));
    const high = scanAirportSpecs([act0Air(2, 1, 5, 0x08, 2, 0x0e, 200)], getAirSub({ 2: baseAirportSubstitute() }));
    const mid = scanAirportSpecs([act0Air(2, 1, 5, 0x08, 2, 0x0e, 6)], getAirSub({ 2: baseAirportSubstitute() }));
    expect(low.get(5)!.catchment).toBe(1);
    expect(high.get(5)!.catchment).toBe(10);
    expect(mid.get(5)!.catchment).toBe(6);
  });

  it('prop 0x0F — noise_level, unclamped', () => {
    const registry = scanAirportSpecs([act0Air(2, 1, 5, 0x08, 2, 0x0f, 250)], getAirSub({ 2: baseAirportSubstitute() }));
    expect(registry.get(5)!.noiseLevel).toBe(250);
  });

  it('prop 0x10 — name StringID, raw word', () => {
    const registry = scanAirportSpecs([act0Air(2, 1, 5, 0x08, 2, 0x10, 0x34, 0x12)], getAirSub({ 2: baseAirportSubstitute() }));
    expect(registry.get(5)!.name).toBe(0x1234);
  });

  it('prop 0x11 — maintenance_cost, raw word', () => {
    const registry = scanAirportSpecs([act0Air(2, 1, 5, 0x08, 2, 0x11, 0x00, 0x01)], getAirSub({ 2: baseAirportSubstitute() }));
    expect(registry.get(5)!.maintenanceCost).toBe(0x0100);
  });

  it('prop 0x12 — badge list is a width-only skip; a following property still parses correctly', () => {
    // word count = 2 badges (4 bytes), then prop 0x0f (noise level) = 42
    const registry = scanAirportSpecs(
      [act0Air(3, 1, 5, 0x08, 2, 0x12, 2, 0, 0xaa, 0xbb, 0xcc, 0xdd, 0x0f, 42)],
      getAirSub({ 2: baseAirportSubstitute() }),
    );
    expect(registry.get(5)!.noiseLevel).toBe(42);
  });
});

describe('N6 airport tiles — every implemented property (feature 0x11)', () => {
  it('prop 0x09 — override_id, raw byte (a REAL property, unlike airports\' own dead 0x09)', () => {
    const registry = scanAirportTileSpecs([act0Tile(2, 1, 10, 0x08, 5, 0x09, 33)], getTileSub({ 5: baseAirportTileSubstitute() }));
    expect(registry.get(10)!.overrideId).toBe(33);
  });

  it('prop 0x0E — callback_mask, bit-for-bit including the non-sequential gaps', () => {
    const mask = AirportTileCallbackMask.AnimationNextFrame | AirportTileCallbackMask.ShapeCheck | AirportTileCallbackMask.Autoslope;
    const registry = scanAirportTileSpecs([act0Tile(2, 1, 10, 0x08, 5, 0x0e, mask)], getTileSub({ 5: baseAirportTileSubstitute() }));
    expect(registry.get(10)!.callbackMask).toBe(mask);
    expect(mask & (1 << 2)).toBe(0); // bit 2 is a genuine gap
    expect(mask & (1 << 3)).toBe(0); // bit 3 is a genuine gap
  });

  it('prop 0x0F — frames (byte) + status (byte)', () => {
    const registry = scanAirportTileSpecs([act0Tile(2, 1, 10, 0x08, 5, 0x0f, 12, 1)], getTileSub({ 5: baseAirportTileSubstitute() }));
    const spec = registry.get(10)!;
    expect(spec.animationFrames).toBe(12);
    expect(spec.animationStatus).toBe(AnimationStatus.Looping);
  });

  it('prop 0x10 — animation speed is NOT clamped (contrast with industry tiles\' own clamped 0x10)', () => {
    const registry = scanAirportTileSpecs([act0Tile(2, 1, 10, 0x08, 5, 0x10, 200)], getTileSub({ 5: baseAirportTileSubstitute() }));
    expect(registry.get(10)!.animationSpeed).toBe(200); // NOT clamped to [1,16]
  });

  it('prop 0x11 — animation triggers, bit-for-bit', () => {
    const triggers = AirportAnimationTrigger.NewCargo | AirportAnimationTrigger.AirplaneTouchdown;
    const registry = scanAirportTileSpecs([act0Tile(2, 1, 10, 0x08, 5, 0x11, triggers)], getTileSub({ 5: baseAirportTileSubstitute() }));
    expect(registry.get(10)!.animationTriggers).toBe(triggers);
  });

  it('prop 0x12 — badge list is a width-only skip; a following property still parses correctly', () => {
    const registry = scanAirportTileSpecs(
      [act0Tile(3, 1, 10, 0x08, 5, 0x12, 1, 0, 0xaa, 0xbb, 0x11, 7)],
      getTileSub({ 5: baseAirportTileSubstitute() }),
    );
    expect(registry.get(10)!.animationTriggers).toBe(7);
  });
});

/* ==================================================================== layout parsing */

describe('N6 airport layout parsing (prop 0x0A, spec 85 §5)', () => {
  it('parses rotation, both terminator forms, the 0xFE new-tile sentinel, the 0xFF signed-reinterpret sentinel, and accumulates footprint across layouts with E/W transposition', () => {
    const layoutA = [0, /*rotationRaw*/ 1, 2, 0x10, 3, 4, 0x11, 0, 0x80]; // DIR_N, terminator form (0,0x80)
    const layoutB = [1, 5, 1, 0x20, 0x80, 0]; // rotationRaw=1 -> DIR_E, terminator form (0x80,0)
    const layoutC = [0, 2, 2, 0xfe, 0x34, 0x12, 0, 0x80]; // DIR_N, new-tile sentinel with word 0x1234
    const layoutD = [0, 0xfe, 2, 0xff, 0, 0x80]; // DIR_N, watertile sentinel: raw x=0xFE -> signed -2

    const propPayload = [
      4, // numLayouts
      0, 0, 0, 0, // total size of definition — discarded
      ...layoutA, ...layoutB, ...layoutC, ...layoutD,
    ];

    const registry = scanAirportSpecs(
      [
        act0Air(1, 1, 5, 0x08, 2),
        act0Air(2, 1, 5, 0x0a, ...propPayload, 0x0f, 7), // layouts, then noise_level=7 to prove alignment survived
      ],
      getAirSub({ 2: baseAirportSubstitute() }),
    );

    const spec = registry.get(5)!;
    expect(spec.noiseLevel).toBe(7); // reader stayed aligned through the whole layout blob

    expect(spec.layouts).toHaveLength(4);

    // Layout A: DIR_N (rotation 0), two tiles, no sentinel.
    expect(spec.layouts[0]!.rotation).toBe(0);
    expect(spec.layouts[0]!.tiles).toEqual([
      { x: 1, y: 2, gfx: 0x10 },
      { x: 3, y: 4, gfx: 0x11 },
    ]);

    // Layout B: DIR_E (rotation 2), alt terminator form correctly recognised.
    expect(spec.layouts[1]!.rotation).toBe(2);
    expect(spec.layouts[1]!.tiles).toEqual([{ x: 5, y: 1, gfx: 0x20 }]);

    // Layout C: 0xFE sentinel carries the extra word as newTileLocalId.
    expect(spec.layouts[2]!.tiles).toEqual([{ x: 2, y: 2, gfx: 0xfe, newTileLocalId: 0x1234 }]);

    // Layout D: 0xFF sentinel reinterprets the raw byte 0xFE (254) as signed -2.
    expect(spec.layouts[3]!.tiles).toEqual([{ x: -2, y: 2, gfx: 0xff }]);

    // Footprint: layout A (DIR_N) contributes sizeX=max(2,4)=4, sizeY=max(3,5)=5.
    // Layout B (DIR_E) swaps: sizeX=max(4, y+1=2)=4 (unchanged), sizeY=max(5, x+1=6)=6.
    // Layouts C/D (DIR_N) contribute nothing larger (3 and -1/3 respectively).
    expect(spec.sizeX).toBe(4);
    expect(spec.sizeY).toBe(6);
  });

  it('an empty layout (terminator immediately) contributes no tiles and no footprint', () => {
    const propPayload = [1, 0, 0, 0, 0, /*rotationRaw*/ 0, 0, 0x80];
    const registry = scanAirportSpecs(
      [act0Air(1, 1, 5, 0x08, 2), act0Air(1, 1, 5, 0x0a, ...propPayload)],
      getAirSub({ 2: baseAirportSubstitute() }),
    );
    const spec = registry.get(5)!;
    expect(spec.layouts).toHaveLength(1);
    expect(spec.layouts[0]!.tiles).toHaveLength(0);
    expect(spec.sizeX).toBe(0);
    expect(spec.sizeY).toBe(0);
  });
});

/* ==================================================================== variables */

describe('N6 airport variable scope (feature 0x0D, spec 85 §8)', () => {
  const baseQuery = (overrides: Partial<AirportQuery> = {}): AirportQuery => ({
    layout: 2,
    hasStation: false,
    psaValue: () => 0,
    facilities: 0,
    buildDaysSinceOriginalBaseYear: 0,
    ...overrides,
  });

  it('var 0x40 (layout) is available even with no station', () => {
    expect(airportVariable(baseQuery({ hasStation: false, layout: 3 }), 0x40, 0)).toEqual({ value: 3, available: true });
  });

  it('var 0x7A (badges) is deferred/unavailable regardless of station', () => {
    expect(airportVariable(baseQuery({ hasStation: true }), 0x7a, 0).available).toBe(false);
    expect(airportVariable(baseQuery({ hasStation: false }), 0x7a, 0).available).toBe(false);
  });

  it('vars 0x7C/0xF0/0xFA are unavailable with no station', () => {
    const q = baseQuery({ hasStation: false });
    expect(airportVariable(q, 0x7c, 0).available).toBe(false);
    expect(airportVariable(q, 0xf0, 0).available).toBe(false);
    expect(airportVariable(q, 0xfa, 0).available).toBe(false);
  });

  it('var 0x7C reads the PSA value at `parameter` when a station exists', () => {
    const q = baseQuery({ hasStation: true, psaValue: (p) => p * 10 });
    expect(airportVariable(q, 0x7c, 4)).toEqual({ value: 40, available: true });
  });

  it('var 0xF0 reads facilities when a station exists', () => {
    const q = baseQuery({ hasStation: true, facilities: 0b101 });
    expect(airportVariable(q, 0xf0, 0)).toEqual({ value: 0b101, available: true });
  });

  it('var 0xFA clamps to uint16', () => {
    expect(airportVariable(baseQuery({ hasStation: true, buildDaysSinceOriginalBaseYear: -5 }), 0xfa, 0).value).toBe(0);
    expect(airportVariable(baseQuery({ hasStation: true, buildDaysSinceOriginalBaseYear: 999999 }), 0xfa, 0).value).toBe(0xffff);
    expect(airportVariable(baseQuery({ hasStation: true, buildDaysSinceOriginalBaseYear: 500 }), 0xfa, 0).value).toBe(500);
  });

  it('an unknown variable delegates to Station::GetNewGRFVariable, which this phase reports unavailable', () => {
    expect(airportVariable(baseQuery({ hasStation: true }), 0x99, 0).available).toBe(false);
  });
});

describe('N6 airport tile variable scope (feature 0x11, spec 85 §9)', () => {
  const baseQuery = (overrides: Partial<AirportTileQuery> = {}): AirportTileQuery => ({
    terrainType: 0,
    townZone: 0,
    relativeDx: 0,
    relativeDy: 0,
    animationFrame: 0,
    nearbyTileInfo: () => 0,
    nearbyAnimationFrame: () => 0xffffffff,
    nearbyTileId: () => 0,
    ...overrides,
  });

  it('decodeOffsetSigned: signed nibble decode, matching GetNearbyTile\'s default', () => {
    expect(decodeOffsetSigned(0x00)).toEqual([0, 0]);
    expect(decodeOffsetSigned(0x12)).toEqual([2, 1]);
    expect(decodeOffsetSigned(0xf1)).toEqual([1, -1]); // high nibble 0xf=15 -> -1
    expect(decodeOffsetSigned(0x8f)).toEqual([-1, -8]);
  });

  it('var 0x41/0x42/0x44 read straight through, unconditionally', () => {
    const q = baseQuery({ terrainType: 3, townZone: 2, animationFrame: 200 });
    expect(airportTileVariable(q, 0x41, 0)).toEqual({ value: 3, available: true });
    expect(airportTileVariable(q, 0x42, 0)).toEqual({ value: 2, available: true });
    expect(airportTileVariable(q, 0x44, 0)).toEqual({ value: 200, available: true });
  });

  it('var 0x43 packs the relative position with the shared GetRelativePosition formula', () => {
    expect(packRelativePosition(1, 2)).toBe(((2 & 0xf) << 20) | ((1 & 0xf) << 16) | (2 << 8) | 1);
    const q = baseQuery({ relativeDx: 3, relativeDy: 5 });
    expect(airportTileVariable(q, 0x43, 0).value).toBe(packRelativePosition(3, 5));
  });

  it('var 0x60 with parameter === 0 uses this tile itself (no re-tiling)', () => {
    let calledWith: [number, number] | null = null;
    const q = baseQuery({ nearbyTileInfo: (dx, dy) => { calledWith = [dx, dy]; return 77; } });
    const result = airportTileVariable(q, 0x60, 0);
    expect(result).toEqual({ value: 77, available: true });
    expect(calledWith).toEqual([0, 0]);
  });

  it('var 0x60 with a nonzero parameter decodes the signed offset before delegating', () => {
    let calledWith: [number, number] | null = null;
    const q = baseQuery({ nearbyTileInfo: (dx, dy) => { calledWith = [dx, dy]; return 5; } });
    airportTileVariable(q, 0x60, 0xf1); // decodes to [1, -1]
    expect(calledWith).toEqual([1, -1]);
  });

  it('var 0x61 returns UINT_MAX (not 0) when the delegate reports "does not belong to this airport"', () => {
    const q = baseQuery({ nearbyAnimationFrame: () => 0xffffffff });
    expect(airportTileVariable(q, 0x61, 0x12)).toEqual({ value: 0xffffffff, available: true });
  });

  it('var 0x62 decodes the signed offset and delegates to nearbyTileId', () => {
    let calledWith: [number, number] | null = null;
    const q = baseQuery({ nearbyTileId: (dx, dy) => { calledWith = [dx, dy]; return 42; } });
    const result = airportTileVariable(q, 0x62, 0x21);
    expect(result).toEqual({ value: 42, available: true });
    expect(calledWith).toEqual([1, 2]);
  });

  it('var 0x7A (badges) is deferred/unavailable', () => {
    expect(airportTileVariable(baseQuery(), 0x7a, 0).available).toBe(false);
  });

  it('an unknown variable reports unavailable (no top-level gate — every case is unconditional)', () => {
    expect(airportTileVariable(baseQuery(), 0x99, 0).available).toBe(false);
  });
});
