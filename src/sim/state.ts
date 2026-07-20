/**
 * GameState — the single container for all deterministic simulation state.
 *
 * Everything here must be integer-only and serializable; the determinism
 * hash walks all of it.
 */

import { SimRandom } from './random';
import { GameMap } from './map';
import { Prices } from './prices';
import { Terraformer } from './terraform';
import { TreeManager } from './trees';
import { TileLoop } from './tileloop';
import { RailBuilder } from './rail';
import { TunnelBridgeBuilder } from './tunnelbridge';
import { TrainManager } from './train';
import { SignalManager } from './signals';
import type { LandscapeType } from './tgp';

export interface GameStateOptions {
  mapSizeX?: number;
  mapSizeY?: number;
  landscape?: LandscapeType;
}

export class GameState {
  /** Monotonic game tick (upstream TimerGameTick::counter). */
  tick = 0;

  /** Seed the state was created from (recorded for replay). */
  readonly seed: number;

  readonly rng = new SimRandom();
  readonly map: GameMap;
  readonly prices = new Prices();
  readonly landscape: LandscapeType;

  readonly terraformer: Terraformer;
  readonly trees: TreeManager;
  readonly tileLoop: TileLoop;
  readonly rail: RailBuilder;
  readonly tunnelBridge: TunnelBridgeBuilder;
  readonly trainManager: TrainManager;
  readonly signals: SignalManager;

  /** Company money (single company until P6 finances). */
  money = 100000;

  /** Depot ID allocator (upstream Depot pool). */
  nextDepotId = 1;

  constructor(seed: number, opts: GameStateOptions = {}) {
    this.seed = seed >>> 0;
    this.rng.setSeed(this.seed);
    this.landscape = opts.landscape ?? 'temperate';
    this.map = new GameMap(opts.mapSizeX ?? 64, opts.mapSizeY ?? 64);
    this.terraformer = new Terraformer(this.map, this.prices);
    this.trees = new TreeManager(this.map, this.rng.random, this.landscape);
    this.tileLoop = new TileLoop(this.map);
    this.rail = new RailBuilder(this.map, this.prices);
    this.tunnelBridge = new TunnelBridgeBuilder(this.map, this.prices, this.terraformer);
    this.trainManager = new TrainManager(this.map, this.prices);
    this.signals = new SignalManager(this.map, this.prices);
  }
}
