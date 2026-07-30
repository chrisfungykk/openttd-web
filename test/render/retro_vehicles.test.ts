/**
 * V1c (spec 41) oracles — retro-tier vehicle / industry / water sprite selection.
 * Expected values come from upstream OpenTTD 15.3 (`ref/openttd`, commit
 * 14ec60f2): `train_cmd.cpp` / `roadveh_cmd.cpp` / `ship_cmd.cpp` /
 * `aircraft_cmd.cpp` selection formulas, `table/train_sprites.h` +
 * `table/engines.h` tables, `table/industry_land.h` + `table/build_industry.h`,
 * and `water_cmd.cpp` + `newgrf.cpp` for shore resolution.
 */

import { describe, expect, it } from 'vitest';
import {
  trainSprite, roadVehSprite, shipSprite, aircraftSprite, rotorSprite,
  directionOf, vehicleSpriteIds,
  ENGINE_SPRITE_BASE, ENGINE_SPRITE_AND, ENGINE_SPRITE_ADD, WAGON_FULL_ADDER,
  RAIL_IMAGE_INDEX, ROADVEH_IMAGES, ROAD_IMAGE_INDEX, SHIP_SPRITES,
  AIRCRAFT_SPRITES, SPR_ROTOR_STOPPED,
} from '../../src/render/retro_vehicles';
import { INDUSTRY_TILE_SPRITES, INDUSTRY_LAYOUTS, industryPieces } from '../../src/render/retro_industry';
import {
  waterSprite, TILEH_TO_SHORESPRITE, SHORE_OFFSET_TO_SPRITE,
  SPR_FLAT_WATER_TILE, SPR_FLAT_GRASS_TILE, SPR_ORIGINALSHORE_START,
} from '../../src/render/retro_water';
import { Slope } from '../../src/sim/map';

describe('V1c table shapes match upstream', () => {
  it('train tables are all 74 entries (train_sprites.h)', () => {
    expect(ENGINE_SPRITE_BASE.length).toBe(74);
    expect(ENGINE_SPRITE_AND.length).toBe(74);
    expect(ENGINE_SPRITE_ADD.length).toBe(74);
    expect(WAGON_FULL_ADDER.length).toBe(74);
  });

  it('image_index tables match the upstream roster sizes', () => {
    expect(RAIL_IMAGE_INDEX.length).toBe(116); // _orig_rail_vehicle_info RVI rows
    expect(ROAD_IMAGE_INDEX.length).toBe(88); // _orig_road_vehicle_info ROV rows
    expect(ROADVEH_IMAGES.length).toBe(63);
    expect(SHIP_SPRITES.length).toBe(4);
    expect(AIRCRAFT_SPRITES.length).toBe(26);
  });

  it('every _engine_sprite_and entry is 3 or 7 (4 or 8 direction sprites)', () => {
    for (const v of ENGINE_SPRITE_AND) expect([3, 7]).toContain(v);
  });

  it('ship bases are spaced 8 apart (one per direction)', () => {
    expect([...SHIP_SPRITES]).toEqual([3677, 3669, 3685, 3693]);
    for (const b of SHIP_SPRITES) expect(b % 8).toBe(SHIP_SPRITES[0]! % 8);
  });
});

