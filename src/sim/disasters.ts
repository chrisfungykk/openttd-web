/**
 * Disasters — K6. Deterministic scheduler + year-gated type selection (P17c,
 * unchanged) plus the eight disaster-vehicle state machines and the coal-mine
 * subsidence effect. Spec: docs/spec/84-disasters.md.
 * Upstream: ref/openttd @ 15.3, src/disaster_vehicle.cpp.
 *
 * Opt-in (§10 of the spec): `enabled` is false until a caller flips it on with
 * its own dedicated, salted `Randomizer` (mirrors
 * `IndustryManager.enableDynamicOpen`, src/sim/industry.ts). Disabled runs
 * never call `advanceDay`/`advanceTick` from the sim loop, so existing
 * fixtures are byte-identical. All randomness — delay rolls, disaster-type
 * pick, every FSM's targeting/direction/timing rolls — goes through the one
 * injected `Randomizer`; nothing here touches `Math.random` or the shared
 * game RNG.
 */

import { GameMap } from './map';
import { chance16I, Randomizer } from './random';

export interface DisasterType {
  name: string;
  minYear: number;
  maxYear: number;
}

/** disaster_vehicle.cpp:915-924. */
export const DISASTER_TYPES: readonly DisasterType[] = [
  { name: 'zeppeliner', minYear: 1930, maxYear: 1955 },
  { name: 'smallUfo', minYear: 1940, maxYear: 1970 },
  { name: 'airplane', minYear: 1960, maxYear: 1990 },
  { name: 'helicopter', minYear: 1970, maxYear: 2000 },
  { name: 'bigUfo', minYear: 2000, maxYear: 2100 },
  { name: 'smallSubmarine', minYear: 1940, maxYear: 1965 },
  { name: 'bigSubmarine', minYear: 1975, maxYear: 2010 },
  { name: 'coalMine', minYear: 1950, maxYear: 1985 },
];

/** Base of the disaster delay (disaster_vehicle.cpp:944). */
export const DISASTER_DELAY_BASE = 730;

/** Types available in a given year (minYear ≤ year < maxYear). */
export function availableDisasters(year: number): DisasterType[] {
  return DISASTER_TYPES.filter((d) => year >= d.minYear && year < d.maxYear);
}

/**
 * Coal-mine subsidence selection (disaster_vehicle.cpp:885-895): pick a subsidence-capable
 * industry + a diagonal direction. The 30-tile crater clear is applied by the caller.
 */
export function pickSubsidence(
  candidates: readonly number[],
  rng: Randomizer,
): { industryId: number; dir: number } | null {
  const index = rng.next() & 0xf; // GB(Random(), 0, 4)
  const dir = rng.next() & 0x3; // GB(Random(), 0, 2)
  if (candidates.length === 0) return null;
  return { industryId: candidates[index % candidates.length]!, dir };
}

// --- K6: live disaster vehicles -------------------------------------------

/** Which `IndustryBehaviour` an aircraft disaster hunts (industrytype.h:59-79). */
export type AttackBehaviour = 'airplane' | 'chopper';

/**
 * Delegate object the caller (state.ts) supplies so this module never needs
 * to import industry.ts/road.ts/train.ts/town.ts/watervehicles.ts directly —
 * the same decoupling shape as the RvHooks/industryManager.onOpen pattern
 * already used elsewhere in src/sim. See spec §5-§9 for exactly what each
 * hook mirrors upstream.
 */
