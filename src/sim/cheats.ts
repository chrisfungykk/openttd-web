/**
 * Cheats — P17b. The nine upstream cheats (cheat_type.h:26-37); the boolean
 * toggles plus `beenUsed` tracking. Spec: docs/spec/20-cheats-console.md.
 *
 * The money cheat runs through the deterministic command system (money_cheat,
 * commands/cheats.ts); flags gate behaviour in the subsystems they belong to.
 */

/** Money cheat step — cheat_gui.cpp:52. */
export const MONEY_CHEAT_AMOUNT = 10_000_000;

/** The five boolean-toggle cheats. */
export type CheatFlag = 'magicBulldozer' | 'crossingTunnels' | 'noJetcrash' | 'setupProd' | 'stationRating';

export const CHEAT_FLAGS: readonly CheatFlag[] = [
  'magicBulldozer',
  'crossingTunnels',
  'noJetcrash',
  'setupProd',
  'stationRating',
];

export class Cheats {
  private readonly flags: Record<CheatFlag, boolean> = {
    magicBulldozer: false,
    crossingTunnels: false,
    noJetcrash: false,
    setupProd: false,
    stationRating: false,
  };
  /** Cheats used at least once (upstream `been_used`). */
  readonly beenUsed = new Set<string>();

  get(flag: CheatFlag): boolean {
    return this.flags[flag];
  }

  set(flag: CheatFlag, value: boolean): void {
    this.flags[flag] = value;
    this.beenUsed.add(flag);
  }

  toggle(flag: CheatFlag): boolean {
    this.set(flag, !this.flags[flag]);
    return this.flags[flag];
  }
}
