/**
 * Timetable edit commands (S5, spec 59) — `CmdChangeTimetable`,
 * `CmdBulkChangeTimetable`, `CmdSetVehicleOnTime`, `CmdSetTimetableStart` and
 * `CmdAutofillTimetable` (timetable_cmd.cpp:121-450), across all four vehicle
 * kinds.
 *
 * Trains carry per-*order* times (`TrainOrder.travelTime/waitTime`, where
 * presence means "timetabled"); road vehicles, ships and aircraft carry
 * per-*stop* arrays. Both are presented to the pure editor as `TtLeg`s and
 * written back, so the command logic exists once.
 *
 * Every command is a no-op while `timetablesEnabled` is off, so the
 * determinism corpus is untouched.
 */

import { registerCommand } from '../command';
import {
  changeTimetable, bulkChangeTimetable, setVehicleOnTime, setTimetableStart,
  setAutofill, isCompleteTimetable, timetableDuration, emptyLeg,
  NO_SPEED_LIMIT, type TtLeg, type TtSortable,
} from '../timetable_edit';
import { DAY_TICKS } from '../tick';
import type { GameState } from '../state';

/** The four vehicle kinds the timetable commands accept. */
export type TtKind = 'train' | 'road' | 'ship' | 'aircraft';

/** A vehicle's legs, plus how to write an edited one back. */
interface LegView {
  legs: TtLeg[];
  writeBack: () => void;
  isAircraft: boolean;
  numOrders: number;
}

/** Per-stop arrays, as road vehicles / ships / aircraft carry them. */
interface StopsVehicle {
  stops: number[];
  travelTimes: number[];
  waitTimes: number[];
  travelTimetabled?: boolean[];
  waitTimetabled?: boolean[];
  maxSpeeds?: number[];
}

/**
 * Present a stops-based vehicle's parallel arrays as legs.
 *
 * The flag arrays are optional and default to "flagged iff non-zero", which is
 * what the pre-S5 model meant by a stored time — so an existing save reads back
 * with exactly the timetable it had.
 */
function stopsLegs(v: StopsVehicle): LegView {
  const n = v.stops.length;
  const legs: TtLeg[] = [];
  for (let i = 0; i < n; i++) {
    const travelTime = v.travelTimes[i] ?? 0;
    const waitTime = v.waitTimes[i] ?? 0;
    legs.push({
      travelTime,
      waitTime,
      travelTimetabled: v.travelTimetabled?.[i] ?? travelTime > 0,
      waitTimetabled: v.waitTimetabled?.[i] ?? waitTime > 0,
      maxSpeed: v.maxSpeeds?.[i] ?? NO_SPEED_LIMIT,
    });
  }
  return {
    legs,
    numOrders: n,
    isAircraft: false,
    writeBack: (): void => {
      v.travelTimes = legs.map((l) => l.travelTime);
      v.waitTimes = legs.map((l) => l.waitTime);
      v.travelTimetabled = legs.map((l) => l.travelTimetabled);
      v.waitTimetabled = legs.map((l) => l.waitTimetabled);
      v.maxSpeeds = legs.map((l) => l.maxSpeed);
    },
  };
}

/** Trains: per-order times, where an absent value means untimetabled. */
function trainLegs(t: {
  orders: { type: string; travelTime?: number; waitTime?: number; maxSpeed?: number }[];
}): LegView {
  const legs: TtLeg[] = t.orders.map((o) => ({
    travelTime: o.travelTime ?? 0,
    waitTime: o.waitTime ?? 0,
    travelTimetabled: o.travelTime !== undefined,
    waitTimetabled: o.waitTime !== undefined,
    maxSpeed: o.maxSpeed ?? NO_SPEED_LIMIT,
    conditional: o.type === 'conditional',
    // A depot order is not a station, so no wait may be timetabled there.
    noDestination: o.type === 'goto_depot',
  }));
  return {
    legs,
    numOrders: t.orders.length,
    isAircraft: false,
    writeBack: (): void => {
      t.orders.forEach((o, i) => {
        const l = legs[i];
        if (!l) return;
        if (l.travelTimetabled) o.travelTime = l.travelTime; else delete o.travelTime;
        if (l.waitTimetabled) o.waitTime = l.waitTime; else delete o.waitTime;
        o.maxSpeed = l.maxSpeed;
      });
    },
  };
}

