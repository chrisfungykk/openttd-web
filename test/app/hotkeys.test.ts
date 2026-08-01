/**
 * U2 oracles — the hotkey registry (spec 48 §3-§5). Ports of
 * `HotkeyList::CheckMatch` (hotkeys.cpp:301-311), `::Load` (:269-284) and
 * `::Save` (:286-297), plus the default-binding table (spec 48 §5).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { HotkeyRegistry, type Command } from '../../src/app/hotkeys';
import {
  allCommandSpecs, COMMAND_SPECS, buildCommands, transparencySpecs,
} from '../../src/app/commands_table';
import {
  parseKeycode, WKC_CTRL, WKC_SHIFT, WKC_GLOBAL_HOTKEY, WKC_NONE, WKC_F1,
} from '../../src/app/keycode';

const cmd = (id: string, defaults: number[] = []): Command => ({
  id, category: 'Test', title: id, run: () => {}, defaults,
});

// The registry persists through localStorage; provide the minimum surface.
function installStorage(): void {
  const data = new Map<string, string>();
  (globalThis as unknown as { localStorage: Storage }).localStorage = {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
    clear: () => data.clear(),
    key: () => null,
    length: 0,
  } as unknown as Storage;
}

describe('HotkeyRegistry.match (hotkeys.cpp:301-311)', () => {
  it('matches a bound keycode and misses an unbound one', () => {
    const r = new HotkeyRegistry();
    r.register(cmd('a', [parseKeycode('CTRL+K')!]));
    expect(r.match(parseKeycode('CTRL+K')!)?.id).toBe('a');
    expect(r.match(parseKeycode('CTRL+J')!)).toBeNull();
  });

  it('never matches WKC_NONE (a bare modifier press)', () => {
    const r = new HotkeyRegistry();
    r.register(cmd('a', [WKC_NONE]));
    expect(r.match(WKC_NONE)).toBeNull();
  });

  it('a GLOBAL-flagged binding matches the plain keycode', () => {
    const r = new HotkeyRegistry();
    r.register(cmd('a', [WKC_GLOBAL_HOTKEY | 'D'.charCodeAt(0)]));
    expect(r.match('D'.charCodeAt(0))?.id).toBe('a');
  });

  it('globalOnly ignores a non-global binding (CheckMatch global_only)', () => {
    const r = new HotkeyRegistry();
    r.register(cmd('plain', ['D'.charCodeAt(0)]));
    r.register(cmd('glob', [WKC_GLOBAL_HOTKEY | 'E'.charCodeAt(0)]));
    expect(r.match('D'.charCodeAt(0), true)).toBeNull();
    expect(r.match('E'.charCodeAt(0), true)?.id).toBe('glob');
  });

  it('a command may carry several bindings (Hotkey::AddKeycode)', () => {
    const r = new HotkeyRegistry();
    r.register(cmd('pause', [WKC_F1, parseKeycode('PAUSE')!, parseKeycode('SPACE')!]));
    for (const s of ['F1', 'PAUSE', 'SPACE']) {
      expect(r.match(parseKeycode(s)!)?.id).toBe('pause');
    }
  });

  it('duplicate bindings resolve first-registered-wins, and conflicts() lists both', () => {
    const r = new HotkeyRegistry();
    const k = parseKeycode('CTRL+K')!;
    r.register(cmd('first', [k]));
    r.register(cmd('second', [k]));
    expect(r.match(k)?.id).toBe('first');
    expect(r.conflicts(k).map((c) => c.id)).toEqual(['first', 'second']);
  });

  it('dispatch runs the bound command and reports whether one matched', () => {
    const r = new HotkeyRegistry();
    let hits = 0;
    r.register({ ...cmd('a', [parseKeycode('CTRL+K')!]), run: () => { hits++; } });
    expect(r.dispatch(parseKeycode('CTRL+K')!)).toBe(true);
    expect(r.dispatch(parseKeycode('CTRL+J')!)).toBe(false);
    expect(hits).toBe(1);
  });
});

describe('rebinding + persistence (hotkeys.cpp:269-297)', () => {
  beforeEach(installStorage);

  it('setKeycodes replaces the binding set and notifies', () => {
    const r = new HotkeyRegistry();
    r.register(cmd('a', [parseKeycode('CTRL+K')!]));
    let changes = 0;
    r.onChange(() => { changes++; });
    r.setKeycodes('a', [parseKeycode('F7')!]);
    expect(r.match(parseKeycode('CTRL+K')!)).toBeNull();
    expect(r.match(parseKeycode('F7')!)?.id).toBe('a');
    expect(changes).toBe(1);
  });

  it('a stored entry replaces the defaults, and "" unbinds (:275-280)', () => {
    const r = new HotkeyRegistry();
    r.register(cmd('a', [parseKeycode('CTRL+K')!]));
    r.register(cmd('b', [parseKeycode('F7')!]));
    r.applyStored({ a: 'F9', b: '' });
    expect(r.match(parseKeycode('CTRL+K')!)).toBeNull(); // default cleared
    expect(r.match(parseKeycode('F9')!)?.id).toBe('a');
    expect(r.keycodesOf('b')).toEqual([]);
  });

  it('unknown ids, non-strings and malformed values are dropped, not thrown on', () => {
    const r = new HotkeyRegistry();
    r.register(cmd('a', [parseKeycode('CTRL+K')!]));
    r.applyStored({ nope: 'F9', a: 7 as unknown as string });
    expect(r.match(parseKeycode('CTRL+K')!)?.id).toBe('a'); // default kept
    r.applyStored({ a: 'GARBAGE+NOPE' });
    expect(r.keycodesOf('a')).toEqual([]); // parsed to nothing = unbound
  });

  it('save → load round-trips every binding', () => {
    const a = new HotkeyRegistry();
    a.register(cmd('x', [parseKeycode('CTRL+K')!]));
    a.setKeycodes('x', [parseKeycode('SHIFT+F3')!, parseKeycode('PAUSE')!]);
    const b = new HotkeyRegistry();
    b.register(cmd('x', [parseKeycode('CTRL+K')!]));
    b.load();
    expect(b.keycodesOf('x')).toEqual(a.keycodesOf('x'));
  });

  it('resetDefaults restores the registered defaults', () => {
    const r = new HotkeyRegistry();
    r.register(cmd('x', [parseKeycode('CTRL+K')!]));
    r.setKeycodes('x', []);
    r.resetDefaults();
    expect(r.match(parseKeycode('CTRL+K')!)?.id).toBe('x');
  });

  it('a duplicate command id is a wiring bug and throws', () => {
    const r = new HotkeyRegistry();
    r.register(cmd('x'));
    expect(() => r.register(cmd('x'))).toThrow(/duplicate/);
  });
});

describe('default command table (spec 48 §5)', () => {
  const specs = allCommandSpecs();

  it('ids are unique across the static and generated blocks', () => {
    const ids = specs.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('ports the maintoolbar F-key row verbatim (toolbar_gui.cpp:2118-2134)', () => {
    const by = (id: string) => specs.find((s) => s.id === id)!;
    expect(by('game.pause').defaults).toContain(parseKeycode('F1')!);
    expect(by('game.pause').defaults).toContain(parseKeycode('PAUSE')!);
    expect(by('win.settings').defaults).toEqual([parseKeycode('F2')!]);
    expect(by('view.map').defaults).toEqual([parseKeycode('F4')!, parseKeycode('M')!]);
    expect(by('win.towns').defaults).toEqual([parseKeycode('F5')!]);
    expect(by('win.industries').defaults).toEqual([parseKeycode('F12')!]);
    expect(by('win.fleet').defaults).toEqual([parseKeycode('SHIFT+F1')!]);
  });

  it('ports the SHIFT+F7..F11 build row (toolbar_gui.cpp:2140-2146)', () => {
    const by = (id: string) => specs.find((s) => s.id === id)!;
    expect(by('build.rail').defaults).toEqual([parseKeycode('SHIFT+F7')!]);
    expect(by('build.road').defaults).toEqual([parseKeycode('SHIFT+F8')!]);
    expect(by('build.water').defaults).toEqual([parseKeycode('SHIFT+F9')!]);
    expect(by('build.air').defaults).toEqual([parseKeycode('SHIFT+F10')!]);
    expect(by('tool.tree').defaults).toEqual([parseKeycode('SHIFT+F11')!]);
    expect(by('build.land').defaults).toEqual([parseKeycode('L')!]); // 'terraform'
  });

  it('generates the 9 transparency + 8 invisibility bindings (main_gui.cpp:500-516)', () => {
    const t = transparencySpecs();
    expect(t.filter((s) => s.id.startsWith('transparency.'))).toHaveLength(9);
    // TO_TEXT (index 8) has no invisibility option (transparency_gui.cpp:62).
    expect(t.filter((s) => s.id.startsWith('invisibility.'))).toHaveLength(8);
    for (let i = 0; i < 9; i++) {
      expect(t.find((s) => s.id === `transparency.${i}`)!.defaults)
        .toEqual([WKC_CTRL | (0x31 + i)]);
    }
    for (let i = 0; i < 8; i++) {
      expect(t.find((s) => s.id === `invisibility.${i}`)!.defaults)
        .toEqual([WKC_CTRL | WKC_SHIFT | (0x31 + i)]);
    }
    expect(t.find((s) => s.id === 'invisibility.8')).toBeUndefined();
  });

  it('no two commands ship the same default binding (§8 shadowing)', () => {
    const seen = new Map<number, string>();
    for (const s of specs) {
      for (const k of s.defaults) {
        expect(seen.has(k), `${s.id} shadows ${seen.get(k)}`).toBe(false);
        seen.set(k, s.id);
      }
    }
  });

  it('the camera keys stay ours (spec 48 §5.1 collisions)', () => {
    const by = (id: string) => specs.find((s) => s.id === id)!;
    expect(by('view.rotateCCW').defaults).toEqual([parseKeycode('Q')!]);
    expect(by('view.rotateCW').defaults).toEqual([parseKeycode('E')!]);
    expect(by('tool.terraformUp').defaults).toEqual([parseKeycode('T')!]);
    expect(by('tool.terraformDown').defaults).toEqual([parseKeycode('G')!]);
    // W/A/S/D pan the camera, so nothing else may claim them bare.
    for (const k of ['W', 'A', 'S', 'D']) {
      const code = parseKeycode(k)!;
      const owner = specs.find((s) => s.defaults.includes(code));
      // 'D' is upstream's dynamite key and we keep it; W/A/S must stay free.
      if (k === 'D') expect(owner!.id).toBe('tool.clear');
      else expect(owner).toBeUndefined();
    }
  });

  it('the palette is Ctrl+K and every spec has a category and title', () => {
    expect(specs.find((s) => s.id === 'ui.palette')!.defaults)
      .toEqual([parseKeycode('CTRL+K')!]);
    for (const s of specs) {
      expect(s.category.length).toBeGreaterThan(0);
      expect(s.title.length).toBeGreaterThan(0);
    }
  });
});

describe('buildCommands wiring (menubar.ts:55 fail-loud precedent)', () => {
  it('zips specs with actions', () => {
    let ran = 0;
    const cmds = buildCommands(
      [{ id: 'x', category: 'C', title: 'T', defaults: [], keywords: 'kw' }],
      { x: () => { ran++; } },
    );
    expect(cmds).toHaveLength(1);
    expect(cmds[0]!.keywords).toBe('kw');
    cmds[0]!.run();
    expect(ran).toBe(1);
  });

  it('throws on a spec with no action and on an action with no spec', () => {
    expect(() => buildCommands([{ id: 'x', category: 'C', title: 'T', defaults: [] }], {}))
      .toThrow(/no action/);
    expect(() => buildCommands([], { y: () => {} })).toThrow(/no spec/);
  });

  it('the shipped table registers cleanly into a registry', () => {
    const actions = Object.fromEntries(allCommandSpecs().map((s) => [s.id, () => {}]));
    const r = new HotkeyRegistry();
    r.registerAll(buildCommands(allCommandSpecs(), actions));
    expect(r.all()).toHaveLength(COMMAND_SPECS.length + transparencySpecs().length);
  });
});
