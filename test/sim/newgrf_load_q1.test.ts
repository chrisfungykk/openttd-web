/**
 * Q1 (spec 93 §1, §3, §6) — the NewGRF load boundary: error recording with
 * upstream's dedup rule, the override managers' id translation, and the
 * three-range GRF string map.
 *
 * Expected values are `newgrf.cpp:135-157`, `newgrf_act0.cpp:112-139`,
 * `newgrf_commons.cpp:160-326`, `newgrf_stringmapping.cpp:129-165` and
 * `newgrf_text.cpp:580-589`.
 */

import { describe, expect, it } from 'vitest';
import {
  ChangeInfoResult, GrfErrorList, GrfErrorSeverity, GrfStringTable,
  IndustryOverrideManager, ObjectOverrideManager, OverrideManager,
  SEVERITY_STRING_ID, finaliseStringMapping, handleChangeInfoResult, mapGrfStringId,
  type StringMapping,
} from '../../src/sim/newgrf_load';

describe('§1 error recording (DisableGrf, newgrf.cpp:148-152)', () => {
  it('deduplicates by nfo line — one error per source line', () => {
    const errs = new GrfErrorList();
    errs.add(GrfErrorSeverity.Fatal, 12, 'STR_NEWGRF_ERROR_UNKNOWN_PROPERTY', 0x17);
    errs.add(GrfErrorSeverity.Fatal, 12, 'STR_NEWGRF_ERROR_INVALID_ID');
    expect(errs.length).toBe(1);
    // The *first* error wins: upstream's `find`-then-`emplace` keeps the
    // existing entry and only stamps its param.
    expect(errs.errors[0]!.stringId).toBe('STR_NEWGRF_ERROR_UNKNOWN_PROPERTY');
  });

  it('records separate lines separately', () => {
    const errs = new GrfErrorList();
    errs.add(GrfErrorSeverity.Fatal, 12, 'STR_NEWGRF_ERROR_UNKNOWN_PROPERTY', 0x17);
    errs.add(GrfErrorSeverity.Fatal, 13, 'STR_NEWGRF_ERROR_UNKNOWN_PROPERTY', 0x18);
    expect(errs.length).toBe(2);
  });

  it('params follow upstream numbering: [3] is the line, [4] the property', () => {
    // "Unknown Action 0 property {4:HEX} (sprite {3:NUM})" — english.txt:3627
    const errs = new GrfErrorList();
    const e = errs.add(GrfErrorSeverity.Fatal, 42, 'STR_NEWGRF_ERROR_UNKNOWN_PROPERTY', 0x1a);
    expect(e.params).toEqual([42, 0x1a]);
  });

  it('severity indexes the four MSG string ids (english.txt:3610-3613)', () => {
    expect(SEVERITY_STRING_ID[GrfErrorSeverity.Info]).toBe('STR_NEWGRF_ERROR_MSG_INFO');
    expect(SEVERITY_STRING_ID[GrfErrorSeverity.Fatal]).toBe('STR_NEWGRF_ERROR_MSG_FATAL');
  });
});

describe('§1 HandleChangeInfoResult (act0.cpp:112-139)', () => {
  const run = (cir: ChangeInfoResult, prop = 0x17) => {
    const errs = new GrfErrorList();
    const stop = handleChangeInfoResult(cir, errs, 7, prop);
    return { stop, errs };
  };

  it('CIR_SUCCESS and CIR_UNHANDLED keep parsing and record nothing', () => {
    for (const cir of [ChangeInfoResult.Success, ChangeInfoResult.Unhandled]) {
      const { stop, errs } = run(cir);
      expect(stop).toBe(false);
      expect(errs.length).toBe(0);
    }
  });

  it('CIR_DISABLED stops without recording — already reported by the callee', () => {
    const { stop, errs } = run(ChangeInfoResult.Disabled);
    expect(stop).toBe(true);
    expect(errs.length).toBe(0);
  });

  it('CIR_UNKNOWN reports UNKNOWN_PROPERTY and names the property', () => {
    const { stop, errs } = run(ChangeInfoResult.Unknown, 0x1a);
    expect(stop).toBe(true);
    expect(errs.errors[0]!.stringId).toBe('STR_NEWGRF_ERROR_UNKNOWN_PROPERTY');
    expect(errs.errors[0]!.params[1]).toBe(0x1a);
  });

  it('CIR_INVALID_ID reports INVALID_ID and does *not* name a property', () => {
    // Upstream stamps param_value[1] only for CIR_UNKNOWN (:135-136): an
    // invalid id has no offending property to blame.
    const { stop, errs } = run(ChangeInfoResult.InvalidId, 0x1a);
    expect(stop).toBe(true);
    expect(errs.errors[0]!.stringId).toBe('STR_NEWGRF_ERROR_INVALID_ID');
    expect(errs.errors[0]!.params[1]).toBe(0);
  });
});

