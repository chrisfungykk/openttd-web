/**
 * Q8 (spec 99) — the scenario editor's remaining tools, and the scenario
 * save/play-from path.
 *
 * E3 already had editor mode, town and industry placement, free terraform and
 * the S6 decorations. What was missing was houses, rivers, a start year, and
 * the distinction between "a save made in the editor" and "a scenario".
 */

import { describe, expect, it } from 'vitest';
import { Simulation } from '../../src/sim';
import { ClearGround, getClearGround, makeClear } from '../../src/sim/clear';
import { TileType } from '../../src/sim/map';
import { WaterClass, getWaterClass } from '../../src/sim/water';
import { getHouseType, isHouseTile } from '../../src/sim/town';
import { isScenarioSave, loadGame, playScenario, saveGame } from '../../src/sim/save';

function editorSim(): Simulation {
  const sim = new Simulation(11);
  const m = sim.state.map;
  m.height.fill(2);
  for (let t = 0; t < m.size; t++) makeClear(m, t, ClearGround.Grass, 0);
  sim.state.money = 50_000_000;
  sim.commands.submit({ tick: 0, type: 'set_editor_mode', payload: { on: 1 } });
  sim.tick();
  return sim;
}

const submit = (sim: Simulation, type: string, payload: Record<string, number | string>): void => {
  sim.commands.submit({ tick: sim.state.tick, type, payload });
  sim.tick();
};

describe('§1 house placement', () => {
  it('attaches the house to the nearest town', () => {
    // A house with no town belongs to nothing that counts it — numHouses, the
    // population and the zone radius all read that link.
    const sim = editorSim();
    const m = sim.state.map;
    sim.state.townManager.foundTown(m.tileXY(20, 20));
    const town = [...sim.state.townManager.towns.values()][0]!;
    const before = town.numHouses;

    const tile = m.tileXY(24, 20);
    submit(sim, 'place_house', { tile, house: 0 });
    expect(isHouseTile(m, tile)).toBe(true);
    expect(getHouseType(m, tile)).toBe(0);
    expect(town.numHouses).toBe(before + 1);
    expect(town.population).toBeGreaterThan(0);
  });

  it('refuses when there is no town to attach to', () => {
    const sim = editorSim();
    const tile = sim.state.map.tileXY(20, 20);
    submit(sim, 'place_house', { tile, house: 0 });
    expect(isHouseTile(sim.state.map, tile)).toBe(false);
  });

  it('refuses outside editor mode', () => {
    const sim = editorSim();
    sim.state.townManager.foundTown(sim.state.map.tileXY(20, 20));
    submit(sim, 'set_editor_mode', { on: 0 });
    const tile = sim.state.map.tileXY(24, 20);
    submit(sim, 'place_house', { tile, house: 0 });
    expect(isHouseTile(sim.state.map, tile)).toBe(false);
  });

  it('refuses an occupied or unknown tile', () => {
    const sim = editorSim();
    const m = sim.state.map;
    sim.state.townManager.foundTown(m.tileXY(20, 20));
    const tile = m.tileXY(24, 20);
    submit(sim, 'place_house', { tile, house: 0 });
    // Second attempt on the same tile: it is a house now, not clear.
    const townHouses = [...sim.state.townManager.towns.values()][0]!.numHouses;
    submit(sim, 'place_house', { tile, house: 0 });
    expect([...sim.state.townManager.towns.values()][0]!.numHouses).toBe(townHouses);
    // An unknown house id places nothing.
    submit(sim, 'place_house', { tile: m.tileXY(26, 20), house: 9999 });
    expect(isHouseTile(m, m.tileXY(26, 20))).toBe(false);
  });
});

describe('§2 rivers', () => {
  it('paints WaterClass.River, not Canal', () => {
    // Not cosmetic: a canal is owned and can be charged for; a river is not.
    // The two look identical on screen and behave differently on removal.
    const sim = editorSim();
    const tile = sim.state.map.tileXY(30, 30);
    submit(sim, 'build_river', { tile });
    expect(sim.state.map.getTileType(tile)).toBe(TileType.Water);
    expect(getWaterClass(sim.state.map, tile)).toBe(WaterClass.River);
  });

  it('refuses outside editor mode', () => {
    const sim = editorSim();
    submit(sim, 'set_editor_mode', { on: 0 });
    const tile = sim.state.map.tileXY(30, 30);
    submit(sim, 'build_river', { tile });
    expect(sim.state.map.getTileType(tile)).toBe(TileType.Clear);
  });

  it('refuses a tile that is not clear', () => {
    const sim = editorSim();
    const m = sim.state.map;
    const tile = m.tileXY(30, 30);
    submit(sim, 'build_river', { tile });
    // Already water: a second paint is a no-op rather than a corruption.
    submit(sim, 'build_river', { tile });
    expect(getWaterClass(m, tile)).toBe(WaterClass.River);
  });
});

