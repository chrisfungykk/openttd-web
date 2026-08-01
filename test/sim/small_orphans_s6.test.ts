/**
 * S6 (spec 60) — the four small orphans: generic objects, ship depots,
 * convert rail/road, and move-sign, plus the `.sav` slice-2 counts.
 *
 * Expected values are derived from the upstream tables and formulas cited in
 * the spec.
 */

import { describe, expect, it } from 'vitest';
import { Simulation } from '../../src/sim/simulation';
import { Town } from '../../src/sim/town';
import { saveGame, loadGame } from '../../src/sim/save';
import {
  ObjectType, ObjectFlag, OBJECT_SPECS, OBJECT_END, objectSpec, objectSize,
  objectBuildCost, canBuildObject, footprint, ObjectManager,
  PR_BUILD_OBJECT_BASE,
} from '../../src/sim/objects';
import {
  railBuildCost, railClearCost, railConvertCost, roadConvertCost, trackPieces,
  convertRailTile, convertRailArea, setRailType,
} from '../../src/sim/convert';
import { RailType, RAIL_COST_MULT, makeRailNormal, getRailType, TrackBits } from '../../src/sim/rail';
import { RoadType } from '../../src/sim/road';
import { TileType } from '../../src/sim/map';
import {
  makeCanal, makeShipDepot, getShipDepotId, getShipDepotPart, getShipDepotAxis,
  getWaterClass, getWaterTileType, WaterClass, WaterTileType, DepotPart,
} from '../../src/sim/water';

describe('S6 object table (table/object_land.h:121-127)', () => {
  it('transcribes the five original objects in id order', () => {
    expect(OBJECT_SPECS).toHaveLength(OBJECT_END);
    expect(OBJECT_SPECS.map((s) => s.id)).toEqual([0, 1, 2, 3, 4]);
    expect(objectSpec(ObjectType.Transmitter)!.name).toBe('Transmitter');
    expect(objectSpec(ObjectType.Lighthouse)!.height).toBe(8);
    expect(objectSpec(99)).toBeNull();
  });

  it('carries the worldgen amounts that make transmitters commoner than lighthouses', () => {
    expect(objectSpec(ObjectType.Transmitter)!.genAmount).toBe(15);
    expect(objectSpec(ObjectType.Lighthouse)!.genAmount).toBe(8);
    expect(objectSpec(ObjectType.Hq)!.genAmount).toBe(0);
  });

  it('scales lighthouses by water and nothing else', () => {
    const scaled = OBJECT_SPECS.filter((s) => (s.flags & ObjectFlag.ScaleByWater) !== 0);
    expect(scaled.map((s) => s.id)).toEqual([ObjectType.Lighthouse]);
  });

  it('unpacks the packed size, swapping the nibbles for an odd view', () => {
    const hq = objectSpec(ObjectType.Hq)!;   // 0x22
    const mast = objectSpec(ObjectType.Transmitter)!; // 0x11
    expect(objectSize(hq)).toEqual({ x: 2, y: 2 });
    expect(objectSize(mast)).toEqual({ x: 1, y: 1 });
    // A 1x2 object would swap; both originals are square, so assert the rule
    // directly against a synthetic spec.
    const oblong = { ...mast, size: 0x12 };
    expect(objectSize(oblong, 0)).toEqual({ x: 2, y: 1 });
    expect(objectSize(oblong, 1)).toEqual({ x: 1, y: 2 });
  });

  it('prices from the base times the multiplier, so decoration is free', () => {
    expect(PR_BUILD_OBJECT_BASE).toBe(40);
    expect(objectBuildCost(objectSpec(ObjectType.Transmitter)!, 40)).toBe(0);
    expect(objectBuildCost(objectSpec(ObjectType.OwnedLand)!, 40)).toBe(400);
  });
});