describe('V1c train sprites (train_cmd.cpp:482-486)', () => {
  it('Kirby Paul Tank (engine 0, image_index 2) spans 2921-2928', () => {
    expect(RAIL_IMAGE_INDEX[0]).toBe(2);
    expect(ENGINE_SPRITE_BASE[2]).toBe(2921);
    expect(ENGINE_SPRITE_AND[2]).toBe(7); // 8 distinct direction sprites
    for (let d = 0; d < 8; d++) expect(trainSprite(0, d)).toBe(2921 + d);
  });

  it('an and-mask of 3 mirrors directions 4-7 back onto 0-3', () => {
    // image_index 4 has and = 3 (train_sprites.h:26) → only 4 sprites.
    const engine = RAIL_IMAGE_INDEX.findIndex((si) => ENGINE_SPRITE_AND[si] === 3);
    expect(engine).toBeGreaterThanOrEqual(0);
    for (let d = 0; d < 4; d++) {
      expect(trainSprite(engine, d + 4)).toBe(trainSprite(engine, d));
    }
  });

  it('the add=4 spritenums are the multihead rear halves, never named by a row', () => {
    // train_sprites.h:40-49 — 4 is the only non-zero value, at spritenums
    // 7/9/11/17/22/24/27/32. Each shares its base with the preceding entry: those
    // are the front/rear halves of one dual-head engine's 8-sprite block, and
    // `_engine_sprite_add` is what shifts the rear unit into the second half.
    const addBearing: number[] = [];
    for (let i = 0; i < ENGINE_SPRITE_ADD.length; i++) {
      const add = ENGINE_SPRITE_ADD[i]!;
      if (add === 0) continue;
      addBearing.push(i);
      expect(add).toBe(4);
      expect(ENGINE_SPRITE_BASE[i]).toBe(ENGINE_SPRITE_BASE[i - 1]);
    }
    expect(addBearing).toEqual([7, 9, 11, 17, 22, 24, 27, 32]);
    // No roster row points at one directly — an engine names the front half and
    // upstream derives the rear, so `trainSprite` never applies a non-zero add
    // for a default engine. Guard that, so a future roster change is caught.
    for (const si of addBearing) expect(RAIL_IMAGE_INDEX).not.toContain(si);
  });

  it('the add term still shifts correctly when applied (formula check)', () => {
    // Exercise the arithmetic directly on an add-bearing spritenum, since no
    // default engine reaches one: ((dir + 4) & and) + base.
    const si = 7;
    const base = ENGINE_SPRITE_BASE[si]!;
    const and = ENGINE_SPRITE_AND[si]!;
    for (let d = 0; d < 8; d++) {
      expect(((d + ENGINE_SPRITE_ADD[si]!) & and) + base).toBe(((d + 4) & and) + base);
    }
  });

  it('a loaded wagon adds _wagon_full_adder', () => {
    const si = WAGON_FULL_ADDER.findIndex((v) => v > 0);
    const engine = RAIL_IMAGE_INDEX.indexOf(si);
    expect(engine).toBeGreaterThanOrEqual(0);
    expect(trainSprite(engine, 0, true) - trainSprite(engine, 0, false)).toBe(WAGON_FULL_ADDER[si]);
  });
});

describe('V1c road / ship / aircraft sprites', () => {
  it('road vehicles add direction raw off _roadveh_images', () => {
    expect(ROAD_IMAGE_INDEX[0]).toBe(0);
    expect(ROADVEH_IMAGES[0]).toBe(3284);
    for (let d = 0; d < 8; d++) expect(roadVehSprite(0, d)).toBe(3284 + d);
  });

  it('ships add direction raw off _ship_sprites', () => {
    // Ship 0 has image_index 1 → base 3669 (ship_cmd.cpp:67).
    expect(shipSprite(0, 0)).toBe(3669);
    expect(shipSprite(0, 7)).toBe(3676);
  });

  it('aircraft add direction raw off _aircraft_sprite', () => {
    // Aircraft 0 has image_index 1 → base 3773.
    expect(aircraftSprite(0, 0)).toBe(AIRCRAFT_SPRITES[1]);
    expect(aircraftSprite(0, 3)).toBe(AIRCRAFT_SPRITES[1]! + 3);
  });

  it('rotor frames are SPR_ROTOR_STOPPED..+3', () => {
    expect(SPR_ROTOR_STOPPED).toBe(3901);
    expect([0, 1, 2, 3].map(rotorSprite)).toEqual([3901, 3902, 3903, 3904]);
  });

  it('directionOf inverts _tileoffs_by_dir (map.cpp:149-158)', () => {
    expect(directionOf(-1, -1)).toBe(0); // N
    expect(directionOf(-1, 0)).toBe(1); // NE
    expect(directionOf(-1, 1)).toBe(2); // E
    expect(directionOf(0, 1)).toBe(3); // SE
    expect(directionOf(1, 1)).toBe(4); // S
    expect(directionOf(1, 0)).toBe(5); // SW
    expect(directionOf(1, -1)).toBe(6); // W
    expect(directionOf(0, -1)).toBe(7); // NW
    expect(directionOf(0, 0)).toBeNull(); // stationary — caller keeps its heading
  });

  it('vehicleSpriteIds enumerates a bounded, deduplicated closed set', () => {
    const ids = vehicleSpriteIds();
    expect(new Set(ids).size).toBe(ids.length); // deduplicated
    expect(ids.length).toBeGreaterThan(400); // all 4 types × 8 directions
    expect(ids.length).toBeLessThan(2000); // small enough to pack once
    // Every enumerated id must be reachable by the selectors it came from.
    expect(ids).toContain(trainSprite(0, 0));
    expect(ids).toContain(roadVehSprite(0, 5));
    expect(ids).toContain(shipSprite(0, 7));
    expect(ids).toContain(rotorSprite(2));
  });
});

