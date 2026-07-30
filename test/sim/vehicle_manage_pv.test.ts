/**
 * pV — vehicle-management commands (spec docs/spec/35-vehicle-management.md).
 *
 * Oracle fixtures for the pure logic (name validity, service-interval clamp +
 * defaults, refit masks, refit cost) plus manager-level behaviour for rename,
 * service interval, refit, reverse, turn, mass start/stop and depot sell-all.
 * Every path is command-created ⇒ the determinism corpus is byte-identical.
 */

import { beforeEach, describe, expect, it } from 'vitest';
import { Simulation } from '../../src/sim/simulation';
import { Train, TrainManager, TrainState, resetTrainIds } from '../../src/sim/train';
import { Prices } from '../../src/sim/prices';
import { RoadVehicle, RvState, makeRoadDepot, resetRvIds } from '../../src/sim/road';
import { Ship, VState, resetWaterAirIds } from '../../src/sim/watervehicles';
import { RAIL_ENGINES, RailVehType } from '../../src/sim/data/rail_engines';
import { ROAD_ENGINES } from '../../src/sim/data/road_engines';
import { SHIP_ENGINES } from '../../src/sim/data/water_air_engines';
import { makeRailDepot, RailType } from '../../src/sim/rail';
import { AccelModel } from '../../src/sim/train_physics';
import {
  changeServiceInterval, isValidVehicleName, refitCost, refitCostFactor, refitMask,
  serviceIntervalClamped, DEF_SERVINT_DAYS, MAX_SERVINT_DAYS, MAX_SERVINT_PERCENT,
  MIN_SERVINT_DAYS, MIN_SERVINT_PERCENT,
} from '../../src/sim/vehicle_manage';

beforeEach(() => { resetTrainIds(); resetRvIds(); resetWaterAirIds(); });

const LOCO = RAIL_ENGINES.find((e) => e.vehType !== RailVehType.Wagon)!;
const WAGON = RAIL_ENGINES.find((e) => e.vehType === RailVehType.Wagon && e.cargo === 'coal')!;

/* ------------------------------------------------------------------ names */

describe('pV names (CmdRenameVehicle, vehicle_cmd.cpp:1078)', () => {
  it('empty name is always legal (reset to default)', () => {
    expect(isValidVehicleName('', ['Express'])).toBe(true);
  });

  it('rejects names at or over MAX_LENGTH_VEHICLE_NAME_CHARS (32)', () => {
    expect(isValidVehicleName('a'.repeat(31), [])).toBe(true);
    expect(isValidVehicleName('a'.repeat(32), [])).toBe(false);
    expect(isValidVehicleName('a'.repeat(40), [])).toBe(false);
  });

  it('counts code points, not UTF-16 units (Utf8StringLength)', () => {
    // 20 astral code points = 40 UTF-16 units, still under the 32 code-point cap.
    expect(isValidVehicleName('\u{1F682}'.repeat(20), [])).toBe(true);
    expect(isValidVehicleName('\u{1F682}'.repeat(32), [])).toBe(false);
  });

  it('rejects duplicates (IsUniqueVehicleName)', () => {
    expect(isValidVehicleName('Express', ['Local', 'Express'])).toBe(false);
    expect(isValidVehicleName('Express', ['Local'])).toBe(true);
  });

  it('renameTrain enforces uniqueness across the fleet and allows reset', () => {
    const sim = new Simulation(1);
    const tm = sim.state.trainManager;
    const a = new Train(0); a.addPart(LOCO); tm.trains.set(a.id, a);
    const b = new Train(0); b.addPart(LOCO); tm.trains.set(b.id, b);

    expect(tm.renameTrain(a.id, 'Express')).toBe(true);
    expect(a.name).toBe('Express');
    expect(tm.renameTrain(b.id, 'Express')).toBe(false); // duplicate
    expect(b.name).toBe('');
    expect(tm.renameTrain(a.id, 'Express')).toBe(true); // renaming to its own name is fine
    expect(tm.renameTrain(a.id, '')).toBe(true); // reset
    expect(a.name).toBe('');
    expect(tm.renameTrain(b.id, 'Express')).toBe(true); // now free
  });
});

/* --------------------------------------------------------- service interval */

