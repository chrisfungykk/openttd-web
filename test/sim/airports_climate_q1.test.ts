/**
 * Q1 (spec 93 §4, §5) — the airport table renumbered to upstream's
 * `AirportTypes`, its save-load remap, and the per-climate engine roster.
 *
 * Expected values are `airport.h:28-44`, `table/airport_defaults.h:379-390`,
 * `landscape_type.h:16-22` and `engine.cpp:148`.
 */

import { describe, expect, it } from 'vitest';
import {
  AIRPORT_SPECS, LEGACY_AIRPORT_ID_REMAP, MAX_YEAR, SAVE_VERSION_AIRPORT_RENUMBER,
  airportCapacity, airportCatchment, availableAirports, isAirportAvailable,
  remapLegacyAirportId,
} from '../../src/sim/data/airports';
import { FTA_BY_TYPE, ftaFor } from '../../src/sim/airport_fta_move';
import {
  EngineLandscape, LANDSCAPE_BIT, engineInClimate, isEngineBuildable,
  type RenewEngine,
} from '../../src/sim/autoreplace';
import { SAVE_VERSION, saveGame, loadGame } from '../../src/sim/save';
import { Simulation } from '../../src/sim';
import { ClearGround, makeClear } from '../../src/sim/clear';
import { deflateSync, inflateSync, strFromU8, strToU8 } from 'fflate';

describe('§4 the airport table is upstream\'s ten, in upstream\'s order', () => {
  it('has all ten AirportTypes with their exact ids (airport.h:28-44)', () => {
    expect(AIRPORT_SPECS.map((s) => s.name)).toEqual([
      'Small', 'City', 'Heliport', 'Metropolitan', 'International',
      'Commuter', 'Helidepot', 'Intercontinental', 'Helistation', 'Oil rig',
    ]);
    // AT_HELIPORT is 2 and AT_METROPOLITAN is 3 — the pair B7 had swapped.
    expect(AIRPORT_SPECS[2]!.name).toBe('Heliport');
    expect(AIRPORT_SPECS[3]!.name).toBe('Metropolitan');
    AIRPORT_SPECS.forEach((s, i) => expect(s.id).toBe(i));
  });

  it('carries upstream\'s footprints (airport_defaults.h:379-390)', () => {
    const size = (i: number) => `${AIRPORT_SPECS[i]!.w}x${AIRPORT_SPECS[i]!.h}`;
    expect(size(0)).toBe('4x3'); // country
    expect(size(1)).toBe('6x6'); // city
    expect(size(2)).toBe('1x1'); // heliport
    expect(size(3)).toBe('6x6'); // metropolitan
    expect(size(4)).toBe('7x7'); // international
    expect(size(5)).toBe('5x4'); // commuter
    expect(size(6)).toBe('2x2'); // helidepot
    expect(size(7)).toBe('9x11'); // intercontinental
    expect(size(8)).toBe('4x2'); // helistation
    expect(size(9)).toBe('1x1'); // oil rig
  });

  it('carries upstream\'s catchment, noise and maintenance columns', () => {
    const s = AIRPORT_SPECS[4]!; // international
    expect(s.catchment).toBe(8);
    expect(s.noise).toBe(17);
    expect(s.maintenanceCost).toBe(42);
    const inter = AIRPORT_SPECS[7]!; // intercontinental — the extremes
    expect(inter.catchment).toBe(10);
    expect(inter.noise).toBe(25);
    expect(inter.maintenanceCost).toBe(72);
  });

  it('the country airfield is the only one with a closing year', () => {
    expect(AIRPORT_SPECS[0]!.maxYear).toBe(1959);
    for (const s of AIRPORT_SPECS.slice(1, 9)) expect(s.maxYear).toBe(MAX_YEAR);
  });

  it('the oil rig is not player-buildable (AS_GENERIC ... enabled = false)', () => {
    expect(AIRPORT_SPECS[9]!.playerBuildable).toBe(false);
    expect(isAirportAvailable(9, 2000)).toBe(false);
    expect(availableAirports(2000).map((s) => s.id)).not.toContain(9);
  });
});