describe('S6 canBuildObject (object_cmd.cpp:214-296)', () => {
  const sim = (): Simulation => {
    const s = new Simulation(1, { mapSizeX: 64, mapSizeY: 64 });
    return s;
  };
  const ctx = (s: Simulation, editor = true, towns = 1) => ({
    map: s.state.map, editor, townCount: towns, basePrice: 40,
  });

  it('refuses an unknown type', () => {
    const s = sim();
    expect(canBuildObject(ctx(s), 100, 99)).toMatchObject({ ok: false, error: 'bad-type' });
  });

  it('refuses a scenario-only object outside the editor', () => {
    const s = sim();
    expect(canBuildObject(ctx(s, false), 100, ObjectType.Transmitter))
      .toMatchObject({ ok: false, error: 'wrong-game-mode' });
    expect(canBuildObject(ctx(s, true), 100, ObjectType.Transmitter).ok).toBe(true);
  });

  it('requires a town to exist', () => {
    const s = sim();
    expect(canBuildObject(ctx(s, true, 0), 100, ObjectType.Transmitter))
      .toMatchObject({ ok: false, error: 'no-town' });
  });

  it('refuses a view the spec does not have', () => {
    const s = sim();
    expect(canBuildObject(ctx(s), 100, ObjectType.Transmitter, 1))
      .toMatchObject({ ok: false, error: 'bad-view' });
  });

  it('refuses a footprint that runs off the map', () => {
    const s = sim();
    // The HQ is OnlyInGame, so it is checked outside the editor.
    const edge = s.state.map.tileXY(63, 63);
    expect(canBuildObject(ctx(s, false), edge, ObjectType.Hq))
      .toMatchObject({ ok: false, error: 'off-map' });
  });

  it('returns every tile of a 2x2 footprint', () => {
    const s = sim();
    const t = s.state.map.tileXY(10, 10);
    const r = canBuildObject(ctx(s, false), t, ObjectType.Hq);
    expect(r.ok).toBe(true);
    expect(r.tiles).toHaveLength(4);
    expect(r.tiles).toContain(s.state.map.tileXY(11, 11));
  });

  it('refuses water for a land object', () => {
    const s = sim();
    const t = s.state.map.tileXY(10, 10);
    makeCanal(s.state.map, t);
    expect(canBuildObject(ctx(s), t, ObjectType.Transmitter))
      .toMatchObject({ ok: false, error: 'on-water' });
  });

  it('lets owned land sit on any slope, unlike everything else', () => {
    const s = sim();
    const map = s.state.map;
    const t = map.tileXY(10, 10);
    map.height[map.tileXY(11, 10)] = (map.height[t] ?? 0) + 1; // tilt it
    expect(canBuildObject(ctx(s, false), t, ObjectType.OwnedLand).ok).toBe(true);
    expect(canBuildObject(ctx(s), t, ObjectType.Transmitter))
      .toMatchObject({ ok: false, error: 'bad-slope' });
  });
});

describe('S6 ObjectManager', () => {
  it('maps every tile of a footprint back to the object', () => {
    const s = new Simulation(1, { mapSizeX: 64, mapSizeY: 64 });
    const map = s.state.map;
    const mgr = new ObjectManager();
    const t = map.tileXY(10, 10);
    const obj = mgr.place(map, ObjectType.Hq, t)!;
    expect(mgr.at(map.tileXY(11, 11))?.id).toBe(obj.id);
    expect(mgr.at(map.tileXY(12, 12))).toBeNull();
  });

  it('frees every tile on removal', () => {
    const s = new Simulation(1, { mapSizeX: 64, mapSizeY: 64 });
    const map = s.state.map;
    const mgr = new ObjectManager();
    const obj = mgr.place(map, ObjectType.Hq, map.tileXY(10, 10))!;
    mgr.remove(map, obj.id);
    expect(mgr.at(map.tileXY(11, 11))).toBeNull();
    expect(mgr.all()).toHaveLength(0);
  });

  it('clips a footprint at the map edge rather than wrapping', () => {
    const s = new Simulation(1, { mapSizeX: 64, mapSizeY: 64 });
    const map = s.state.map;
    const spec = objectSpec(ObjectType.Hq)!;
    expect(footprint(map, spec, map.tileXY(63, 63))).toHaveLength(1);
  });
});

