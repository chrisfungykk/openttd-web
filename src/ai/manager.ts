/**
 * AI scheduler — P15a. Runs registered controllers deterministically each tick.
 * Spec: docs/spec/18-ai-scripting.md.
 */

import type { CommandQueue } from '../sim/command';
import type { GameState } from '../sim/state';
import { GameScriptApi, type ScriptApi } from './api';

export interface AiController {
  /** Called once per game tick with a fresh API bound to the current state. */
  tick(api: ScriptApi): void;
}

export class AiManager {
  private readonly ais: { companyId: number; controller: AiController }[] = [];

  add(companyId: number, controller: AiController): void {
    this.ais.push({ companyId, controller });
  }

  /** Run every controller in insertion order (deterministic). */
  run(state: GameState, tick: number, commands: CommandQueue): void {
    for (const { companyId, controller } of this.ais) {
      controller.tick(new GameScriptApi(state, commands, tick, companyId));
    }
  }
}
