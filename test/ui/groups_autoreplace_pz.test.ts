/**
 * pZ — group-list pane + autoreplace window (GAP_SCREENS v2 backlog row 18).
 *
 * Pure presentation over the pX/pY sim, so every assertion here is on the model
 * modules; nothing issues a command and nothing touches the hash.
 */

import { describe, expect, it } from 'vitest';
import { ALL_GROUP, DEFAULT_GROUP } from '../../src/sim/groups';
import {
  groupButtons, groupInfoLine, groupLineAt, groupLines, groupRowText, toggleFolded,
  type GroupRow,
} from '../../src/ui/group_list';
import {
  REPLACE_SORT_NAMES, ReplaceSort, filterByKind, leftMatrixRows, replaceButtons,
  replaceInfoLine, replacementCandidates, rightMatrixRows, sortReplaceEngines,
  type ReplaceEngine,
} from '../../src/ui/autoreplace_pane';

/* ------------------------------------------------------------ group list */

function grp(id: number, over: Partial<GroupRow> = {}): GroupRow {
  return { id, name: `G${id}`, parent: -1, vehicleCount: 0, protected: false, ...over };
}

describe('pZ group tree (group_widget.h:14-39)', () => {
  it('always leads with the two pseudo-group entries', () => {
    const ls = groupLines([], { all: 7, ungrouped: 3 });
    expect(ls).toHaveLength(2);
    expect(ls[0]!.id).toBe(ALL_GROUP);
    expect(ls[0]!.text).toContain('7');
    expect(ls[1]!.id).toBe(DEFAULT_GROUP);
    expect(ls[1]!.text).toContain('3');
    expect(ls.every((l) => l.pseudo)).toBe(true);
  });

  it('walks the tree depth-first with children in ascending id', () => {
    const ls = groupLines([
      grp(0), grp(2, { parent: 0 }), grp(1, { parent: 0 }), grp(3),
    ], { all: 0, ungrouped: 0 });
    expect(ls.slice(2).map((l) => l.id)).toEqual([0, 1, 2, 3]);
    expect(ls.slice(2).map((l) => l.depth)).toEqual([0, 1, 1, 0]);
  });

  it('a folded group hides its subtree', () => {
    const ls = groupLines([
      grp(0, { folded: true }), grp(1, { parent: 0 }),
    ], { all: 0, ungrouped: 0 });
    expect(ls.slice(2).map((l) => l.id)).toEqual([0]);
  });

  it('treats a group whose parent is missing as a root', () => {
    const ls = groupLines([grp(5, { parent: 99 })], { all: 0, ungrouped: 0 });
    expect(ls.slice(2).map((l) => l.id)).toEqual([5]);
    expect(ls[2]!.depth).toBe(0);
  });

  it('rows show indent, count and the protection lock', () => {
    expect(groupRowText(grp(1, { name: 'Ore', vehicleCount: 4 }), 0)).toBe('Ore (4)');
    expect(groupRowText(grp(1, { name: 'Ore', vehicleCount: 4 }), 2)).toBe('    Ore (4)');
    expect(groupRowText(grp(1, { name: 'Ore', protected: true }), 0)).toContain('🔒');
    expect(groupRowText(grp(1, { name: 'Ore', folded: true }), 0)).toContain('▸');
  });

  it('toggleFolded flips membership', () => {
    const a = toggleFolded(new Set<number>(), 3);
    expect(a.has(3)).toBe(true);
    expect(toggleFolded(a, 3).has(3)).toBe(false);
  });

  it('resolves a row click, and out-of-range to null', () => {
    const ls = groupLines([grp(0)], { all: 0, ungrouped: 0 });
    expect(groupLineAt(ls, 2)!.id).toBe(0);
    expect(groupLineAt(ls, 99)).toBeNull();
  });
});

describe('pZ group buttons', () => {
  const real = { id: 0, text: 'G0', depth: 0, pseudo: false };
  const pseudo = { id: ALL_GROUP, text: 'All', depth: 0, pseudo: true };

  it('needs a real group for delete / rename / livery / protection', () => {
    const b = groupButtons(real, 1);
    expect(b.delete && b.rename && b.livery && b.protection).toBe(true);
    const p = groupButtons(pseudo, 1);
    expect(p.delete || p.rename || p.livery || p.protection).toBe(false);
  });

  it('create is always live; start/stop need a non-empty selection', () => {
    expect(groupButtons(null, 0).create).toBe(true);
    expect(groupButtons(real, 0).startAll).toBe(false);
    expect(groupButtons(pseudo, 5).startAll).toBe(true);
    expect(groupButtons(null, 5).stopAll).toBe(false);
  });

  it('the info line reports the selection', () => {
    expect(groupInfoLine(null, null)).toContain('Select');
    expect(groupInfoLine(real, null)).toContain('no vehicles');
    expect(groupInfoLine(real, { vehicles: 1, profitLastYear: 50 })).toBe('1 vehicle · last year £50');
    expect(groupInfoLine(real, { vehicles: 2, profitLastYear: 0 })).toContain('2 vehicles');
  });
});