describe('S6 rail conversion costs (rail.h:456-474)', () => {
  const BUILD = 100;
  const CLEAR = 70;

  it('scales build and clear by the type multiplier', () => {
    expect(railBuildCost(RailType.Rail, BUILD)).toBe((BUILD * RAIL_COST_MULT[RailType.Rail]) / 8);
    expect(railBuildCost(RailType.Maglev, BUILD)).toBe((BUILD * 24) / 8);
    expect(railClearCost(RailType.Rail, CLEAR)).toBe((CLEAR * 8) / 8);
  });

  it('charges a related upgrade an eighth plus the price difference', () => {
    // rail (8) -> electric (12): buildTo = 150, buildFrom = 100.
    // upgrade = 150/8 + (150-100) = 18 + 50 = 68; rebuild = 150 + 70 = 220.
    expect(railConvertCost(RailType.Rail, RailType.Electric, BUILD, CLEAR)).toBe(68);
  });

  it('never charges more than a rebuild for a related upgrade', () => {
    // electric -> rail is a *downgrade*: upgrade = 100/8 + 0 = 12.
    const cost = railConvertCost(RailType.Electric, RailType.Rail, BUILD, CLEAR);
    const rebuild = railBuildCost(RailType.Rail, BUILD) + railClearCost(RailType.Electric, CLEAR);
    expect(cost).toBeLessThanOrEqual(rebuild);
    expect(cost).toBe(12);
  });

  it('charges an unrelated conversion the full rebuild', () => {
    // rail -> maglev shares no power: 300 + 70 = 370.
    expect(railConvertCost(RailType.Rail, RailType.Maglev, BUILD, CLEAR))
      .toBe(railBuildCost(RailType.Maglev, BUILD) + railClearCost(RailType.Rail, CLEAR));
  });
});

describe('S6 road conversion costs (road.h:269-276)', () => {
  it('is free for the same type — which is what makes a road stop over road free', () => {
    expect(roadConvertCost(RoadType.Road, RoadType.Road, 95, 40)).toBe(0);
  });

  it('is exactly build + clear otherwise, with no upgrade discount', () => {
    expect(roadConvertCost(RoadType.Road, RoadType.Tram, 95, 40)).toBe(135);
  });
});

describe('S6 track piece counting (rail_cmd.cpp:1655-1665)', () => {
  it('counts straight track by the bit count', () => {
    expect(trackPieces(TrackBits.X)).toBe(1);
    expect(trackPieces(TrackBits.Upper | TrackBits.Right)).toBe(2);
  });

  it('squares an overlapping crossing — it costs more than two straights', () => {
    expect(trackPieces(TrackBits.X | TrackBits.Y)).toBe(4);
    expect(trackPieces(TrackBits.Upper | TrackBits.Lower)).toBe(4);
  });
});