describe('§3 the start year', () => {
  it('moves the calendar', () => {
    const sim = editorSim();
    submit(sim, 'set_start_year', { year: 1850 });
    expect(sim.state.economy.year).toBe(1850);
    // The town manager tracks it too, since house availability reads the year.
    expect(sim.state.townManager.currentYear).toBe(1850);
  });

  it('rejects a year outside the sane range rather than corrupting the calendar', () => {
    const sim = editorSim();
    const before = sim.state.economy.year;
    submit(sim, 'set_start_year', { year: 0 });
    submit(sim, 'set_start_year', { year: 999999 });
    expect(sim.state.economy.year).toBe(before);
  });

  it('refuses outside editor mode', () => {
    const sim = editorSim();
    submit(sim, 'set_editor_mode', { on: 0 });
    const before = sim.state.economy.year;
    submit(sim, 'set_start_year', { year: 1850 });
    expect(sim.state.economy.year).toBe(before);
  });
});

describe('§4 scenario save and play-from', () => {
  it('an ordinary save is not a scenario', () => {
    const sim = editorSim();
    expect(isScenarioSave(saveGame(sim))).toBe(false);
  });

  it('a scenario save records the flag and the start year', () => {
    const sim = editorSim();
    submit(sim, 'set_start_year', { year: 1900 });
    sim.state.isScenario = true;
    const bytes = saveGame(sim);
    expect(isScenarioSave(bytes)).toBe(true);
    const loaded = loadGame(bytes);
    expect(loaded.state.isScenario).toBe(true);
    expect(loaded.state.economy.year).toBe(1900);
  });

  it('playing a scenario starts a game, not an editing session', () => {
    // The distinction the two flags exist for: `editorMode` says the editor is
    // open, `isScenario` says this file is a designed start.
    const sim = editorSim();
    submit(sim, 'set_start_year', { year: 1900 });
    sim.state.isScenario = true;
    sim.state.money = 12345; // the designer's session, not the player's start
    const bytes = saveGame(sim);

    const played = playScenario(bytes);
    expect(played.state.editorMode).toBe(false);
    expect(played.state.isScenario).toBe(false); // the result is a game
    expect(played.state.money).toBe(100000); // the standard opening position
    expect(played.state.economy.year).toBe(1900); // but the designer's year
  });

  it('the map survives play-from, which is the whole point', () => {
    const sim = editorSim();
    const m = sim.state.map;
    sim.state.townManager.foundTown(m.tileXY(20, 20));
    submit(sim, 'build_river', { tile: m.tileXY(30, 30) });
    sim.state.isScenario = true;

    const played = playScenario(saveGame(sim));
    expect(played.state.townManager.towns.size).toBe(1);
    expect(getWaterClass(played.state.map, m.tileXY(30, 30))).toBe(WaterClass.River);
  });

  it('a corrupt file is not mistaken for a scenario', () => {
    expect(isScenarioSave(new Uint8Array([1, 2, 3]))).toBe(false);
  });

  it('an ordinary save still loads as a resumed game', () => {
    const sim = editorSim();
    sim.state.money = 12345;
    const loaded = loadGame(saveGame(sim));
    expect(loaded.state.money).toBe(12345); // resumed, not restarted
  });
});

describe('§5 the editor stays free', () => {
  it('placement in the editor costs nothing', () => {
    const sim = editorSim();
    const before = sim.state.money;
    sim.state.townManager.foundTown(sim.state.map.tileXY(20, 20));
    submit(sim, 'place_house', { tile: sim.state.map.tileXY(24, 20), house: 0 });
    submit(sim, 'build_river', { tile: sim.state.map.tileXY(30, 30) });
    expect(sim.state.money).toBe(before);
  });

  it('a river tile is no longer clear ground', () => {
    const sim = editorSim();
    const tile = sim.state.map.tileXY(30, 30);
    expect(getClearGround(sim.state.map, tile)).toBe(ClearGround.Grass);
    submit(sim, 'build_river', { tile });
    expect(sim.state.map.getTileType(tile)).toBe(TileType.Water);
  });
});