export interface DisasterHooks {
  /** First AT_SMALL/AT_LARGE airport tile found, if any (:739-744). */
  findAirportTile: () => number | undefined;
  isWaterTile: (tile: number) => boolean;
  /** MP_CLEAR / MP_TREES only — the two tile types DisasterClearSquare
   *  actually rewrites in this port (spec §9). */
  isClearOrTreesTile: (tile: number) => boolean;
  clearTile: (tile: number) => void;
  /** Non-crashed road vehicles, for the small-UFO target draw (§4). */
  listRoadVehicles: () => Array<{ id: number; tile: number }>;
  /** Current tile of a road vehicle, or undefined if it's gone/crashed. */
  roadVehicleTile: (id: number) => number | undefined;
  /** Crash a road vehicle; `randomDraw` is this module's own RNG output, so
   *  the victims formula (road.ts) still only ever consumes the disaster's
   *  dedicated stream. Undefined = already gone/crashed (no-op). */
  crashRoadVehicle: (id: number, randomDraw: number) => { tile: number; victims: number } | undefined;
  /** Radius breakdown on ground vehicles (road-vehicle side only — §6/§12). */
  breakdownRoadVehiclesNear: (tile: number, radiusTiles: number) => void;
  /** Reservoir-sample one industry with the given behaviour (:778-783 /
   *  :804-809). `chanceHalf` must be called once per candidate after the
   *  first — implemented here as `chance16I(1,2,...)` off this module's own
   *  rng, so the hook itself draws no randomness. */
  pickBehaviourIndustry: (
    behaviour: AttackBehaviour,
    chanceHalf: () => boolean,
  ) => { id: number; tile: number } | undefined;
  /** Does `tile` carry a still-existing industry with this behaviour? (the
   *  per-tick MP_INDUSTRY scan, :474-489). */
  industryAtTile: (tile: number, behaviour: AttackBehaviour) => number | undefined;
  /** The industry's town (news ref). Also doubles as the existence probe for
   *  ReleaseDisastersTargetingIndustry (:966-975): undefined ⇒ the industry
   *  is gone, since every live industry in this sim has a town. */
  industryTownId: (industryId: number) => number | undefined;
  /** Tiles of trains eligible as a Big-UFO landing target (front engine,
   *  human-owned-equivalent, plain rail, not crashed — :591-596). Filtering
   *  lives in state.ts since train.ts is out of scope to extend here. */
  listBigUfoTargets: () => number[];
  closestTownId: (tile: number) => number | undefined;
  /** CanSubsidence industries (coal mines), for the coal-mine effect (§8). */
  listSubsidenceCandidates: () => Array<{ industryId: number; tile: number }>;
  raiseNews: (ref: number | undefined, text: string) => void;
}

const AXIS_STEPS: ReadonlyArray<readonly [number, number]> = [
  [1, 0], // 0 = East
  [0, 1], // 1 = South
  [-1, 0], // 2 = West
  [0, -1], // 3 = North
];

/** Step one tile from `from` toward `to`, closing the larger axis delta first
 *  (ties toward X) — the tile-granular replacement for upstream's diagonal
 *  pixel interpolation (spec §2). */
function stepToward(map: GameMap, from: number, to: number): number {
  const fx = map.tileX(from);
  const fy = map.tileY(from);
  const tx = map.tileX(to);
  const ty = map.tileY(to);
  const dx = tx - fx;
  const dy = ty - fy;
  if (dx === 0 && dy === 0) return from;
  let nx = fx;
  let ny = fy;
  if (Math.abs(dx) >= Math.abs(dy) && dx !== 0) nx += Math.sign(dx);
  else if (dy !== 0) ny += Math.sign(dy);
  if (!map.isValidXY(nx, ny)) return from;
  return map.tileXY(nx, ny);
}

/** disaster_vehicle.cpp:59-90, restricted to the two tile types this port
 *  actually rewrites (spec §9). */
function disasterClearSquare(tile: number, hooks: DisasterHooks): void {
  if (hooks.isClearOrTreesTile(tile)) hooks.clearTile(tile);
}

/** disaster_vehicle.cpp:897-901: walk `step` for up to 30 tiles, stopping at
 *  the map edge. */
function clearLine(map: GameMap, start: number, dir: number, hooks: DisasterHooks): void {
  const [ddx, ddy] = AXIS_STEPS[dir]!;
  let x = map.tileX(start);
  let y = map.tileY(start);
  for (let n = 0; n < 30; n++) {
    disasterClearSquare(map.tileXY(x, y), hooks);
    x += ddx;
    y += ddy;
    if (!map.isValidXY(x, y)) break;
  }
}

/** disaster_vehicle.cpp:659-664: a 6x6 block, dx/dy each -3..2. */
function clearBlock(map: GameMap, centre: number, hooks: DisasterHooks): void {
  const cx = map.tileX(centre);
  const cy = map.tileY(centre);
  for (let dy = -3; dy < 3; dy++) {
    for (let dx = -3; dx < 3; dx++) {
      const x = cx + dx;
      const y = cy + dy;
      if (map.isValidXY(x, y)) disasterClearSquare(map.tileXY(x, y), hooks);
    }
  }
}

