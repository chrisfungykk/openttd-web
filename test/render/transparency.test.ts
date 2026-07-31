/**
 * V5 (spec 46) oracles — the transparency/invisibility/lock masks, the display
 * options, the hotkey table and the zoom-level ladder. Values derived from
 * ref/openttd transparency.h:23-127, openttd.h:45-52, zoom_type.h:20-46,
 * main_gui.cpp:500-518, road_cmd.cpp:1670, texteff.cpp:120, viewport.cpp:1513.
 */
import { describe, it, expect } from 'vitest';
import {
  TransparencyState, TransparencyOption, DisplayOption, TO_END,
  TRANSPARENCY_OPTIONS, transparencyHotkey, zoomLevelFor, ZoomLevel,
  showsDetail, showsTextEffect, usesSmallSigns, NORMAL_DISTANCE,
} from '../../src/render/transparency';

describe('TransparencyOption enum (transparency.h:23-35)', () => {
  it('bit indices match upstream order', () => {
    expect(TransparencyOption.Signs).toBe(0);
    expect(TransparencyOption.Trees).toBe(1);
    expect(TransparencyOption.Houses).toBe(2);
    expect(TransparencyOption.Industries).toBe(3);
    expect(TransparencyOption.Buildings).toBe(4);
    expect(TransparencyOption.Bridges).toBe(5);
    expect(TransparencyOption.Structures).toBe(6);
    expect(TransparencyOption.Catenary).toBe(7);
    expect(TransparencyOption.Text).toBe(8);
    expect(TO_END).toBe(9);
  });

  it('the button table covers every option in enum order, TO_TEXT without invisibility', () => {
    expect(TRANSPARENCY_OPTIONS).toHaveLength(TO_END);
    TRANSPARENCY_OPTIONS.forEach((o, i) => expect(o.opt).toBe(i));
    // transparency_gui.cpp:62 — "Loading and cost/income text has no
    // invisibility button".
    expect(TRANSPARENCY_OPTIONS[TransparencyOption.Text]!.invisible).toBe(false);
    for (let i = 0; i < TransparencyOption.Text; i++) {
      expect(TRANSPARENCY_OPTIONS[i]!.invisible).toBe(true);
    }
  });
});

describe('the three masks', () => {
  it('defaults to everything solid', () => {
    const s = new TransparencyState();
    for (let i = 0; i < TO_END; i++) expect(s.modeOf(i)).toBe('solid');
  });

  it('ToggleTransparency flips one bit (transparency.h:71-74)', () => {
    const s = new TransparencyState();
    s.toggleTransparency(TransparencyOption.Houses);
    expect(s.isTransparent(TransparencyOption.Houses)).toBe(true);
    expect(s.isTransparent(TransparencyOption.Trees)).toBe(false);
    expect(s.modeOf(TransparencyOption.Houses)).toBe('transparent');
    s.toggleTransparency(TransparencyOption.Houses);
    expect(s.modeOf(TransparencyOption.Houses)).toBe('solid');
  });

  it('IsInvisibilitySet needs BOTH bits (transparency.h:61-64)', () => {
    const s = new TransparencyState();
    // Invisibility alone does nothing — upstream ANDs with _transparency_opt.
    s.toggleInvisibility(TransparencyOption.Trees);
    expect(s.isInvisible(TransparencyOption.Trees)).toBe(false);
    expect(s.modeOf(TransparencyOption.Trees)).toBe('solid');
    s.toggleTransparency(TransparencyOption.Trees);
    expect(s.isInvisible(TransparencyOption.Trees)).toBe(true);
    expect(s.modeOf(TransparencyOption.Trees)).toBe('invisible');
  });

  it('ToggleInvisibilityWithTransparency moves both bits (transparency.h:93-102)', () => {
    const s = new TransparencyState();
    s.toggleInvisibilityWithTransparency(TransparencyOption.Bridges);
    expect(s.modeOf(TransparencyOption.Bridges)).toBe('invisible');
    expect(s.isTransparent(TransparencyOption.Bridges)).toBe(true);
    s.toggleInvisibilityWithTransparency(TransparencyOption.Bridges);
    expect(s.modeOf(TransparencyOption.Bridges)).toBe('solid');
    expect(s.isTransparent(TransparencyOption.Bridges)).toBe(false);
    expect(s.invisibility).toBe(0);
  });

  it('the 3-state ladder covers all four bit combinations', () => {
    const s = new TransparencyState();
    const o = TransparencyOption.Industries;
    expect(s.modeOf(o)).toBe('solid'); // 0,0
    s.toggleInvisibility(o);
    expect(s.modeOf(o)).toBe('solid'); // 0,1 — invisibility without transparency
    s.toggleInvisibility(o);
    s.toggleTransparency(o);
    expect(s.modeOf(o)).toBe('transparent'); // 1,0
    s.toggleInvisibility(o);
    expect(s.modeOf(o)).toBe('invisible'); // 1,1
  });
});

