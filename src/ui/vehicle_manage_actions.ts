/**
 * Vehicle-list "Manage list" dropdown (R7, spec 106 §8) —
 * `WID_VL_MANAGE_VEHICLES_DROPDOWN`.
 *
 * Upstream: ref/openttd @ 15.3 (`14ec60f2`)
 *   src/vehicle_gui.cpp:526-551   BaseVehicleListWindow::BuildActionDropdownList
 *   src/vehicle_gui.cpp:2162-2163 ShowDropDownList(…, WID_VL_MANAGE_VEHICLES_DROPDOWN)
 *   src/vehicle_gui.cpp:2189-2207 OnDropdownSelect — where each action goes
 *
 * Pure model: which actions the dropdown offers for a given list, and what each
 * one means. The window layer turns a chosen action into commands.
 *
 * **The scope is the filtered list, not the fleet.** That is the whole point of
 * putting this control on a *list* window: whatever the sort/group/cargo
 * filters have narrowed the view to is the selection. A player who filtered to
 * "coal trains" and picked "send to depot" means those, and sending the whole
 * fleet instead would be a very expensive misreading.
 */

/** `AdvancedVehicleListDropDownItem` (vehicle_gui.cpp:526-551). */
export enum ManageAction {
  /** `ADI_REPLACE` — opens the autoreplace window; issues no command itself. */
  Replace = 'replace',
  /** `ADI_SERVICE` — `CMD_SEND_VEHICLE_TO_DEPOT` with the service-only flag. */
  Service = 'service',
  /** `ADI_DEPOT` — `CMD_SEND_VEHICLE_TO_DEPOT` for a full stop. */
  Depot = 'depot',
  /** `ADI_CREATE_GROUP` — `CMD_ADD_VEHICLE_GROUP` over the listed vehicles. */
  CreateGroup = 'create_group',
}

export interface ManageItem {
  action: ManageAction;
  label: string;
}

/**
 * The dropdown's items for a list of `count` vehicles.
 *
 * Upstream builds this list conditionally (`:526-551`) rather than showing
 * every action greyed: an empty list offers nothing, because every action here
 * acts on the listed vehicles and there are none.
 *
 * `ADI_ADD_SHARED` and `ADI_REMOVE_ALL` are group-window actions — they appear
 * when the list *is* a group's list, which our list window does not yet model,
 * so they are deliberately absent rather than present and inert.
 */
export function manageItems(count: number): ManageItem[] {
  if (count === 0) return [];
  return [
    { action: ManageAction.Replace, label: 'Replace vehicles' },
    { action: ManageAction.Service, label: 'Send for servicing' },
    { action: ManageAction.Depot, label: 'Send to depot' },
    { action: ManageAction.CreateGroup, label: 'Create group' },
  ];
}

/** A vehicle as the manage actions see it. */
export interface ManageVehicle {
  kind: string;
  id: number;
}

/** One command to submit, in the `submitCmd(type, payload)` shape. */
export interface ManageCommand {
  type: string;
  payload: Record<string, number | string>;
}

/**
 * Turn a chosen action into the commands to submit.
 *
 * `Replace` returns none: it opens a window (`:2189-2191`), and a window is not
 * a command. The caller checks for the empty result and opens it.
 *
 * `Service` and `Depot` are the same command with different intent — upstream
 * passes `DepotCommandFlag::Service` for the former (`:2196-2203`), which sends
 * the vehicle to be serviced and released rather than sent and stopped.
 */
export function manageCommands(
  action: ManageAction,
  vehicles: readonly ManageVehicle[],
): ManageCommand[] {
  switch (action) {
    case ManageAction.Service:
    case ManageAction.Depot:
      return vehicles.map((v) => ({
        type: 'vehicle_send_to_depot',
        payload: {
          kind: v.kind,
          id: v.id,
          service: action === ManageAction.Service ? 1 : 0,
        },
      }));
    case ManageAction.CreateGroup:
      return vehicles.map((v) => ({
        type: 'group_add_vehicle',
        payload: { kind: v.kind, id: v.id },
      }));
    case ManageAction.Replace:
      return [];
  }
}