export enum DisasterVehicleKind {
  Zeppeliner = 'zeppeliner',
  SmallUfo = 'smallUfo',
  Airplane = 'airplane',
  Helicopter = 'helicopter',
  BigUfo = 'bigUfo',
  BigUfoDestroyer = 'bigUfoDestroyer',
  SmallSubmarine = 'smallSubmarine',
  BigSubmarine = 'bigSubmarine',
}

/** Zeppeliner states. */
const ZEP_FLYING = 0;
const ZEP_CRASHED = 1;
/** Small-UFO / Big-UFO states. */
const UFO_WANDER = 0;
const UFO_HOMING = 1;
const UFO_AFTERMATH = 2;
const BIG_UFO_LANDED = 3;
/** Aircraft (airplane/helicopter) states. */
const AC_FLYING = 0;
const AC_ATTACKING = 1;
const AC_AFTERMATH = 2;

/** Cosmetic hold lengths, compressed from upstream's per-tick sprite-timed
 *  values — see spec §2. Not oracle-pinned; only the state *shape* matters. */
const ZEPPELINER_AFTERMATH_TICKS = 8;
const SMALL_UFO_AFTERMATH_TICKS = 6;
const AIRCRAFT_ATTACK_HOLD_TICKS = 4;
const SUBMARINE_LIFETIME_TICKS = 200;
/** disaster_vehicle.cpp:331-334/585-588: wander this many arrivals-at-a-
 *  reroll before locking a target. Kept exact — it's a count, not a timer. */
const WANDER_REROLL_LIMIT = 6;
/** disaster_vehicle.cpp:558: 12-tile breakdown radius on Big-UFO landing. */
const BIG_UFO_BREAKDOWN_RADIUS = 12;

export interface DisasterVehicle {
  readonly id: number;
  kind: DisasterVehicleKind;
  tile: number;
  /** Axis direction index into AXIS_STEPS; flavour/movement only. */
  dir: number;
  state: number;
  age: number;
  /** Wander target / locked target tile, meaning depends on kind+state. */
  destTile: number;
  /** Small UFO: targeted road vehicle id. Big-UFO-Destroyer: targeted
   *  disaster-vehicle id (the Big UFO it's chasing). */
  targetId?: number;
  /** Airplane/Helicopter: the industry id locked onto, once attacking. */
  targetIndustryId?: number;
}

export interface DisasterManagerSave {
  delay: number;
  enabled: boolean;
  rngState: readonly [number, number];
  nextVehicleId: number;
  vehicles: Array<{
    id: number;
    kind: DisasterVehicleKind;
    tile: number;
    dir: number;
    state: number;
    age: number;
    destTile: number;
    targetId?: number;
    targetIndustryId?: number;
  }>;
}

export class DisasterManager {
  /** Days until the next disaster check. */
  delay: number;

  /** Opt-in gate (§10) — off by default. */
  enabled = false;

  vehicles = new Map<number, DisasterVehicle>();
  private nextVehicleId = 1;

  constructor(private readonly rng: Randomizer) {
    this.delay = this.rollDelay();
  }

  /** (Random() & 0x1FF) + 730 (disaster_vehicle.cpp:944). */
  rollDelay(): number {
    return (this.rng.next() & 0x1ff) + DISASTER_DELAY_BASE;
  }

  /**
   * Advance one game day. When the delay expires it is rerolled and — if enabled —
   * a year-appropriate disaster is chosen and returned (else null).
   */
  dailyLoop(year: number, enabled: boolean): DisasterType | null {
    if (--this.delay > 0) return null;
    this.delay = this.rollDelay();
    if (!enabled) return null;
    const avail = availableDisasters(year);
    if (avail.length === 0) return null;
    return avail[this.rng.nextRange(avail.length)] ?? null;
  }

