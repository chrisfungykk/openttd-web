/**
 * NewGRF Action 1 / 2 / 3 record parsing — P14e. The sprite-group linkage layer.
 *
 * Exact port. Spec: docs/spec/14-action123.md.
 * Upstream: ref/openttd @ 15.3
 *   src/newgrf/newgrf_act1.cpp:19-62 (Action 1)
 *   src/newgrf/newgrf_act2.cpp:337-722 (Action 2)
 *   src/newgrf/newgrf_act3.cpp:78-155 (Action 3)
 *
 * Deterministic groups are parsed into the P14c Var2Group model so a parsed group
 * can be fed straight into resolveVar2. Group-id link resolution across the GRF and
 * live variable binding are follow-up wiring layers.
 */

import { Reader } from './newgrf';
import { Var2Op, Var2Type, type Var2Adjust, type Var2Group } from './newgrf_var2';

/** GROUPID_CALCULATED_RESULT (act2.cpp:26): a range/default returns value & 0x7FFF. */
export const GROUPID_CALCULATED = 0x7ffe;

export interface SpriteSet {
  feature: number;
  firstSet: number;
  numSets: number;
  numEnts: number;
}

/** Range payload: a linked group id, or a calculated-result marker. */
export interface GroupResult {
  calculated: boolean;
  groupId: number;
}

export interface RealSpriteGroup {
  kind: 'real';
  feature: number;
  groupId: number;
  loaded: number[];
  loading: number[];
}

export interface DeterministicSpriteGroup {
  kind: 'deterministic';
  feature: number;
  groupId: number;
  scope: 'self' | 'parent';
  var2: Var2Group<GroupResult>;
}

export interface RandomizedSpriteGroup {
  kind: 'randomized';
  feature: number;
  groupId: number;
  count: number;
  triggers: number;
  cmpAll: boolean;
  lowestRandBit: number;
  groups: number[];
}

export type SpriteGroup = RealSpriteGroup | DeterministicSpriteGroup | RandomizedSpriteGroup;

export interface FeatureMap {
  feature: number;
  wagonOverride: boolean;
  ids: number[];
  cargoMap: { ctype: number; groupId: number }[];
  defaultGroup: number;
}

const DETERMINISTIC_TYPES = new Set([0x81, 0x82, 0x85, 0x86, 0x89, 0x8a]);
const RANDOMIZED_TYPES = new Set([0x80, 0x83, 0x84]);

/** Parse an Action 1 pseudo-sprite (data[0] = 0x01). */
export function parseAction1(data: Uint8Array): SpriteSet {
  const r = new Reader(data);
  r.u8(); // action id
  const feature = r.u8();
  const b1 = r.u8();
  if (b1 === 0) {
    return { feature, firstSet: r.extByte(), numSets: r.extByte(), numEnts: r.extByte() };
  }
  return { feature, firstSet: 0, numSets: b1, numEnts: r.extByte() };
}

/** Parse an Action 2 pseudo-sprite (data[0] = 0x02) into a sprite group. */
export function parseAction2(data: Uint8Array): SpriteGroup {
  const r = new Reader(data);
  r.u8(); // action id
  const feature = r.u8();
  const groupId = r.u8();
  const type = r.u8();

  if (DETERMINISTIC_TYPES.has(type)) {
    const scope = (type & 0x02) !== 0 ? 'parent' : 'self';
    const sizeCode = (type >> 2) & 0x03;
    const varsize: 1 | 2 | 4 = sizeCode === 0 ? 1 : sizeCode === 1 ? 2 : 4;

    const adjusts: Var2Adjust[] = [];
    let varadjust: number;
    do {
      const operation = adjusts.length === 0 ? Var2Op.Add : r.u8();
      const variable = r.u8();
      let parameter = 0;
      let subroutine: number | undefined;
      if (variable === 0x7e) {
        subroutine = r.u8();
      } else if (variable >= 0x60 && variable < 0x80) {
        parameter = r.u8();
      }
      varadjust = r.u8();
      const shiftNum = varadjust & 0x1f;
      const adjType = (varadjust >> 6) & 0x03;
      const andMask = r.varSize(varsize);
      let addVal = 0;
      let divmodVal = 0;
      if (adjType !== Var2Type.None) {
        addVal = r.varSize(varsize);
        divmodVal = r.varSize(varsize) || 1; // div-by-zero guard (act2.cpp:412)
      }
      const adjust: Var2Adjust = { operation, type: adjType, variable, parameter, shiftNum, andMask, addVal, divmodVal };
      if (subroutine !== undefined) adjust.subroutine = subroutine;
      adjusts.push(adjust);
    } while (varadjust & 0x20);

    const toResult = (id: number): GroupResult => ({ calculated: id === GROUPID_CALCULATED, groupId: id });

    const numRanges = r.u8();
    const ranges = [];
    for (let i = 0; i < numRanges; i++) {
      const g = r.u16();
      const low = r.varSize(varsize);
      const high = r.varSize(varsize);
      ranges.push({ low, high, group: toResult(g) });
    }
    const defaultGroup = toResult(r.u16());
    const errorGroup = ranges.length === 0 ? defaultGroup : ranges[0]!.group;

    const var2: Var2Group<GroupResult> = { sizeBytes: varsize, adjusts, ranges, defaultGroup, errorGroup };
    return { kind: 'deterministic', feature, groupId, scope, var2 };
  }

  if (RANDOMIZED_TYPES.has(type)) {
    const count = (type & 0x04) !== 0 ? r.u8() : 0;
    const triggers = r.u8();
    const lowestRandBit = r.u8();
    const numGroups = r.u8();
    const groups: number[] = [];
    for (let i = 0; i < numGroups; i++) groups.push(r.u16());
    return {
      kind: 'randomized',
      feature,
      groupId,
      count,
      triggers: triggers & 0x7f,
      cmpAll: (triggers & 0x80) !== 0,
      lowestRandBit,
      groups,
    };
  }

  // Real sprite group: type = num_loaded.
  const numLoaded = type;
  const numLoading = r.u8();
  const loaded: number[] = [];
  const loading: number[] = [];
  for (let i = 0; i < numLoaded; i++) loaded.push(r.u16());
  for (let i = 0; i < numLoading; i++) loading.push(r.u16());
  return { kind: 'real', feature, groupId, loaded, loading };
}

/** Parse an Action 3 pseudo-sprite (data[0] = 0x03) into a feature→group map. */
export function parseAction3(data: Uint8Array): FeatureMap {
  const r = new Reader(data);
  r.u8(); // action id
  const feature = r.u8();
  const idByte = r.u8();
  const wagonOverride = (idByte & 0x80) !== 0;
  const idcount = idByte & 0x7f;

  const ids: number[] = [];
  for (let i = 0; i < idcount; i++) ids.push(r.extByte());

  const cidcount = r.u8();
  const cargoMap: { ctype: number; groupId: number }[] = [];
  for (let c = 0; c < cidcount; c++) {
    const ctype = r.u8();
    const groupId = r.u16();
    cargoMap.push({ ctype, groupId });
  }
  const defaultGroup = r.u16();
  return { feature, wagonOverride, ids, cargoMap, defaultGroup };
}