describe('ResetRestoreAllTransparency (transparency.h:115-127)', () => {
  it('sets every option when none is set', () => {
    const s = new TransparencyState();
    s.resetRestoreAll();
    for (let i = 0; i < TO_END; i++) expect(s.isTransparent(i)).toBe(true);
  });

  it('clears every option when at least one non-locked is set', () => {
    const s = new TransparencyState();
    s.toggleTransparency(TransparencyOption.Trees);
    s.resetRestoreAll();
    expect(s.opt).toBe(0);
  });

  it('never touches locked bits — set pass', () => {
    const s = new TransparencyState();
    s.toggleLock(TransparencyOption.Signs);
    s.resetRestoreAll(); // no non-locked option set -> set all non-locked
    expect(s.isTransparent(TransparencyOption.Signs)).toBe(false); // locked, stayed off
    expect(s.isTransparent(TransparencyOption.Trees)).toBe(true);
  });

  it('never touches locked bits — clear pass', () => {
    const s = new TransparencyState();
    s.toggleTransparency(TransparencyOption.Signs);
    s.toggleLock(TransparencyOption.Signs);
    s.toggleTransparency(TransparencyOption.Trees);
    s.resetRestoreAll(); // a non-locked option is set -> clear all non-locked
    expect(s.isTransparent(TransparencyOption.Signs)).toBe(true); // locked, stayed on
    expect(s.isTransparent(TransparencyOption.Trees)).toBe(false);
  });

  it('a fully-locked-and-set mask toggles nothing', () => {
    const s = new TransparencyState();
    s.opt = (1 << TO_END) - 1;
    s.lock = (1 << TO_END) - 1;
    s.resetRestoreAll();
    expect(s.opt).toBe((1 << TO_END) - 1);
  });
});

describe('display options (openttd.h:45-52, viewport.cpp:1448-1452)', () => {
  it('bit indices match upstream, including the DO_FULL_ANIMATION gap', () => {
    expect(DisplayOption.ShowTownNames).toBe(0);
    expect(DisplayOption.ShowStationNames).toBe(1);
    expect(DisplayOption.ShowSigns).toBe(2);
    expect(DisplayOption.FullDetail).toBe(5); // 3 = DO_FULL_ANIMATION, 4 unused
    expect(DisplayOption.ShowWaypointNames).toBe(6);
    expect(DisplayOption.ShowCompetitorSigns).toBe(7);
  });

  it('each label kind reads its own bit', () => {
    const s = new TransparencyState();
    expect(s.showsLabel('town')).toBe(true);
    s.toggleDisplay(DisplayOption.ShowTownNames);
    expect(s.showsLabel('town')).toBe(false);
    expect(s.showsLabel('station')).toBe(true);
    expect(s.showsLabel('waypoint')).toBe(true);
    expect(s.showsLabel('sign')).toBe(true);
  });

  it('signs additionally answer to invisible TO_SIGNS (viewport.cpp:1451)', () => {
    const s = new TransparencyState();
    s.toggleInvisibilityWithTransparency(TransparencyOption.Signs);
    expect(s.showsLabel('sign')).toBe(false);
    // Other kinds are unaffected by TO_SIGNS at this draw site.
    expect(s.showsLabel('town')).toBe(true);
  });

  it('road detail needs DO_FULL_DETAIL and the zoom test (road_cmd.cpp:1670)', () => {
    const s = new TransparencyState();
    expect(s.showsRoadDetail(ZoomLevel.Normal)).toBe(true);
    expect(s.showsRoadDetail(ZoomLevel.Out4x)).toBe(false); // past ZoomLevel::Detail
    s.toggleDisplay(DisplayOption.FullDetail);
    expect(s.showsRoadDetail(ZoomLevel.Normal)).toBe(false);
  });
});

describe('hotkeys (main_gui.cpp:500-518)', () => {
  it('Ctrl+1..9 toggle transparency TO_SIGNS..TO_TEXT', () => {
    for (let d = 1; d <= 9; d++) {
      expect(transparencyHotkey(String(d), { ctrl: true, shift: false }))
        .toEqual({ action: 'transparency', opt: d - 1 });
    }
  });

  it('Ctrl+Shift+1..8 toggle invisibility, and 9 (TO_TEXT) is not bound', () => {
    for (let d = 1; d <= 8; d++) {
      expect(transparencyHotkey(String(d), { ctrl: true, shift: true }))
        .toEqual({ action: 'invisibility', opt: d - 1 });
    }
    expect(transparencyHotkey('9', { ctrl: true, shift: true })).toBeNull();
  });

  it('Ctrl+X opens the toolbar, bare X resets/restores', () => {
    expect(transparencyHotkey('x', { ctrl: true, shift: false })).toEqual({ action: 'toolbar' });
    expect(transparencyHotkey('X', { ctrl: true, shift: false })).toEqual({ action: 'toolbar' });
    expect(transparencyHotkey('x', { ctrl: false, shift: false })).toEqual({ action: 'resetRestore' });
  });

  it('unmodified digits and other keys are not transparency hotkeys', () => {
    expect(transparencyHotkey('1', { ctrl: false, shift: false })).toBeNull();
    expect(transparencyHotkey('0', { ctrl: true, shift: false })).toBeNull();
    expect(transparencyHotkey('q', { ctrl: true, shift: false })).toBeNull();
    // Shift+X is not the reset key (upstream binds bare 'X').
    expect(transparencyHotkey('x', { ctrl: false, shift: true })).toBeNull();
  });
});

