/**
 * Autoreplace window model (pZ) — GAP_SCREENS v2 backlog row 18
 * (`WC_REPLACE_VEHICLE`, `widgets/autoreplace_widget.h:14-42`), unblocked by
 * the pY autoreplace sim.
 *
 * Upstream: ref/openttd @ 15.3 (`14ec60f2`)
 *   src/widgets/autoreplace_widget.h:14-42  the widget list (= the feature list)
 *   src/autoreplace_gui.cpp:437-453         WID_RV_INFO_TAB text
 *   src/autoreplace_gui.cpp:471-482         START/STOP_REPLACE disabled states
 *   src/autoreplace_gui.cpp:560-575         the two button actions
 * Spec: docs/spec/38-autoreplace.md §7
 *
 * Pure presentation over an engine snapshot plus the sim's own rule lookup, so
 * the window can never disagree with what the command would do. Read-only — a
 * rule only changes when START/STOP posts `autoreplace_set`.
 */

/** One row of `WID_RV_LEFT_MATRIX` / `WID_RV_RIGHT_MATRIX`. */
export interface ReplaceEngine {
  id: number;
  name: string;
  /** Left matrix only: how many the company owns in the selected group. */
  count?: number;
  /** The engine this one is currently replaced by (right-hand side preview). */
  replacedBy?: number | null;
}

/** The two matrices' sort criteria (`WID_RV_SORT_DROPDOWN`). */
export enum ReplaceSort {
  EngineName = 0,
  IntroDate = 1,
  Count = 2,
}
export const REPLACE_SORT_NAMES: readonly string[] = ['Name', 'Intro date', 'Count'];

/** Sort a matrix side; ties break on engine id so the order is total. */
export function sortReplaceEngines(
  engines: readonly ReplaceEngine[],
  by: ReplaceSort,
  descending: boolean,
  introDateOf: (id: number) => number,
): ReplaceEngine[] {
  const out = [...engines];
  out.sort((a, b) => {
    let d = 0;
    switch (by) {
      case ReplaceSort.IntroDate: d = introDateOf(a.id) - introDateOf(b.id); break;
      case ReplaceSort.Count: d = (a.count ?? 0) - (b.count ?? 0); break;
      default: d = a.name.localeCompare(b.name);
    }
    return d !== 0 ? d : a.id - b.id;
  });
  return descending ? out.reverse() : out;
}

/**
 * `WID_RV_LEFT_MATRIX` rows: the engines the company actually operates, with
 * their count and an arrow to the replacement when one is set.
 */
export function leftMatrixRows(engines: readonly ReplaceEngine[], nameOf: (id: number) => string): string[] {
  if (engines.length === 0) return ['(no engines in service)'];
  return engines.map((e) => {
    const to = e.replacedBy;
    const arrow = to === null || to === undefined ? '' : ` → ${nameOf(to)}`;
    return `${e.name} ×${e.count ?? 0}${arrow}`;
  });
}

/** `WID_RV_RIGHT_MATRIX` rows: the engines a replacement may be chosen from. */
export function rightMatrixRows(engines: readonly ReplaceEngine[]): string[] {
  if (engines.length === 0) return ['(no compatible engine available)'];
  return engines.map((e) => e.name);
}

/**
 * `WID_RV_INFO_TAB` (`autoreplace_gui.cpp:437-453`): what the left selection is
 * replaced by, in upstream's three states — nothing selected, not replacing,
 * or replacing (with the "when old" variant).
 */
export function replaceInfoLine(
  selectedLeft: ReplaceEngine | null,
  replacement: { to: number; whenOld: boolean } | null,
  nameOf: (id: number) => string,
): string {
  if (!selectedLeft) return 'Not replacing (no engine selected)';
  if (!replacement) return 'Not replacing';
  return replacement.whenOld
    ? `Replacing when old: ${nameOf(replacement.to)}`
    : `Replacing: ${nameOf(replacement.to)}`;
}

/** Which of the two action buttons are live (`autoreplace_gui.cpp:471-482`). */
export interface ReplaceButtons {
  /** `WID_RV_START_REPLACE`. */
  start: boolean;
  /** `WID_RV_STOP_REPLACE`. */
  stop: boolean;
}

/**
 * Button states. START needs both selections **and** the right-hand engine must
 * not itself have a replacement — upstream's loop guard (:476-477). STOP needs
 * a left selection that actually has a rule (:482).
 */
export function replaceButtons(
  selectedLeft: ReplaceEngine | null,
  selectedRight: ReplaceEngine | null,
  leftHasRule: boolean,
  rightHasRule: boolean,
): ReplaceButtons {
  return {
    start: selectedLeft !== null && selectedRight !== null && !rightHasRule,
    stop: selectedLeft !== null && leftHasRule,
  };
}

/**
 * `WID_RV_TRAIN_ENGINEWAGON_DROPDOWN` — the left matrix lists engines or wagons,
 * never both (`autoreplace_gui.cpp` `replace_engines`).
 */
export function filterByKind(
  engines: readonly ReplaceEngine[],
  wagons: boolean,
  isWagon: (id: number) => boolean,
): ReplaceEngine[] {
  return engines.filter((e) => isWagon(e.id) === wagons);
}

/**
 * The right matrix only offers engines a rule could legally point at, so the
 * window never presents a choice the command would refuse. `valid` is the sim's
 * own `checkAutoreplaceValidity` against the left selection.
 */
export function replacementCandidates(
  all: readonly ReplaceEngine[],
  selectedLeft: ReplaceEngine | null,
  valid: (fromId: number, toId: number) => boolean,
): ReplaceEngine[] {
  if (!selectedLeft) return [];
  return all.filter((e) => valid(selectedLeft.id, e.id));
}
