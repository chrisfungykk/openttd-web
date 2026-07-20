/**
 * Trains — entities, consists, movement, depot handling, orders v0.
 *
 * Upstream: ref/openttd @ 15.3, src/train_cmd.cpp (movement model),
 * src/vehicle_base.h (advance units). Spec: docs/spec/06-trains.md.
 *
 * Movement model: trains advance along a path of (tile, trackdir) pieces.
 * Progress accumulates in advance units (axial step 192 ×16/tile,
 * corner-crossing step 256 ×8/piece — vehicle_base.h:412-415); each part
 * follows the same piece list offset by its length (8 units = 1/2 piece...
 * simplified: parts occupy successive pieces).
 *
 * P4 scope: buy/sell in depot, movement with exact speed physics,
 * pathfinding to depot targets, reversing at dead ends, orders v0
 * (loop over depot waypoints). Breakdowns flagged but inert until P6
 * (needs reliability/date model). Crashes on collision: basic stop.
 */

import { GameMap, Slope } from './map';
import { Prices } from './prices';
import { RailType, getRailTileType, RailTileType, getDepotDirection, getTrackBits } from './rail';
import { RailPathfinder } from './pathfind';
import {
  Trackdir, TRACKDIR_TO_DIRECTION, pieceAdvanceCost, reverseTrackdir,
  trackdirToTrack, TRACKDIR_TO_EXITDIR, DIAGDIR_DELTAS, EXITDIR_REACHES_TRACKDIRS,
} from './trackdir';
import {
  AccelModel, AccelStatus, ConsistCache, ConsistPart, computeConsistCache,
  curveSpeedLimit, updateTrainSpeed, SpeedState, VEHICLE_LENGTH,
} from './train_physics';
import { slopeDirOfTrackdir } from './trackdir';
import {
  RAIL_ENGINES, RailEngineSpec, RailVehType, engineBuyCost,
  PR_BUILD_VEHICLE_TRAIN, PR_BUILD_VEHICLE_WAGON,
} from './data/rail_engines';
import { EngineClass } from './data/rail_engines';

export enum TrainState {
  InDepot = 0,
  Moving = 1,
  Stopped = 2,
  Crashed = 3,
}

export interface TrainOrder {
  type: 'goto_depot';
  tile: number;
}

let nextTrainId = 1;

/** Reset ID allocator (tests / new game). */
export function resetTrainIds(): void {
  nextTrainId = 1;
}

export class Train {
  readonly id: number;
  state = TrainState.InDepot;
  parts: ConsistPart[] = [];
  cache!: ConsistCache;
  speed: SpeedState = { curSpeed: 0, subspeed: 0, progress: 0 };

  /** Piece path the head follows: history ring so parts trail the head. */
  path: Array<{ tile: number; td: Trackdir }> = [];
  /** Index of the piece the head is currently on. */
  headPiece = 0;
  /** Advance-units progressed into the current piece. */
  pieceProgress = 0;

  /** Depot tile while in depot. */
  depotTile: number;

  orders: TrainOrder[] = [];
  currentOrder = 0;

  breakdownFlag = false;

  constructor(depotTile: number) {
    this.id = nextTrainId++;
    this.depotTile = depotTile;
  }

  get frontTile(): number {
    return this.path.length > 0 ? this.path[this.headPiece]!.tile : this.depotTile;
  }

  addPart(spec: RailEngineSpec): void {
    this.parts.push({ spec, cargoWeight: 0, slopeDir: 0 });
    // MultiHead engines add a rear unit (upstream two-part engine)
    if (spec.vehType === RailVehType.MultiHead) {
      this.parts.push({ spec, cargoWeight: 0, slopeDir: 0 });
    }
    this.recache();
  }

  recache(): void {
    this.cache = computeConsistCache(this.parts);
  }

  get engClass(): EngineClass {
    return this.parts[0]?.spec.engClass ?? EngineClass.Steam;
  }

  get railType(): RailType {
    return (this.parts[0]?.spec.railType ?? 0) as RailType;
  }
}

export class TrainManager {
  trains = new Map<number, Train>();
  private pf: RailPathfinder;

