/**
 * Signal commands: build/remove signals.
 * Mirrors upstream CMD_BUILD_SINGLE_SIGNAL / CMD_REMOVE_SINGLE_SIGNAL.
 */

import { registerCommand } from '../command';
import type { SignalType } from '../signals';

export function registerSignalCommands(): void {
  registerCommand('build_signal', (state, cmd) => {
    const res = state.signals.build(
      Number(cmd.payload['tile']),
      Number(cmd.payload['track']),
      Number(cmd.payload['sigtype'] ?? 0) as SignalType,
      cmd.payload['oneway'] === 1,
      true,
      // Q6: convert mode (spec 97 §6) — modify existing signals only.
      cmd.payload['convert'] === 1,
    );
    if (res.ok) {
      state.spend(res.cost);
      state.trainManager.signalsDirty = true;
    }
  });

  registerCommand('remove_signal', (state, cmd) => {
    const res = state.signals.remove(Number(cmd.payload['tile']), Number(cmd.payload['track']), true);
    if (res.ok) {
      state.spend(res.cost);
      state.trainManager.signalsDirty = true;
    }
  });
}
