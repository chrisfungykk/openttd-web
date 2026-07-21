/**
 * Town local authority: rating model + player actions (P10b). Inert by default
 * (no town_action issued) → determinism suite covers byte-identity.
 * Spec docs/spec/25-town-authority.md.
 */

import { beforeEach, describe, expect, it } from 'vitest';
import { Simulation } from '../../src/sim/simulation';
import { saveGame, loadGame } from '../../src/sim/save';
import { ClearGround, makeClear } from '../../src/sim/clear';
import { RailType } from '../../src/sim/rail';
import { Town } from '../../src/sim/town';
import {
  TownAction, clampTownRating, isActionAvailable,
  RATING_INITIAL, RATING_BRIBE_MAXIMUM,
} from '../../src/sim/town_authority';
import { resetTrainIds } from '../../src/sim/train';
import { resetRvIds } from '../../src/sim/road';

beforeEach(() => {
  resetTrainIds();
  resetRvIds();
});

function flatSim(seed = 0x2222): Simulation {
  const sim = new Simulation(seed, { mapSizeX: 128, mapSizeY: 128 });
  const s = sim.state;
  s.map.height.fill(2);
  for (let t = 0; t < s.map.size; t++) makeClear(s.map, t, ClearGround.Grass, 0);
  return sim;
}

describe('town authority (P10b)', () => {
  it('clampTownRating is a one-sided clamp toward max', () => {
    expect(clampTownRating(500, 200, 800)).toBe(700); // rises toward max
    expect(clampTownRating(700, 200, 800)).toBe(800); // capped at max
    expect(clampTownRating(900, 200, 800)).toBe(900); // above max, positive add: unchanged
    expect(clampTownRating(500, -300, -50)).toBe(200); // falls toward max
    expect(clampTownRating(-40, -300, -50)).toBe(-50); // drops, floored at max
    expect(clampTownRating(-60, -300, -50)).toBe(-60); // already below the floor: no-op
  });

  it('getRating defaults to RATING_INITIAL; action gates match upstream', () => {
    const sim = flatSim();
    const town = new Town(1, sim.state.map.tileXY(50, 50), 'Testville');
    sim.state.townManager.towns.set(1, town);
    expect(sim.state.townManager.getRating(town)).toBe(RATING_INITIAL);
    expect(isActionAvailable(TownAction.Bribe, RATING_BRIBE_MAXIMUM, 0)).toBe(false); // blocked ≥800
    expect(isActionAvailable(TownAction.Bribe, 700, 0)).toBe(true);
    expect(isActionAvailable(TownAction.BuyRights, 500, 12)).toBe(false); // rights already sold
    expect(isActionAvailable(TownAction.BuyRights, 500, 0)).toBe(true);
  });

  it('advertise raises station ratings around the town and charges the cost', () => {
    const sim = flatSim();
    const s = sim.state;
    const town = new Town(1, s.map.tileXY(50, 50), 'Testville');
    s.townManager.towns.set(1, town);
    const st = s.stationManager.build(50, 52, 0, 1, 3, RailType.Rail, true);
    const ge = s.stationManager.stations.get(st.stationId!)!.goods.get('passengers')!;
    ge.hasRating = true;
    ge.rating = 100;

    const cost = s.townManager.townActionCost(TownAction.AdvertiseSmall);
    const moneyBefore = s.money;
    sim.commands.submit({ tick: 0, type: 'town_action', payload: { town: 1, action: TownAction.AdvertiseSmall } });
    sim.run(1);
    expect(ge.rating).toBe(110); // +10 within radius
    expect(s.money).toBe(moneyBefore - cost);
  });

  it('build-statue, fund-buildings and buy-rights apply + monthly-decay their counters', () => {
    const sim = flatSim();
    const tm = sim.state.townManager;
    const town = new Town(1, sim.state.map.tileXY(50, 50), 'T');
    tm.towns.set(1, town);
    tm.doTownAction(town, TownAction.BuildStatue);
    tm.doTownAction(town, TownAction.FundBuildings);
    tm.doTownAction(town, TownAction.BuyRights);
    expect(town.statues.has(1)).toBe(true);
    expect(town.fundBuildingsMonths).toBe(3);
    expect(town.exclusiveCounter).toBe(12);
    expect(town.exclusivity).toBe(1);
    expect(isActionAvailable(TownAction.BuyRights, tm.getRating(town), town.exclusiveCounter)).toBe(false);
    tm.authorityMonthly();
    expect(town.fundBuildingsMonths).toBe(2);
    expect(town.exclusiveCounter).toBe(11);
  });

  it('bribe yields a deterministic success (+200) or caught (−50) outcome', () => {
    const outcome = (seed: number): number => {
      const sim = flatSim(seed);
      const town = new Town(1, sim.state.map.tileXY(50, 50), 'T');
      sim.state.townManager.towns.set(1, town);
      sim.state.townManager.doTownAction(town, TownAction.Bribe);
      return sim.state.townManager.getRating(town);
    };
    const r = outcome(0x2222);
    expect([700, -50]).toContain(r); // success 500+200, or caught → -50
    expect(outcome(0x2222)).toBe(r); // same seed → same outcome (deterministic RNG)
  });

  it('authority state round-trips through save', () => {
    const sim = flatSim();
    const tm = sim.state.townManager;
    const town = new Town(1, sim.state.map.tileXY(50, 50), 'T');
    tm.towns.set(1, town);
    tm.doTownAction(town, TownAction.FundBuildings);
    tm.doTownAction(town, TownAction.BuildStatue);
    tm.changeTownRating(town, 200, 800);
    const loaded = loadGame(saveGame(sim));
    const lt = loaded.state.townManager.towns.get(1)!;
    expect(lt.fundBuildingsMonths).toBe(3);
    expect(lt.statues.has(1)).toBe(true);
    expect(loaded.state.townManager.getRating(lt)).toBe(700);
  });
});
