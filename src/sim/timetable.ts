/**
 * Shared timetable engine (V1) — extends the P11e train timetable model
 * (spec 22) to the stops-based vehicles (road vehicles, ships). Faithful to
 * ref/openttd @ 15.3 (14ec60f2) timetable_cmd.cpp:
 *  - UpdateVehicleTimetable (timetable_cmd.cpp:469-575)
 *  - CmdSetTimetableStart auto-separation (timetable_cmd.cpp:377-405)
 *
 * A stops-based vehicle carries per-leg `travelTimes[i]` / `waitTimes[i]`
 * aligned to `stops[i]` (0 = untimetabled), plus the four running counters.
 * Integer-only, no RNG — safe under the determinism corpus (opt-in per manager).
 */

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
}

/** Total cycle duration, or null when any leg is untimetabled (INVALID_TICKS). */
export function ttTotalDuration(v: TtVehicle): number | null {
  if (v.stops.length === 0) return null;
  let sum = 0;
  for (let i = 0; i < v.stops.length; i++) {
    const tv = v.travelTimes[i] ?? 0;
    const wt = v.waitTimes[i] ?? 0;
    if (tv === 0 || wt === 0) return null;
    sum += tv + wt;
  }
  return sum;
}

/**
 * UpdateVehicleTimetable (timetable_cmd.cpp:469-575). `travelling` = a travel
 * leg just finished (arrival); false = a wait leg just finished (departure).
 * first_manual_order = 0 (no implicit orders); autofill not ported.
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
  if (justStarted) return; // :518

  const timetabled = travelling ? (v.travelTimes[i] ?? 0) : (v.waitTimes[i] ?? 0); // :550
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