  constructor(
    private map: GameMap,
    private prices: Prices,
    private accelModel: AccelModel = AccelModel.Realistic,
  ) {
    this.pf = new RailPathfinder(map);
  }

  /** Buy an engine/wagon into a train stationed at a depot. */
  buyVehicle(depotTile: number, engineId: number, trainId?: number): { ok: boolean; cost: number; trainId?: number } {
    if (getRailTileType(this.map, depotTile) !== RailTileType.Depot) {
      return { ok: false, cost: 0 };
    }
    const spec = RAIL_ENGINES[engineId];
    if (!spec) return { ok: false, cost: 0 };

    const cost = engineBuyCost(spec, (base) =>
      this.prices.computeBase(base === PR_BUILD_VEHICLE_WAGON ? PR_BUILD_VEHICLE_WAGON : PR_BUILD_VEHICLE_TRAIN),
    );

    let train: Train;
    if (trainId !== undefined && this.trains.has(trainId)) {
      train = this.trains.get(trainId)!;
      if (train.state !== TrainState.InDepot) return { ok: false, cost: 0 };
    } else {
      if (spec.vehType === RailVehType.Wagon) return { ok: false, cost: 0 }; // wagons need a train
      train = new Train(depotTile);
      this.trains.set(train.id, train);
    }
    train.addPart(spec);
    return { ok: true, cost, trainId: train.id };
  }

  sellTrain(trainId: number): { ok: boolean; refund: number } {
    const train = this.trains.get(trainId);
    if (!train || train.state !== TrainState.InDepot) return { ok: false, refund: 0 };
    let refund = 0;
    for (const p of train.parts) {
      refund += engineBuyCost(p.spec, (base) => this.prices.computeBase(base));
    }
    this.trains.delete(trainId);
    return { ok: true, refund };
  }

  /** Order train to a depot tile and start it. */
  startTrain(trainId: number, destDepot: number): boolean {
    const train = this.trains.get(trainId);
    if (!train || train.parts.length === 0) return false;
    if (train.parts[0]!.spec.vehType === RailVehType.Wagon) return false;

    train.orders = [{ type: 'goto_depot', tile: destDepot }];
    train.currentOrder = 0;

    if (train.state === TrainState.InDepot) {
      return this.exitDepot(train);
    }
    return true;
  }

  /** Leave depot onto the track in front of the door. */
  private exitDepot(train: Train): boolean {
    const depot = train.depotTile;
    const door = getDepotDirection(this.map, depot);
    const [dx, dy] = DIAGDIR_DELTAS[door]!;
    const ox = this.map.tileX(depot) + dx;
    const oy = this.map.tileY(depot) + dy;
    if (!this.map.isValidXY(ox, oy)) return false;

    const dest = train.orders[train.currentOrder];
    if (!dest) return false;

    // Depot exit trackdir: diag td matching door direction
    const depotTd: Trackdir = door === 0 ? 0 : door === 1 ? 1 : door === 2 ? 8 : 9;

    const path = this.pf.find(
      depot,
      depotTd,
      (tile, _td) => tile === dest.tile && getRailTileType(this.map, tile) === RailTileType.Depot,
      this.pf.makeEstimateTo(dest.tile),
      train.railType,
    );
    if (!path.found) return false;

    train.path = path.path;
    train.headPiece = 0;
    train.pieceProgress = 0;
    train.state = TrainState.Moving;
    train.speed = { curSpeed: 0, subspeed: 0, progress: 0 };
    return true;
  }

  /** Current max speed factoring consist cap + curve limit. */
  private currentMaxSpeed(train: Train): number {
    let max = train.cache.maxSpeed;
    if (this.accelModel === AccelModel.Realistic) {
      // Curve limit from the directions of pieces the parts occupy
      const dirs: number[] = [];
      const lens: number[] = [];
      for (let i = 0; i < train.parts.length; i++) {
        const pieceIdx = Math.max(0, train.headPiece - i);
        const piece = train.path[pieceIdx];
        dirs.push(piece ? TRACKDIR_TO_DIRECTION[piece.td]! : 0);
        lens.push(VEHICLE_LENGTH);
      }
      const curveMax = curveSpeedLimit(dirs, lens, 0);
      max = Math.min(max, curveMax);
    }
    return max;
  }