describe('pV service interval (CmdChangeServiceInt, vehicle_cmd.cpp:1116)', () => {
  it('clamps to the upstream day/percent ranges (order_cmd.cpp:1865)', () => {
    expect(serviceIntervalClamped(1, false)).toBe(MIN_SERVINT_DAYS); // 30
    expect(serviceIntervalClamped(5000, false)).toBe(MAX_SERVINT_DAYS); // 800
    expect(serviceIntervalClamped(150, false)).toBe(150);
    expect(serviceIntervalClamped(1, true)).toBe(MIN_SERVINT_PERCENT); // 5
    expect(serviceIntervalClamped(99, true)).toBe(MAX_SERVINT_PERCENT); // 90
    expect(serviceIntervalClamped(50, true)).toBe(50);
  });

  it('custom values outside the range are rejected, not clamped', () => {
    expect(changeServiceInterval('train', 150, true, false)).toEqual(
      { interval: 150, isCustom: true, isPercent: false },
    );
    expect(changeServiceInterval('train', 10, true, false)).toBeNull(); // below MIN_SERVINT_DAYS
    expect(changeServiceInterval('train', 900, true, false)).toBeNull(); // above MAX
    expect(changeServiceInterval('train', 3, true, true)).toBeNull(); // below MIN percent
  });

  it('non-custom installs the per-type company default (order_func.h:29-32)', () => {
    expect(changeServiceInterval('train', 999, false, false)).toEqual(
      { interval: DEF_SERVINT_DAYS.train, isCustom: false, isPercent: false },
    );
    expect(DEF_SERVINT_DAYS).toEqual({ train: 150, road: 150, ship: 360, air: 100 });
    // The passed value is ignored on the non-custom path — never an error.
    expect(changeServiceInterval('air', 1, false, false)!.interval).toBe(100);
    expect(changeServiceInterval('ship', 1, false, false)!.interval).toBe(360);
  });

  it('non-custom inherits the company is-percent setting', () => {
    expect(changeServiceInterval('road', 0, false, true, true)!.isPercent).toBe(true);
    expect(changeServiceInterval('road', 0, false, true, false)!.isPercent).toBe(false);
  });

  it('managers store the interval per vehicle kind', () => {
    const sim = new Simulation(1);
    const t = new Train(0); t.addPart(LOCO);
    sim.state.trainManager.trains.set(t.id, t);
    expect(sim.state.trainManager.setServiceInterval(t.id, 200, true, false)).toBe(true);
    expect(t.serviceInterval).toBe(200);
    expect(t.servintIsCustom).toBe(true);
    expect(sim.state.trainManager.setServiceInterval(t.id, 5, true, false)).toBe(false);
    expect(t.serviceInterval).toBe(200); // rejected: unchanged

    const rv = new RoadVehicle(ROAD_ENGINES[0]!, 0);
    sim.state.roadVehicles.vehicles.set(rv.id, rv);
    sim.state.roadVehicles.setServiceInterval(rv.id, 0, false, false);
    expect(rv.serviceInterval).toBe(150);

    const ship = new Ship(SHIP_ENGINES[0]!, 0);
    sim.state.waterAir.ships.set(ship.id, ship);
    sim.state.waterAir.setShipServiceInterval(ship.id, 0, false, false);
    expect(ship.serviceInterval).toBe(360);
  });
});

/* ------------------------------------------------------------ refit masks */

describe('pV refit masks (CalculateRefitMasks, newgrf.cpp:647-770)', () => {
  it('a train engine takes every class except the excluded ones', () => {
    const mask = refitMask({ kind: 'trainEngine' });
    // allowed = Passengers|Mail|Armoured|Express|Bulk|PieceGoods|Liquid (:726)
    expect(mask).toContain('passengers');
    expect(mask).toContain('coal'); // Bulk
    expect(mask).toContain('oil'); // Liquid
    expect(mask).toContain('goods'); // Express
    expect(mask).toContain('valuables'); // Armoured
    expect(mask).toContain('mail');
  });

  it('aircraft take light cargoes only (no Liquid) (:694)', () => {
    const mask = refitMask({ kind: 'aircraft' });
    expect(mask).toEqual(expect.arrayContaining(['passengers', 'mail', 'goods', 'valuables']));
    expect(mask).not.toContain('oil'); // Liquid disallowed
    expect(mask).not.toContain('coal'); // Bulk not allowed
  });

  it('ships split into ferry / tanker / cargo ship (:699-721)', () => {
    expect(refitMask({ kind: 'ship', defaultCargo: 'passengers' })).toEqual(['passengers']);
    expect(refitMask({ kind: 'ship', defaultCargo: 'oil' })).toEqual(['oil']);
    const cargoShip = refitMask({ kind: 'ship', defaultCargo: 'goods' });
    expect(cargoShip).toEqual(expect.arrayContaining(['coal', 'goods', 'wood', 'mail', 'valuables']));
    expect(cargoShip).not.toContain('oil'); // Liquid disallowed
    expect(cargoShip).not.toContain('passengers'); // Passengers disallowed
  });

  it('wagons/RVs keep only their own default cargo (ctt_exclude_mask, :739+:746)', () => {
    // "All original cargoes have specialised vehicles, so exclude them" — with
    // the engine's own default cargo cleared from the exclusion.
    expect(refitMask({ kind: 'wagonOrRoad', defaultCargo: 'coal' })).toEqual(['coal']);
    expect(refitMask({ kind: 'wagonOrRoad', defaultCargo: 'passengers' })).toEqual(['passengers']);
    expect(refitMask({ kind: 'wagonOrRoad', defaultCargo: 'goods' })).toEqual(['goods']);
  });

  it('an unknown default cargo yields no refit options', () => {
    expect(refitMask({ kind: 'wagonOrRoad', defaultCargo: 'unobtanium' })).toEqual([]);
  });
});