describe('S6 convert rail walk (rail_cmd.cpp:1554-1680)', () => {
  const setup = (): Simulation => new Simulation(1, { mapSizeX: 64, mapSizeY: 64 });
  const ctx = (s: Simulation, extra: Record<string, unknown> = {}) => ({
    map: s.state.map, buildRailPrice: 100, clearRailPrice: 70, owner: 1, ...extra,
  });

  it('skips a tile with no track rather than failing', () => {
    const s = setup();
    expect(convertRailTile(ctx(s), s.state.map.tileXY(5, 5), RailType.Electric))
      .toMatchObject({ converted: false, skip: 'no-track' });
  });

  it('skips a tile already of the target type', () => {
    const s = setup();
    const t = s.state.map.tileXY(5, 5);
    makeRailNormal(s.state.map, t, TrackBits.X, RailType.Electric);
    expect(convertRailTile(ctx(s), t, RailType.Electric))
      .toMatchObject({ converted: false, skip: 'same-type' });
  });

  it('converts a plain rail tile and charges per track bit', () => {
    const s = setup();
    const t = s.state.map.tileXY(5, 5);
    makeRailNormal(s.state.map, t, TrackBits.X, RailType.Rail);
    const r = convertRailTile(ctx(s), t, RailType.Electric);
    expect(r.converted).toBe(true);
    expect(r.cost).toBe(68); // one bit, related upgrade
  });

  it('charges a crossing four times over', () => {
    const s = setup();
    const t = s.state.map.tileXY(5, 5);
    makeRailNormal(s.state.map, t, TrackBits.X | TrackBits.Y, RailType.Rail);
    expect(convertRailTile(ctx(s), t, RailType.Electric).cost).toBe(68 * 4);
  });

  it('refuses someone else’s track', () => {
    const s = setup();
    const t = s.state.map.tileXY(5, 5);
    makeRailNormal(s.state.map, t, TrackBits.X, RailType.Rail);
    expect(convertRailTile(ctx(s, { ownerOf: () => 2 }), t, RailType.Electric))
      .toMatchObject({ converted: false, skip: 'not-yours' });
  });

  it('blocks an incompatible conversion under a train, but allows a compatible one', () => {
    const s = setup();
    const t = s.state.map.tileXY(5, 5);
    makeRailNormal(s.state.map, t, TrackBits.X, RailType.Rail);
    const busy = ctx(s, { occupied: () => true });
    expect(convertRailTile(busy, t, RailType.Maglev))
      .toMatchObject({ converted: false, skip: 'occupied' });
    expect(convertRailTile(busy, t, RailType.Electric).converted).toBe(true);
  });

  it('walks a rectangle, converting only the rails inside it', () => {
    const s = setup();
    const map = s.state.map;
    makeRailNormal(map, map.tileXY(5, 5), TrackBits.X, RailType.Rail);
    makeRailNormal(map, map.tileXY(6, 5), TrackBits.X, RailType.Rail);
    // ...and one outside the box, which must be untouched.
    makeRailNormal(map, map.tileXY(20, 20), TrackBits.X, RailType.Rail);
    const r = convertRailArea(ctx(s), map.tileXY(5, 5), map.tileXY(7, 7), RailType.Electric);
    expect(r.ok).toBe(true);
    expect(r.tiles).toHaveLength(2);
    expect(r.cost).toBe(136);
  });

  it('reports failure when the box holds no convertible track', () => {
    const s = setup();
    const map = s.state.map;
    expect(convertRailArea(ctx(s), map.tileXY(5, 5), map.tileXY(7, 7), RailType.Electric).ok)
      .toBe(false);
  });

  it('setRailType is the inverse of getRailType', () => {
    const s = setup();
    const t = s.state.map.tileXY(5, 5);
    makeRailNormal(s.state.map, t, TrackBits.X, RailType.Rail);
    setRailType(s.state.map, t, RailType.Maglev);
    expect(getRailType(s.state.map, t)).toBe(RailType.Maglev);
    // …and leaves the tile itself alone (the type nibble lives in `type`).
    expect(s.state.map.getTileType(t)).toBe(TileType.Railway);
  });
});