describe('§4 availability by year (min_year / max_year)', () => {
  it('1930 offers only the country airfield', () => {
    expect(availableAirports(1930).map((s) => s.name)).toEqual(['Small']);
  });

  it('1960 has lost the country airfield and gained the city one', () => {
    const names = availableAirports(1960).map((s) => s.name);
    expect(names).not.toContain('Small'); // max_year 1959
    expect(names).toContain('City');
  });

  it('2010 offers every buildable type still in its window', () => {
    // Eight, not nine: the oil rig is never offered, and the country airfield
    // closed in 1959 — availability is a window, not a floor.
    expect(availableAirports(2010).map((s) => s.name)).toEqual([
      'City', 'Heliport', 'Metropolitan', 'International',
      'Commuter', 'Helidepot', 'Intercontinental', 'Helistation',
    ]);
  });

  it('the international airport does not exist in 1989', () => {
    expect(isAirportAvailable(4, 1989)).toBe(false);
    expect(isAirportAvailable(4, 1990)).toBe(true);
  });
});

describe('§4 the save-load remap', () => {
  it('is registered at the save version that renumbered', () => {
    expect(SAVE_VERSION_AIRPORT_RENUMBER).toBe(13);
    expect(SAVE_VERSION).toBeGreaterThanOrEqual(SAVE_VERSION_AIRPORT_RENUMBER);
  });

  it('maps every pre-Q1 id to the same *airport*, not the same number', () => {
    const oldNames = ['Small', 'City', 'Metropolitan', 'International', 'Commuter', 'Heliport', 'Helidepot'];
    oldNames.forEach((name, oldId) => {
      expect(AIRPORT_SPECS[remapLegacyAirportId(oldId)]!.name).toBe(name);
    });
  });

  it('the ids that actually move are 2, 3, 4 and 5', () => {
    expect(LEGACY_AIRPORT_ID_REMAP).toEqual([0, 1, 3, 4, 5, 2, 6]);
  });

  it('a saved Metropolitan stays 6x6 instead of shrinking to a 1x1 heliport', () => {
    // The concrete failure the remap exists to prevent.
    const remapped = AIRPORT_SPECS[remapLegacyAirportId(2)]!;
    expect(remapped.name).toBe('Metropolitan');
    expect([remapped.w, remapped.h]).toEqual([6, 6]);
  });

  it('an out-of-range legacy id falls back to the country airfield', () => {
    expect(remapLegacyAirportId(99)).toBe(0);
  });
});

describe('§4 the FTA table follows the renumber', () => {
  it('has one graph per airport type', () => {
    expect(FTA_BY_TYPE).toHaveLength(AIRPORT_SPECS.length);
  });

  it('the heliport and metropolitan graphs swapped with their ids', () => {
    // Heliport is a one-tile pad: its graph is much smaller than a 6x6
    // metropolitan's, which is how a mismatched pair would show up.
    expect(ftaFor(2).length).toBeLessThan(ftaFor(3).length);
  });

  it('the three new types resolve to a graph rather than falling back silently', () => {
    for (const id of [7, 8, 9]) expect(ftaFor(id).length).toBeGreaterThan(0);
    // Documented approximation: intercontinental borrows international's.
    expect(ftaFor(7)).toBe(ftaFor(4));
  });
});

describe('§4 capacity and catchment still key off the new ids', () => {
  it('the heliport has one parking spot and the international eight', () => {
    expect(airportCapacity(2)).toBe(1);
    expect(airportCapacity(4)).toBe(8);
  });

  it('catchment is clamped to MAX_CATCHMENT = 10', () => {
    expect(airportCatchment(7)).toBe(10);
    expect(airportCatchment(0)).toBe(4);
  });
});