/* --------------------------------------------------------- autoreplace */

function re(id: number, over: Partial<ReplaceEngine> = {}): ReplaceEngine {
  return { id, name: `E${id}`, ...over };
}

describe('pZ autoreplace matrices (autoreplace_widget.h:14-42)', () => {
  it('left rows show count and the replacement arrow', () => {
    const rows = leftMatrixRows(
      [re(1, { count: 3, replacedBy: 2 }), re(4, { count: 1, replacedBy: null })],
      (id) => `E${id}`,
    );
    expect(rows[0]).toBe('E1 ×3 → E2');
    expect(rows[1]).toBe('E4 ×1');
  });

  it('empty matrices render an explicit note', () => {
    expect(leftMatrixRows([], (id) => `E${id}`)[0]).toContain('no engines');
    expect(rightMatrixRows([])[0]).toContain('no compatible');
  });

  it('sorts by name, intro date or count, with an id tie-break', () => {
    const list = [re(2, { name: 'B', count: 5 }), re(1, { name: 'A', count: 5 })];
    const intro = (id: number): number => (id === 1 ? 900 : 100);
    expect(sortReplaceEngines(list, ReplaceSort.EngineName, false, intro).map((e) => e.id)).toEqual([1, 2]);
    expect(sortReplaceEngines(list, ReplaceSort.IntroDate, false, intro).map((e) => e.id)).toEqual([2, 1]);
    // equal counts ⇒ the id tie-break decides
    expect(sortReplaceEngines(list, ReplaceSort.Count, false, intro).map((e) => e.id)).toEqual([1, 2]);
    expect(sortReplaceEngines(list, ReplaceSort.EngineName, true, intro).map((e) => e.id)).toEqual([2, 1]);
    expect(REPLACE_SORT_NAMES).toHaveLength(3);
  });

  it('the right matrix only offers engines the command would accept', () => {
    const all = [re(1), re(2), re(3)];
    const cands = replacementCandidates(all, re(1), (from, to) => from === 1 && to !== 3);
    expect(cands.map((e) => e.id)).toEqual([1, 2]);
    expect(replacementCandidates(all, null, () => true)).toEqual([]);
  });

  it('filterByKind splits engines from wagons', () => {
    const all = [re(1), re(2)];
    const isWagon = (id: number): boolean => id === 2;
    expect(filterByKind(all, false, isWagon).map((e) => e.id)).toEqual([1]);
    expect(filterByKind(all, true, isWagon).map((e) => e.id)).toEqual([2]);
  });
});

describe('pZ autoreplace info + buttons (autoreplace_gui.cpp:437-482)', () => {
  it('reports the three info-tab states', () => {
    const nameOf = (id: number): string => `E${id}`;
    expect(replaceInfoLine(null, null, nameOf)).toContain('no engine selected');
    expect(replaceInfoLine(re(1), null, nameOf)).toBe('Not replacing');
    expect(replaceInfoLine(re(1), { to: 2, whenOld: false }, nameOf)).toBe('Replacing: E2');
    expect(replaceInfoLine(re(1), { to: 2, whenOld: true }, nameOf)).toBe('Replacing when old: E2');
  });

  it('START needs both selections and a rule-free right engine (:476)', () => {
    expect(replaceButtons(re(1), re(2), false, false).start).toBe(true);
    expect(replaceButtons(re(1), null, false, false).start).toBe(false);
    expect(replaceButtons(null, re(2), false, false).start).toBe(false);
    // the loop guard: the replacement itself already has a replacement
    expect(replaceButtons(re(1), re(2), false, true).start).toBe(false);
  });

  it('STOP needs a left selection that has a rule (:482)', () => {
    expect(replaceButtons(re(1), null, true, false).stop).toBe(true);
    expect(replaceButtons(re(1), null, false, false).stop).toBe(false);
    expect(replaceButtons(null, null, true, false).stop).toBe(false);
  });
});