/** Resolve `(kind, id)` to its legs, or null. */
function legsFor(state: GameState, kind: string, id: number): LegView | null {
  switch (kind) {
    case 'train': {
      const t = state.trainManager.trains.get(id);
      if (!t || !state.trainManager.timetablesEnabled) return null;
      return trainLegs(t as unknown as Parameters<typeof trainLegs>[0]);
    }
    case 'road': {
      const rv = state.roadVehicles.vehicles.get(id);
      if (!rv || !state.roadVehicles.timetablesEnabled) return null;
      return stopsLegs(rv as unknown as StopsVehicle);
    }
    case 'ship': {
      const s = state.waterAir.ships.get(id);
      if (!s || !state.waterAir.timetablesEnabled) return null;
      return stopsLegs(s as unknown as StopsVehicle);
    }
    case 'aircraft': {
      const a = state.waterAir.aircraft.get(id);
      if (!a || !state.waterAir.timetablesEnabled) return null;
      const view = stopsLegs(a as unknown as StopsVehicle);
      // Aircraft reject a per-leg speed limit outright (timetable_cmd.cpp:180).
      return { ...view, isAircraft: true };
    }
    default:
      return null;
  }
}

/** The vehicle fields the group commands read and write. */
interface TtVehicleRef {
  id: number;
  latenessCounter: number;
  timetableStart: number;
  timetableStarted: boolean;
  autofill?: boolean;
  autofillPreserveWait?: boolean;
  currentOrder?: number;
  currentStop?: number;
  currentOrderTime: number;
}

function vehicleRef(state: GameState, kind: string, id: number): TtVehicleRef | null {
  const v =
    kind === 'train' ? state.trainManager.trains.get(id)
      : kind === 'road' ? state.roadVehicles.vehicles.get(id)
        : kind === 'ship' ? state.waterAir.ships.get(id)
          : kind === 'aircraft' ? state.waterAir.aircraft.get(id)
            : undefined;
  return (v as unknown as TtVehicleRef) ?? null;
}

/**
 * A sortable view over a vehicle. The editor mutates the view's counters, so
 * `commit` copies them back — an explicit round trip rather than a live proxy,
 * because the two order models spell "where am I" differently (`currentOrder`
 * on trains, `currentStop` on the stops-based kinds).
 */
interface TtView extends TtSortable {
  commit(): void;
}

function viewOf(v: TtVehicleRef): TtView {
  const view: TtView = {
    id: v.id,
    latenessCounter: v.latenessCounter,
    timetableStart: v.timetableStart,
    timetableStarted: v.timetableStarted,
    autofill: v.autofill ?? false,
    autofillPreserveWait: v.autofillPreserveWait ?? false,
    currentOrder: v.currentOrder ?? v.currentStop ?? 0,
    // We have no OT_LOADING distinction, so no vehicle claims to be loading;
    // the sorter then reduces to "closest to the first stop" (spec 59 §6).
    loading: false,
    currentOrderTime: v.currentOrderTime,
    unitNumber: v.id,
    commit(): void {
      v.latenessCounter = view.latenessCounter;
      v.timetableStart = view.timetableStart;
      v.timetableStarted = view.timetableStarted;
      v.autofill = view.autofill ?? false;
      v.autofillPreserveWait = view.autofillPreserveWait ?? false;
    },
  };
  return view;
}

