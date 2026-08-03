/**
 * U2 acceptance — no keyboard path skips the tool FSM (spec 48 §7).
 *
 * Before U2, `main.ts` bound 1-4 / T / G / B / X to direct
 * `sim.commands.submit` calls at the picked tile, so those builds had no ghost,
 * no cost estimate, no drag and no error window. The check is structural: every
 * `keydown` listener in `src/app` must route through the hotkey registry, and
 * the tool commands must set a tool the FSM knows.
 */
import { describe, it, expect } from 'vitest';
import mainSrc from '../../src/app/main.ts?raw';
// Q6: the router moved to `keyboard.ts` when main.ts hit its structure cap.
// The check is unchanged — exactly one listener in the app, and it routes
// through the hotkey registry — it just follows the code.
import keyboardSrc from '../../src/app/keyboard.ts?raw';
// R2: the `tool.*` action table moved out of main.ts when the icon toolbar
// pushed the file back over its structure cap. Same wiring, same check, new
// file — the rule is about where a build can be triggered from, not which
// module holds the table.
import toolActionsSrc from '../../src/app/tool_actions.ts?raw';
import { TOOL_ACTIONS } from '../../src/app/tools/actions';
import { COMMAND_SPECS } from '../../src/app/commands_table';

/** Bodies of every `addEventListener('keydown', …)` callback in a source file. */
function keydownBodies(src: string): string[] {
  const out: string[] = [];
  const marker = "addEventListener('keydown'";
  let i = src.indexOf(marker);
  while (i >= 0) {
    // Walk from the marker to the matching close paren of addEventListener(…).
    const open = src.indexOf('(', i + marker.length - 1);
    let depth = 0;
    let j = src.indexOf('(', i);
    for (; j < src.length; j++) {
      const ch = src[j];
      if (ch === '(') depth++;
      else if (ch === ')') {
        depth--;
        if (depth === 0) break;
      }
    }
    out.push(src.slice(open, j));
    i = src.indexOf(marker, j);
  }
  return out;
}

describe('tool-FSM routing (spec 48 §7)', () => {
  const bodies = [...keydownBodies(mainSrc), ...keydownBodies(keyboardSrc)];

  it('the app still installs exactly one keydown listener', () => {
    // The U2 registry handler, in `keyboard.ts` since Q6. If a second appears,
    // it needs justifying here.
    expect(bodies).toHaveLength(1);
    // And it is not in main.ts any more: a new inline listener there would be
    // exactly the drift this test exists to catch.
    expect(keydownBodies(mainSrc)).toHaveLength(0);
  });

  it('no keydown handler submits a command directly', () => {
    for (const b of bodies) {
      expect(b).not.toMatch(/commands\.submit/);
      expect(b).not.toMatch(/submitCmd\(/);
    }
  });

  it('the deleted build bypass leaves no trace', () => {
    // The old handler's giveaway payloads, at any indentation.
    expect(mainSrc).not.toMatch(/e\.key\.toLowerCase\(\)[\s\S]{0,400}build_rail_depot/);
    expect(mainSrc).not.toMatch(/k === 't' \|\| k === 'g'/);
  });

  it('every tool.* command targets a tool the FSM registers', () => {
    // The action ids the commands set, read out of the spec table's ids.
    const toolCommands = COMMAND_SPECS.filter((s) => s.id.startsWith('tool.'));
    expect(toolCommands.length).toBeGreaterThan(0);
    // `tool_actions.ts` wires each to a setTool('<kind>') call; extract the kind.
    for (const c of toolCommands) {
      // These arm nothing: cancel clears the FSM, and the two windows are
      // openers the icon toolbar groups under Tools for the player's sake.
      if (c.id === 'tool.cancel' || c.id === 'tool.fundIndustry') continue;
      const m = new RegExp(`'${c.id}':[^\\n]*setTool\\('([a-z_]+)'`).exec(toolActionsSrc);
      expect(m, `${c.id} has no setTool wiring`).not.toBeNull();
      expect(TOOL_ACTIONS[m![1]!], `${c.id} sets unknown tool '${m![1]}'`).toBeDefined();
    }
  });

  it('the camera no longer claims I/Q/E itself (they are registry commands)', async () => {
    const camSrc = (await import('../../src/render/camera.ts?raw')).default;
    expect(camSrc).not.toMatch(/e\.key === 'i' \|\| e\.key === 'I'/);
    expect(camSrc).not.toMatch(/e\.key === 'q' \|\| e\.key === 'Q'/);
  });
});
