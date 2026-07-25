/**
 * Vehicle-group commands (pX) — the GAP_CODE v2 backlog row 4 cluster.
 *
 * Upstream: src/group_cmd.h:38-45 (the eight DEF_CMD_TRAITs), bodies in
 * src/group_cmd.cpp. Spec: docs/spec/37-vehicle-groups.md §6.
 *
 * All eight are command-created, so nothing in the pinned determinism corpus
 * issues one and the replay hashes stay byte-identical.
 */

import { registerCommand } from '../command';
import { GroupFlag, type GroupVehicleType } from '../groups';

/** Payload `kind`, defaulting to train (as the pV commands do). */
function typeOf(cmd: { payload: Record<string, number | string> }): GroupVehicleType {
  const k = String(cmd.payload['kind'] ?? 'train');
  return (k === 'road' || k === 'ship' || k === 'air') ? k : 'train';
}

export function registerGroupCommands(): void {
  // CmdCreateGroup (group_cmd.cpp:348) — spec §5.1.
  registerCommand('group_create', (state, cmd) => {
    const parent = cmd.payload['parent'] !== undefined ? Number(cmd.payload['parent']) : undefined;
    state.groups.createGroup(typeOf(cmd), parent);
  });

  // CmdDeleteGroup (:393) — spec §5.2. Sweeps its vehicles + subtree first.
  registerCommand('group_delete', (state, cmd) => {
    const fleet = state.groupFleet();
    const res = state.groups.deleteGroup(Number(cmd.payload['group']), fleet);
    if (res.ok) for (const v of fleet) state.assignGroup(v, v.groupId);
  });

  // CmdAlterGroup (:449) — spec §5.3. mode: 'rename' | 'parent'.
  registerCommand('group_alter', (state, cmd) => {
    const group = Number(cmd.payload['group']);
    if (String(cmd.payload['mode'] ?? 'rename') === 'parent') {
      state.groups.setGroupParent(group, Number(cmd.payload['parent']));
    } else {
      state.groups.renameGroup(group, String(cmd.payload['name'] ?? ''));
    }
  });

  // CmdAddVehicleGroup (:561) — spec §5.4.
  registerCommand('group_add_vehicle', (state, cmd) => {
    const fleet = state.groupFleet();
    const id = Number(cmd.payload['id']);
    const type = typeOf(cmd);
    const v = fleet.find((f) => f.id === id && f.type === type);
    if (!v) return;
    state.groups.addVehicle(
      Number(cmd.payload['group']), v,
      Number(cmd.payload['shared'] ?? 0) !== 0, fleet, state.assignGroup,
    );
  });

  // CmdAddSharedVehicleGroup (:626) — spec §5.5.
  registerCommand('group_add_shared', (state, cmd) => {
    state.groups.addSharedVehicles(
      Number(cmd.payload['group']), typeOf(cmd), state.groupFleet(), state.assignGroup,
    );
  });

  // CmdRemoveAllVehiclesGroup (:657) — spec §5.6.
  registerCommand('group_remove_all', (state, cmd) => {
    state.groups.removeAllVehicles(
      Number(cmd.payload['group']), state.groupFleet(), state.assignGroup,
    );
  });

  // CmdSetGroupFlag (:742) — spec §5.7. flag: 'protection' | 'wagon_removal'.
  registerCommand('group_set_flag', (state, cmd) => {
    const flag = String(cmd.payload['flag'] ?? 'protection') === 'wagon_removal'
      ? GroupFlag.ReplaceWagonRemoval : GroupFlag.ReplaceProtection;
    state.groups.setGroupFlag(
      Number(cmd.payload['group']), flag,
      Number(cmd.payload['value'] ?? 1) !== 0,
      Number(cmd.payload['recursive'] ?? 0) !== 0,
    );
  });

  // CmdSetGroupLivery (:687) — spec §4/§5.8.
  registerCommand('group_set_livery', (state, cmd) => {
    state.groups.setGroupLivery(
      Number(cmd.payload['group']),
      Number(cmd.payload['primary'] ?? 1) !== 0,
      Number(cmd.payload['colour']),
    );
  });
}