  /** Daily entry point once wired live (spec §1): rolls the schedule and, if
   *  a type fires, spawns it (or, for coal-mine, applies it synchronously —
   *  it has no vehicle/tick component, spec §8). */
  advanceDay(year: number, map: GameMap, hooks: DisasterHooks): void {
    const picked = this.dailyLoop(year, this.enabled);
    if (!picked) return;
    this.spawn(picked.name, map, hooks);
  }

  /** Per-tick entry point once wired live: step every live vehicle's FSM by
   *  one tile-move (spec §2). No-op (and no RNG draws) when disabled. */
  advanceTick(map: GameMap, hooks: DisasterHooks): void {
    if (!this.enabled) return;
    for (const v of [...this.vehicles.values()]) this.stepVehicle(v, map, hooks);
  }

  private nextId(): number {
    return this.nextVehicleId++;
  }

  private spawnVehicle(
    kind: DisasterVehicleKind,
    tile: number,
    dir: number,
    destTile: number,
  ): DisasterVehicle {
    const v: DisasterVehicle = { id: this.nextId(), kind, tile, dir, state: 0, age: 0, destTile };
    this.vehicles.set(v.id, v);
    return v;
  }

  private spawn(name: string, map: GameMap, hooks: DisasterHooks): void {
    switch (name) {
      case 'zeppeliner':
        this.spawnZeppeliner(map, hooks);
        break;
      case 'smallUfo':
        this.spawnSmallUfo(map);
        break;
      case 'airplane':
        this.spawnAircraft(DisasterVehicleKind.Airplane, 'airplane', map, hooks);
        break;
      case 'helicopter':
        this.spawnAircraft(DisasterVehicleKind.Helicopter, 'chopper', map, hooks);
        break;
      case 'bigUfo':
        this.spawnBigUfo(map);
        break;
      case 'smallSubmarine':
        this.spawnSubmarine(DisasterVehicleKind.SmallSubmarine, map, hooks);
        break;
      case 'bigSubmarine':
        this.spawnSubmarine(DisasterVehicleKind.BigSubmarine, map, hooks);
        break;
      case 'coalMine':
        this.applyCoalMineSubsidence(map, hooks);
        break;
      default:
        break;
    }
  }

  // --- Spawning (disaster_vehicle.cpp:732-907) ------------------------------

  /** Disaster_Zeppeliner_Init, :732-750. */
  private spawnZeppeliner(map: GameMap, hooks: DisasterHooks): void {
    const airportTile = hooks.findAirportTile();
    const x = airportTile !== undefined ? map.tileX(airportTile) : this.rng.nextRange(map.sizeX);
    const spawnTile = map.tileXY(x, 0);
    const destTile = airportTile !== undefined ? airportTile : map.tileXY(x, map.sizeY - 1);
    this.spawnVehicle(DisasterVehicleKind.Zeppeliner, spawnTile, 1 /* South */, destTile);
  }

  /** Disaster_Small_Ufo_Init, :753-768. */
  private spawnSmallUfo(map: GameMap): void {
    const x = this.rng.nextRange(map.sizeX);
    const spawnTile = map.tileXY(x, 0);
    const centre = map.tileXY(map.sizeX >> 1, map.sizeY >> 1);
    this.spawnVehicle(DisasterVehicleKind.SmallUfo, spawnTile, 1, centre);
  }

  /** Disaster_Airplane_Init / Disaster_Helicopter_Init, :771-822. */
  private spawnAircraft(
    kind: DisasterVehicleKind,
    behaviour: AttackBehaviour,
    map: GameMap,
    hooks: DisasterHooks,
  ): void {
    const found = hooks.pickBehaviourIndustry(behaviour, () => chance16I(1, 2, this.rng.next()));
    if (!found) return; // :785/:811 — no matching industry, nothing spawns
    const y = map.tileY(found.tile);
    const westToEast = kind === DisasterVehicleKind.Airplane; // flavour only, spec §5
    const x = westToEast ? 0 : map.sizeX - 1;
    const dir = westToEast ? 0 : 2; // East : West
    const v = this.spawnVehicle(kind, map.tileXY(x, y), dir, found.tile);
    v.targetIndustryId = found.id;
  }