describe('S6 ship depots (water_cmd.cpp:112-170)', () => {
  function watery(): Simulation {
    const s = new Simulation(1, { mapSizeX: 64, mapSizeY: 64 });
    const map = s.state.map;
    for (let y = 4; y < 12; y++) {
      for (let x = 4; x < 12; x++) makeCanal(map, map.tileXY(x, y));
    }
    return s;
  }

  it('claims two tiles along the axis', () => {
    const s = watery();
    const map = s.state.map;
    const t = map.tileXY(5, 5);
    expect(s.state.water.buildShipDepot(t, 0, 7, true).ok).toBe(true);
    expect(getWaterTileType(map, t)).toBe(WaterTileType.Depot);
    expect(getWaterTileType(map, map.tileXY(6, 5))).toBe(WaterTileType.Depot);
    expect(getShipDepotPart(map, t)).toBe(DepotPart.North);
    expect(getShipDepotPart(map, map.tileXY(6, 5))).toBe(DepotPart.South);
    expect(getShipDepotId(map, t)).toBe(7);
    expect(getShipDepotAxis(map, t)).toBe(0);
  });

  it('runs the other way on axis 1', () => {
    const s = watery();
    const map = s.state.map;
    expect(s.state.water.buildShipDepot(map.tileXY(5, 5), 1, 1, true).ok).toBe(true);
    expect(getWaterTileType(map, map.tileXY(5, 6))).toBe(WaterTileType.Depot);
  });

  it('keeps each tile’s water class, so a canal depot stays canal', () => {
    const s = watery();
    const map = s.state.map;
    const t = map.tileXY(5, 5);
    expect(getWaterClass(map, t)).toBe(WaterClass.Canal);
    s.state.water.buildShipDepot(t, 0, 1, true);
    expect(getWaterClass(map, t)).toBe(WaterClass.Canal);
    expect(getWaterClass(map, map.tileXY(6, 5))).toBe(WaterClass.Canal);
  });

  it('refuses dry land', () => {
    const s = watery();
    const map = s.state.map;
    expect(s.state.water.buildShipDepot(map.tileXY(30, 30), 0, 1, false))
      .toMatchObject({ ok: false });
  });

  it('refuses a second depot on the same water', () => {
    const s = watery();
    const map = s.state.map;
    s.state.water.buildShipDepot(map.tileXY(5, 5), 0, 1, true);
    expect(s.state.water.buildShipDepot(map.tileXY(5, 5), 0, 2, false))
      .toMatchObject({ ok: false });
  });

  it('refuses an invalid axis', () => {
    const s = watery();
    expect(s.state.water.buildShipDepot(s.state.map.tileXY(5, 5), 3, 1, false))
      .toMatchObject({ ok: false, error: 'bad axis' });
  });

  it('costs the ship-depot base price', () => {
    const s = watery();
    const r = s.state.water.buildShipDepot(s.state.map.tileXY(5, 5), 0, 1, false);
    expect(r.cost).toBeGreaterThan(0);
  });

  it('makeShipDepot writes the requested class rather than forcing canal', () => {
    const s = watery();
    const map = s.state.map;
    const t = map.tileXY(5, 5);
    makeShipDepot(map, t, 3, DepotPart.North, 0, WaterClass.Sea);
    expect(getWaterClass(map, t)).toBe(WaterClass.Sea);
  });
});