describe('pV refit cost (GetRefitCost, vehicle_cmd.cpp:305-340)', () => {
  it('refitting to the cargo already carried is free (:293)', () => {
    expect(refitCostFactor(20, 'coal', 'coal')).toBe(0);
    expect(refitCostFactor(20, 'coal', 'oil')).toBe(20);
  });

  it('cost = (price * factor) >> 10, with the train factor doubled first (:329)', () => {
    expect(refitCost(1024, 1, false)).toBe(1); // 1024*1 >> 10
    expect(refitCost(1024, 1, true)).toBe(2); // factor <<= 1 first
    expect(refitCost(2048, 3, false)).toBe(6);
    expect(refitCost(1024, 0, true)).toBe(0);
    expect(refitCost(1024, -2, false)).toBe(-2); // negative factor branch (:336)
  });

  it('the original roster has refit_cost 0 ⇒ every stock refit is free', () => {
    expect(refitCost(999999, refitCostFactor(0, 'coal', 'oil'), true)).toBe(0);
  });
});

/* ---------------------------------------------------------------- refit */

describe('pV refit (CmdRefitVehicle, vehicle_cmd.cpp:493)', () => {
  function depotSim(): { sim: Simulation; depot: number } {
    const sim = new Simulation(1);
    const depot = sim.state.map.tileXY(5, 5);
    makeRailDepot(sim.state.map, depot, 1, 0, RailType.Rail);
    return { sim, depot };
  }

  it('refits the consist and empties the cargo aboard', () => {
    const { sim, depot } = depotSim();
    const tm = sim.state.trainManager;
    const b = tm.buyVehicle(depot, LOCO.id);
    tm.buyVehicle(depot, WAGON.id, b.trainId);
    const train = tm.trains.get(b.trainId!)!;
    train.cargo = [{ type: 'coal', amount: 10, sourceStation: 1, loadTick: 0 }];

    // The coal wagon can only be refitted to coal; the loco (capacity 0) is
    // skipped entirely, so a cross-cargo refit finds nothing to do.
    expect(tm.refitTrain(train.id, 'oil').ok).toBe(false);

    const res = tm.refitTrain(train.id, 'coal');
    expect(res.ok).toBe(true);
    expect(res.cost).toBe(0); // stock roster refit_cost 0
    expect(res.capacity).toBe(WAGON.capacity);
    expect(train.cargo).toEqual([]); // emptied
    expect(train.parts.find((p) => p.spec.capacity > 0)!.refitCargo).toBe('coal');
  });

  it('rejects a train that is not stopped in a depot (:516-521)', () => {
    const { sim, depot } = depotSim();
    const tm = sim.state.trainManager;
    const b = tm.buyVehicle(depot, LOCO.id);
    tm.buyVehicle(depot, WAGON.id, b.trainId);
    const train = tm.trains.get(b.trainId!)!;
    train.state = TrainState.Moving;
    expect(tm.refitTrain(train.id, 'coal').ok).toBe(false);
  });

  it('an RV refits only inside a depot, and only within its class mask', () => {
    const sim = new Simulation(1);
    const depot = sim.state.map.tileXY(4, 4);
    makeRoadDepot(sim.state.map, depot, 1, 0);
    const rm = sim.state.roadVehicles;
    const coalTruck = ROAD_ENGINES.find((e) => e.cargo === 'coal')!;
    const b = rm.buy(depot, coalTruck.id);
    const rv = rm.vehicles.get(b.rvId!)!;
    rv.cargoAmount = 5;

    expect(rm.refitRv(rv.id, 'oil').ok).toBe(false); // outside the mask
    const res = rm.refitRv(rv.id, 'coal');
    expect(res.ok).toBe(true);
    expect(rv.refitCargo).toBe('coal');
    expect(rv.cargoAmount).toBe(0);

    rv.state = RvState.Moving;
    expect(rm.refitRv(rv.id, 'coal').ok).toBe(false); // must be in a depot
  });

  it('a cargo ship refits across the cargo-ship class mask and carries the new cargo', () => {
    const sim = new Simulation(1);
    const wa = sim.state.waterAir;
    const cargoShip = SHIP_ENGINES.find((s) => s.cargo === 'goods')!;
    const ship = new Ship(cargoShip, 0);
    wa.ships.set(ship.id, ship);
    expect(ship.cargoType).toBe('goods');

    expect(wa.refitShip(ship.id, 'oil').ok).toBe(false); // Liquid disallowed
    expect(wa.refitShip(ship.id, 'coal').ok).toBe(true);
    expect(ship.cargoType).toBe('coal'); // the refit override wins over the spec
  });
});