describe('V1c industry tiles (industry_land.h / build_industry.h)', () => {
  it('the original tile table has 175 rows', () => {
    expect(INDUSTRY_TILE_SPRITES.length).toBe(175);
  });

  it('sample rows match upstream ground/building sprites', () => {
    expect(INDUSTRY_TILE_SPRITES[0]).toEqual([3924, 2011]); // coal mine headframe
    expect(INDUSTRY_TILE_SPRITES[7]).toEqual([2022, 2015]); // power station
    expect(INDUSTRY_TILE_SPRITES[33]).toEqual([3924, 2049]); // farmhouse
    expect(INDUSTRY_TILE_SPRITES[39]).toEqual([3924, 2053]); // factory
    expect(INDUSTRY_TILE_SPRITES[40]).toEqual([3924, 0]); // factory, ground only
  });

  it('layout 0 gfx ids resolve through to sprite pieces', () => {
    const coal = INDUSTRY_LAYOUTS['coal_mine'];
    expect(coal).toBeDefined();
    const origin = coal!.find((e) => e[2] === 0);
    expect(origin).toBeDefined();
    const pieces = industryPieces('coal_mine', origin![0], origin![1]);
    expect(pieces.map((p) => p.spriteId)).toEqual([3924, 2011]);
    expect(pieces.map((p) => p.kind)).toEqual(['ground', 'billboard']);
  });

  it('a ground-only tile yields just the ground quad', () => {
    const factory = INDUSTRY_LAYOUTS['factory']!;
    const groundOnly = factory.find((e) => INDUSTRY_TILE_SPRITES[e[2]]![1] === 0);
    expect(groundOnly).toBeDefined();
    const pieces = industryPieces('factory', groundOnly![0], groundOnly![1]);
    expect(pieces.length).toBe(1);
    expect(pieces[0]!.kind).toBe('ground');
  });

  it('unknown industry or off-layout offset yields no pieces', () => {
    expect(industryPieces('not_an_industry', 0, 0)).toEqual([]);
    expect(industryPieces('coal_mine', 99, 99)).toEqual([]);
  });
});