describe('zoom ladder (zoom_type.h:20-46, spec 46 §6)', () => {
  it('the camera default distance is ZoomLevel::Normal', () => {
    expect(zoomLevelFor(NORMAL_DISTANCE)).toBe(ZoomLevel.Normal);
  });

  it('each doubling of distance is one zoom step out', () => {
    expect(zoomLevelFor(NORMAL_DISTANCE / 4)).toBe(ZoomLevel.In4x);
    expect(zoomLevelFor(NORMAL_DISTANCE / 2)).toBe(ZoomLevel.In2x);
    expect(zoomLevelFor(NORMAL_DISTANCE * 2)).toBe(ZoomLevel.Out2x);
    expect(zoomLevelFor(NORMAL_DISTANCE * 4)).toBe(ZoomLevel.Out4x);
    expect(zoomLevelFor(NORMAL_DISTANCE * 8)).toBe(ZoomLevel.Out8x);
  });

  it('clamps past both ends of the enum', () => {
    expect(zoomLevelFor(0.01)).toBe(ZoomLevel.In4x);
    expect(zoomLevelFor(1e6)).toBe(ZoomLevel.Out8x);
    expect(zoomLevelFor(0)).toBe(ZoomLevel.Normal); // degenerate input
    expect(zoomLevelFor(-5)).toBe(ZoomLevel.Normal);
  });

  it('LOD predicates use the upstream comparisons', () => {
    // ZoomLevel::Detail == Out2x, tested with <=.
    expect(showsDetail(ZoomLevel.Out2x)).toBe(true);
    expect(showsDetail(ZoomLevel.Out4x)).toBe(false);
    // ZoomLevel::TextEffect == Out2x, skipped when zoom > it.
    expect(showsTextEffect(ZoomLevel.Out2x)).toBe(true);
    expect(showsTextEffect(ZoomLevel.Out4x)).toBe(false);
    // Small signs from Out4x out (viewport.cpp:1513, tested with >=).
    expect(usesSmallSigns(ZoomLevel.Out2x)).toBe(false);
    expect(usesSmallSigns(ZoomLevel.Out4x)).toBe(true);
    expect(usesSmallSigns(ZoomLevel.Out8x)).toBe(true);
  });
});

describe('persistence (spec 46 §8)', () => {
  function fakeStore(): Storage & { data: Map<string, string> } {
    const data = new Map<string, string>();
    return {
      data,
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => { data.set(k, v); },
      removeItem: (k: string) => { data.delete(k); },
      clear: () => data.clear(),
      key: () => null,
      get length() { return data.size; },
    } as Storage & { data: Map<string, string> };
  }

  it('round-trips all three masks plus the display options', () => {
    const store = fakeStore();
    const a = new TransparencyState();
    a.toggleTransparency(TransparencyOption.Houses);
    a.toggleInvisibilityWithTransparency(TransparencyOption.Trees);
    a.toggleLock(TransparencyOption.Bridges);
    a.toggleDisplay(DisplayOption.ShowSigns);
    a.save(store);

    const b = new TransparencyState();
    b.load(store);
    expect(b.opt).toBe(a.opt);
    expect(b.invisibility).toBe(a.invisibility);
    expect(b.lock).toBe(a.lock);
    expect(b.display).toBe(a.display);
    expect(b.modeOf(TransparencyOption.Trees)).toBe('invisible');
    expect(b.modeOf(TransparencyOption.Houses)).toBe('transparent');
  });

  it('a corrupt entry leaves the defaults', () => {
    const store = fakeStore();
    store.setItem('ottd.transparency', '{not json');
    const s = new TransparencyState();
    const before = s.display;
    s.load(store);
    expect(s.opt).toBe(0);
    expect(s.display).toBe(before);
  });

  it('an absent store is a no-op', () => {
    const s = new TransparencyState();
    expect(() => s.load(undefined)).not.toThrow();
    expect(() => s.save(undefined)).not.toThrow();
  });
});

describe('change notification', () => {
  it('every mutator notifies subscribers', () => {
    const s = new TransparencyState();
    let n = 0;
    s.onChange(() => { n++; });
    s.toggleTransparency(TransparencyOption.Signs);
    s.toggleInvisibility(TransparencyOption.Signs);
    s.toggleInvisibilityWithTransparency(TransparencyOption.Trees);
    s.toggleLock(TransparencyOption.Trees);
    s.resetRestoreAll();
    s.toggleDisplay(DisplayOption.ShowTownNames);
    expect(n).toBe(6);
  });
});