/* --------------------------------------------------------------- reverse */

describe('pV reverse train (CmdReverseTrainDirection, train_cmd.cpp:2076)', () => {
  function movingTrain(sim: Simulation): Train {
    const t = new Train(0);
    t.addPart(LOCO);
    t.state = TrainState.Moving;
    t.path = [{ tile: 10, td: 0 }, { tile: 11, td: 0 }, { tile: 12, td: 0 }];
    t.headPiece = 1;
    sim.state.trainManager.trains.set(t.id, t);
    return t;
  }

  it('a stationary train flips immediately', () => {
    const sim = new Simulation(1);
    const t = movingTrain(sim);
    t.speed.curSpeed = 0;
    expect(sim.state.trainManager.reverseTrain(t.id)).toBe(true);
    expect(t.reversing).toBe(false);
    expect(t.headPiece).toBe(0);
    // ReverseTrainDirection flips the remainder ahead of the head (path[1..]).
    expect(t.path.map((p) => p.tile)).toEqual([12, 11]);
  });

  it('a moving train under realistic accel brakes first, then flips (:2129)', () => {
    const sim = new Simulation(1);
    const t = movingTrain(sim);
    t.speed.curSpeed = 100;
    expect(sim.state.trainManager.reverseTrain(t.id)).toBe(true);
    expect(t.reversing).toBe(true);
    expect(t.headPiece).toBe(1); // not flipped yet

    // Tick until it has braked to a stop and the flip fires.
    for (let i = 0; i < 5000 && t.reversing; i++) sim.state.trainManager.tick();
    expect(t.reversing).toBe(false);
    expect(t.speed.curSpeed).toBe(0);
    expect(t.headPiece).toBe(0);
  });

  it('the original accel model flips immediately even at speed', () => {
    const map = new Simulation(1).state.map;
    const tm = new TrainManager(map, new Prices(), AccelModel.Original);
    const t = new Train(0);
    t.addPart(LOCO);
    t.state = TrainState.Moving;
    t.path = [{ tile: 10, td: 0 }, { tile: 11, td: 0 }, { tile: 12, td: 0 }];
    t.headPiece = 1;
    t.speed.curSpeed = 100;
    tm.trains.set(t.id, t);
    expect(tm.reverseTrain(t.id)).toBe(true);
    expect(t.reversing).toBe(false);
    expect(t.speed.curSpeed).toBe(0);
  });

  it('rejects a crashed train (:2108)', () => {
    const sim = new Simulation(1);
    const t = movingTrain(sim);
    t.state = TrainState.Crashed;
    expect(sim.state.trainManager.reverseTrain(t.id)).toBe(false);
  });
});

/* ------------------------------------------------------------------ turn */

