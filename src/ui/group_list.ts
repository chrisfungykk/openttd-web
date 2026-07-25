/**
 * Group-list window model (pZ) — `WC_*_LIST` group pane
 * (`widgets/group_widget.h:14-39`), unblocked by the pX group sim.
 *
 * Upstream: ref/openttd @ 15.3 (`14ec60f2`)
 *   src/widgets/group_widget.h:14-39  the widget list (= the feature list)
 *   src/group_gui.cpp                 the group tree pane, indent + fold, the
 *                                     ALL_VEHICLES / DEFAULT_VEHICLES entries
 *   src/group_cmd.cpp:819-889         the recursive counts the rows display
 * Spec: docs/spec/37-vehicle-groups.md §3
 *
 * Pure presentation over a group snapshot. Every action routes through a pX
 * command (`group_create` / `group_delete` / `group_alter` / `group_set_flag`),
 * so nothing here can affect determinism.
 */

import { ALL_GROUP, DEFAULT_GROUP } from '../sim/groups';

/** A group as the list pane sees it. */
export interface GroupRow {
  id: number;
  /** Display name — the custom one, else "Group N". */
  name: string;
  parent: number;
  /** Vehicles in this group **and its descendants** (GetGroupNumVehicle). */
  vehicleCount: number;
  /** `GroupFlag::ReplaceProtection` — shown as a lock marker. */
  protected: boolean;
  /** Collapsed in the tree (`Group::folded`, GUI-only). */
  folded?: boolean;
}

/** A flattened tree line: a real group at some depth, or a pseudo-group entry. */
export interface GroupLine {
  /** Group id, or the ALL_GROUP / DEFAULT_GROUP sentinel. */
  id: number;
  text: string;
  depth: number;
  /** True for the two fixed header entries (`WID_GL_ALL/DEFAULT_VEHICLES`). */
  pseudo: boolean;
}

/**
 * Flatten the group forest into display order: `WID_GL_ALL_VEHICLES`, then
 * `WID_GL_DEFAULT_VEHICLES`, then each root's subtree depth-first with children
 * in ascending id. A folded group's subtree is omitted.
 */
export function groupLines(
  groups: readonly GroupRow[],
  counts: { all: number; ungrouped: number },
): GroupLine[] {
  const out: GroupLine[] = [
    { id: ALL_GROUP, text: `All vehicles (${counts.all})`, depth: 0, pseudo: true },
    { id: DEFAULT_GROUP, text: `Ungrouped (${counts.ungrouped})`, depth: 0, pseudo: true },
  ];
  const byParent = new Map<number, GroupRow[]>();
  const ids = new Set(groups.map((g) => g.id));
  for (const g of groups) {
    // A group whose parent is not in the snapshot is treated as a root.
    const key = ids.has(g.parent) ? g.parent : -1;
    const list = byParent.get(key) ?? [];
    list.push(g);
    byParent.set(key, list);
  }
  for (const list of byParent.values()) list.sort((a, b) => a.id - b.id);

  const walk = (parent: number, depth: number): void => {
    for (const g of byParent.get(parent) ?? []) {
      out.push({ id: g.id, text: groupRowText(g, depth), depth, pseudo: false });
      if (!g.folded) walk(g.id, depth + 1);
    }
  };
  walk(-1, 0);
  return out;
}

/** One tree row: indent, fold marker, name, recursive vehicle count, lock. */
export function groupRowText(g: GroupRow, depth: number): string {
  const indent = '  '.repeat(depth);
  const fold = g.folded ? '▸ ' : '';
  const lock = g.protected ? ' 🔒' : '';
  return `${indent}${fold}${g.name} (${g.vehicleCount})${lock}`;
}

/** Which group-pane buttons are live for the current selection. */
export interface GroupButtons {
  /** `WID_GL_CREATE_GROUP` — always available. */
  create: boolean;
  /** `WID_GL_DELETE_GROUP` / `RENAME_GROUP` / `LIVERY_GROUP` — need a real group. */
  delete: boolean;
  rename: boolean;
  livery: boolean;
  /** `WID_GL_REPLACE_PROTECTION` — needs a real group; reflects the flag. */
  protection: boolean;
  /** `WID_GL_START_ALL` / `STOP_ALL` — need a non-empty selection. */
  startAll: boolean;
  stopAll: boolean;
}

/**
 * Button states. The two pseudo-groups can be selected (and their vehicles
 * started/stopped) but cannot be renamed, deleted, coloured or protected.
 */
export function groupButtons(selected: GroupLine | null, vehicleCount: number): GroupButtons {
  const real = selected !== null && !selected.pseudo;
  return {
    create: true,
    delete: real,
    rename: real,
    livery: real,
    protection: real,
    startAll: selected !== null && vehicleCount > 0,
    stopAll: selected !== null && vehicleCount > 0,
  };
}

/** `WID_GL_INFO`: the selected group's counts, as the pane's footer. */
export function groupInfoLine(
  selected: GroupLine | null,
  stats: { vehicles: number; profitLastYear: number } | null,
): string {
  if (!selected) return 'Select a group.';
  if (!stats) return `${selected.text.trim()}: no vehicles`;
  return `${stats.vehicles} vehicle${stats.vehicles === 1 ? '' : 's'} · last year £${stats.profitLastYear}`;
}

/** Resolve a tree-row click to the group it names (null when out of range). */
export function groupLineAt(lines: readonly GroupLine[], row: number): GroupLine | null {
  return lines[row] ?? null;
}

/** Toggle a group's folded state, returning the new set (GUI-only, NOSAVE). */
export function toggleFolded(folded: ReadonlySet<number>, groupId: number): Set<number> {
  const next = new Set(folded);
  if (!next.delete(groupId)) next.add(groupId);
  return next;
}