describe('S6 commands', () => {
  const push = (sim: Simulation, type: string, payload: Record<string, number>): void => {
    sim.commands.submit({ tick: sim.state.tick, type, payload });
  };

  it('build_object places a transmitter in the editor', () => {
    const sim = new Simulation(1, { mapSizeX: 64, mapSizeY: 64 });
    sim.state.editorMode = true;
    sim.state.townManager.towns.set(1, new Town(1, 4000, 'Ambridge'));
    const t = sim.state.map.tileXY(10, 10);
    push(sim, 'build_object', { tile: t, type: ObjectType.Transmitter, view: 0 });
    sim.tick();
    expect(sim.state.objects.at(t)?.type).toBe(ObjectType.Transmitter);
  });

  it('build_object is refused outside the editor for a scenario-only object', () => {
    const sim = new Simulation(1, { mapSizeX: 64, mapSizeY: 64 });
    sim.state.townManager.towns.set(1, new Town(1, 4000, 'Ambridge'));
    const t = sim.state.map.tileXY(10, 10);
    push(sim, 'build_object', { tile: t, type: ObjectType.Transmitter, view: 0 });
    sim.tick();
    expect(sim.state.objects.at(t)).toBeNull();
  });

  it('remove_object refuses a CannotRemove object', () => {
    const sim = new Simulation(1, { mapSizeX: 64, mapSizeY: 64 });
    sim.state.editorMode = true;
    sim.state.townManager.towns.set(1, new Town(1, 4000, 'Ambridge'));
    const t = sim.state.map.tileXY(10, 10);
    push(sim, 'build_object', { tile: t, type: ObjectType.Transmitter, view: 0 });
    sim.tick();
    push(sim, 'remove_object', { tile: t });
    sim.tick();
    expect(sim.state.objects.at(t)).not.toBeNull(); // the mast stays
  });

  it('move_sign re-anchors a sign', () => {
    const sim = new Simulation(1, { mapSizeX: 64, mapSizeY: 64 });
    const sign = sim.state.signs.place(100, 'Here');
    push(sim, 'move_sign', { id: sign.id, tile: 500 });
    sim.tick();
    expect(sim.state.signs.signs.get(sign.id)!.tile).toBe(500);
  });

  it('build_ship_depot spends and allocates a depot id', () => {
    const sim = new Simulation(1, { mapSizeX: 64, mapSizeY: 64 });
    const map = sim.state.map;
    for (let y = 4; y < 8; y++) for (let x = 4; x < 8; x++) makeCanal(map, map.tileXY(x, y));
    const before = sim.state.money;
    const id = sim.state.nextDepotId;
    push(sim, 'build_ship_depot', { tile: map.tileXY(5, 5), axis: 0 });
    sim.tick();
    expect(getWaterTileType(map, map.tileXY(5, 5))).toBe(WaterTileType.Depot);
    expect(getShipDepotId(map, map.tileXY(5, 5))).toBe(id);
    expect(sim.state.nextDepotId).toBe(id + 1);
    expect(sim.state.money).toBeLessThan(before);
  });

  it('convert_rail converts a dragged box', () => {
    const sim = new Simulation(1, { mapSizeX: 64, mapSizeY: 64 });
    const map = sim.state.map;
    makeRailNormal(map, map.tileXY(5, 5), TrackBits.X, RailType.Rail);
    makeRailNormal(map, map.tileXY(6, 5), TrackBits.X, RailType.Rail);
    push(sim, 'convert_rail', {
      from: map.tileXY(5, 5), to: map.tileXY(7, 7), type: RailType.Electric,
    });
    sim.tick();
    expect(getRailType(map, map.tileXY(5, 5))).toBe(RailType.Electric);
    expect(getRailType(map, map.tileXY(6, 5))).toBe(RailType.Electric);
  });
});

describe('S6 determinism + save', () => {
  it('the object pool is empty by default, so nothing extra is hashed', () => {
    const sim = new Simulation(3, { mapSizeX: 64, mapSizeY: 64 });
    expect(sim.state.objects.all()).toHaveLength(0);
  });

  it('replays identically with objects placed', () => {
    const run = (): string => {
      const sim = new Simulation(13, { mapSizeX: 64, mapSizeY: 64 });
      sim.state.editorMode = true;
      sim.state.townManager.towns.set(1, new Town(1, 4000, 'Ambridge'));
      sim.commands.submit({ tick: 0, type: 'build_object',
        payload: { tile: sim.state.map.tileXY(10, 10), type: ObjectType.Transmitter, view: 0 } });
      sim.run(50);
      return sim.hash();
    };
    expect(run()).toBe(run());
  });

  it('round-trips objects through save/load', () => {
    const sim = new Simulation(4, { mapSizeX: 64, mapSizeY: 64 });
    const map = sim.state.map;
    sim.state.objects.place(map, ObjectType.Lighthouse, map.tileXY(12, 12));
    sim.state.objects.place(map, ObjectType.Hq, map.tileXY(20, 20));

    const loaded = loadGame(saveGame(sim));
    expect(loaded.state.objects.all()).toHaveLength(2);
    expect(loaded.state.objects.at(map.tileXY(21, 21))?.type).toBe(ObjectType.Hq);
    expect(loaded.hash()).toBe(sim.hash());
  });
});
