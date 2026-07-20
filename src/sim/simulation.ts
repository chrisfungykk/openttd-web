/**
 * Simulation — ties GameState + CommandQueue into a tick loop.
 *
 * Tick order mirrors upstream GameLoop: commands → tile loop → (subsystem
 * ticks as they land in later phases).
 */

import { CommandQueue } from './command';
import { StateHasher } from './hash';
import { GameState, GameStateOptions } from './state';
import { TileType } from './map';
import { clearTileLoop } from './tileloop';
import { registerLandscapeCommands } from './commands/landscape';
import { registerRailCommands } from './commands/rail';
import { registerTrainCommands } from './commands/train';
import { registerSignalCommands } from './commands/signal';
import { TgpGenerator, DEFAULT_TGP, TgpSettings } from './tgp';

let commandsRegistered = false;

export class Simulation {
  readonly state: GameState;
  readonly commands = new CommandQueue();

  constructor(seed: number, opts: GameStateOptions = {}) {
    if (!commandsRegistered) {
      registerLandscapeCommands();
      registerRailCommands();
      registerTrainCommands();
      registerSignalCommands();
      commandsRegistered = true;
    }
    this.state = new GameState(seed, opts);
  }

  /** Run TGP worldgen on the state's map (consumes the game RNG stream). */
  generateWorld(settings?: Partial<TgpSettings>): void {
    const s = this.state;
    const gen = new TgpGenerator(
      s.map,
      { ...DEFAULT_TGP, landscape: s.landscape, ...settings, seed: s.seed },
      s.rng.random,
    );
    gen.generate();
    s.trees.generateTrees();
  }

  /** Advance the simulation by one tick. */
  tick(): void {
    const s = this.state;
    this.commands.runTick(s, s.tick);

    s.tileLoop.run(s.tick, {
      [TileType.Clear]: (t, tick) => clearTileLoop(s.map, t, tick),
      [TileType.Trees]: (t, tick) => s.trees.tileLoop(t, tick),
    });

    s.trainManager.tick();

    s.tick++;
  }

  /** Advance by n ticks. */
  run(ticks: number): void {
    for (let i = 0; i < ticks; i++) this.tick();
  }

  /** Hash all deterministic state. */
  hash(): string {
    const h = new StateHasher();
    const s = this.state;
    h.u32(s.tick);
    h.u32(s.seed);
    h.u32(s.rng.random.state[0]).u32(s.rng.random.state[1]);
    h.u32(s.rng.interactiveRandom.state[0]).u32(s.rng.interactiveRandom.state[1]);
    h.u32(s.money >>> 0);
    for (const train of s.trainManager.trains.values()) {
      h.u32(train.id);
      h.u32(train.state);
      h.u32(train.parts.length);
      h.u32(train.speed.curSpeed);
      h.u32(train.speed.subspeed);
      h.u32(train.headPiece);
      h.u32(train.pieceProgress);
      h.u32(train.frontTile);
    }
    h.array(s.map.type);
    h.array(s.map.height);
    h.array(s.map.m1);
    h.array(s.map.m2);
    h.array(s.map.m3);
    h.array(s.map.m4);
    h.array(s.map.m5);
    h.array(s.map.m6);
    h.array(s.map.m7);
    h.array(s.map.m8);
    return h.digestHex();
  }
}
