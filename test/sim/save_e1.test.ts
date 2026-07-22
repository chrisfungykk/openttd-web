/**
 * E1 — save-completeness sweep. Persist the post-v5 subsystem fields that a
 * v5 save silently dropped: signs, owned land, HQ tile, airport layout types +
 * FSM flag, town layout + townBuildsEnabled. Round-trip must restore each; the
 * game hash stays identical (all of these are command-created / opt-in, out of
 * or unchanged by the replay corpus).
 */

import { beforeEach, describe, expect, it } from 'vitest';
import { Simulation } from '../../src/sim/simulation';
import { saveGame, loadGame } from '../../src/sim/save';
import { ClearGround, makeClear } from '../../src/sim/clear';
import { resetTrainIds } from '../../src/sim/train';
import { resetRvIds } from '../../src/sim/road';
import { resetWaterAirIds } from '../../src/sim/watervehicles';

beforeEach(() => { resetTrainIds(); resetRvIds(); resetWaterAirIds(); });

function fresh(): Simulation {
  const sim = new Simulation(0x5a1e, { mapSizeX: 128, mapSizeY: 128 });
  const m = sim.state.map;
  m.height.fill(2);
  for (let t = 0; t < m.size; t++) makeClear(m, t, ClearGround.Grass, 0);
  return sim;
}

describe('E1 save-completeness sweep', () => {
  it('signs round-trip (text + owner + id allocator)', () => {
    const sim = fresh();
    const s = sim.state;
    const a = s.signs.place(100, 'Alpha', 1);
    s.signs.place(200, 'Beta', 2);
    s.signs.rename(a.id, 'Alpha2');
    const loaded = loadGame(saveGame(sim)).state;
    expect(loaded.signs.list().map((x) => [x.tile, x.text, x.owner])).toEqual([
      [100, 'Alpha2', 1],
      [200, 'Beta', 2],
    ]);
    // Allocator continues past the loaded max (no id reuse).
    expect(loaded.signs.place(300, 'Gamma').id).toBe(3);
  });

  it('owned land round-trips per-company', () => {
    const sim = fresh();
    sim.state.land.purchase(500, 1);
    sim.state.land.purchase(501, 2);
    const loaded = loadGame(saveGame(sim)).state;
    expect(loaded.land.isOwned(500)).toBe(true);
    expect(loaded.land.ownerOf(501)).toBe(2);
    expect(loaded.land.count).toBe(2);
  });

  it('hqTile round-trips', () => {
    const sim = fresh();
    sim.state.hqTile = 4242;
    expect(loadGame(saveGame(sim)).state.hqTile).toBe(4242);
    // null default when unset (pre-v6 shape).
    const sim2 = fresh();
    expect(loadGame(saveGame(sim2)).state.hqTile).toBeNull();
  });

  it('airport layout type + FSM flag round-trip', () => {
    const sim = fresh();
    const wa = sim.state.waterAir;
    wa.airportFsmDepthEnabled = true;
    const built = wa.buildAirport(20, 90, 1); // City layout (type 1)
    expect(wa.airportType.get(built.stationId!)).toBe(1);
    const loaded = loadGame(saveGame(sim)).state.waterAir;
    expect(loaded.airportType.get(built.stationId!)).toBe(1);
    expect(loaded.airportFsmDepthEnabled).toBe(true);
  });

  it('town layout + townBuildsEnabled round-trip', () => {
    const sim = fresh();
    sim.state.townManager.enableTownBuilds();
    const town = [...sim.state.townManager.towns.values()][0];
    if (town) town.layout = 2;
    const loaded = loadGame(saveGame(sim)).state.townManager;
    expect(loaded.townBuildsEnabled).toBe(true);
    if (town) expect([...loaded.towns.values()][0]!.layout).toBe(2);
  });

  it('populated save stays hash-identical after a round-trip', () => {
    const sim = fresh();
    sim.state.signs.place(100, 'X', 1);
    sim.state.land.purchase(500, 1);
    sim.state.hqTile = 4242;
    sim.run(1000);
    const loaded = loadGame(saveGame(sim));
    expect(loaded.hash()).toBe(sim.hash());
  });
});