  /** Disaster_Big_Ufo_Init, :825-840. */
  private spawnBigUfo(map: GameMap): void {
    const x = this.rng.nextRange(map.sizeX);
    const spawnTile = map.tileXY(x, map.sizeY - 1);
    const centre = map.tileXY(map.sizeX >> 1, map.sizeY >> 1);
    this.spawnVehicle(DisasterVehicleKind.BigUfo, spawnTile, 3 /* North */, centre);
  }

  /** Disaster_Submarine_Init, :843-876 — silently a no-op spawn if the picked
   *  edge tile isn't water. */
  private spawnSubmarine(kind: DisasterVehicleKind, map: GameMap, hooks: DisasterHooks): void {
    const r = this.rng.next();
    const x = this.rng.nextRange(map.sizeX);
    const north = (r & 0x80000000) !== 0;
    const y = north ? map.sizeY - 1 : 0;
    const tile = map.tileXY(x, y);
    if (!hooks.isWaterTile(tile)) return;
    this.spawnVehicle(kind, tile, north ? 3 : 1, tile);
  }

  /** Disaster_CoalMine_Init, :883-907 — synchronous, no vehicle (spec §8). */
  private applyCoalMineSubsidence(map: GameMap, hooks: DisasterHooks): void {
    const candidates = hooks.listSubsidenceCandidates();
    const picked = pickSubsidence(
      candidates.map((c) => c.industryId),
      this.rng,
    );
    if (!picked) return;
    const industry = candidates.find((c) => c.industryId === picked.industryId);
    if (!industry) return;
    const townId = hooks.industryTownId(picked.industryId);
    hooks.raiseNews(townId, 'A subsidence at a coal mine has been reported');
    clearLine(map, industry.tile, picked.dir, hooks);
  }

  // --- Per-tick FSMs (disaster_vehicle.cpp:216-698) -------------------------

  private stepVehicle(v: DisasterVehicle, map: GameMap, hooks: DisasterHooks): void {
    switch (v.kind) {
      case DisasterVehicleKind.Zeppeliner:
        this.stepZeppeliner(v, map, hooks);
        break;
      case DisasterVehicleKind.SmallUfo:
        this.stepSmallUfo(v, map, hooks);
        break;
      case DisasterVehicleKind.Airplane:
        this.stepAircraft(v, map, hooks, 'airplane', true);
        break;
      case DisasterVehicleKind.Helicopter:
        this.stepAircraft(v, map, hooks, 'chopper', false);
        break;
      case DisasterVehicleKind.BigUfo:
        this.stepBigUfo(v, map, hooks);
        break;
      case DisasterVehicleKind.BigUfoDestroyer:
        this.stepBigUfoDestroyer(v, map, hooks);
        break;
      case DisasterVehicleKind.SmallSubmarine:
      case DisasterVehicleKind.BigSubmarine:
        this.stepSubmarine(v, map, hooks);
        break;
      default:
        break;
    }
  }

  /** DisasterTick_Zeppeliner, :216-307. */
  private stepZeppeliner(v: DisasterVehicle, map: GameMap, hooks: DisasterHooks): void {
    if (v.state === ZEP_FLYING) {
      v.tile = stepToward(map, v.tile, v.destTile);
      if (v.tile === v.destTile) {
        if (hooks.findAirportTile() === v.destTile) {
          hooks.raiseNews(undefined, 'A zeppelin has crashed on our airport');
          v.state = ZEP_CRASHED;
          v.age = 0;
        } else {
          this.vehicles.delete(v.id); // reached the far edge, no airport found
        }
      }
      return;
    }
    // ZEP_CRASHED
    if (++v.age >= ZEPPELINER_AFTERMATH_TICKS) this.vehicles.delete(v.id);
  }

