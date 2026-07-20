/**
 * Cheat commands — P17b. The money cheat as a deterministic command so it is
 * captured in the replay log / lockstep stream. misc_cmd.cpp:220-223.
 */

import { registerCommand } from '../command';
import { MONEY_CHEAT_AMOUNT } from '../cheats';

export function registerCheatCommands(): void {
  registerCommand('money_cheat', (state, cmd) => {
    const amount = Number(cmd.payload['amount'] ?? MONEY_CHEAT_AMOUNT);
    state.money += amount;
  });
}
