/**
 * AI / GameScript API surface — P15a. Deterministic read-only game queries plus a
 * command emitter. Spec: docs/spec/18-ai-scripting.md.
 *
 * The AI layer lives outside src/sim so it may use richer JS, but it must only
 * mutate state through commands and every decision must be a pure function of the
 * deterministic game state — so replay + lockstep hold.
 */

import type { CommandQueue } from '../sim/command';
import type { GameState } from '../sim/state';

export interface ScriptApi {
  readonly tick: number;
  readonly companyId: number;
  readonly money: number;
  /** Tile index for map coordinates. */
  tileXY(x: number, y: number): number;
  /** Sorted station ids (deterministic order). */
  stationIds(): number[];
  /** Sorted road-vehicle ids (deterministic order). */
  roadVehicleIds(): number[];
  /** Whether a road vehicle already has an order list. */
  roadVehicleHasStops(id: number): boolean;
  /** Enqueue a command (executed this tick, in AI order). */
  doCommand(type: string, payload: Record<string, number | string>): void;
}

export class GameScriptApi implements ScriptApi {
  constructor(
    private readonly state: GameState,
    private readonly commands: CommandQueue,
    readonly tick: number,
    readonly companyId: number,
  ) {}

  get money(): number {
    return this.state.money;
  }

  tileXY(x: number, y: number): number {
    return this.state.map.tileXY(x, y);
  }

  stationIds(): number[] {
    return [...this.state.stationManager.stations.keys()].sort((a, b) => a - b);
  }

  roadVehicleIds(): number[] {
    return [...this.state.roadVehicles.vehicles.keys()].sort((a, b) => a - b);
  }

  roadVehicleHasStops(id: number): boolean {
    return (this.state.roadVehicles.vehicles.get(id)?.stops.length ?? 0) > 0;
  }

  doCommand(type: string, payload: Record<string, number | string>): void {
    this.commands.submit({ tick: this.tick, type, payload });
  }
}