  /** DisasterTick_Ufo, :309-410. */
  private stepSmallUfo(v: DisasterVehicle, map: GameMap, hooks: DisasterHooks): void {
    if (v.state === UFO_WANDER) {
      const rvs = hooks.listRoadVehicles();
      this.stepWander(v, map, rvs.length, (n) => {
        const rv = rvs[n];
        return rv === undefined ? undefined : { targetId: rv.id, destTile: rv.tile };
      });
      return;
    }
    if (v.state === UFO_HOMING) {
      const targetTile = hooks.roadVehicleTile(v.targetId!);
      if (targetTile === undefined) {
        // Target vanished mid-chase — count down to despawn without an event.
        if (++v.age > 50) this.vehicles.delete(v.id);
        return;
      }
      v.tile = stepToward(map, v.tile, targetTile);
      if (v.tile === targetTile) {
        const result = hooks.crashRoadVehicle(v.targetId!, this.rng.next());
        if (result) hooks.raiseNews(result.tile, 'A road vehicle has been destroyed by a UFO');
        v.state = UFO_AFTERMATH;
        v.age = 0;
        return;
      }
      if (++v.age > 50) this.vehicles.delete(v.id);
      return;
    }
    // UFO_AFTERMATH
    if (++v.age > SMALL_UFO_AFTERMATH_TICKS) this.vehicles.delete(v.id);
  }

  /** Shared wander-then-lock-on step used by both UFOs (:321-365, :575-619):
   *  fly toward `destTile`; on arrival, re-roll a random destination up to
   *  WANDER_REROLL_LIMIT times, then draw a target via count-then-pick. */
  private stepWander(
    v: DisasterVehicle,
    map: GameMap,
    candidateCount: number,
    pick: (n: number) => { targetId?: number; destTile: number } | undefined,
  ): void {
    if (v.tile !== v.destTile) {
      v.tile = stepToward(map, v.tile, v.destTile);
      return;
    }
    if (v.age < WANDER_REROLL_LIMIT) {
      v.destTile = map.tileXY(this.rng.nextRange(map.sizeX), this.rng.nextRange(map.sizeY));
      v.age++;
      return;
    }
    if (candidateCount === 0) {
      this.vehicles.delete(v.id); // :342-346 / :603-607 — nothing to target
      return;
    }
    const n = this.rng.nextRange(candidateCount);
    const target = pick(n);
    if (!target) {
      this.vehicles.delete(v.id);
      return;
    }
    if (target.targetId !== undefined) v.targetId = target.targetId;
    v.destTile = target.destTile;
    v.age = 0;
    v.state = UFO_HOMING; // same value (1) for both small- and big-UFO wander
  }

  /** DisasterTick_Aircraft, :435-493. */
  private stepAircraft(
    v: DisasterVehicle,
    map: GameMap,
    hooks: DisasterHooks,
    behaviour: AttackBehaviour,
    eastbound: boolean,
  ): void {
    if (v.state === AC_FLYING) {
      const x = map.tileX(v.tile) + (eastbound ? 1 : -1);
      const y = map.tileY(v.tile);
      if (!map.isValidXY(x, y)) {
        this.vehicles.delete(v.id); // flew off the far edge, never locked on
        return;
      }
      v.tile = map.tileXY(x, y);
      const ind = hooks.industryAtTile(v.tile, behaviour);
      if (ind !== undefined) {
        v.targetIndustryId = ind;
        v.state = AC_ATTACKING;
        v.age = 0;
      }
      return;
    }
    if (v.state === AC_ATTACKING) {
      if (v.targetIndustryId === undefined || hooks.industryTownId(v.targetIndustryId) === undefined) {
        // Industry gone mid-approach (ReleaseDisastersTargetingIndustry, :966-975).
        v.state = AC_AFTERMATH;
        v.age = 0;
        return;
      }
      if (++v.age >= AIRCRAFT_ATTACK_HOLD_TICKS) {
        const townId = hooks.industryTownId(v.targetIndustryId);
        // DestructIndustry (:412-420) only resets a cosmetic per-tile
        // animation counter this port has no field for — spec §11.1.
        hooks.raiseNews(townId, eastbound ? 'An oil refinery has exploded' : 'A factory has been destroyed in an explosion');
        v.state = AC_AFTERMATH;
        v.age = 0;
      }
      return;
    }
    // AC_AFTERMATH — keep flying the same direction off the map.
    const x = map.tileX(v.tile) + (eastbound ? 1 : -1);
    const y = map.tileY(v.tile);
    if (!map.isValidXY(x, y)) {
      this.vehicles.delete(v.id);
      return;
    }
    v.tile = map.tileXY(x, y);
  }