/** Every vehicle of this kind, ascending by id — our stand-in for shared orders. */
function groupViews(state: GameState, kind: string, selfId: number): TtView[] {
  const ids =
    kind === 'train' ? [...state.trainManager.trains.keys()]
      : kind === 'road' ? [...state.roadVehicles.vehicles.keys()]
        : kind === 'ship' ? [...state.waterAir.ships.keys()]
          : kind === 'aircraft' ? [...state.waterAir.aircraft.keys()]
            : [];
  const out: TtView[] = [];
  // The selected vehicle goes first: `setVehicleOnTime`'s single-vehicle path
  // reads `vehicles[0]`.
  const self = vehicleRef(state, kind, selfId);
  if (self) out.push(viewOf(self));
  for (const other of [...ids].sort((a, b) => a - b)) {
    if (other === selfId) continue;
    const r = vehicleRef(state, kind, other);
    if (r) out.push(viewOf(r));
  }
  return out;
}

export function registerTimetableCommands(): void {
  // change_timetable {kind, id, order, mtf, data}
  registerCommand('change_timetable', (state, cmd) => {
    const view = legsFor(state, String(cmd.payload['kind']), Number(cmd.payload['id']));
    if (!view) return;
    const leg = view.legs[Number(cmd.payload['order'])];
    if (!leg) return;
    const r = changeTimetable(leg, Number(cmd.payload['mtf']), Number(cmd.payload['data']) | 0, view.isAircraft);
    if (r.ok && r.changed) view.writeBack();
  });

  // bulk_change_timetable {kind, id, mtf, data}
  registerCommand('bulk_change_timetable', (state, cmd) => {
    const view = legsFor(state, String(cmd.payload['kind']), Number(cmd.payload['id']));
    if (!view) return;
    const n = bulkChangeTimetable(
      view.legs, Number(cmd.payload['mtf']), Number(cmd.payload['data']) | 0, view.isAircraft,
    );
    if (n > 0) view.writeBack();
  });

  // set_vehicle_on_time {kind, id, group: 0|1}
  registerCommand('set_vehicle_on_time', (state, cmd) => {
    const kind = String(cmd.payload['kind']);
    const id = Number(cmd.payload['id']);
    if (!legsFor(state, kind, id)) return; // also enforces the flag
    const group = Number(cmd.payload['group'] ?? 0) === 1;
    const views = groupViews(state, kind, id);
    if (views.length === 0) return;
    setVehicleOnTime(group ? views : views.slice(0, 1), group);
    for (const v of views) v.commit();
  });

  // set_timetable_start {kind, id, tick, all: 0|1}
  registerCommand('set_timetable_start', (state, cmd) => {
    const kind = String(cmd.payload['kind']);
    const id = Number(cmd.payload['id']);
    const view = legsFor(state, kind, id);
    if (!view) return;
    const all = Number(cmd.payload['all'] ?? 0) === 1;
    const startTick = Number(cmd.payload['tick']) | 0;
    const views = groupViews(state, kind, id);
    if (views.length === 0) return;
    const vehicles = all ? views : views.slice(0, 1);
    // The date checks run against the economy calendar; a start tick in the
    // past by more than a year, or beyond 15 years ahead, is refused.
    const currentDate = state.economy.day + state.economy.month * 30 + state.economy.year * 365;
    const startDate = currentDate + Math.trunc((startTick - state.tick) / DAY_TICKS);
    setTimetableStart(vehicles, startTick, all, {
      total: timetableDuration(view.legs),
      complete: isCompleteTimetable(view.legs),
      numOrders: view.numOrders,
      startDate,
      currentDate,
      maxDate: (5000 - 1920) * 365,
      dayTicks: DAY_TICKS,
    });
    for (const v of views) v.commit();
  });

  // autofill_timetable {kind, id, on: 0|1, preserve: 0|1}
  registerCommand('autofill_timetable', (state, cmd) => {
    const kind = String(cmd.payload['kind']);
    const id = Number(cmd.payload['id']);
    if (!legsFor(state, kind, id)) return;
    const views = groupViews(state, kind, id);
    const self = views[0];
    if (!self) return;
    setAutofill(
      self, views,
      Number(cmd.payload['on'] ?? 1) === 1,
      Number(cmd.payload['preserve'] ?? 0) === 1,
    );
    for (const v of views) v.commit();
  });
}

/** Re-exported so the UI can build a leg without importing the sim internals. */
export { emptyLeg };
