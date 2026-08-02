/**
 * J3 — the tool FSM's drag measurement and hover-validity wiring (spec 90
 * §4-5). The model itself is covered by `test/ui/highlight_j3.test.ts`; this
 * checks the FSM calls it at the right moments and clears it at the others.
 */
import { describe, it, expect } from 'vitest';
import { ToolController, type ToolHost } from '../../../src/app/tools/tool';
import { TOOL_ACTIONS } from '../../../src/app/tools/actions';
import { GameMap } from '../../../src/sim/map';

interface Harness {
  ctl: ToolController;
  measures: (string | null)[];
  costs: (string | null)[];
  errors: string[];
  submitted: string[];
  map: GameMap;
  /** The last measurement pushed, ignoring the clears that precede a preview. */
  lastMeasure: () => string | null;
}

function harness(): Harness {
  const map = new GameMap(64, 64);
  const measures: (string | null)[] = [];
  const costs: (string | null)[] = [];
  const errors: string[] = [];
  const submitted: string[] = [];

  const host: ToolHost = {
    // The FSM only reaches for `sim.state` (estimates) and `sim.commands`.
    sim: {
      state: { tick: 0 },
      commands: { submit: (c: { type: string }) => { submitted.push(c.type); } },
    } as unknown as ToolHost['sim'],
    map,
    ghost: { show: () => {}, hide: () => {} } as unknown as ToolHost['ghost'],
    onCost: (t) => { costs.push(t); },
    onError: (m) => { errors.push(m); },
    afterCommit: () => {},
    onMeasure: (t) => { measures.push(t); },
  };
  const ctl = new ToolController(host);
  return {
    ctl, measures, costs, errors, submitted, map,
    lastMeasure: () => measures[measures.length - 1] ?? null,
  };
}

/** A tool whose per-tile estimate we control, registered for the test only. */
function registerProbe(ok: (tile: number) => boolean): void {
  TOOL_ACTIONS['j3probe'] = {
    method: 'rect',
    estimate: (_s, tile) => (ok(tile) ? { ok: true, cost: 10 } : { ok: false, cost: 0, error: 'nope' }),
    command: (tile) => ({ type: 'probe', payload: { tile } }),
  };
  TOOL_ACTIONS['j3line'] = {
    method: 'lineX',
    estimate: (_s, tile) => (ok(tile) ? { ok: true, cost: 10 } : { ok: false, cost: 0, error: 'nope' }),
    command: (tile) => ({ type: 'probe', payload: { tile } }),
  };
}

describe('tool FSM measurement (J3)', () => {
  registerProbe(() => true);

  it('says nothing while no drag is in progress', () => {
    const h = harness();
    h.ctl.armTool('j3probe');
    // Arming clears; a move with no pointer-down is ignored entirely.
    expect(h.lastMeasure()).toBeNull();
    h.ctl.onPointerMove({ x: 5, y: 5 });
    expect(h.lastMeasure()).toBeNull();
  });

  it('says nothing for a drag that has not left its starting tile', () => {
    const h = harness();
    h.ctl.armTool('j3probe');
    h.ctl.onPointerDown({ x: 5, y: 5 });
    expect(h.lastMeasure()).toBeNull();
  });

  it('reports the area once a rect drag spans more than one tile', () => {
    const h = harness();
    h.ctl.armTool('j3probe');
    h.ctl.onPointerDown({ x: 5, y: 5 });
    h.ctl.onPointerMove({ x: 8, y: 7 });
    expect(h.lastMeasure()).toBe('Area: 4 x 3');
  });

  it('reports a length for a line tool, following the drag', () => {
    const h = harness();
    h.ctl.armTool('j3line');
    h.ctl.onPointerDown({ x: 3, y: 4 });
    h.ctl.onPointerMove({ x: 9, y: 4 });
    expect(h.lastMeasure()).toBe('Length: 7');
    h.ctl.onPointerMove({ x: 5, y: 4 });
    expect(h.lastMeasure()).toBe('Length: 3');
  });

  it('includes the height difference when the drag crosses a slope', () => {
    const h = harness();
    // Raise one corner the rect rules actually sample: a southward drag reads
    // start (x,y) and end (x+1,y+1).
    h.map.height[h.map.tileXY(9, 8)] = 3;
    h.ctl.armTool('j3probe');
    h.ctl.onPointerDown({ x: 5, y: 5 });
    h.ctl.onPointerMove({ x: 8, y: 7 });
    expect(h.lastMeasure()).toBe('Area: 4 x 3\nHeight difference: 150 m');
  });

  it('clears the measurement on commit', () => {
    const h = harness();
    h.ctl.armTool('j3probe');
    h.ctl.onPointerDown({ x: 5, y: 5 });
    h.ctl.onPointerMove({ x: 8, y: 7 });
    expect(h.lastMeasure()).not.toBeNull();
    h.ctl.onPointerUp({ x: 8, y: 7 });
    expect(h.lastMeasure()).toBeNull();
    expect(h.submitted.length).toBeGreaterThan(0);
  });

  it('clears the measurement on cancel, and again on deselect', () => {
    const h = harness();
    h.ctl.armTool('j3probe');
    h.ctl.onPointerDown({ x: 5, y: 5 });
    h.ctl.onPointerMove({ x: 8, y: 7 });
    h.ctl.cancel(); // aborts the drag, keeps the tool
    expect(h.lastMeasure()).toBeNull();
    expect(h.ctl.activeKind).toBe('j3probe');
    h.ctl.cancel(); // now deselects
    expect(h.lastMeasure()).toBeNull();
    expect(h.ctl.activeKind).toBeNull();
  });

  it('does not read heights off the map when dragging against its edge', () => {
    const h = harness();
    // The rect corner rules sample one tile past the drag's end, so a drag
    // ending on the last row would index out of bounds without clamping.
    h.ctl.armTool('j3probe');
    h.ctl.onPointerDown({ x: 60, y: 60 });
    h.ctl.onPointerMove({ x: 63, y: 63 });
    expect(h.lastMeasure()).toBe('Area: 4 x 4');
  });
});

describe('tool FSM hover validity (J3)', () => {
  it('has no opinion with no tool armed', () => {
    const h = harness();
    expect(h.ctl.hoverValid({ x: 4, y: 4 })).toBeNull();
  });

  it('answers from the tool\'s own dry-run', () => {
    const h = harness();
    // Tile 5,5 on a 64-wide map is index 325; make exactly that one invalid.
    const bad = h.map.tileXY(5, 5);
    registerProbe((tile) => tile !== bad);
    h.ctl.armTool('j3probe');
    expect(h.ctl.hoverValid({ x: 5, y: 5 })).toBe(false);
    expect(h.ctl.hoverValid({ x: 6, y: 5 })).toBe(true);
    registerProbe(() => true);
  });

  it('has no opinion mid-drag — the ghost owns the feedback then', () => {
    const h = harness();
    h.ctl.armTool('j3probe');
    h.ctl.onPointerDown({ x: 5, y: 5 });
    expect(h.ctl.hoverValid({ x: 9, y: 9 })).toBeNull();
  });

  it('has no opinion for a tool with only a whole-rect estimator', () => {
    const h = harness();
    // `rail` is rect-estimated (a line command), so a single-tile question has
    // no answer that means the same thing.
    h.ctl.armTool('rail', { track: 0 });
    expect(h.ctl.hoverValid({ x: 5, y: 5 })).toBeNull();
  });
});