describe('pV turn road vehicle (CmdTurnRoadVeh, roadveh_cmd.cpp:362)', () => {
  function movingRv(sim: Simulation): RoadVehicle {
    const rv = new RoadVehicle(ROAD_ENGINES[0]!, 0);
    rv.state = RvState.Moving;
    // A long path so the RV is still under way when the countdown fires.
    rv.path = Array.from({ length: 40 }, (_, i) => 100 + i);
    rv.pathIdx = 2;
    sim.state.roadVehicles.vehicles.set(rv.id, rv);
    return rv;
  }

  it('arms the 180-tick countdown, then flips the RV back the way it came (:386)', () => {
    const sim = new Simulation(1);
    const rm = sim.state.roadVehicles;
    const rv = movingRv(sim);
    expect(rm.turnRv(rv.id)).toBe(true);
    expect(rv.reverseCtr).toBe(180);

    for (let i = 0; i < 179; i++) rm.tick();
    expect(rv.reverseCtr).toBe(1); // not yet
    const reached = rv.path[rv.pathIdx]!;
    rm.tick(); // countdown hits 0 → the turn is applied
    expect(rv.reverseCtr).toBe(0);
    // The new path is the travelled prefix walked backwards: it starts where the
    // RV stood and ends at the tile it originally set out from.
    expect(rv.path[0]).toBe(reached);
    expect(rv.path[rv.path.length - 1]).toBe(100);
    expect(rv.path[1]!).toBe(reached - 1); // heading back down the tiles
    expect(rv.pathIdx).toBeLessThanOrEqual(1); // restarted at the head (movement resumes)
  });

  it('rejects a stopped, crashed, in-depot or loading RV (:373-379)', () => {
    const sim = new Simulation(1);
    const rm = sim.state.roadVehicles;
    const a = movingRv(sim); a.stopped = true;
    expect(rm.turnRv(a.id)).toBe(false);
    const b = movingRv(sim); b.crashed = true;
    expect(rm.turnRv(b.id)).toBe(false);
    const c = movingRv(sim); c.state = RvState.InDepot;
    expect(rm.turnRv(c.id)).toBe(false);
    const d = movingRv(sim); d.state = RvState.AtStop; // our "loading" state
    expect(rm.turnRv(d.id)).toBe(false);
  });
});

/* ------------------------------------------------------- mass + sell-all */

describe('pV mass start/stop (CmdMassStartStopVehicle, vehicle_cmd.cpp:666)', () => {
  it('only touches vehicles not already in the target state (:681)', () => {
    const sim = new Simulation(1);
    const rm = sim.state.roadVehicles;
    const a = new RoadVehicle(ROAD_ENGINES[0]!, 0); a.state = RvState.Moving;
    const b = new RoadVehicle(ROAD_ENGINES[0]!, 0); b.state = RvState.Moving; b.stopped = true;
    rm.vehicles.set(a.id, a); rm.vehicles.set(b.id, b);

    expect(rm.massStartStop(false)).toBe(1); // only `a` was running
    expect(a.stopped).toBe(true);
    expect(rm.massStartStop(false)).toBe(0); // idempotent
    expect(rm.massStartStop(true)).toBe(2); // both restart
    expect(a.stopped).toBe(false);
    expect(b.stopped).toBe(false);
  });

  it('depot mode only touches vehicles sitting in that depot (:683)', () => {
    const sim = new Simulation(1);
    const tm = sim.state.trainManager;
    const d1 = sim.state.map.tileXY(5, 5);
    const d2 = sim.state.map.tileXY(6, 6);
    const a = new Train(d1); a.addPart(LOCO); a.orders = [{ type: 'goto_depot', tile: d1 }];
    const b = new Train(d2); b.addPart(LOCO); b.state = TrainState.Stopped;
    tm.trains.set(a.id, a); tm.trains.set(b.id, b);

    // Depot d2 holds nothing in-depot, so a start there touches nothing.
    expect(tm.massStartStop(true, d2)).toBe(0);
    expect(b.state).toBe(TrainState.Stopped);
    // Fleet-wide start reaches `b`.
    expect(tm.massStartStop(true)).toBeGreaterThan(0);
    expect(b.state).toBe(TrainState.Moving);
  });
});