describe('§5 the climate mask (engine.cpp:148)', () => {
  const engine = (climates?: number): RenewEngine => ({
    id: 1, type: 'train', introDate: 0, refitMask: [], defaultCargo: null,
    // `exactOptionalPropertyTypes` is on: an absent mask must be an absent
    // *key*, not a key holding undefined — which is also the distinction the
    // code under test relies on.
    ...(climates === undefined ? {} : { climates }),
  });

  it('bit order is the LandscapeType enum order (landscape_type.h:16-22)', () => {
    expect(LANDSCAPE_BIT['temperate']).toBe(EngineLandscape.Temperate);
    expect(LANDSCAPE_BIT['toyland']).toBe(3);
  });

  it('tests the bit for the landscape', () => {
    const temperateOnly = 1 << EngineLandscape.Temperate;
    expect(engineInClimate(temperateOnly, 'temperate')).toBe(true);
    expect(engineInClimate(temperateOnly, 'arctic')).toBe(false);
  });

  it('a multi-climate mask passes in each of its climates', () => {
    // `LandscapeTypes({A,S})` — MJS 250, engines.h:108
    const arcticTropic = (1 << EngineLandscape.Arctic) | (1 << EngineLandscape.Tropic);
    expect(engineInClimate(arcticTropic, 'arctic')).toBe(true);
    expect(engineInClimate(arcticTropic, 'tropic')).toBe(true);
    expect(engineInClimate(arcticTropic, 'temperate')).toBe(false);
    expect(engineInClimate(arcticTropic, 'toyland')).toBe(false);
  });

  it('an unknown mask means "we do not know", not "available nowhere"', () => {
    expect(engineInClimate(undefined, 'toyland')).toBe(true);
  });

  it('an unrecognised landscape name gates nothing', () => {
    expect(engineInClimate(1 << EngineLandscape.Temperate, 'mars')).toBe(true);
  });

  it('isEngineBuildable ignores climate unless a landscape is passed', () => {
    const toylandOnly = engine(1 << EngineLandscape.Toyland);
    // The opt-in: omitting the landscape is exactly pre-Q1 behaviour.
    expect(isEngineBuildable(toylandOnly, 'train', 0)).toBe(true);
    expect(isEngineBuildable(toylandOnly, 'train', 0, 'temperate')).toBe(false);
    expect(isEngineBuildable(toylandOnly, 'train', 0, 'toyland')).toBe(true);
  });

  it('the date and type gates still come first', () => {
    const e = engine(0xf); // every climate
    expect(isEngineBuildable({ ...e, introDate: 100 }, 'train', 99, 'temperate')).toBe(false);
    expect(isEngineBuildable(e, 'road', 0, 'temperate')).toBe(false);
  });
});

describe('§4 the remap fires on a real pre-v13 save', () => {
  it('a saved Metropolitan (old id 2) loads as Metropolitan, not Heliport', () => {
    const sim = new Simulation(1);
    const m = sim.state.map;
    m.height.fill(2);
    for (let t = 0; t < m.size; t++) makeClear(m, t, ClearGround.Grass, 0);
    sim.state.money = 50_000_000;
    // Build with the *new* metropolitan id, then rewrite the save to look like
    // a pre-v13 file that stored the old id for the same airport.
    const res = sim.state.waterAir.buildAirport(11, 11, 3);
    const id = res.stationId!;
    expect(sim.state.waterAir.airportType.get(id)).toBe(3);

    const blob = saveGame(sim);
    const data = JSON.parse(strFromU8(inflateSync(blob))) as Record<string, unknown>;
    data['version'] = 12;
    const meta = data['waterAirMeta'] as Record<string, unknown>;
    meta['airportType'] = [[id, 2]]; // B7's id for Metropolitan
    const rewritten = deflateSync(strToU8(JSON.stringify(data)));

    const sim2 = loadGame(rewritten);
    expect(sim2.state.waterAir.airportType.get(id)).toBe(3);
    expect(AIRPORT_SPECS[sim2.state.waterAir.airportType.get(id)!]!.name).toBe('Metropolitan');
  });

  it('a v13 save is taken at face value — no double remap', () => {
    const sim = new Simulation(1);
    const m = sim.state.map;
    m.height.fill(2);
    for (let t = 0; t < m.size; t++) makeClear(m, t, ClearGround.Grass, 0);
    sim.state.money = 50_000_000;
    const id = sim.state.waterAir.buildAirport(11, 11, 2)!.stationId!; // Heliport
    const sim2 = loadGame(saveGame(sim));
    expect(sim2.state.waterAir.airportType.get(id)).toBe(2);
  });
});