describe('§3 OverrideManagerBase (newgrf_commons.h:198-227)', () => {
  it('allocates new ids at or above maxOffset, leaving originals alone', () => {
    const m = new OverrideManager(5, 10, 0xffff);
    expect(m.addEntityId(100, 'GRF1', 2)).toBe(5);
    expect(m.addEntityId(101, 'GRF1', 2)).toBe(6);
    expect(m.allocatedIds()).toEqual([5, 6]);
  });

  it('re-resolves an existing (local id, GRF id) pair instead of re-allocating', () => {
    const m = new OverrideManager(5, 10, 0xffff);
    const first = m.addEntityId(100, 'GRF1', 2);
    expect(m.addEntityId(100, 'GRF1', 2)).toBe(first);
    expect(m.allocatedIds()).toHaveLength(1);
  });

  it('the same local id from a different GRF is a different entity', () => {
    const m = new OverrideManager(5, 10, 0xffff);
    expect(m.addEntityId(100, 'GRF1', 0)).toBe(5);
    expect(m.addEntityId(100, 'GRF2', 0)).toBe(6);
    expect(m.getId(100, 'GRF2')).toBe(6);
  });

  it('returns invalidId when the space is full, rather than growing', () => {
    const m = new OverrideManager(0, 2, 0xffff);
    expect(m.addEntityId(1, 'G', 0)).toBe(0);
    expect(m.addEntityId(2, 'G', 0)).toBe(1);
    expect(m.addEntityId(3, 'G', 0)).toBe(0xffff);
  });

  it('getId returns invalidId for an unknown pair, with no side effect', () => {
    const m = new OverrideManager(5, 10, 0xffff);
    expect(m.getId(999, 'NOPE')).toBe(0xffff);
    expect(m.allocatedIds()).toEqual([]);
  });

  it('remembers the substitute and the owning GRF', () => {
    const m = new OverrideManager(5, 10, 0xffff);
    const id = m.addEntityId(100, 'GRF1', 3);
    expect(m.getSubstituteId(id)).toBe(3);
    expect(m.getGrfId(id)).toBe('GRF1');
  });

  it('claims declared overrides and clears each slot so it cannot be re-taken', () => {
    const m = new OverrideManager(5, 10, 0xffff);
    m.add(100, 'GRF1', 1);
    m.add(100, 'GRF1', 3);
    const id = m.addEntityId(100, 'GRF1', 0);
    expect(m.claimOverrides(id)).toEqual([1, 3]);
    // Second call finds nothing: the slots were cleared.
    expect(m.claimOverrides(id)).toEqual([]);
  });

  it('ignores an override declared for an id past maxOffset', () => {
    const m = new OverrideManager(5, 10, 0xffff);
    m.add(100, 'GRF1', 7); // 7 >= maxOffset — not an original
    const id = m.addEntityId(100, 'GRF1', 0);
    expect(m.claimOverrides(id)).toEqual([]);
  });
});