describe('V1c water / coast (water_cmd.cpp:923-937, newgrf.cpp:1434-1457)', () => {
  it('tileh_to_shoresprite matches upstream exactly', () => {
    expect([...TILEH_TO_SHORESPRITE]).toEqual([
      0, 1, 2, 3, 4, 16, 6, 7, 8, 9, 17, 11, 12, 13, 14, 0,
      0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 5, 0, 10, 15, 0,
    ]);
  });

  it('flat water uses SPR_FLAT_WATER_TILE', () => {
    expect(SPR_FLAT_WATER_TILE).toBe(4061);
    expect(waterSprite(Slope.Flat)).toBe(4061);
  });

  it('the 8 legacy shore offsets resolve into the ORIGINALSHORE run', () => {
    // newgrf.cpp:1434-1441 — offsets 1,2,3,4,6,8,9,12.
    expect(SHORE_OFFSET_TO_SPRITE[1]).toBe(SPR_ORIGINALSHORE_START + 1);
    expect(SHORE_OFFSET_TO_SPRITE[2]).toBe(SPR_ORIGINALSHORE_START + 2);
    expect(SHORE_OFFSET_TO_SPRITE[3]).toBe(SPR_ORIGINALSHORE_START + 6);
    expect(SHORE_OFFSET_TO_SPRITE[4]).toBe(SPR_ORIGINALSHORE_START + 0);
    expect(SHORE_OFFSET_TO_SPRITE[6]).toBe(SPR_ORIGINALSHORE_START + 4);
    expect(SHORE_OFFSET_TO_SPRITE[8]).toBe(SPR_ORIGINALSHORE_START + 3);
    expect(SHORE_OFFSET_TO_SPRITE[9]).toBe(SPR_ORIGINALSHORE_START + 7);
    expect(SHORE_OFFSET_TO_SPRITE[12]).toBe(SPR_ORIGINALSHORE_START + 5);
  });

  it('the remaining offsets resolve into the flat-grass run', () => {
    // newgrf.cpp:1444-1457 (SHORE_REPLACE_ACTION_A block).
    expect(SHORE_OFFSET_TO_SPRITE[0]).toBe(SPR_FLAT_GRASS_TILE + 16);
    expect(SHORE_OFFSET_TO_SPRITE[5]).toBe(SPR_FLAT_GRASS_TILE + 17);
    expect(SHORE_OFFSET_TO_SPRITE[7]).toBe(SPR_FLAT_GRASS_TILE + 7);
    expect(SHORE_OFFSET_TO_SPRITE[10]).toBe(SPR_FLAT_GRASS_TILE + 15);
    expect(SHORE_OFFSET_TO_SPRITE[11]).toBe(SPR_FLAT_GRASS_TILE + 11);
    expect(SHORE_OFFSET_TO_SPRITE[13]).toBe(SPR_FLAT_GRASS_TILE + 13);
    expect(SHORE_OFFSET_TO_SPRITE[14]).toBe(SPR_FLAT_GRASS_TILE + 14);
    expect(SHORE_OFFSET_TO_SPRITE[15]).toBe(SPR_FLAT_GRASS_TILE + 18);
    expect(SHORE_OFFSET_TO_SPRITE[16]).toBe(SPR_FLAT_GRASS_TILE + 5);
    expect(SHORE_OFFSET_TO_SPRITE[17]).toBe(SPR_FLAT_GRASS_TILE + 10);
  });

  it('sloped coast tiles pick their mapped shore sprite', () => {
    // Slope.W = 1 -> table[1] = 1 -> ORIGINALSHORE + 1 = 4063.
    expect(waterSprite(Slope.W)).toBe(4063);
    // Slope.S = 2 -> offset 2 -> 4064.
    expect(waterSprite(Slope.S)).toBe(4064);
    // Slope 27 -> offset 5 -> SPR_FLAT_GRASS_TILE + 17 = 3998.
    expect(waterSprite(27)).toBe(SPR_FLAT_GRASS_TILE + 17);
  });

  it('slopes with no shore sprite fall back to flat water', () => {
    // Table holes: upstream asserts these never reach DrawShoreTile.
    expect(TILEH_TO_SHORESPRITE[15]).toBe(0);
    expect(waterSprite(15)).toBe(SPR_FLAT_WATER_TILE);
    expect(waterSprite(20)).toBe(SPR_FLAT_WATER_TILE);
  });

  it('every non-hole shore sprite lands in a real base-set range', () => {
    for (let s = 1; s < 32; s++) {
      const off = TILEH_TO_SHORESPRITE[s]!;
      if (off === 0) continue;
      const spr = waterSprite(s);
      // Either the legacy shore run (4062-4069) or the flat-grass run (3981+).
      const legacy = spr >= SPR_ORIGINALSHORE_START && spr <= SPR_ORIGINALSHORE_START + 7;
      const grass = spr >= SPR_FLAT_GRASS_TILE && spr <= SPR_FLAT_GRASS_TILE + 18;
      expect(legacy || grass, `slope ${s} -> ${spr}`).toBe(true);
    }
  });
});
