/**
 * Vehicle-view model (U4, spec 50 §4) — pure.
 *
 * `VehicleViewWindow` (vehicle_gui.cpp, widgets `WID_VV_*` in
 * vehicle_widget.h:14-33) is a viewport plus an action row. We have no
 * render-to-texture viewport, so the viewport becomes a **follow-cam**: the
 * main camera pins to the vehicle each frame until dismissed.
 *
 * Which buttons a type gets is upstream's own selection-widget logic
 * (`WID_VV_SELECT_DEPOT_CLONE` / `WID_VV_SELECT_REFIT_TURN` /
 * `WID_VV_FORCE_PROCEED_SEL`): road vehicles swap refit for turn-around, and
 * only trains get force-proceed.
 */

import { str } from './lang/strings';
import { VehType, toPercent16 } from './engine_list';

export { VehType };

/** One action row button. `command` is the sim command it submits. */
export interface VehicleAction {
  id: string;
  label: string;
  tooltip: string;
  /** Command type; undefined for view-only actions the app handles. */
  command?: string;
}

/**
 * The action row for a vehicle type (vehicle_gui.cpp's selection widgets).
 * Order matches the upstream widget order.
 */
export function vehicleActions(type: VehType): VehicleAction[] {
  const actions: VehicleAction[] = [
    {
      id: 'startStop', label: 'Start / Stop',
      tooltip: str('STR_START_OR_STOP_THIS_VEHICLE'),
      command: 'vehicle_mass_start_stop',
    },
    { id: 'locate', label: 'Locate', tooltip: str('STR_CENTRE_THE_MAIN_VIEW_ON_THIS') },
    {
      id: 'depot', label: 'Send to depot',
      tooltip: str('STR_SEND_THIS_VEHICLE_TO_A_DEPOT'),
      command: 'send_to_depot',
    },
  ];
  // WID_VV_SELECT_REFIT_TURN: road vehicles show turn-around here instead.
  if (type === VehType.Road) {
    actions.push({
      id: 'turn', label: 'Turn around',
      tooltip: str('STR_TURN_THIS_VEHICLE_AROUND'),
      command: 'rv_turn',
    });
  } else {
    actions.push({ id: 'refit', label: 'Refit', tooltip: str('STR_REFIT_THIS_VEHICLE_TO_ANOTHER_CARGO') });
  }
  actions.push({ id: 'orders', label: 'Orders', tooltip: str('STR_SHOW_THIS_VEHICLES_ORDERS') });
  actions.push({ id: 'details', label: 'Details', tooltip: str('STR_SHOW_THIS_VEHICLES_DETAILS') });
  actions.push({ id: 'clone', label: 'Clone', tooltip: str('STR_BUILD_A_COPY_OF_THIS_VEHICLE') });
  // WID_VV_FORCE_PROCEED_SEL: trains only.
  if (type === VehType.Train) {
    actions.push({
      id: 'reverse', label: 'Reverse',
      tooltip: str('STR_REVERSE_THE_DIRECTION_OF_THIS_TRAIN'),
      command: 'train_reverse',
    });
  }
  return actions;
}

/** The live facts the window shows above the action row. */
export interface VehicleViewState {
  id: number;
  type: VehType;
  name: string;
  /** Tile the vehicle is on (the follow-cam target). */
  x: number;
  y: number;
  /** Current speed, display units. */
  speed: number;
  /** Free-text state, e.g. 'Heading for Aberdeen' / 'Stopped'. */
  status: string;
  profitThisYear: number;
  reliability: number;
}

/** Caption line — upstream's `WID_VV_CAPTION` is `<name>` alone. */
export function vehicleViewTitle(v: Pick<VehicleViewState, 'name'>): string {
  return v.name;
}

/** The status rows drawn above the buttons. */
export function vehicleViewLines(
  v: VehicleViewState,
  money: (n: number) => string = (n) => `£${n.toLocaleString()}`,
): string[] {
  return [
    v.status,
    `Speed: ${v.speed} km/h`,
    `Profit this year: ${money(v.profitThisYear)}`,
    `Reliability: ${toPercent16(v.reliability)}%`,
    `Position: ${v.x}, ${v.y}`,
  ];
}

/**
 * Follow-cam state. `null` = not following. The render loop reads `target()`
 * each frame and re-centres, so a moving vehicle stays under the camera.
 */
export class FollowCam {
  private vehicleId: number | null = null;
  private kind: VehType = VehType.Train;

  follow(type: VehType, id: number): void {
    this.kind = type;
    this.vehicleId = id;
  }

  stop(): void {
    this.vehicleId = null;
  }

  get active(): boolean {
    return this.vehicleId !== null;
  }

  get id(): number | null {
    return this.vehicleId;
  }

  get type(): VehType {
    return this.kind;
  }
}