describe('§3 ObjectOverrideManager (newgrf_commons.h:285-293, .cpp:303-326)', () => {
  it('rejects id 0xFF as a new entity id', () => {
    // maxOffset 0xFF so the first candidate slot *is* 0xFF; it must be skipped.
    const m = new ObjectOverrideManager(0xff, 0x101, 0xffff);
    expect(m.addEntityId(1, 'G', 0)).toBe(0x100);
  });

  it('setEntitySpec resolves before allocating, and defaults to OBJECT_TRANSMITTER', () => {
    const m = new ObjectOverrideManager(5, 10, 0xffff);
    const id = m.setEntitySpec(100, 'GRF1');
    expect(id).toBe(5);
    expect(m.getSubstituteId(id)).toBe(ObjectOverrideManager.OBJECT_TRANSMITTER);
    // A second call for the same pair updates in place.
    expect(m.setEntitySpec(100, 'GRF1')).toBe(id);
  });
});

describe('§3 IndustryOverrideManager (newgrf_commons.cpp:248-271)', () => {
  it('reports whether the spec was freshly allocated — the path that clears override_id', () => {
    const m = new IndustryOverrideManager(5, 10, 0xffff);
    const first = m.setEntitySpec(100, 'GRF1', 2);
    expect(first).toEqual({ id: 5, fresh: true });
    const second = m.setEntitySpec(100, 'GRF1', 2);
    expect(second).toEqual({ id: 5, fresh: false });
  });
});

describe('§6 MapGRFStringID (stringmapping.cpp:129-154)', () => {
  const table = new GrfStringTable();
  table.add('GRF1', 0xd800, 'General text');
  table.add('GRF1', 0xdc05, 'Another general');
  table.add('GRF1', 0xd012, 'Callback text');

  it('0xD800-0xFFFF is general GRF text', () => {
    expect(mapGrfStringId(table, 'GRF1', 0xd800)).toEqual({ text: 'General text', kind: 'grf-text' });
    expect(mapGrfStringId(table, 'GRF1', 0xdc05).kind).toBe('grf-text');
  });

  it('0xD000-0xD7FF is callback text with the 0x400 bit masked out', () => {
    // 0xD412 and 0xD012 must resolve to the same string: upstream does not
    // care about the control-code 0x80/0x81 difference (:143-146).
    expect(mapGrfStringId(table, 'GRF1', 0xd012).text).toBe('Callback text');
    expect(mapGrfStringId(table, 'GRF1', 0xd412).text).toBe('Callback text');
    expect(mapGrfStringId(table, 'GRF1', 0xd412).kind).toBe('grf-callback-text');
  });

  it('anything below 0xD000 is a reference to an original TTD string', () => {
    const r = mapGrfStringId(table, 'GRF1', 0x0123);
    expect(r.kind).toBe('ttd-original');
    expect(r.text).toBeNull();
  });

  it('an id the GRF never defined resolves to undefined, not an error', () => {
    // GetGRFStringID returns STR_UNDEFINED (newgrf_text.cpp:588).
    expect(mapGrfStringId(table, 'GRF1', 0xdfff)).toEqual({ text: null, kind: 'undefined' });
  });

  it('string tables are per-GRF: the same id in another GRF is a different string', () => {
    expect(mapGrfStringId(table, 'GRF2', 0xd800).kind).toBe('undefined');
  });
});

describe('§6 deferred mapping (AddStringForMapping / FinaliseStringMapping)', () => {
  it('resolves after every record is read, so a forward reference works', () => {
    // The point of the two-phase shape: a name property may reference an
    // Action 4 string that appears later in the same file.
    const table = new GrfStringTable();
    const spec = { name: '' };
    const mappings: StringMapping[] = [
      { rawId: 0xd900, apply: (r) => { spec.name = r.text ?? '<undefined>'; } },
    ];
    // The Action 4 string arrives *after* the binding was recorded.
    table.add('GRF1', 0xd900, 'Late-defined name');
    finaliseStringMapping(table, 'GRF1', mappings);
    expect(spec.name).toBe('Late-defined name');
  });

  it('an unresolvable reference is visible rather than silently blank', () => {
    const table = new GrfStringTable();
    const seen: string[] = [];
    finaliseStringMapping(table, 'GRF1', [
      { rawId: 0xd900, apply: (r) => seen.push(r.kind) },
      { rawId: 0x0100, apply: (r) => seen.push(r.kind) },
    ]);
    expect(seen).toEqual(['undefined', 'ttd-original']);
  });
});
