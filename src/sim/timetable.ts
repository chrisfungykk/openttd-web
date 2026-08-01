/**
 * Shared timetable engine (V1) — extends the P11e train timetable model
 * (spec 22) to the stops-based vehicles (road vehicles, ships). Faithful to
 * ref/openttd @ 15.3 (14ec60f2) timetable_cmd.cpp:
 *  - UpdateVehicleTimetable (timetable_cmd.cpp:469-575)
 *  - CmdSetTimetableStart auto-separation (timetable_cmd.cpp:377-405)
 *
 * A stops-based vehicle carries per-leg `travelTimes[i]` / `waitTimes[i]`
 * aligned to `stops[i]`, plus the four running counters. S5 (spec 59) adds the
 * timetabled/measured distinction and the autofill branch upstream's
 * `UpdateVehicleTimetable` has and V1 omitted.
 * Integer-only, no RNG — safe under the determinism corpus (opt-in per manager).
 */

import { autofillTimeToSet } from './timetable_edit';

export interface TtVehicle {
  id: number;
  stops: number[];
  currentStop: number;
  /** Per-stop timetabled travel/wait ticks (0 = untimetabled). Aligned to stops. */
  travelTimes: number[];
  waitTimes: number[];
  currentOrderTime: number;
  latenessCounter: number;
  timetableStart: number;
  timetableStarted: boolean;
  /**
   * S5 (spec 59 §2): whether each stored time was *intended* rather than
   * observed. Absent means the pre-S5 convention — flagged iff non-zero — so
   * an older save reads back with the timetable it had.
   */
  travelTimetabled?: boolean[];
  waitTimetabled?: boolean[];
  /** S5: per-leg speed cap; `NO_SPEED_LIMIT` = none. Stored, not yet enforced. */
  maxSpeeds?: number[];
  /** S5: `VehicleFlag::AutofillTimetable` / `AutofillPreserveWaitTime`. */
  autofill?: boolean;
  autofillPreserveWait?: boolean;
}

/** Is leg `i`'s travel time timetabled rather than merely measured? */
function travelFlagged(v: TtVehicle, i: number): boolean {
  return v.travelTimetabled?.[i] ?? (v.travelTimes[i] ?? 0) > 0;
}
function waitFlagged(v: TtVehicle, i: number): boolean {
  return v.waitTimetabled?.[i] ?? (v.waitTimes[i] ?? 0) > 0;
}
function setTravelFlag(v: TtVehicle, i: number, on: boolean): void {
  if (!v.travelTimetabled) v.travelTimetabled = v.travelTimes.map((t) => t > 0);
  v.travelTimetabled[i] = on;
}
function setWaitFlag(v: TtVehicle, i: number, on: boolean): void {
  if (!v.waitTimetabled) v.waitTimetabled = v.waitTimes.map((t) => t > 0);
  v.waitTimetabled[i] = on;
}

/** Total cycle duration, or null when any leg is untimetabled (INVALID_TICKS). */
export function ttTotalDuration(v: TtVehicle): number | null {
  if (v.stops.length === 0) return null;
  let sum = 0;
  for (let i = 0; i < v.stops.length; i++) {
    // S5: a leg counts only when its time was *intended*. Pre-S5 vehicles carry
    // no flags, and there "flagged" degenerates to "non-zero" — the old rule.
    if (!travelFlagged(v, i) || !waitFlagged(v, i)) return null;
    sum += (v.travelTimes[i] ?? 0) + (v.waitTimes[i] ?? 0);
  }
  return sum;
}

/**
 * UpdateVehicleTimetable (timetable_cmd.cpp:452-575). `travelling` = a travel
 * leg just finished (arrival); false = a wait leg just finished (departure).
 * first_manual_order = 0 (no implicit orders).
 */
export function ttUpdate(v: TtVehicle, travelling: boolean, currentTick: number): void {
  const timeTaken = v.currentOrderTime;
  v.currentOrderTime = 0;
  const i = v.currentStop;
  if (i < 0 || i >= v.stops.length) return;

  let justStarted = false;
  if (i === 0 && travelling) {
    justStarted = !v.timetableStarted;
    if (v.timetableStart !== 0) {
      v.latenessCounter = currentTick - v.timetableStart; // :498
      v.timetableStart = 0;
    }
    v.timetableStarted = true;
  }
  if (!v.timetableStarted) return; // :506

  // S5 (spec 59 §8): the autofill measurement branch, which V1 omitted. An
  // unflagged wait is always remeasured; an autofilling vehicle remeasures it
  // too unless the player asked to preserve waits.
  const autofilling = v.autofill === true;
  const remeasureWait = !waitFlagged(v, i) || (autofilling && v.autofillPreserveWait !== true);
  if (travelling && remeasureWait) v.waitTimes[i] = 0; // :515

  if (justStarted) return; // :518

  if (travelling || timeTaken > (v.waitTimes[i] ?? 0) || remeasureWait) { // :521
    const timeToSet = autofillTimeToSet(timeTaken);
    if (travelling && (autofilling || !travelFlagged(v, i))) {
      v.travelTimes[i] = timeToSet;
      setTravelFlag(v, i, autofilling);
    } else if (!travelling && (autofilling || !waitFlagged(v, i))) {
      v.waitTimes[i] = timeToSet;
      setWaitFlag(v, i, autofilling);
    }
  }

  // A completed lap turns autofill off (:540-546). We cannot reach here on the
  // first arrival — that path returned at `justStarted`.
  if (i === 0 && travelling) {
    v.autofill = false;
    v.autofillPreserveWait = false;
  }
  if (autofilling) return; // :548 — lateness is not tracked while filling

  const timetabled = travelling
    ? (travelFlagged(v, i) ? (v.travelTimes[i] ?? 0) : 0)
    : (waitFlagged(v, i) ? (v.waitTimes[i] ?? 0) : 0); // :550
  if (timetabled === 0 && (travelling || v.latenessCounter >= 0)) return; // :556
  v.latenessCounter -= timetabled - timeTaken; // :558

  if (v.latenessCounter > timetabled) { // :565
    const cycle = ttTotalDuration(v);
    if (cycle !== null && v.latenessCounter > cycle) v.latenessCounter %= cycle;
  }
}

/** Wait ticks still owed at the current stop (getTimetabledWait − lateness, ≥0). */
export function ttWaitRemaining(v: TtVehicle): number {
  const wait = v.waitTimes[v.currentStop] ?? 0;
  return Math.max(wait - v.latenessCounter, 0);
}

/**
 * Auto-separation: distribute timetable start ticks across a shared route group
 * (CmdSetTimetableStart, timetable_cmd.cpp:377-405). Deterministic order by
 * (currentStop, id). Returns false when the timetable is incomplete or empty.
 */
export function ttSetStart(vehs: TtVehicle[], startTick: number): boolean {
  if (vehs.length === 0) return false;
  const total = ttTotalDuration(vehs[0]!);
  if (total === null) return false;
  const sorted = [...vehs].sort((a, b) => (a.currentStop - b.currentStop) || (a.id - b.id));
  sorted.forEach((v, idx) => {
    v.latenessCounter = 0;
    v.timetableStarted = false;
    v.timetableStart = startTick + Math.trunc((idx * total) / sorted.length); // :400
  });
  return true;
}