  /** DisasterTick_Big_Ufo, :521-622. */
  private stepBigUfo(v: DisasterVehicle, map: GameMap, hooks: DisasterHooks): void {
    if (v.state === UFO_WANDER) {
      this.stepWander(v, map, hooks.listBigUfoTargets().length, (n) => {
        const tile = hooks.listBigUfoTargets()[n];
        return tile === undefined ? undefined : { destTile: tile };
      });
      return;
    }
    if (v.state === UFO_HOMING) {
      v.tile = stepToward(map, v.tile, v.destTile);
      if (v.tile !== v.destTile) return;
      // Landed (:554-574): news, radius breakdown, spawn the destroyer.
      const townId = hooks.closestTownId(v.tile);
      hooks.raiseNews(townId, 'A giant UFO has landed');
      hooks.breakdownRoadVehiclesNear(v.tile, BIG_UFO_BREAKDOWN_RADIUS);
      const destroyer = this.spawnVehicle(
        DisasterVehicleKind.BigUfoDestroyer,
        map.tileXY(0, map.tileY(v.tile)),
        0 /* East */,
        v.tile,
      );
      destroyer.targetId = v.id;
      v.state = BIG_UFO_LANDED;
      return;
    }
    // BIG_UFO_LANDED — inert forever; only the destroyer removes it (:527-622).
  }

  /** DisasterTick_Big_Ufo_Destroyer, :628-668. */
  private stepBigUfoDestroyer(v: DisasterVehicle, map: GameMap, hooks: DisasterHooks): void {
    const target = this.vehicles.get(v.targetId!);
    if (!target) {
      this.vehicles.delete(v.id); // target already gone somehow
      return;
    }
    if (Math.abs(map.tileX(v.tile) - map.tileX(target.tile)) > 1) {
      const x = map.tileX(v.tile) + 1;
      if (!map.isValidXY(x, map.tileY(v.tile))) {
        this.vehicles.delete(v.id);
        return;
      }
      v.tile = map.tileXY(x, map.tileY(v.tile));
      return;
    }
    // Impact (:641-664): remove the Big UFO, clear the crater, then despawn
    // ourselves too (spec §6/§11.5 — upstream leaves both sitting inert).
    const craterTile = target.tile;
    this.vehicles.delete(target.id);
    clearBlock(map, craterTile, hooks);
    this.vehicles.delete(v.id);
  }

  /** DisasterTick_Submarine, :674-698. */
  private stepSubmarine(v: DisasterVehicle, map: GameMap, hooks: DisasterHooks): void {
    if (++v.age > SUBMARINE_LIFETIME_TICKS) {
      this.vehicles.delete(v.id);
      return;
    }
    const [ddx, ddy] = AXIS_STEPS[v.dir]!;
    const ax = map.tileX(v.tile) + ddx;
    const ay = map.tileY(v.tile) + ddy;
    const ahead = map.isValidXY(ax, ay) ? map.tileXY(ax, ay) : undefined;
    if (ahead !== undefined && hooks.isWaterTile(ahead) && !chance16I(1, 90, this.rng.next())) {
      v.tile = ahead;
      return;
    }
    v.dir = (v.dir + ((this.rng.next() & 1) === 1 ? 1 : 3)) & 3; // GB(Random(),0,1)
  }

  // --- Save/load (spec §10) --------------------------------------------------

  /** `undefined` when disabled and dormant — an old save simply lacks this
   *  section, which restores to "off, no vehicles in flight" (the correct
   *  default; SAVE_VERSION is not bumped for this additive field). */
  serialize(): DisasterManagerSave | undefined {
    if (!this.enabled && this.vehicles.size === 0) return undefined;
    return {
      delay: this.delay,
      enabled: this.enabled,
      rngState: [this.rng.state[0], this.rng.state[1]],
      nextVehicleId: this.nextVehicleId,
      vehicles: [...this.vehicles.values()].map((v) => ({ ...v })),
    };
  }

  restore(data: DisasterManagerSave): void {
    this.delay = data.delay;
    this.enabled = data.enabled;
    this.rng.state = [data.rngState[0] >>> 0, data.rngState[1] >>> 0];
    this.nextVehicleId = data.nextVehicleId;
    this.vehicles.clear();
    for (const v of data.vehicles) this.vehicles.set(v.id, { ...v });
  }
}