describe('pV depot sell-all (CmdDepotSellAllVehicles, vehicle_cmd.cpp:700)', () => {
  it('sells every train in the depot and returns the summed refund', () => {
    const sim = new Simulation(1);
    const tm = sim.state.trainManager;
    const depot = sim.state.map.tileXY(5, 5);
    const other = sim.state.map.tileXY(9, 9);
    makeRailDepot(sim.state.map, depot, 1, 0, RailType.Rail);
    makeRailDepot(sim.state.map, other, 2, 0, RailType.Rail);
    tm.buyVehicle(depot, LOCO.id);
    tm.buyVehicle(depot, LOCO.id);
    tm.buyVehicle(other, LOCO.id);
    expect(tm.trains.size).toBe(3);

    const res = tm.depotSellAll(depot);
    expect(res.sold).toBe(2);
    expect(res.refund).toBeGreaterThan(0);
    expect(tm.trains.size).toBe(1); // the other depot's train survives
  });

  it('a non-depot tile sells nothing', () => {
    const sim = new Simulation(1);
    expect(sim.state.trainManager.depotSellAll(sim.state.map.tileXY(1, 1)))
      .toEqual({ refund: 0, sold: 0 });
  });

  it('sells road vehicles from a road depot and credits the company', () => {
    const sim = new Simulation(1);
    const depot = sim.state.map.tileXY(4, 4);
    makeRoadDepot(sim.state.map, depot, 1, 0);
    const rm = sim.state.roadVehicles;
    rm.buy(depot, ROAD_ENGINES[0]!.id);
    rm.buy(depot, ROAD_ENGINES[0]!.id);
    const before = sim.state.money;
    sim.commands.submit({ tick: 0, type: 'depot_sell_all', payload: { kind: 'road', tile: depot } });
    sim.commands.runTick(sim.state, 0);
    expect(rm.vehicles.size).toBe(0);
    expect(sim.state.money).toBeGreaterThan(before);
  });
});

/* -------------------------------------------------------------- commands */

describe('pV command surface (spec §8)', () => {
  it('routes rename / service-interval / refit / reverse / turn by kind', () => {
    const sim = new Simulation(1);
    const depot = sim.state.map.tileXY(5, 5);
    makeRailDepot(sim.state.map, depot, 1, 0, RailType.Rail);
    const tm = sim.state.trainManager;
    const b = tm.buyVehicle(depot, LOCO.id);
    tm.buyVehicle(depot, WAGON.id, b.trainId);
    const train = tm.trains.get(b.trainId!)!;

    const rv = new RoadVehicle(ROAD_ENGINES[0]!, 0);
    rv.state = RvState.Moving; rv.path = [1, 2, 3]; rv.pathIdx = 1;
    sim.state.roadVehicles.vehicles.set(rv.id, rv);

    const ship = new Ship(SHIP_ENGINES[0]!, 0);
    ship.state = VState.AtStop;
    sim.state.waterAir.ships.set(ship.id, ship);

    const cmds = [
      { type: 'vehicle_rename', payload: { kind: 'train', id: train.id, name: 'Express' } },
      { type: 'vehicle_rename', payload: { kind: 'road', id: rv.id, name: 'Bus 1' } },
      { type: 'vehicle_rename', payload: { kind: 'ship', id: ship.id, name: 'Ferry' } },
      { type: 'vehicle_service_int', payload: { kind: 'train', id: train.id, interval: 200, custom: 1, percent: 0 } },
      { type: 'vehicle_refit', payload: { kind: 'train', id: train.id, cargo: 'coal' } },
      { type: 'rv_turn', payload: { id: rv.id } },
      { type: 'train_reverse', payload: { id: train.id } },
    ];
    for (const c of cmds) sim.commands.submit({ tick: 0, ...c });
    sim.commands.runTick(sim.state, 0);

    expect(train.name).toBe('Express');
    expect(rv.name).toBe('Bus 1');
    expect(ship.name).toBe('Ferry');
    expect(train.serviceInterval).toBe(200);
    expect(train.parts.find((p) => p.spec.capacity > 0)!.refitCargo).toBe('coal');
    expect(rv.reverseCtr).toBe(180);
  });

  it('management commands leave the state hash untouched until one is issued', () => {
    const a = new Simulation(7);
    const b = new Simulation(7);
    for (let i = 0; i < 50; i++) { a.tick(); b.tick(); }
    expect(a.hash()).toBe(b.hash()); // baseline: identical runs

    // A rename changes the hash — the guarded field only joins once set.
    // (Same id in both sims: the id allocator is global, so reset between.)
    const t = new Train(0); t.addPart(LOCO);
    a.state.trainManager.trains.set(t.id, t);
    resetTrainIds();
    const t2 = new Train(0); t2.addPart(LOCO);
    b.state.trainManager.trains.set(t2.id, t2);
    expect(a.hash()).toBe(b.hash()); // an unnamed train hashes the same

    a.state.trainManager.renameTrain(t.id, 'Express');
    expect(a.hash()).not.toBe(b.hash());
    b.state.trainManager.renameTrain(t2.id, 'Express');
    expect(a.hash()).toBe(b.hash()); // same command ⇒ same hash (replay-safe)
  });
});
