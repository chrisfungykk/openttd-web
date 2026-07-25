/**
 * Autoreplace commands (pY) — the GAP_CODE v2 backlog row 5 cluster.
 *
 * Upstream: src/autoreplace_cmd.h:21-22 (CMD_AUTOREPLACE_VEHICLE /
 * CMD_SET_AUTOREPLACE), bodies in src/autoreplace_cmd.cpp:739 and :827.
 * Spec: docs/spec/38-autoreplace.md §7.
 *
 * Both are command-created and the pinned determinism corpus issues neither, so
 * the replay hashes stay byte-identical.
 */

import { registerCommand } from '../command';
import { ALL_GROUP } from '../groups';
import { checkAutoreplaceValidity } from '../autoreplace';
import { RailVehType } from '../data/rail_engines';

export function registerAutoreplaceCommands(): void {
  /**
   * CmdSetAutoReplace (autoreplace_cmd.cpp:827) — spec §6. An omitted or
   * negative `to` removes the rule, which is how the GUI clears one (:857).
   */
  registerCommand('autoreplace_set', (state, cmd) => {
    const tm = state.trainManager;
    const from = Number(cmd.payload['from']);
    const group = cmd.payload['group'] !== undefined ? Number(cmd.payload['group']) : ALL_GROUP;
    const to = cmd.payload['to'] !== undefined ? Number(cmd.payload['to']) : -1;
    const whenOld = Number(cmd.payload['when_old'] ?? 0) !== 0;

    // :846-849 — a real group must be a train group; the engine must exist.
    const g = state.groups.groups.get(group);
    if (g && g.vehicleType !== 'train') return;
    const fromSpec = tm.roster[from];
    if (!fromSpec) return;

    if (to < 0) {
      tm.renewList.remove(from, group);
    } else {
      const toSpec = tm.roster[to];
      if (!toSpec) return;
      const asEngine = (s: typeof fromSpec) => ({
        id: s.id, type: 'train' as const, introDate: s.introDate,
        railType: s.railType, isWagon: s.vehType === RailVehType.Wagon,
        refitMask: s.cargo === null ? [] : [s.cargo], defaultCargo: s.cargo,
      });
      // :853 — CheckAutoreplaceValidity gates every rule.
      if (!checkAutoreplaceValidity(asEngine(fromSpec), asEngine(toSpec), tm.dateDays)) return;
      tm.renewList.add(from, to, group, whenOld);
    }
    state.groups.updateAutoreplace(); // :862
  });

  /** CmdAutoreplaceVehicle (autoreplace_cmd.cpp:739) — spec §5. */
  registerCommand('autoreplace_vehicle', (state, cmd) => {
    state.trainManager.autoreplaceVehicle(Number(cmd.payload['id']));
  });

  /**
   * Company autoreplace settings (company_settings.ini:51-88). Not an upstream
   * command — upstream routes these through the settings window — but the
   * settings must be mutated through a command to stay replay-safe.
   */
  registerCommand('autoreplace_settings', (state, cmd) => {
    const s = state.trainManager.autoreplaceSettings;
    if (cmd.payload['renew'] !== undefined) s.engineRenew = Number(cmd.payload['renew']) !== 0;
    if (cmd.payload['months'] !== undefined) {
      // :63-64 — clamped to the setting's own −12..12 range.
      s.engineRenewMonths = Math.min(12, Math.max(-12, Number(cmd.payload['months']) | 0));
    }
    if (cmd.payload['money'] !== undefined) {
      s.engineRenewMoney = Math.min(2000000, Math.max(0, Number(cmd.payload['money']) | 0));
    }
    if (cmd.payload['keep_length'] !== undefined) {
      s.renewKeepLength = Number(cmd.payload['keep_length']) !== 0;
      state.groups.renewKeepLength = s.renewKeepLength;
    }
  });
}