  /** Update slope dir per part from occupied tiles. */
  private updateSlopes(train: Train): void {
    for (let i = 0; i < train.parts.length; i++) {
      const pieceIdx = Math.max(0, train.headPiece - i);
      const piece = train.path[pieceIdx];
      if (!piece) {
        train.parts[i]!.slopeDir = 0;
        continue;
      }
      const { slope } = this.map.tileSlope(piece.tile);
      train.parts[i]!.slopeDir = slopeDirOfTrackdir(slope as Slope, piece.td);
    }
  }

  /** Per-tick update of all trains. */
  tick(): void {
    for (const train of this.trains.values()) {
      if (train.state !== TrainState.Moving) continue;
      this.moveTrain(train);
    }
  }

  private moveTrain(train: Train): void {
    this.updateSlopes(train);

    const maxSpeed = this.currentMaxSpeed(train);
    const advance = updateTrainSpeed(
      train.speed,
      train.cache,
      train.parts,
      this.accelModel,
      AccelStatus.Accel,
      train.engClass,
      maxSpeed,
    );

    let remaining = advance;
    while (remaining > 0) {
      const piece = train.path[train.headPiece];
      if (!piece) break;
      const cost = pieceAdvanceCost(piece.td);
      const left = cost - train.pieceProgress;
      if (remaining < left) {
        train.pieceProgress += remaining;
        remaining = 0;
      } else {
        remaining -= left;
        train.pieceProgress = 0;
        train.headPiece++;
        if (train.headPiece >= train.path.length) {
          // Arrived at destination (depot)
          this.arrive(train);
          return;
        }
      }
    }
    train.speed.progress = remaining;
  }

  private arrive(train: Train): void {
    const dest = train.orders[train.currentOrder];
    if (dest && getRailTileType(this.map, dest.tile) === RailTileType.Depot) {
      train.state = TrainState.InDepot;
      train.depotTile = dest.tile;
      train.path = [];
      train.headPiece = 0;
      train.pieceProgress = 0;
      train.speed = { curSpeed: 0, subspeed: 0, progress: 0 };
      // Next order (loop)
      train.currentOrder = (train.currentOrder + 1) % Math.max(1, train.orders.length);
    } else {
      train.state = TrainState.Stopped;
    }
  }

  /**
   * Reverse a train mid-track (dead end handling): flip path remainder.
   * Upstream ReverseTrainDirection.
   */
  reverse(train: Train): void {
    if (train.state !== TrainState.Moving) return;
    const remaining = train.path.slice(train.headPiece).reverse();
    train.path = remaining.map((p) => ({ tile: p.tile, td: reverseTrackdir(p.td) }));
    train.headPiece = 0;
    train.pieceProgress = 0;
    train.speed.curSpeed = 0;
  }

  /**
   * Check the head can continue onto the next piece (track still there);
   * returns false when the path is broken (e.g. rail removed) → re-path.
   */
  validatePath(train: Train): boolean {
    for (let i = train.headPiece; i < train.path.length; i++) {
      const p = train.path[i]!;
      const type = getRailTileType(this.map, p.tile);
      if (type === RailTileType.Depot) continue;
      const bits = getTrackBits(this.map, p.tile);
      if (!(bits & (1 << trackdirToTrack(p.td)))) return false;
    }
    return true;
  }

  /** Followable next trackdirs from the head's current piece (junction info). */
  nextChoices(train: Train): Trackdir[] {
    const piece = train.path[train.headPiece];
    if (!piece) return [];
    const exitDir = TRACKDIR_TO_EXITDIR[piece.td]!;
    const [dx, dy] = DIAGDIR_DELTAS[exitDir]!;
    const nx = this.map.tileX(piece.tile) + dx;
    const ny = this.map.tileY(piece.tile) + dy;
    if (!this.map.isValidXY(nx, ny)) return [];
    const nt = this.map.tileXY(nx, ny);
    const bits = getTrackBits(this.map, nt);
    return EXITDIR_REACHES_TRACKDIRS[exitDir]!.filter((td) => bits & (1 << trackdirToTrack(td)));
  }
}
