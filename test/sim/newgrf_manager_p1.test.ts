/**
 * P1 (spec 61) — Action 14's tagged tree, parameter bit-packing, and the
 * ordered GRF config list.
 *
 * Expected values follow the upstream node grammar and `GetValue`/`SetValue`
 * cited in the spec.
 */

import { describe, expect, it } from 'vitest';
import {
  parseAction14, tag, emptyParamInfo, emptyStaticInfo, GrfParamType,
  MAX_NUM_PARAMS, getParamValue, setParamValue, setParameterDefaults,
  paramValueLabel,
} from '../../src/sim/newgrf_act14';
import {
  GrfConfigList, GrfStatus, makeGrfConfig, findAction14, grfDisplayName,
  declaredParams, readParam, writeParam, rosterFromList,
} from '../../src/sim/newgrf_manager';
import { RAIL_ENGINES } from '../../src/sim/data/rail_engines';

/* ------------------------------------------------------------- builders */

const be32 = (v: number): number[] => [(v >>> 24) & 0xff, (v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff];
const le32 = (v: number): number[] => [v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff];
const le16 = (v: number): number[] => [v & 0xff, (v >>> 8) & 0xff];
const chars = (s: string): number[] => [...s].map((c) => c.charCodeAt(0));

/** A branch node: `'C' id …children… 0`. */
const branch = (id: string, ...children: number[][]): number[] =>
  [0x43, ...be32(tag(id)), ...children.flat(), 0];
/** A binary leaf: `'B' id len:u16 data`. */
const bin = (id: string, data: number[]): number[] =>
  [0x42, ...be32(tag(id)), ...le16(data.length), ...data];
/** A text leaf: `'T' id lang str\0`. */
const text = (id: string, s: string, lang = 0x7f): number[] =>
  [0x54, ...be32(tag(id)), lang, ...chars(s), 0];
/** A `VALU` child: the id *is* the value. */
const valueName = (value: number, s: string, lang = 0x7f): number[] =>
  [0x54, ...be32(value), lang, ...chars(s), 0];

/** A whole Action 14 payload (the bytes after the 0x14 action byte). */
const a14 = (...nodes: number[][]): Uint8Array =>
  new Uint8Array([...nodes.flat(), 0]);

/** Wrap payloads into a v1 GRF, as the other newgrf tests do. */
function grf(...payloads: number[][]): Uint8Array {
  const recs = payloads.flatMap((p) => [p.length & 0xff, (p.length >> 8) & 0xff, 0xff, ...p]);
  return new Uint8Array([...recs, 0, 0]);
}

/** Action 8: `[08][version][grfid ×4][name\0][desc\0]`. */
const act8 = (id: number[], name: string, desc: string): number[] =>
  [0x08, 8, ...id, ...chars(name), 0, ...chars(desc), 0];

/** Action 0 setting a train's property (feature 0, one item). */
const act0Train = (engineId: number, prop: number, value: number[]): number[] =>
  [0x00, 0x00, 1, 1, engineId & 0xff, prop, ...value];

describe('P1 Action 14 node grammar (newgrf_act14.cpp:232-450)', () => {
  it('reads a tag as its four characters in order', () => {
    expect(tag('INFO')).toBe(0x494e464f);
    expect(tag('PARA')).toBe(0x50415241);
  });

  it('reads the INFO text leaves', () => {
    const info = parseAction14(a14(branch('INFO',
      text('NAME', 'Test Set'),
      text('DESC', 'A description'),
      text('URL_', 'https://example.invalid'),
    )));
    expect(info.name).toBe('Test Set');
    expect(info.description).toBe('A description');
    expect(info.url).toBe('https://example.invalid');
  });

  it('reads the INFO binary leaves, little-endian', () => {
    const info = parseAction14(a14(branch('INFO',
      bin('NPAR', [4]),
      bin('PALS', [0x44]),
      bin('VRSN', le32(0x01020304)),
      bin('MINV', le32(7)),
    )));
    expect(info.numValidParams).toBe(4);
    expect(info.palette).toBe(0x44);
    expect(info.version).toBe(0x01020304);
    expect(info.minLoadableVersion).toBe(7);
  });

  it('caps NPAR at MAX_NUM_PARAMS', () => {
    expect(parseAction14(a14(branch('INFO', bin('NPAR', [0xff])))).numValidParams)
      .toBe(MAX_NUM_PARAMS);
  });

  it('skips an unknown branch without losing alignment', () => {
    // An unrecognised 'C' node between two known leaves must not eat them.
    const info = parseAction14(a14(branch('INFO',
      text('NAME', 'First'),
      branch('XXXX', text('YYYY', 'ignored'), bin('ZZZZ', [1, 2, 3])),
      bin('NPAR', [2]),
    )));
    expect(info.name).toBe('First');
    expect(info.numValidParams).toBe(2); // the leaf after the unknown branch
  });

  it('skips an unknown binary leaf by its own length', () => {
    const info = parseAction14(a14(branch('INFO',
      bin('QQQQ', [9, 9, 9, 9, 9]),
      text('NAME', 'After'),
    )));
    expect(info.name).toBe('After');
  });

  it('skips an unknown text leaf', () => {
    const info = parseAction14(a14(branch('INFO',
      text('WWWW', 'some text'),
      bin('NPAR', [3]),
    )));
    expect(info.numValidParams).toBe(3);
  });

  it('ignores a malformed tree rather than throwing', () => {
    expect(() => parseAction14(new Uint8Array([0x43, 0x49]))).not.toThrow();
    expect(parseAction14(new Uint8Array([])).name).toBe('');
    // An unknown *node type* stops the walk, which is the one unskippable case.
    expect(parseAction14(new Uint8Array([0x5a, 0, 0, 0, 0])).name).toBe('');
  });
});

describe('P1 Action 14 parameters', () => {
  const oneParam = (...nodes: number[][]) =>
    parseAction14(a14(branch('INFO', branch('PARA', [
      0x43, ...be32(0), ...nodes.flat(), 0,
    ]))));

  it('reads a parameter’s name, description and default', () => {
    const info = oneParam(text('NAME', 'Speed'), text('DESC', 'How fast'), bin('DFLT', le32(3)));
    expect(info.params).toHaveLength(1);
    expect(info.params[0]).toMatchObject({ name: 'Speed', desc: 'How fast', defValue: 3 });
  });

  it('reads the type, and ignores an out-of-range one', () => {
    expect(oneParam(bin('TYPE', [1])).params[0]!.type).toBe(GrfParamType.Bool);
    expect(oneParam(bin('TYPE', [9])).params[0]!.type).toBe(GrfParamType.UintEnum);
  });

  it('reads LIMI bounds but only for uint/enum, and only when coherent', () => {
    const ok = oneParam(bin('LIMI', [...le32(2), ...le32(9)])).params[0]!;
    expect([ok.minValue, ok.maxValue]).toEqual([2, 9]);
    // min > max is incoherent and ignored (`:181`).
    const bad = oneParam(bin('LIMI', [...le32(9), ...le32(2)])).params[0]!;
    expect([bad.minValue, bad.maxValue]).toEqual([0, 0xffffffff]);
    // A bool parameter rejects LIMI outright (`:169`).
    const boolean = oneParam(bin('TYPE', [1]), bin('LIMI', [...le32(2), ...le32(9)])).params[0]!;
    expect([boolean.minValue, boolean.maxValue]).toEqual([0, 0xffffffff]);
  });

  it('reads MASK, clamping first_bit and num_bit', () => {
    const p = oneParam(bin('MASK', [2, 4, 8])).params[0]!;
    expect(p).toMatchObject({ paramNr: 2, firstBit: 4, numBit: 8 });
    // first_bit is capped at 31 and num_bit at 32 - first_bit (`:198-201`).
    const clamped = oneParam(bin('MASK', [0, 60, 40])).params[0]!;
    expect(clamped.firstBit).toBe(31);
    expect(clamped.numBit).toBe(1);
  });

  it('ignores a MASK naming a parameter past the limit', () => {
    const p = oneParam(bin('MASK', [MAX_NUM_PARAMS])).params[0]!;
    expect(p.paramNr).toBe(0); // unchanged from the declaration index
  });

  it('reads VALU labels, keyed by the child node id', () => {
    const p = oneParam(branch('VALU', valueName(0, 'Off'), valueName(1, 'On'))).params[0]!;
    expect(p.valueNames.get(0)).toBe('Off');
    expect(p.valueNames.get(1)).toBe('On');
    expect(paramValueLabel(p, 1)).toBe('On');
    expect(paramValueLabel(p, 7)).toBe('7'); // unlabelled falls back to the number
  });

  it('reads several parameters, in declaration order', () => {
    const info = parseAction14(a14(branch('INFO', branch('PARA',
      [0x43, ...be32(0), ...text('NAME', 'First'), 0],
      [0x43, ...be32(1), ...text('NAME', 'Second'), 0],
    ))));
    expect(info.params.map((p) => p.name)).toEqual(['First', 'Second']);
    expect(info.params.map((p) => p.index)).toEqual([0, 1]);
  });
});

describe('P1 parameter packing (newgrf_config.cpp:164-196)', () => {
  const p = (o: Partial<ReturnType<typeof emptyParamInfo>> = {}) => ({ ...emptyParamInfo(0), ...o });

  it('reads a whole dword when num_bit is 32', () => {
    // The 32-bit case is separate because (1 << 32) - 1 overflows.
    expect(getParamValue([0xdeadbeef], p({ numBit: 32 }))).toBe(0xdeadbeef);
  });

  it('reads a bit field otherwise', () => {
    expect(getParamValue([0b1011_0000], p({ firstBit: 4, numBit: 4 }))).toBe(0b1011);
  });

  it('reads 0 for a parameter past the end of the array', () => {
    expect(getParamValue([], p({ paramNr: 3 }))).toBe(0);
  });

  it('writes a bit field without touching its neighbours', () => {
    const params = [0xffffffff];
    setParamValue(params, p({ firstBit: 4, numBit: 4, maxValue: 0xf }), 0);
    expect(params[0]! >>> 0).toBe((0xffffffff & ~(0xf << 4)) >>> 0);
  });

  it('writes a whole dword when num_bit is 32', () => {
    const params: number[] = [];
    setParamValue(params, p({ numBit: 32 }), 0xcafebabe);
    expect(params[0]! >>> 0).toBe(0xcafebabe);
  });

  it('grows the array to reach the named parameter', () => {
    const params: number[] = [];
    setParamValue(params, p({ paramNr: 3, numBit: 32 }), 5);
    expect(params).toHaveLength(4);
    expect(params[3]).toBe(5);
  });

  it('clamps to the declared range', () => {
    const params: number[] = [];
    const info = p({ minValue: 2, maxValue: 6, numBit: 32 });
    setParamValue(params, info, 99);
    expect(params[0]).toBe(6);
    setParamValue(params, info, 0);
    expect(params[0]).toBe(2);
  });

  it('round-trips a packed field', () => {
    const params: number[] = [];
    const info = p({ paramNr: 1, firstBit: 8, numBit: 8, maxValue: 255 });
    setParamValue(params, info, 0xab);
    expect(getParamValue(params, info)).toBe(0xab);
  });

  it('applies every declared default', () => {
    const info = emptyStaticInfo();
    info.params = [
      { ...emptyParamInfo(0), numBit: 8, maxValue: 255, defValue: 3 },
      { ...emptyParamInfo(1), paramNr: 0, firstBit: 8, numBit: 8, maxValue: 255, defValue: 7 },
    ];
    const params = setParameterDefaults(info);
    expect(getParamValue(params, info.params[0]!)).toBe(3);
    expect(getParamValue(params, info.params[1]!)).toBe(7);
    // Both live in the same dword, which is the point of the packing.
    expect(params).toHaveLength(1);
  });
});

describe('P1 config list', () => {
  const A14 = a14(branch('INFO',
    text('NAME', 'Pretty Name'),
    bin('NPAR', [1]),
    branch('PARA', [0x43, ...be32(0), ...text('NAME', 'Option'), ...bin('DFLT', le32(2)),
      ...bin('LIMI', [...le32(0), ...le32(5)]), 0]),
  ));

  const withA14 = (): Uint8Array => grf(
    act8([0x41, 0x42, 0x43, 0x44], 'Action8 Name', 'info'),
    [0x14, ...A14],
  );
  const plain = (): Uint8Array => grf(act8([0x58, 0x59, 0x5a, 0x30], 'Plain', 'info'));

  it('finds an Action 14 record and reads its static info', () => {
    expect(findAction14(withA14())).not.toBeNull();
    expect(findAction14(plain())).toBeNull();
    const c = makeGrfConfig(withA14(), 'test.grf');
    expect(c.staticInfo.name).toBe('Pretty Name');
    expect(c.grfId).toBe('41424344');
  });

  it('applies parameter defaults on load', () => {
    const c = makeGrfConfig(withA14(), 'test.grf');
    const params = declaredParams(c);
    expect(params).toHaveLength(1);
    expect(readParam(c, params[0]!)).toBe(2);
  });

  it('prefers the Action 14 name, then Action 8, then the filename', () => {
    expect(grfDisplayName(makeGrfConfig(withA14(), 'a.grf'))).toBe('Pretty Name');
    expect(grfDisplayName(makeGrfConfig(plain(), 'b.grf'))).toBe('Plain');
    expect(grfDisplayName(makeGrfConfig(new Uint8Array([0, 0]), 'c.grf'))).toBe('c.grf');
  });

  it('caps the declared parameters at NPAR', () => {
    const c = makeGrfConfig(withA14(), 'test.grf');
    c.staticInfo.numValidParams = 0;
    expect(declaredParams(c)).toHaveLength(0);
  });

  it('writes a parameter back through the packing', () => {
    const c = makeGrfConfig(withA14(), 'test.grf');
    const p = declaredParams(c)[0]!;
    writeParam(c, p, 4);
    expect(readParam(c, p)).toBe(4);
    writeParam(c, p, 99); // clamped to the declared max of 5
    expect(readParam(c, p)).toBe(5);
  });

  it('adds, reorders and removes, keeping load order', () => {
    const list = new GrfConfigList();
    list.add(withA14(), 'a.grf');
    list.add(plain(), 'b.grf');
    expect(list.ids()).toEqual(['41424344', '58595a30']);
    expect(list.move(0, 1)).toBe(1);
    expect(list.ids()).toEqual(['58595a30', '41424344']);
    // A move past the end clamps rather than wrapping.
    expect(list.move(1, 5)).toBe(1);
    expect(list.remove(0)).toBe(true);
    expect(list.remove(9)).toBe(false);
    expect(list.items).toHaveLength(1);
  });

  it('marks a GRF the Action 0 decode rejected as Disabled', () => {
    // Property 0xff is unknown for feature 0, which disables the GRF (P14a).
    const bad = grf(act8([1, 2, 3, 4], 'Bad', ''), act0Train(0, 0xff, [0, 0, 0, 0]));
    expect(makeGrfConfig(bad, 'bad.grf').status).toBe(GrfStatus.Disabled);
    expect(makeGrfConfig(plain(), 'ok.grf').status).toBe(GrfStatus.Initialised);
  });
});

describe('P1 load order folds into the roster (spec 61 §4)', () => {
  /** A GRF that sets engine `id`'s introduction date (prop 0x00, 2 bytes). */
  const setIntro = (grfId: number[], engine: number, days: number): Uint8Array =>
    grf(act8(grfId, 'Override', ''),
      act0Train(engine, 0x00, [days & 0xff, (days >> 8) & 0xff]));

  it('is the base table when the list is empty', () => {
    expect(rosterFromList(new GrfConfigList())).toEqual([...RAIL_ENGINES]);
  });

  it('lets a later GRF win over an earlier one', () => {
    const list = new GrfConfigList();
    list.add(setIntro([1, 1, 1, 1], 0, 100), 'first.grf');
    list.add(setIntro([2, 2, 2, 2], 0, 500), 'second.grf');
    const roster = rosterFromList(list);
    expect(roster[0]!.introDate).toBe(500);

    // Reordering reverses that — which is the whole point of an ordered list.
    list.move(0, 1);
    expect(rosterFromList(list)[0]!.introDate).toBe(100);
  });

  it('skips a disabled GRF', () => {
    const list = new GrfConfigList();
    list.add(setIntro([1, 1, 1, 1], 0, 100), 'ok.grf');
    const dead = list.add(setIntro([2, 2, 2, 2], 0, 500), 'dead.grf');
    dead.status = GrfStatus.Disabled;
    expect(rosterFromList(list)[0]!.introDate).toBe(100);
  });

  it('leaves engines no GRF touched alone', () => {
    const list = new GrfConfigList();
    list.add(setIntro([1, 1, 1, 1], 0, 100), 'a.grf');
    const roster = rosterFromList(list);
    expect(roster[1]).toEqual(RAIL_ENGINES[1]);
  });
});
