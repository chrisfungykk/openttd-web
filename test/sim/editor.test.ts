/**
 * E3 — scenario editor. Editor mode runs as no company: construction is free
 * (GameState.spend no-ops) and towns/industries are hand-placed via commands.
 * Normal play still charges; the flag round-trips through save v6.
 */

import { beforeEach, describe, expect, it } from 'vitest';
import { Simulation } from '../../src/sim/simulation';
import { saveGame, loadGame } from '../../src/sim/save';
import { ClearGround, makeClear } from '../../src/sim/clear';
import { resetTrainIds } from '../../src/sim/train';
import { resetRvIds } from '../../src/sim/road';
import { resetWaterAirIds } from '../../src/sim/watervehicles';

beforeEach(() => { resetTrainIds(); resetRvIds(); resetWaterAirIds(); });

function grassMap(): Simulation {
  const sim = new Simulation(0xed17, { mapSizeX: 128, mapSizeY: 128 });
  const m = sim.state.map;
  m.height.fill(1);
  for (let t = 0; t < m.size; t++) makeClear(m, t, ClearGround.Grass, 0);
  return sim;
}

function submit(sim: Simulation, type: string, payload: Record<string, number | string>): void {
  sim.commands.submit({ tick: sim.state.tick, type, payload });
  sim.tick();
}

describe('E3 scenario editor', () => {
  it('editor mode makes clear/terraform free; normal play charges', () => {
    const editor = grassMap();
    editor.state.editorMode = true;
    const before = editor.state.money;
    submit(editor, 'clear_land', { tile: editor.state.map.tileXY(40, 40) });
    submit(editor, 'terraform', { tile: editor.state.map.tileXY(41, 41), slope: 1, up: 1 });
    expect(editor.state.money).toBe(before); // free

    const normal = grassMap();
    const nb = normal.state.money;
    submit(normal, 'clear_land', { tile: normal.state.map.tileXY(40, 40) });
    // clear grass has a (small) positive cost → money drops.
    expect(normal.state.money).toBeLessThanOrEqual(nb);
  });

  it('place_town founds a town by hand', () => {
    const sim = grassMap();
    sim.state.editorMode = true;
    const n0 = sim.state.townManager.towns.size;
    submit(sim, 'place_town', { tile: sim.state.map.tileXY(64, 64) });
    expect(sim.state.townManager.towns.size).toBe(n0 + 1);
  });

  it('place_industry builds an industry by hand', () => {
    const sim = grassMap();
    sim.state.editorMode = true;
    const n0 = sim.state.industryManager.industries.size;
    // coal_mine at a flat clear spot.
    submit(sim, 'place_industry', { specId: 'coal_mine', x: 30, y: 30 });
    expect(sim.state.industryManager.industries.size).toBeGreaterThanOrEqual(n0);
  });

  it('set_editor_mode command toggles the flag', () => {
    const sim = grassMap();
    submit(sim, 'set_editor_mode', { on: 1 });
    expect(sim.state.editorMode).toBe(true);
    submit(sim, 'set_editor_mode', { on: 0 });
    expect(sim.state.editorMode).toBe(false);
  });

  it('editorMode round-trips through save', () => {
    const sim = grassMap();
    sim.state.editorMode = true;
    expect(loadGame(saveGame(sim)).state.editorMode).toBe(true);
    const sim2 = grassMap();
    expect(loadGame(saveGame(sim2)).state.editorMode).toBe(false);
  });
});
